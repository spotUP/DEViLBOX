// @vitest-environment node
/**
 * The PlayStation SPU had presets and a panel but no engine (ledger MISSING-CHIPS). The real synth class drives the
 * real worklet and the shipped WASM here: notes in tune, a release that ends, voices of their own, a level near the
 * other chips, and every control heard at both ends of its range.
 */
import { describe, expect, it, vi } from 'vitest';

vi.mock('@/utils/audio-context', () => ({
  getDevilboxAudioContext: () => ({ currentTime: 0, createGain: () => ({ connect: () => {}, gain: { value: 1 } }) }),
}));
import { startWorklet, stereoOutputs } from '@/engine/__tests__/workletHarness';
import { MAMEBaseSynth } from '@engine/mame/MAMEBaseSynth';
import { PS1SPUSynth } from '@engine/ps1spu/PS1SPUSynth';
import { ASCSynth } from '@engine/asc/ASCSynth';
import { SNKWaveSynth } from '@engine/snkwave/SNKWaveSynth';
import { YMF271Synth } from '@engine/ymf271/YMF271Synth';
import { YMOPQSynth } from '@engine/ymopq/YMOPQSynth';
import { instrumentOffsetDb } from '@engine/factories/volumeNormalization';
import '@engine/registry/sdk/mame';
import { CHIP_SYNTH_DEFS } from '@/constants/chipParameters';

vi.spyOn(MAMEBaseSynth.prototype as unknown as { initSynth(): void }, 'initSynth').mockImplementation(() => {});

const RATE = 48000;
const hz = (note: number) => 440 * 2 ** ((note - 69) / 12);
const rms = (s: Float32Array) => Math.sqrt(s.reduce((sum, v) => sum + v * v, 0) / s.length);
const PARAMETERS = CHIP_SYNTH_DEFS.MAMEPS1SPU.parameters;

interface Played {
  triggerAttack(note: number, time?: number, velocity?: number): void;
  triggerRelease(): void;
  setParam(key: string, value: number): void;
  heldNotes: Map<number, { wallTime: number }>;
}

async function start(chip = 'PS1SPU', Synth: new () => object = PS1SPUSynth, type = 'MAMEPS1SPU') {
  const { proc, send } = await startWorklet('mame', chip, (js) => js.replaceAll('import.meta.url', '"file:///chip.js"'));
  const synth = Object.assign(new Synth(), {
    _isReady: true, workletNode: { port: { postMessage: (m: unknown) => { void send(m); } } },
  }) as unknown as Played;
  for (const p of CHIP_SYNTH_DEFS[type].parameters) synth.setParam(p.key, p.default); // as applyChipParameters does
  const render = (seconds: number): [Float32Array, Float32Array] => {
    const length = Math.ceil((seconds * RATE) / 128) * 128;
    const left = new Float32Array(length), right = new Float32Array(length);
    for (let i = 0; i < length; i += 128) {
      const out = stereoOutputs(1);
      proc.process([], out);
      left.set(out[0][0], i);
      right.set(out[0][1], i);
    }
    return [left, right];
  };
  const release = () => { synth.heldNotes.forEach((key) => { key.wallTime = 0; }); synth.triggerRelease(); }; // without the wall-clock gate time
  const voices = () => (proc.synth as { activeVoices(): number }).activeVoices();
  return { synth, render, release, voices };
}

/** Share of the sound at one frequency (Hann window). */
function level(s: Float32Array, f: number): number {
  let re = 0, im = 0;
  for (let i = 0; i < s.length; i++) {
    const w = s[i] * (1 - Math.cos((2 * Math.PI * i) / s.length));
    re += w * Math.cos((2 * Math.PI * f * i) / RATE);
    im += w * Math.sin((2 * Math.PI * f * i) / RATE);
  }
  return Math.hypot(re, im) / s.length;
}
/** Cents between the strongest frequency near `f` and `f` itself. */
function centsOff(s: Float32Array, f: number): number {
  let best = 0, most = 0;
  for (let c = -60; c <= 60; c++) {
    const l = level(s, f * 2 ** (c / 1200));
    if (l > most) { most = l; best = c; }
  }
  return best;
}

