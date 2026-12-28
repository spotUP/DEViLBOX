/**
 * DJ-KEYLOCK-SOUND (owner 2026-12-21: "sound dont change"). Tempo and key of a deck, measured in what comes
 * out of the real DeckEngine transport with the real Key Lock stretcher (public/signalsmith-stretch) in an offline render.
 *
 * The song is an 880 Hz tone that pulses four times a second: the pulse gives the heard tempo, the tone the
 * heard key. Key Lock on: the slider moves the pulse and not the tone, whatever order the controls are used in,
 * on the whole mix and on stems. Fader Lock holds the tempo; Key Lock pressed meanwhile still sets the key.
 */
import { describe, it, expect, vi } from 'vitest';

vi.mock('@/engine/ToneEngine', () => ({
  getToneEngine: () => ({ setInstrumentOutputOverride: () => {}, preloadInstruments: async () => {}, ensureWASMSynthsReady: async () => {}, rerouteNativeEngine: () => {} }),
}));

import { installRealWebAudio, resolveWorkletsFromPublic, servePublicToFetch, letEnginesStart, realDelay } from '@/test/audio/realWebAudio';
import type { DeckEngine } from '../DeckEngine';

const SR = 24000; // half the usual rate: half the time to render
const BLOCK = SR / 100;
const TONE_HZ = 880;
const PULSE_HZ = 4;
/** Each step of a render: what is done at its start, then it settles, then a second is measured. */
const STEP = 1.4, SETTLE = 0.45;

function song(seconds: number): Float32Array {
  return Float32Array.from({ length: seconds * SR }, (_, i) => {
    const t = i / SR, loud = 0.5 - 0.5 * Math.cos(2 * Math.PI * PULSE_HZ * t);
    return 0.2 * (0.1 + 0.9 * loud) * Math.sin(2 * Math.PI * TONE_HZ * t);
  });
}

/** Strength of one frequency in `x` (Hann window). */
function strength(x: Float32Array, hz: number, rate = SR): number {
  let re = 0, im = 0;
  for (let i = 0; i < x.length; i++) {
    const w = x[i] * (0.5 - 0.5 * Math.cos(2 * Math.PI * i / x.length)), a = 2 * Math.PI * hz * i / rate;
    re += w * Math.cos(a); im += w * Math.sin(a);
  }
  return Math.hypot(re, im);
}
const strongest = (x: Float32Array, from: number, to: number, step: number, rate = SR): number => {
  let best = from, top = -1;
  for (let hz = from; hz <= to; hz += step) { const s = strength(x, hz, rate); if (s > top) { top = s; best = hz; } }
  return best;
};

interface Heard { tempo: number; key: number }

/** Tempo (1 = as recorded) and key (semitones from the recording) of the rendered deck. */
function heard(x: Float32Array): Heard {
  const envelope = Float32Array.from({ length: Math.floor(x.length / BLOCK) }, (_, b) => {
    let e = 0; for (let i = 0; i < BLOCK; i++) e += x[b * BLOCK + i] ** 2;
    return Math.sqrt(e / BLOCK);
  });
  const mean = envelope.reduce((a, b) => a + b, 0) / envelope.length;
  expect(mean, 'the deck sounds').toBeGreaterThan(0.01);
  return {
    tempo: strongest(envelope.map((v) => v - mean), 2, 7, 0.02, 100) / PULSE_HZ,
    key: 12 * Math.log2(strongest(x, 600, 1300, 4) / TONE_HZ),
  };
}

interface Step { name: string; act: (d: DeckEngine) => void | Promise<void>; tempo: number; key: number }

