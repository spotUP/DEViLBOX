/**
 * Owner 2026-12-27 on lickaget.dbx, channel 3 alone: "sounds broken". Two synths take turns on that channel. The rows
 * reach the engine 0.15 s ahead, and the change of synth took the old voice off the channel 0.1 s after the call, so
 * the old note was chopped off 50 ms before the new one.
 *
 * Plays rows through the real TrackerReplayer, SynthEffectProcessor and ToneEngine while the offline render runs:
 * node changes and setTimeout happen at their place in the audio, as in the page.
 */
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import type { InstrumentConfig } from '@typedefs/instrument';
import { audioLoadsSettled, installRealWebAudio, letEnginesStart, realDelay, resolveWorkletsFromPublic, servePublicToFetch } from '@/test/audio/realWebAudio';
import { forgetAudioGlobals } from './forgetAudioGlobals';
import { warmEngineModules, WARM_ENGINE_TIMEOUT_MS } from './offlineEngineRender';

const RATE = 48000;
const TICK = 0.02;
const ROW = 10 * TICK;
const LOOKAHEAD = 0.15;
const START = 0.6;
const CHANNEL = 2;
const STEP = 256 / RATE;

type Cell = { note?: number; instrument?: number; effTyp?: number; eff?: number };

async function playRows(instruments: InstrumentConfig[], cells: Cell[], speed = 10): Promise<Float32Array> {
  vi.resetModules();
  forgetAudioGlobals();
  installRealWebAudio(); resolveWorkletsFromPublic(); servePublicToFetch();
  const Tone = await import('tone');
  const seconds = START + cells.length * speed * TICK + 0.1;
  const ctx = new OfflineAudioContext(2, Math.ceil(RATE * seconds), RATE);
  const resumeRender = letEnginesStart(ctx);
  const offline = new Tone.OfflineContext(ctx as never);
  const clock = offline as unknown as { _currentTime: number; now(): number; emit(event: string): void };
  clock.now = () => clock._currentTime + 0.01; // the look-ahead ToneEngine gives the live context
  vi.stubGlobal('AudioContext', function () { return ctx; });
  (window as unknown as { AudioContext: unknown }).AudioContext = globalThis.AudioContext;

  const { useInstrumentStore } = await import('@stores/useInstrumentStore');
  const { getToneEngine } = await import('@engine/ToneEngine');
  const { TrackerReplayer } = await import('../TrackerReplayer');
  const { SynthEffectProcessor } = await import('../replayer/SynthEffectProcessor');
  const { useTrackerStore } = await import('@/stores/useTrackerStore');
  const { flowRules } = await import('@/lib/tracker/flowRules');
  useInstrumentStore.setState({ instruments });
  const engine = getToneEngine();
  Tone.setContext(offline); // the engine constructor wrapped the context in a realtime clock
  await engine.preloadInstruments(instruments);
  await audioLoadsSettled();
  vi.spyOn(engine as unknown as { isContextActuallyRunning(): boolean }, 'isContextActuallyRunning').mockReturnValue(true);

  const blank = { note: 0, instrument: 0, volume: 0, effTyp: 0, eff: 0, effTyp2: 0, eff2: 0 };
  const rows = cells.map((c) => ({ ...blank, ...c }));
  const empty = rows.map(() => blank);
  useTrackerStore.setState({
    patterns: [{ id: 'p', name: 'p', length: rows.length, channels: [empty, empty, rows].map((r) => ({ rows: r })) }],
  } as never);
  const ids = new Set(instruments.map((i) => i.id));
  const channels = [0, 1, 2].map(() => ({
    instrument: null as unknown, lastPlayedNoteName: null, previousSlideFlag: false, volume: 64, playerPool: [],
    gainNode: { gain: { setValueAtTime() {}, linearRampToValueAtTime() {}, value: 1 } },
  }));
  const effects = new SynthEffectProcessor({
    getReplacedInstruments: () => ids,
    getPatternCell: (channel, row) => (channel === CHANNEL ? rows : empty)[row] ?? null,
    getChannelCount: () => channels.length,
    getEditorMode: () => 'classic',
    applySynthFrequency: (...args) => engine.applySynthFrequency(...args),
    getInstrumentDefaultVolume: (id) => instruments.find((i) => i.id === id)?.metadata?.modPlayback?.defaultVolume ?? 64,
    noteVolumeIsVelocity: () => false,
    setChannelGain: (channel, gain, time) => engine.setChannelVolume(channel, gain <= 0 ? -Infinity : Tone.gainToDb(gain), time),
    setChannelPan() {},
    getChannelBaseFrequency: (channel) => engine.getChannelLastNoteFrequency(channel),
    getChannelInstrumentId: (channel) => (channels[channel].instrument as { id: number } | null)?.id ?? 0,
    retriggerNote() {},
    triggerDelayedNote() {},
  });
  const replayer = Object.assign(new TrackerReplayer() as object, {
    flow: flowRules({ format: 'MOD' } as never), song: { songPositions: [0], instruments }, songPos: 0, pattPos: 0,
    bpm: 125, speed, channels, instrumentMap: new Map(instruments.map((i) => [i.id, i])), _replacedInstruments: ids,
    _synthEffectProcessor: effects, scheduleChannelMeter() {},
  }) as unknown as { pattPos: number; fireHybridNotesForRow(time: number): void };

  // The page's timers run beside the audio; here they run at the audio time they fall on.
  const timers: { at: number; run: () => void }[] = [];
  const realSetTimeout = globalThis.setTimeout;
  vi.stubGlobal('setTimeout', ((run: () => void, ms = 0, ...rest: unknown[]) => ms >= 20
    ? timers.push({ at: clock._currentTime + ms / 1000, run })
    : realSetTimeout(run, ms, ...rest)) as never);
  let tick = 0;
  for (let k = 1; k * STEP < seconds; k++) {
    void ctx.suspend(k * STEP).then(async () => {
      clock._currentTime = k * STEP;
      for (const t of timers.filter((t) => t.at <= clock._currentTime)) { timers.splice(timers.indexOf(t), 1); t.run(); }
      for (; tick < rows.length * speed && START + tick * TICK - LOOKAHEAD <= clock._currentTime; tick++) {
        const row = Math.floor(tick / speed);
        const time = START + tick * TICK;
        if (tick % speed === 0) { replayer.pattPos = row; replayer.fireHybridNotesForRow(time); }
        effects.process(time + (tick % speed ? 1e-4 : 0), row, 0, speed, 125);
      }
      clock.emit('tick');
      await resumeRender();
    });
  }
  await realDelay(6);
  return (await ctx.startRendering()).getChannelData(0).slice();
}

