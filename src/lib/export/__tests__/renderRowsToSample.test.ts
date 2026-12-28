/**
 * Render Pattern to Sample: the take starts and ends on the row boundaries, frame for frame, has the
 * length the rows had (swing and tempo changes included), and an overdub is the sum of both sounds.
 */
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { installRealWebAudio, resolveWorkletsFromPublic } from '@/test/audio/realWebAudio';
import type { RowStart } from '@engine/PlaybackCoordinator';
import type { RelayBatch } from '@/lib/audio/loudnessSession';

installRealWebAudio();
resolveWorkletsFromPublic();

const SR = 48000;
type Mod = typeof import('../renderRowsToSample');
let mod: Mod;
beforeAll(async () => {
  mod = await import('../renderRowsToSample');
  // The stores load slowly under a busy machine: here, not inside a test's own time limit.
  await import('@/stores/useTrackerStore');
  await import('@/lib/audio/persistSampleBuffer');
  await import('@engine/registry/builtin'); // the Sampler's normalization offset
  await import('@/engine/keyboard/commands/misc');
}, 300000);

const ROW = 0.12;
const at = (position: number, row: number, audioTime: number, extra: Partial<RowStart> = {}): RowStart =>
  ({ position, row, audioTime, durationSec: ROW, onAudioClock: true, ...extra });
const span = { position: 1, startRow: 0, endRow: 3 };

describe('RowSpanTracker', () => {
  it('skips rows before the span and ends where the first row after it starts', () => {
    const t = new mod.RowSpanTracker(span);
    t.rowStarted(at(0, 63, 0.88));
    [0, 1, 2, 3].forEach((r) => t.rowStarted(at(1, r, 1 + r * ROW)));
    expect(t.times).toBeNull();
    t.rowStarted(at(2, 0, 1 + 4 * ROW));
    expect(t.times!.start).toBe(1);
    expect(t.times!.end).toBeCloseTo(1.48, 9);
  });

  it('gives block-stamped rows their exact nominal length', () => {
    const quantum = 128 / SR;
    const t = new mod.RowSpanTracker(span);
    [0, 1, 2, 3].forEach((r) => t.rowStarted(at(1, r, 1 + Math.floor(r * ROW / quantum) * quantum)));
    t.rowStarted(at(2, 0, 1 + Math.floor(4 * ROW / quantum) * quantum));
    expect(Math.round((t.times!.end - t.times!.start) * SR)).toBe(4 * ROW * SR);
  });

  it('keeps the heard length when a tempo change or swing moves it off the nominal one', () => {
    const t = new mod.RowSpanTracker(span);
    [0, 0.14, 0.24, 0.38].forEach((s, r) => t.rowStarted(at(1, r, 1 + s)));
    t.rowStarted(at(2, 0, 1.53));
    expect(t.times!.end).toBe(1.53);
  });

  it('plays the loops its own E6x commands make, and ends on any other jump back', () => {
    const cell = (effTyp = 0, eff = 0) => ({ effTyp, eff, effTyp2: 0, eff2: 0 });
    const loops = mod.patternLoopRows([{ rows: [cell(0xe, 0x60), cell(0xe, 0x61), cell(), cell()] }]);
    const t = new mod.RowSpanTracker(span, loops);
    [0, 1, 0, 1, 2, 3].forEach((r, i) => t.rowStarted(at(1, r, 1 + i * ROW)));
    expect(t.times).toBeNull();
    t.rowStarted(at(1, 0, 1 + 6 * ROW));
    expect(t.times!.end).toBeCloseTo(1 + 6 * ROW, 9);
  });

  it('is whole when playback ends on the last row, and not when it ends before', () => {
    const whole = new mod.RowSpanTracker(span);
    [0, 1, 2, 3].forEach((r) => whole.rowStarted(at(1, r, 1 + r * ROW)));
    expect(whole.playbackEnded()).toBe(true);
    expect(whole.times!.end).toBeCloseTo(1.48, 9);
    const cut = new mod.RowSpanTracker(span);
    cut.rowStarted(at(1, 0, 1));
    expect(cut.playbackEnded()).toBe(false);
  });
});