/** One deck plays through all steps; what it is heard doing in each. */
async function play(steps: Step[], stems = false): Promise<Heard[]> {
  installRealWebAudio(); resolveWorkletsFromPublic(); servePublicToFetch();
  const Tone = await import('tone');
  const ctx = new OfflineAudioContext(2, Math.round(steps.length * STEP * SR), SR);
  const resume = letEnginesStart(ctx);
  Tone.setContext(ctx as never);
  // Tone's offline clock stands at 0 unless Tone itself renders; the players time every start and seek by it.
  Object.defineProperty(Tone.getContext(), 'currentTime', { get: () => ctx.currentTime });
  await import('../DJMixerEngine'); // before the deck: see djDeckAtNeutralIsFlat.test.ts
  const { DeckEngine } = await import('../DeckEngine');
  const { DeckKeyLock } = await import('../DeckKeyLock');
  const { DeckAudioPlayer } = await import('../DeckAudioPlayer');
  const { DeckStemPlayer } = await import('../DeckStemPlayer');
  const { useDJStore } = await import('@/stores/useDJStore');
  // The deck from its players to its Key Lock, wired as the constructor wires it, without the EQ, filter and scratch
  // stages behind (a render with them takes many times as long and adds nothing here).
  const keyLock = new DeckKeyLock();
  keyLock.output.connect(Tone.getDestination().input as never);
  const audioPlayer = new DeckAudioPlayer(keyLock.input), stemPlayer = new DeckStemPlayer(keyLock.input);
  keyLock.onLatencyChange = () => audioPlayer.setReadAhead(keyLock.latencySec());
  const silent = { setTempoMultiplier() {}, setPitchMultiplier() {}, setDetuneCents() {} };
  const deck = Object.assign(Object.create(DeckEngine.prototype), {
    id: 'A', _playbackMode: 'audio', _stemMode: false, keyLockEnabled: false, _repitchLocked: false,
    _currentPitchSemitones: 0, _heldPitchSemitones: 0, restMultiplier: 1,
    keyLock, audioPlayer, stemPlayer, replayer: silent, _setDeckGain() {}, isPatternActive: () => false,
  }) as DeckEngine;
  await vi.waitFor(() => expect(keyLock.ready, 'the real stretcher loaded').toBe(true), 60_000);

  const mono = song(Math.ceil(steps.length * STEP * 1.3) + 1) as Float32Array<ArrayBuffer>;
  const buffer = ctx.createBuffer(2, mono.length, SR);
  buffer.copyToChannel(mono, 0); buffer.copyToChannel(mono, 1);
  await audioPlayer.loadDecodedBuffer(buffer, null, new Float32Array(1));
  if (stems) {
    const half = mono.map((v) => v / 2);
    await deck.loadStems({ drums: { left: half, right: half }, other: { left: half, right: half } } as never, SR);
    deck.setStemMode(true);
  }
  await steps[0].act(deck);
  if (!audioPlayer.isCurrentlyPlaying() && !stemPlayer.isPlaying()) await deck.play();
  await realDelay(100); // the stretcher's port messages arrive
  const acted = steps.slice(1).map((step, i) => ctx.suspend((i + 1) * STEP).then(async () => { try { await step.act(deck); await realDelay(100); } finally { await resume(); } }));
  const rendered = (await ctx.startRendering()).getChannelData(0);
  await Promise.all(acted);
  useDJStore.getState().setDeckState('A', { stemMode: false, stemsAvailable: false, stemNames: [], stemMutes: {} });
  return steps.map((_, i) => heard(rendered.subarray(Math.round((i * STEP + SETTLE) * SR), Math.round((i + 1) * STEP * SR))));
}

const rate = (semitones: number) => 2 ** (semitones / 12);
const wrong = (steps: Step[], got: Heard[]): string[] => steps.flatMap(({ name, tempo, key }, i) =>
  Math.abs(got[i].tempo - tempo) < 0.03 && Math.abs(got[i].key - key) < 0.2 ? []
    : [`${name}: tempo ${got[i].tempo.toFixed(3)} (wanted ${tempo.toFixed(3)}), key ${got[i].key.toFixed(2)} (wanted ${key})`]);

