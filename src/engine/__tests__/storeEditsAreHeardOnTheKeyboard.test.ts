/**
 * Owner test of "flo boarding - level 1.xm" (2026-12-26): every volume envelope pulled down changed nothing on the
 * keyboard, and a Delay on instrument 26 changed the waveform but gave no echo.
 *
 * The whole way: the imported song in the store, a key that has already sounded (so its voice is cached), the edit as
 * the editor writes it, then the typing keyboard's own hook on the real ToneEngine, rendered offline.
 */
import { afterEach, describe, it, expect, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import type { InstrumentConfig } from '@typedefs/instrument';
import { installRealWebAudio, resolveWorkletsFromPublic, servePublicToFetch, audioLoadsSettled, letEnginesStart } from '@/test/audio/realWebAudio';
import { forgetAudioGlobals } from './forgetAudioGlobals';
import { rms } from './uadeKeyHarness';

const SR = 48000;
const SECONDS = 3;
const KEY_UP = 0.25;
/** The cymbal: no loop, envelopes off, 10303 frames. */
const CYMBAL = 26;
/** A short wave that loops for as long as the key is held. */
const LOOPED = 1;

type Edit = (id: number, original: InstrumentConfig) => Promise<void> | void;

/** What is heard of the typing key Q held for a quarter second, after `edit` on the imported song. */
async function heard(edit: Edit | null, polyphonic = true, ID = CYMBAL): Promise<Float32Array> {
  vi.resetModules();
  forgetAudioGlobals();
  installRealWebAudio(); resolveWorkletsFromPublic(); servePublicToFetch();
  const Tone = await import('tone');
  const ctx = new OfflineAudioContext(2, SR * SECONDS, SR);
  const resumeRender = letEnginesStart(ctx);
  Tone.setContext(ctx as unknown as AudioContext);
  const g = globalThis as unknown as Record<string, unknown>;
  const win = g.window as Record<string, unknown>;
  const Real = g.AudioContext;
  g.AudioContext = win.AudioContext = function () { return ctx; } as unknown;
  try {
    const { parseXMFile } = await import('@lib/import/formats/XMParser');
    const { useInstrumentStore } = await import('@stores/useInstrumentStore');
    const { useSettingsStore } = await import('@stores/useSettingsStore');
    const { getToneEngine } = await import('@engine/ToneEngine');
    await import('../registry/builtin/sampler');
    const { renderHook } = await import('@testing-library/react');
    const { useNoteInput } = await import('@hooks/tracker/input/useNoteInput');

    const bytes = new Uint8Array(readFileSync('public/data/songs/xm/flo boarding - level 1.xm')).buffer;
    const { instruments } = await parseXMFile(bytes, 'flo boarding - level 1.xm');
    useInstrumentStore.setState({ instruments, currentInstrumentId: ID });
    useSettingsStore.setState({ midiPolyphonic: polyphonic });
    const stored = (): InstrumentConfig => useInstrumentStore.getState().instruments.find((i) => i.id === ID)!;
    const engine = getToneEngine();
    // The engine gave Tone the offline context, which Tone wraps in one whose clock stands at 0 while we render it
    // ourselves: a key-up would find every Player "stopped". Read the real clock, as in the page.
    Object.defineProperties(Tone.getContext(), { now: { value: () => ctx.currentTime }, currentTime: { get: () => ctx.currentTime } });
    vi.spyOn(engine as unknown as { isContextActuallyRunning(): boolean }, 'isContextActuallyRunning').mockReturnValue(true);

    // The voice of the unedited sample exists before the edit, as after a first key.
    await engine.preloadInstruments([stored()]);
    await audioLoadsSettled();
    if (edit) await edit(ID, stored());
    engine.getInstrument(ID, stored());
    await audioLoadsSettled();

    const cursorRef = { current: { channelIndex: 0, rowIndex: 0, noteColumnIndex: 0, columnType: 'note', digitIndex: 0 } };
    const { result, unmount } = renderHook(() => useNoteInput({ cursorRef, selectionRef: { current: null } } as never));
    result.current.previewNote('C', 3, 'q');
    void ctx.suspend(KEY_UP).then(() => {
      result.current.handleKeyUp(new KeyboardEvent('keyup', { key: 'q' }));
      return resumeRender();
    });
    const out = (await ctx.startRendering()).getChannelData(0).slice();
    unmount();
    return out;
  } finally {
    g.AudioContext = win.AudioContext = Real;
  }
}

/** RMS between two times in seconds. */
const level = (x: Float32Array, from: number, to: number): number => rms(x, Math.round(from * SR), Math.round(to * SR));

/** The volume envelope at `value` all the way, as EnvelopeMapEditor commits it. */
const envelopeAt = (value: number): Edit => async (id) => {
  const { commitInstrumentMetadata } = await import('@lib/instruments/instrumentEdits');
  const originalEnvelope = { enabled: true, points: [{ tick: 0, value }, { tick: 324, value }], sustainPoint: null, loopStartPoint: null, loopEndPoint: null };
  commitInstrumentMetadata(id, 'Volume Envelope', { originalEnvelope });
};

/** The Delay dialog with its own defaults, as the sample editor applies and stores it. */
const delay: Edit = async (_id, original) => {
  const { SAMPLE_EFFECTS, DELAY_KNOBS } = await import('@/components/instruments/sampleEffectKnobs');
  const { persistSampleBuffer } = await import('@lib/audio/persistSampleBuffer');
  const { getToneEngine } = await import('@engine/ToneEngine');
  const buffer = await getToneEngine().decodeAudioData(original.sample!.audioBuffer!.slice(0));
  const values = Object.fromEntries(Object.entries(DELAY_KNOBS).map(([k, knob]) => [k, knob.defaultValue]));
  await persistSampleBuffer(original, SAMPLE_EFFECTS.delay.run(buffer, { start: 0, end: buffer.length, loop: null }, values), 'Delay');
};

describe('an edit of an XM instrument in the store is heard on the next key', () => {
  afterEach(() => { vi.restoreAllMocks(); });

  it('a volume envelope pulled down silences the key, a half one halves it', async () => {
    const plain = level(await heard(null), 0.02, 0.2);
    expect(plain).toBeGreaterThan(0.001);
    expect(level(await heard(envelopeAt(0)), 0.02, 0.2)).toBeLessThan(plain * 0.001);
    expect(level(await heard(envelopeAt(32)), 0.02, 0.2) / plain).toBeCloseTo(0.5, 1);
  }, 300_000);

  it.each([true, false])('a key-up ends a looping sample (Polyphonic %s)', async (polyphonic) => {
    const out = await heard(null, polyphonic, LOOPED);
    expect(level(out, 0.02, 0.2)).toBeGreaterThan(0.001);
    expect(level(out, 0.5, 1)).toBeLessThan(1e-5);
  }, 300_000);

  it.each([true, false])('the echoes of a Delay sound after the dry sample has ended and the key is up (Polyphonic %s)', async (polyphonic) => {
    const dry = await heard(null, polyphonic);
    const wet = await heard(delay, polyphonic);
    let end = dry.length;
    while (end > 0 && Math.abs(dry[end - 1]) < 1e-5) end--;
    end /= SR;
    expect(end).toBeGreaterThan(KEY_UP + 0.1); // a one-shot plays to its end
    expect(end).toBeLessThan(2);
    expect(level(dry, end + 0.02, end + 0.2)).toBeLessThan(1e-5);
    expect(level(wet, end + 0.02, end + 0.2)).toBeGreaterThan(level(dry, 0.02, 0.2) * 0.01);
  }, 300_000);
});
