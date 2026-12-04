// Symptom: Beat Slicer "Export Slices" made slice instruments with no undo record, so Undo left them in the song.
import { describe, it, expect, vi } from 'vitest';
import { useInstrumentStore, useTrackerStore } from '@/stores';
import { useHistoryStore } from '@/stores/useHistoryStore';
import { exportSliceInstruments } from '@/lib/audio/breakPatternToTracker';
import { bufferToWav } from '@/utils/audio/SampleProcessing';
import { decodeWavBytes } from '@/bridge/analysis/SampleSpectrum';
import type { InstrumentConfig } from '@typedefs/instrument';
import type { BeatSlice } from '@typedefs/beatSlicer';

const CTX_RATE = 48000;
vi.mock('@engine/ToneEngine', () => ({
  getToneEngine: () => new Proxy({
    decodeAudioData: async (bytes: ArrayBuffer) => {
      const wav = decodeWavBytes(new Uint8Array(bytes))!;
      const length = Math.round(wav.pcm.length * CTX_RATE / wav.sampleRate);
      const out = Float32Array.from({ length }, (_, i) => wav.pcm[Math.min(wav.pcm.length - 1, Math.floor(i * wav.sampleRate / CTX_RATE))]);
      return { numberOfChannels: 1, sampleRate: CTX_RATE, length, duration: length / CTX_RATE, getChannelData: () => out };
    },
  }, { get: (t, k) => (k in t ? (t as Record<string | symbol, unknown>)[k] : () => undefined) }),
}));

const breakWav = bufferToWav({ numberOfChannels: 1, sampleRate: 11025, length: 11025,
  getChannelData: () => Float32Array.from({ length: 11025 }, (_, i) => Math.sin(i * 0.05) * 0.8) });

describe('Export Slices undo', () => {
  it('one undo removes every exported slice instrument; redo brings them back', async () => {
    useInstrumentStore.setState({ instruments: [{
      id: 1, name: 'Break', type: 'sample', synthType: 'Sampler',
      sample: { audioBuffer: breakWav.slice(0), url: '', baseNote: 'C4', detune: 0, loop: false,
        loopStart: 0, loopEnd: 0, reverse: false, playbackRate: 1, sampleRate: CTX_RATE },
    } as unknown as InstrumentConfig] });
    useHistoryStore.getState().clearHistory();
    const slices: BeatSlice[] = [
      { id: 'a', startFrame: 0, endFrame: 20000, startTime: 0, endTime: 20000 / CTX_RATE, confidence: 1 },
      { id: 'b', startFrame: 20000, endFrame: 40000, startTime: 20000 / CTX_RATE, endTime: 40000 / CTX_RATE, confidence: 1 },
    ];
    const ids = await exportSliceInstruments(1, slices);
    expect(ids).toHaveLength(2);
    expect(useInstrumentStore.getState().instruments.map((i) => i.id)).toEqual([1, ...ids]);

    useTrackerStore.getState().undoEdit();
    expect(useInstrumentStore.getState().instruments.map((i) => i.id)).toEqual([1]);

    useTrackerStore.getState().redoEdit();
    expect(useInstrumentStore.getState().instruments.map((i) => i.id)).toEqual([1, ...ids]);
  });
});