describe('the recording', () => {
  it('cuts the relayed sound on the exact frame of the row', async () => {
    const { createFrameRelay } = await import('@/lib/audio/loudnessSession');
    const ctx = new OfflineAudioContext(2, SR, SR);
    // One click on each row start, at frames that are no multiple of the render quantum.
    const rows = [10007, 15767, 21527, 27287];
    const clicks = ctx.createBuffer(2, SR, SR);
    for (const f of rows) { clicks.getChannelData(0)[f] = 0.1; clicks.getChannelData(1)[f] = -0.05; }
    // The buffer is copied when the source gets it (node-web-audio-api), so it is filled first.
    const source = ctx.createBufferSource();
    source.buffer = clicks;
    const batches: RelayBatch[] = [];
    const relay = await createFrameRelay(ctx, (b) => { batches.push(b); });
    source.connect(relay);
    source.connect(ctx.destination);
    source.start();
    await ctx.startRendering();
    const lastNeeded = rows[3] + 1000;
    await vi.waitFor(() => expect(batches.some((b) => b.frame + b.l.length > lastNeeded)).toBe(true), { timeout: 5000 });
    // Rows 1 and 2: the take holds their two clicks, on frame 0 and one row later, and not the click that ends it.
    const [l, r] = mod.cutBatches(batches, rows[1], rows[3] - rows[1]);
    const loud = Array.from(l.keys()).filter((i) => Math.abs(l[i]) > 0.05);
    expect(l.length).toBe(11520);
    expect(loud).toEqual([0, 5760]);
    expect(r[0] / l[0]).toBeCloseTo(-0.5, 3);
  });

  it('leaves silence where the relay sent nothing', () => {
    const ones = new Float32Array(4).fill(1);
    const [l] = mod.cutBatches([{ l: ones, r: ones, frame: 2 }, { l: ones, r: ones, frame: 10 }], 4, 8);
    expect(Array.from(l)).toEqual([1, 1, 0, 0, 0, 0, 1, 1]);
  });
});

const tone = (frames: number, level: number, hz: number, channels = 1): AudioBuffer => {
  const buffer = new AudioBuffer({ numberOfChannels: channels, length: frames, sampleRate: SR });
  for (let c = 0; c < channels; c++) buffer.getChannelData(c).set(Float32Array.from({ length: frames }, (_, i) => level * Math.sin(2 * Math.PI * hz * i / SR)));
  return buffer;
};
const peakOf = (b: AudioBuffer): number => b.getChannelData(0).reduce((p, v) => Math.max(p, Math.abs(v)), 0);

describe('overdubBuffers', () => {
  it('is the sum of both, as long as the longer one', () => {
    const { buffer, gain } = mod.overdubBuffers(tone(4800, 0.3, 440), tone(9600, 0.4, 1000, 2));
    expect(gain).toBe(1);
    expect([buffer.length, buffer.numberOfChannels]).toEqual([9600, 2]);
    const [a, b, out] = [tone(4800, 0.3, 440).getChannelData(0), tone(9600, 0.4, 1000).getChannelData(0), buffer.getChannelData(1)];
    let error = 0;
    for (let i = 0; i < 9600; i++) error = Math.max(error, Math.abs(out[i] - (i < 4800 ? a[i] : 0) - b[i]));
    expect(error).toBeLessThan(1e-6);
  });

  it('turns a sum over full scale down to full scale instead of clipping it', () => {
    const { buffer, gain } = mod.overdubBuffers(tone(4800, 0.9, 1000), tone(4800, 0.9, 1000));
    expect(gain).toBeCloseTo(1 / 1.8, 3);
    expect(peakOf(buffer)).toBeCloseTo(1, 5);
  });
});

