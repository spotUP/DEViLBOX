/**
 * useBeatSlicer handlers: detect / clear / remove / preview texts and callbacks, the Drum Pads and DrumKit
 * exports, the drum-isolation guard, and the three Generate result messages (writer mocked; the writer
 * itself is covered in src/lib/audio/__tests__/chopWrite*.test.ts).
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { renderHook, act } from '@testing-library/react';

const engine = vi.hoisted(() => ({ previewSlice: vi.fn() }));
vi.mock('../../engine/ToneEngine', () => ({
  getToneEngine: () => new Proxy({}, { get: (_, key) => key === 'previewSlice' ? engine.previewSlice : () => undefined }),
}));
vi.mock('@/hooks/useStemSeparation', () => ({
  useStemSeparation: () => ({ hasStems: false, isBusy: false, restoreFromCache: vi.fn(), getStemBuffer: () => null,
    canSeparate: () => false, separate: vi.fn() }),
}));
const writer = vi.hoisted(() => ({ write: vi.fn() }));
vi.mock('../../lib/audio/breakPatternToTracker', async (orig) => ({
  ...(await orig<Record<string, unknown>>()),
  writeChopPattern: writer.write,
}));
vi.mock('../../lib/audio/BeatSliceAnalyzer', async (orig) => ({
  ...(await orig<Record<string, unknown>>()),
  extractSliceAudio: (buffer: AudioBuffer) => buffer,
}));

import { useBeatSlicer } from '../useBeatSlicer';
import { useInstrumentStore } from '@/stores';
import { useDrumPadStore } from '@/stores/useDrumPadStore';
import { notify } from '@/stores/useNotificationStore';
import type { InstrumentConfig } from '@typedefs/instrument';
import type { BeatSlice } from '@typedefs/beatSlicer';

const RATE = 48000;
const slice = (i: number): BeatSlice => ({ id: `s${i}`, startFrame: i * 100, endFrame: (i + 1) * 100,
  startTime: (i * 100) / RATE, endTime: ((i + 1) * 100) / RATE, confidence: 1 });
const floats = new Float32Array(100 * 70);
const buffer = { numberOfChannels: 1, sampleRate: RATE, length: floats.length, duration: floats.length / RATE,
  getChannelData: () => floats } as unknown as AudioBuffer;
const instrument = (slices: BeatSlice[]): InstrumentConfig => ({
  id: 7, name: 'Amen', type: 'sample', synthType: 'Sampler', volume: 0, pan: 0, effects: [],
  sample: { url: '', baseNote: 'C4', detune: 0, loop: false, loopStart: 0, loopEnd: 0, reverse: false,
    playbackRate: 1, sampleRate: RATE, slices },
} as unknown as InstrumentConfig);

const callbacks = { onSliceSelect: vi.fn(), onSampleChange: vi.fn() };
const render = (slices: BeatSlice[], audioBuffer: AudioBuffer | null = buffer, selectedSliceId: string | null = null) =>
  renderHook(() => useBeatSlicer({ instrument: instrument(slices), audioBuffer, enabled: true, selectedSliceId, ...callbacks })).result;

let success: ReturnType<typeof vi.spyOn>, warning: ReturnType<typeof vi.spyOn>, error: ReturnType<typeof vi.spyOn>;
beforeEach(() => {
  callbacks.onSliceSelect.mockReset();
  callbacks.onSampleChange.mockReset();
  engine.previewSlice.mockReset();
  writer.write.mockReset();
  success = vi.spyOn(notify, 'success');
  warning = vi.spyOn(notify, 'warning');
  error = vi.spyOn(notify, 'error');
});
afterEach(() => vi.restoreAllMocks());

const THREE = [slice(0), slice(1), slice(2)];

describe('slice list handlers', () => {
  it('Detect with no audio says "No audio loaded"', async () => {
    const hook = render([], null);
    await act(async () => { await hook.current.handleDetectSlices(); });
    expect(error).toHaveBeenCalledWith('No audio loaded');
  });

  it('Clear empties the slices and drops the selection', () => {
    const hook = render(THREE);
    act(() => hook.current.handleClearSlices());
    expect(callbacks.onSampleChange).toHaveBeenCalledWith({ slices: [] });
    expect(callbacks.onSliceSelect).toHaveBeenCalledWith(null);
  });

  it('Remove merges the slice away and drops the selection when it was the selected one', () => {
    const hook = render(THREE, buffer, 's1');
    act(() => hook.current.handleRemoveSlice('s1'));
    const { slices } = callbacks.onSampleChange.mock.calls[0][0] as { slices: BeatSlice[] };
    expect(slices.map((s) => s.id)).toEqual(['s0', 's2']);
    expect(callbacks.onSliceSelect).toHaveBeenCalledWith(null);
  });

  it('Preview selects the slice and plays exactly its frames', async () => {
    const hook = render(THREE);
    await act(async () => { await hook.current.handlePreviewSlice(THREE[1]); });
    expect(callbacks.onSliceSelect).toHaveBeenCalledWith('s1');
    expect(engine.previewSlice).toHaveBeenCalledWith(7, 100, 200, buffer);
  });
});

describe('exports and isolation', () => {
  it('Drum Pads takes the first 64 of 65 slices, warns once and names the program', async () => {
    const createProgram = vi.fn();
    const loadSampleToPad = vi.fn();
    useDrumPadStore.setState({ createProgram, loadSampleToPad } as never);
    const many = Array.from({ length: 65 }, (_, i) => slice(i));
    const hook = render(many);
    await act(async () => { await hook.current.handleExportToDrumPads(); });
    expect(warning).toHaveBeenCalledWith('Only first 64 slices exported (65 total)');
    expect(createProgram).toHaveBeenCalledTimes(1);
    expect(loadSampleToPad.mock.calls.map((c) => c[0])).toEqual(Array.from({ length: 64 }, (_, i) => i + 1));
    expect(success).toHaveBeenCalledWith(expect.stringMatching(/^Loaded 64 slices to Drum Pads \(.*Amen Slices\)$/));
  });

  it('Drum Pads with no slices says "No slices to export"', async () => {
    const hook = render([]);
    await act(async () => { await hook.current.handleExportToDrumPads(); });
    expect(error).toHaveBeenCalledWith('No slices to export');
  });

  it('DrumKit export reports the slice count', async () => {
    useInstrumentStore.setState({ createDrumKitFromSlices: vi.fn(async () => 99) } as never);
    const hook = render(THREE);
    await act(async () => { await hook.current.handleExportToDrumKit(); });
    expect(success).toHaveBeenCalledWith('Created DrumKit with 3 slices');
  });

  it('drum isolation on a too-short sample says why', async () => {
    const hook = render(THREE);
    await act(async () => { await hook.current.handleToggleDrumIsolation(); });
    expect(error).toHaveBeenCalledWith('Sample too short for drum isolation (need 2s+)');
  });
});

describe('Generate', () => {
  const result = { patterns: 2, hits: 40, bpm: 170.4, breakBars: 4, replaced: false, appendedReason: undefined as string | undefined };

  it('is off with no slices and says "Slice the break first"', async () => {
    const hook = render([]);
    expect(hook.current.canGenerate).toBe(false);
    await act(async () => { await hook.current.handleGeneratePattern(); });
    expect(error.mock.calls.concat(warning.mock.calls).flat()).toContain('Slice the break first');
    expect(writer.write).not.toHaveBeenCalled();
  });

  for (const [what, value, kind, prefix] of [
    ['appended', result, 'success', 'Added at the end of the song: '],
    ['replaced', { ...result, replaced: true }, 'success', 'Replaced the last generated '],
    ['appended with a reason', { ...result, appendedReason: 'the song was edited' }, 'warning',
      'Added new patterns at the end of the song because the song was edited: '],
  ] as const) {
    it(`${what}: says so with the summary`, async () => {
      writer.write.mockResolvedValue(value);
      const hook = render(THREE);
      expect(hook.current.canGenerate).toBe(true);
      await act(async () => { await hook.current.handleGeneratePattern(); });
      const spy = kind === 'success' ? success : warning;
      expect(spy).toHaveBeenCalledWith(expect.stringMatching(
        new RegExp(`^${prefix.replace(/[()]/g, '\\$&')}2 patterns \\(\\d+ bars, 40 hits\\)\\. Break: 4 bars; song tempo set to 170 BPM$`)));
    });
  }

  it('a writer error is shown as the error text', async () => {
    writer.write.mockRejectedValue(new Error('Generation cancelled at the song format limit'));
    const hook = render(THREE);
    await act(async () => { await hook.current.handleGeneratePattern(); });
    expect(error).toHaveBeenCalledWith('Generation cancelled at the song format limit');
  });
});