describe('the PlayStation SPU engine', () => {
  it.each([[36], [60], [84], [96]])('plays key %i in tune', async (note) => {
    const { synth, render } = await start();
    synth.triggerAttack(note, 0, 1);
    render(0.1);
    const off = centsOff(render(1)[0], hz(note));
    console.log(`[pitch] key ${note}: ${off} cents`);
    expect(Math.abs(off)).toBeLessThanOrEqual(3);
  });

  it('ends a released note and frees its voice', async () => {
    const { synth, render, release, voices } = await start();
    synth.triggerAttack(60, 0, 1);
    const held = rms(render(0.5)[0]);
    expect(voices()).toBe(1);
    release();
    render(2.5);
    const after = rms(render(0.2)[0]);
    console.log(`[release] held ${held.toFixed(4)} after ${after.toFixed(6)}`);
    expect(held).toBeGreaterThan(0.05);
    expect(after).toBeLessThan(held / 1000);
    expect(voices()).toBe(0);
  });

  it('keeps two instruments, and two notes of one, on voices of their own', async () => {
    const a = await start(), b = await start();
    a.synth.triggerAttack(60, 0, 1);
    b.synth.triggerAttack(67, 0, 1);
    const [first] = a.render(1), [second] = b.render(1);
    expect(level(first, hz(60)) / level(first, hz(67))).toBeGreaterThan(50);
    expect(level(second, hz(67)) / level(second, hz(60))).toBeGreaterThan(50);
    b.release();
    b.render(3);
    expect(rms(a.render(0.2)[0])).toBeGreaterThan(rms(first) * 0.8);
    // A chord on one instrument, straight on the chip: the base class plays one note at a time
    const c = await start();
    const chip = c.synth as unknown as { workletNode: { port: { postMessage(m: object): void } } };
    for (const note of [60, 67]) chip.workletNode.port.postMessage({ type: 'noteOn', note, velocity: 127 });
    const [chord] = c.render(1);
    expect(c.voices()).toBe(2);
    expect(level(chord, hz(60))).toBeGreaterThan(level(first, hz(60)) * 0.8);
    expect(level(chord, hz(67))).toBeGreaterThan(level(second, hz(67)) * 0.8);
  });

  it('is about as loud as the other chips after its volume offset', async () => {
    const loudness = async (chip: string, Synth: new () => object, type: string) => {
      const { synth, render } = await start(chip, Synth, type);
      synth.triggerAttack(60, 0, 1);
      const [sound] = render(1);
      const mean = sound.reduce((x, v) => x + v, 0) / sound.length;
      return 20 * Math.log10(rms(sound.map((v) => v - mean))) + instrumentOffsetDb(type);
    };
    const family: Array<[string, new () => object, string]> = [
      ['ASC', ASCSynth, 'MAMEASC'], ['SNKWave', SNKWaveSynth, 'MAMESNKWave'],
      ['YMF271', YMF271Synth, 'MAMEYMF271'], ['YMOPQ', YMOPQSynth, 'MAMEYMOPQ'],
    ];
    const levels: number[] = [];
    for (const [chip, Synth, type] of family) levels.push(await loudness(chip, Synth, type));
    const own = await loudness('PS1SPU', PS1SPUSynth, 'MAMEPS1SPU');
    console.log(`[level] family ${levels.map((l) => l.toFixed(1)).join(' ')} own ${own.toFixed(1)}`);
    expect(Math.abs(own - levels.reduce((x, v) => x + v, 0) / levels.length)).toBeLessThan(2);
  });
});

/** What must be on, or in the middle, before a control can be heard. */
const CONTEXT: Record<string, Record<string, number>> = {
  attackMode: { attackRate: 60 }, attackRate: { attackRate: 50 }, decayRate: { sustainLevel: 4 },
  sustainMode: { sustainRate: 50, sustainDirection: 1 }, sustainDirection: { sustainRate: 50, sustainLevel: 7 },
  sustainRate: { sustainDirection: 1, sustainRate: 50 }, noiseClock: { noise: 1 },
  modulatorWave: { pitchModulation: 1 }, modulatorPitch: { pitchModulation: 1 }, modulatorLevel: { pitchModulation: 1 },
  // Rate 14 is 1.7 s on both tables of the chip
  releaseMode: { releaseRate: 12 },
  reverbType: { reverb: 1 }, reverbLeft: { reverb: 1 }, reverbRight: { reverb: 1 },
};

describe('a control of the PlayStation SPU', () => {
  const play = async (settings: Record<string, number>) => {
    const { synth, render, release } = await start();
    for (const [key, value] of Object.entries(settings)) synth.setParam(key, value);
    synth.triggerAttack(60, 0, 1);
    const held = render(0.6);
    release();
    const tail = render(0.4);
    return [...held, ...tail];
  };

  it.each(PARAMETERS.map((p) => p.key))('%s changes the sound at both ends of its range', async (key) => {
    const p = PARAMETERS.find((o) => o.key === key)!;
    const context = CONTEXT[key] ?? {};
    const rest = context[key] ?? p.default;
    const min = p.min ?? p.options?.[0].value ?? 0;
    const max = p.max ?? p.options?.at(-1)?.value ?? 1;
    const plain = await play(context);
    const whole = Math.max(...plain.map(rms));
    for (const value of [min, max]) {
      if (value === rest) continue;
      const turned = await play({ ...context, [key]: value });
      const change = Math.max(...turned.map((s, i) => rms(s.map((v, j) => v - plain[i][j])))) / whole;
      expect(change, `${key} ${rest} to ${value}`).toBeGreaterThan(0.02);
    }
  });

  it('volume left and right each move their own side', async () => {
    const [left, right] = await play({ volumeLeft: 0 });
    expect(rms(left)).toBeLessThan(rms(right) / 100);
    const [l, r] = await play({ volumeRight: 0 });
    expect(rms(r)).toBeLessThan(rms(l) / 100);
  });
});