describe('storeTake', () => {
  beforeEach(async () => {
    const { useInstrumentStore } = await import('@/stores/useInstrumentStore');
    // Not empty: a song keeps its last instrument, so an undo could not take the new one away.
    useInstrumentStore.getState().loadInstruments([{ id: 1, name: 'Lead', type: 'synth', synthType: 'TB303', effects: [], volume: 0, pan: 0 }]);
  });

  it('makes a new instrument, overdubs onto it, and undoes each in one step', async () => {
    const { useInstrumentStore } = await import('@/stores/useInstrumentStore');
    const { useTrackerStore } = await import('@/stores/useTrackerStore');
    const instruments = () => useInstrumentStore.getState().instruments;
    const soundOf = async (id: number): Promise<AudioBuffer> => {
      const sample = instruments().find((i) => i.id === id)!.sample!;
      const data = sample.audioBuffer?.byteLength ? sample.audioBuffer.slice(0) : await (await fetch(sample.url)).arrayBuffer();
      return new OfflineAudioContext(1, 1, SR).decodeAudioData(data);
    };
    const count = instruments().length;
    const made = (await mod.storeTake(tone(5760, 0.3, 1000, 2), 'new', { name: 'Pattern 0' }))!;
    expect(useInstrumentStore.getState().currentInstrumentId).toBe(made.id);
    const first = await soundOf(made.id);
    expect(first.length).toBe(5760);
    expect(peakOf(first)).toBeCloseTo(0.3, 3);

    await mod.storeTake(tone(5760, 0.4, 1000, 2), 'overdub', { name: '' });
    expect(peakOf(await soundOf(made.id))).toBeCloseTo(0.7, 3);
    useTrackerStore.getState().undoEdit();
    expect(peakOf(await soundOf(made.id))).toBeCloseTo(0.3, 3);
    useTrackerStore.getState().redoEdit();
    expect(peakOf(await soundOf(made.id))).toBeCloseTo(0.7, 3);
    useTrackerStore.getState().undoEdit();
    useTrackerStore.getState().undoEdit();
    expect(instruments().length).toBe(count);
  });

  it.each([3, 4, 5])('gives a new instrument the note of the Z key at octave %i as its own speed', async (octave) => {
    const { useInstrumentStore } = await import('@/stores/useInstrumentStore');
    const { useEditorStore } = await import('@/stores/useEditorStore');
    const before = useEditorStore.getState().currentOctave;
    useEditorStore.getState().setCurrentOctave(octave);
    try {
      const made = (await mod.storeTake(tone(5760, 0.3, 1000, 2), 'new', { name: 'Pattern 0' }))!;
      expect(useInstrumentStore.getState().instruments.find((i) => i.id === made.id)!.sample!.baseNote).toBe(`C${octave}`);
    } finally {
      useEditorStore.getState().setCurrentOctave(before);
    }
  });

  it.each([['new', 0.3], ['new', 1.8], ['replace', 0.3], ['replace', 1.8], ['overdub', 0.3]] as const)('a key plays a take (%s, peak %f) as loud as it was recorded', async (destination, peak) => {
    const { useInstrumentStore } = await import('@/stores/useInstrumentStore');
    const { getNormalizedVolume } = await import('@engine/factories/volumeNormalization');
    const get = (id: number) => useInstrumentStore.getState().instruments.find((i) => i.id === id)!;
    let { id } = (await mod.storeTake(tone(5760, destination === 'new' ? peak : 0, 1000, 2), 'new', { name: 'Pattern 0' }))!;
    if (destination !== 'new') {
      useInstrumentStore.getState().updateInstrument(id, { volume: -16 });
      ({ id } = (await mod.storeTake(tone(5760, peak, 1000, 2), destination, { name: '' }))!);
    }
    const { sample, synthType, volume } = get(id);
    const data = sample!.audioBuffer?.byteLength ? sample!.audioBuffer.slice(0) : await (await fetch(sample!.url)).arrayBuffer();
    const stored = peakOf(await new OfflineAudioContext(1, 1, SR).decodeAudioData(data));
    expect(stored).toBeLessThanOrEqual(1);
    expect(stored * 10 ** (getNormalizedVolume(synthType, volume) / 20)).toBeCloseTo(peak, 2);
  });

  it('refuses to overdub onto a synthesizer', () => {
    expect(mod.currentSlotRefusal({ synthType: 'TB303' } as never, 'overdub')).toMatch(/synthesizer/);
    expect(mod.currentSlotRefusal({ synthType: 'TB303' } as never, 'new')).toBeNull();
  });
});

it('the Pattern to Sample command opens the dialog', async () => {
  const { useUIStore } = await import('@/stores/useUIStore');
  const { renderToSample } = await import('@/engine/keyboard/commands/misc');
  renderToSample();
  expect(useUIStore.getState().dialogOpen).toBe('render-to-sample');
});