const stopped = (set: (d: DeckEngine) => void) => async (d: DeckEngine) => { d.pause(); set(d); await d.play(); };

const STEPS: Step[] = [
  { name: 'as loaded', act: () => {}, tempo: 1, key: 0 },
  { name: 'slider +4, no lock', act: (d) => d.setPitch(4), tempo: rate(4), key: 4 },
  { name: 'then Key Lock on', act: (d) => d.setKeyLock(true), tempo: rate(4), key: 0 },
  { name: 'then slider -4', act: (d) => d.setPitch(-4), tempo: rate(-4), key: 0 },
  { name: 'then Key Lock off', act: (d) => d.setKeyLock(false), tempo: rate(-4), key: -4 },
  { name: 'then Key Lock on again', act: (d) => d.setKeyLock(true), tempo: rate(-4), key: 0 },
  { name: 'then slider +4', act: (d) => d.setPitch(4), tempo: rate(4), key: 0 },
  { name: 'Fader Lock on, slider -4: held', act: (d) => { d.setRepitchLock(true); d.setPitch(-4); }, tempo: rate(4), key: 0 },
  { name: 'Fader Lock off: the tempo goes to the slider', act: (d) => d.setRepitchLock(false), tempo: rate(-4), key: 0 },
  { name: 'stopped, Key Lock on, slider +4, play', act: stopped((d) => { d.setPitch(0); d.setKeyLock(false); d.setKeyLock(true); d.setPitch(4); }), tempo: rate(4), key: 0 },
  { name: 'stopped, slider -4, Key Lock on, play', act: stopped((d) => { d.setKeyLock(false); d.setPitch(-4); d.setKeyLock(true); }), tempo: rate(-4), key: 0 },
  { name: 'Key Lock off, Fader Lock on, slider to 0: held', act: (d) => { d.setKeyLock(false); d.setRepitchLock(true); d.setPitch(0); }, tempo: rate(-4), key: -4 },
  { name: 'Key Lock on under Fader Lock: the key comes back', act: (d) => d.setKeyLock(true), tempo: rate(-4), key: 0 },
];

describe('Key Lock with the real stretcher', () => {
  it.each([['the whole mix', false], ['stems', true]] as const)('%s: the slider moves the tempo and not the key', async (_, stems) => {
    const got = await play(STEPS, stems);
    expect(wrong(STEPS, got)).toEqual([]);
  }, 600_000);
});

describe('a new deck engine', () => {
  it('starts where the fader and Fader Lock of the view stand', async () => {
    installRealWebAudio(); resolveWorkletsFromPublic(); servePublicToFetch();
    const Tone = await import('tone');
    Tone.setContext(new OfflineAudioContext(2, 4800, SR) as never);
    await import('../DJMixerEngine');
    const { DeckEngine } = await import('../DeckEngine');
    const { useDJStore } = await import('@/stores/useDJStore');
    const before = useDJStore.getState().decks.B;
    try {
      useDJStore.getState().setDeckState('B', { pitchOffset: 4 });
      const free = new DeckEngine({ id: 'B', outputNode: new Tone.Gain(1) });
      expect(free.audioPlayer.getPlaybackRate(), 'rate at fader +4').toBeCloseTo(rate(4), 6);
      free.dispose();

      useDJStore.getState().setDeckState('B', { pitchOffset: -4, repitchLock: true, repitchLockedPitch: 4 });
      const held = new DeckEngine({ id: 'B', outputNode: new Tone.Gain(1) });
      expect(held.getRepitchLock()).toBe(true);
      expect(held.audioPlayer.getPlaybackRate(), 'rate held at +4').toBeCloseTo(rate(4), 6);
      held.setRepitchLock(false);
      expect(held.audioPlayer.getPlaybackRate(), 'released to the fader').toBeCloseTo(rate(-4), 6);
      held.dispose();
    } finally {
      useDJStore.getState().setDeckState('B', before);
    }
  }, 120_000);
});
