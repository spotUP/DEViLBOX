// @vitest-environment node
/**
 * The Roland GP had presets and a panel but no engine (ledger MISSING-CHIPS). The real synth class drives the real
 * worklet and the shipped WASM here, with a wave ROM made by the test (gpTestRom.ts): notes in tune, a release that
 * ends, voices of their own, every control heard at both ends of its range, and a node that is ended on dispose.
 * The level and the presets need Roland's ROMs, which are not in the repository: those tests are skipped without them.
 */
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { describe, expect, it, vi } from 'vitest';

vi.mock('@/utils/audio-context', () => ({
  getDevilboxAudioContext: () => ({ currentTime: 0, createGain: () => ({ connect: () => {}, gain: { value: 1 } }) }),
}));
import { startWorklet, stereoOutputs } from '@/engine/__tests__/workletHarness';
import { MAMEBaseSynth } from '@engine/mame/MAMEBaseSynth';
import { RolandGPSynth } from '@engine/rolandgp/RolandGPSynth';
import { ASCSynth } from '@engine/asc/ASCSynth';
import { SNKWaveSynth } from '@engine/snkwave/SNKWaveSynth';
import { YMF271Synth } from '@engine/ymf271/YMF271Synth';
import { YMOPQSynth } from '@engine/ymopq/YMOPQSynth';
import { instrumentOffsetDb } from '@engine/factories/volumeNormalization';
import '@engine/registry/sdk/mame';
import { CHIP_SYNTH_DEFS } from '@/constants/chipParameters';
import { MAME_CHIP_PRESETS } from '@/constants/mameChipPresets';
import { gpTestRom } from './gpTestRom';

vi.spyOn(MAMEBaseSynth.prototype as unknown as { initSynth(): void }, 'initSynth').mockImplementation(() => {});

const RATE = 48000;
const hz = (note: number) => 440 * 2 ** ((note - 69) / 12);
const rms = (s: Float32Array) => Math.sqrt(s.reduce((sum, v) => sum + v * v, 0) / s.length);
const PARAMETERS = CHIP_SYNTH_DEFS.MAMERolandGP.parameters;

const ZIP = `${process.cwd()}/public/roms/rolandgp/rolandgp.zip`;
const HAS_ROM = existsSync(ZIP);
let real: Uint8Array | undefined;
const realRom = () => real ??= new Uint8Array(Buffer.concat(['roland-a*', 'roland-b*'].map((name) =>
  execFileSync('unzip', ['-p', ZIP, name], { maxBuffer: 1 << 23 }))));

interface Played {
  loadRom?(rom: Uint8Array): void;
  dispose(): void;
  triggerAttack(note: number, time?: number, velocity?: number): void;
  triggerRelease(): void;
  setParam(key: string, value: number): void;
  heldNotes: Map<number, { wallTime: number }>;
}