const rms = (x: Float32Array, from: number, to: number): number => {
  const part = x.subarray(Math.round(from * RATE), Math.round(to * RATE));
  return Math.sqrt(part.reduce((sum, v) => sum + v * v, 0) / part.length);
};

const synth = (id: number): InstrumentConfig => ({
  type: 'synth', effects: [], pan: 0, id, name: `Saw ${id}`, synthType: 'MonoSynth', volume: -5.7,
  metadata: { modPlayback: { usePeriodPlayback: true, periodMultiplier: 3546895, finetune: 0, defaultVolume: 64 } },
  oscillator: { type: 'sawtooth', detune: 0, octave: 2 },
  envelope: { attack: 1, decay: 0, sustain: 100, release: 20 },
  filter: { type: 'lowpass', Q: 1, rolloff: -12 },
  filterEnvelope: { attack: 1, decay: 10, sustain: 100, release: 20, baseFrequency: 800, octaves: 0 },
} as unknown as InstrumentConfig);

describe('two synths that take turns on one tracker channel', () => {
  beforeAll(warmEngineModules, WARM_ENGINE_TIMEOUT_MS);
  afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks(); });

  it('sounds each note until the next one starts', async () => {
    const audio = await playRows([synth(5), synth(6)], [5, 6, 5, 6].map((instrument) => ({ note: 32, instrument })));
    const lastPart = [1, 2, 3].map((row) => {
      const next = START + row * ROW;
      return rms(audio, next - 0.045, next - 0.01) / rms(audio, next - 0.12, next - 0.07);
    });
    for (const ratio of lastPart) expect(ratio, `level before the change, of the level earlier in the note: ${lastPart}`).toBeGreaterThan(0.8);
  }, 120_000);

  // Two stopped voices of one synth overlap when it comes back within 0.1 s; each note still sounds once.
  it('keeps one level when a synth comes back after one short row', async () => {
    const audio = await playRows([synth(5), synth(6)], [5, 6, 5, 6, 5, 6].map((instrument) => ({ note: 32, instrument })), 3);
    const row = 3 * TICK;
    const levels = [0, 1, 2, 3, 4, 5].map((k) => rms(audio, START + k * row + 0.01, START + (k + 1) * row - 0.005));
    expect(Math.max(...levels) / Math.min(...levels), `row levels ${levels}`).toBeLessThan(1.3);
  }, 120_000);
});