async function start(chip = 'RolandGP', Synth: new () => object = RolandGPSynth, type = 'MAMERolandGP', rom?: Uint8Array) {
  const { proc, send } = await startWorklet('mame', chip, (js) => js.replaceAll('import.meta.url', '"file:///chip.js"'));
  const sent: Array<{ type: string }> = [];
  const synth = Object.assign(new Synth(), {
    _isReady: true, workletNode: { disconnect: () => {}, port: { postMessage: (m: unknown) => { sent.push(m as { type: string }); void send(m); } } },
    output: { disconnect: () => {} }, _updateRomStatus: () => {},
  }) as unknown as Played;
  synth.loadRom?.(rom ?? gpTestRom());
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
  return { synth, render, release, voices, sent };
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

describe('the Roland GP engine', () => {
  it.each([[36], [60], [74], [84]])('plays key %i in tune', async (note) => {
    const { synth, render } = await start();
    synth.setParam('reverbSend', 0);
    synth.triggerAttack(note, 0, 1);
    render(0.1);
    const off = centsOff(render(1)[0], hz(note));
    console.log(`[pitch] key ${note}: ${off} cents`);
    expect(Math.abs(off)).toBeLessThanOrEqual(3);
  });

  it('ends a released note and frees its voice', async () => {
    const { synth, render, release, voices } = await start();
    synth.setParam('reverbSend', 0);
    synth.triggerAttack(60, 0, 1);
    const held = rms(render(0.5)[0]);
    expect(voices()).toBe(1);
    release();
    render(2.5);
    const after = rms(render(0.2)[0]);
    console.log(`[release] held ${held.toFixed(4)} after ${after.toFixed(6)}`);
    expect(held).toBeGreaterThan(0.005);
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

  it.skipIf(!HAS_ROM)('is about as loud as the other chips after its volume offset', async () => {
    const loudness = async (chip: string, Synth: new () => object, type: string) => {
      const { synth, render } = await start(chip, Synth, type, type === 'MAMERolandGP' ? realRom() : undefined);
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
    const own = await loudness('RolandGP', RolandGPSynth, 'MAMERolandGP');
    console.log(`[level] family ${levels.map((l) => l.toFixed(1)).join(' ')} own ${own.toFixed(1)}`);
    expect(Math.abs(own - levels.reduce((x, v) => x + v, 0) / levels.length)).toBeLessThan(2);
  });

  it('ends its worklet when it is disposed', async () => {
    const { synth, sent } = await start();
    synth.dispose();
    expect(sent.at(-1)).toEqual({ type: 'dispose' });
  });

  it('has the ranges of the C++ source on its panel', () => {
    const source = readFileSync(`${process.cwd()}/wasm/chip-players/mame-wasm/rolandgp/RolandGPSynth.cpp`, 'utf8');
    const table = source.slice(source.indexOf('RANGE[P_COUNT][3]')).split('};')[0];
    const ranges = [...table.matchAll(/\{ (-?[\d.]+)f?, (-?[\d.]+)f?, -?[\d.]+f? \}/g)].map((m) => [Number(m[1]), Number(m[2])]);
    expect(ranges.length).toBe(45);
    expect(PARAMETERS.map((p) => [p.min, p.max])).toEqual(ranges);
  });
});

describe.skipIf(!HAS_ROM)('a preset on the wave ROMs', () => {
  const presets = MAME_CHIP_PRESETS.filter((p) => p.synthType === 'MAMERolandGP');
  it.each(presets.map((p) => [p.name, p] as const))('%s sounds, in tune if it loops, and ends', async (name, preset) => {
    const { synth, render, release, voices } = await start('RolandGP', RolandGPSynth, 'MAMERolandGP', realRom());
    const settings = preset.parameters as Record<string, number>;
    for (const [key, value] of Object.entries(settings)) synth.setParam(key, value);
    synth.setParam('reverbSend', 0);
    synth.setParam('chorusSend', 0);
    const note = settings.rootKey;
    synth.triggerAttack(note, 0, 1);
    const [first] = render(0.6);
    const [late] = render(1);
    const loops = name!.endsWith('loop');
    const off = loops ? centsOff(late, hz(note)) : 0;
    const db = 20 * Math.log10(rms(first)) + (preset.volume ?? 0) + instrumentOffsetDb('MAMERolandGP');
    console.log(`[preset] ${name}: ${off} cents, ${db.toFixed(1)} dB`);
    expect(rms(first)).toBeGreaterThan(0.005);
    expect(Math.abs(off)).toBeLessThanOrEqual(5);
    release();
    render(2);
    expect(voices()).toBe(0);
  });
});

/** What must be on, or in the middle, before a control can be heard. */
const CONTEXT: Record<string, Record<string, number>> = {
  endCoarse: { loopFine: 2350 }, // a loop off the period: the tone of the test ROM goes on in step past the default one
  attackSpeed: { attackSpeed: 64 }, attackCurve: { attackSpeed: 64 },
  decaySpeed: { sustainLevel: 64 }, decayCurve: { sustainLevel: 64 },
  level2Speed: { level2Speed: 64 }, level2Curve: { level2Speed: 64 },
  filterMode: { cutoff: 40, cutoffStart: 40 }, resonance: { cutoff: 40, cutoffStart: 40 },
  cutoffStart: { cutoff: 30 }, cutoffSpeed: { cutoff: 30 }, cutoffCurve: { cutoff: 30 },
  ...Object.fromEntries(['reverbLevel', 'reverbDecay', 'reverbSize', 'reverbDamping', 'reverbInputDamping'].map((k) => [k, { reverbSend: 127, reverbLevel: 127 }])),
  ...Object.fromEntries(['chorusLevel', 'chorusRate', 'chorusDepth', 'chorusDelay', 'chorusFeedback', 'chorusInputDamping'].map((k) => [k, { chorusSend: 127, chorusLevel: 127 }])),
  effectLink: { reverbSend: 127, chorusSend: 127, reverbLevel: 127, chorusLevel: 127 },
};

describe('a control of the Roland GP', () => {
  const play = async (settings: Record<string, number>) => {
    const { synth, render, release } = await start();
    for (const [key, value] of Object.entries(settings)) synth.setParam(key, value);
    synth.triggerAttack(74, 0, 1); // the root key: the loop begins after 0.3 s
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
    const [left, right] = await play({ volumeLeft: 0, reverbSend: 0 });
    expect(rms(left)).toBeLessThan(rms(right) / 100);
    const [l, r] = await play({ volumeRight: 0, reverbSend: 0 });
    expect(rms(r)).toBeLessThan(rms(l) / 100);
  });
});
