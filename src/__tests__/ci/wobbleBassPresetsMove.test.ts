/**
 * Owner 2026-12-21 about the Wobble Bass presets: "some of them dont work i think the psy presets sounds flat".
 * Every preset goes through the store path of the preset menu, one after another, and is then rendered through real
 * Tone: a held note and a 16th line at 140 BPM.
 *
 * WOBBLE_TABLE=<file> writes the measured table (see thoughts/shared/research/wobble-bass-presets-2026-12-21.md).
 */
import { appendFileSync } from 'node:fs';
import { describe, it, expect, beforeAll, vi } from 'vitest';
import { installRealWebAudio } from '@/test/audio/realWebAudio';
import { fft } from '@/components/instruments/curves/spectrumMath';
import type { InstrumentConfig, WobbleBassConfig } from '@/types/instrument';

const heard = vi.hoisted(() => ({ config: null as unknown, volume: null as number | null }));
vi.mock('@engine/ToneEngine', () => ({
  getToneEngine: () => ({
    updateComplexSynthParameters: (_id: number, config: unknown) => { heard.config = structuredClone(config); },
    setInstrumentVolume: (_id: number, _type: string, volume: number) => { heard.volume = volume; },
    invalidateInstrument: () => {},
    ensureInstrumentReady: () => {},
  }),
}));

interface Wobble {
  connect: (d: unknown) => void;
  triggerAttack: (n: string, t: number, v: number) => void;
  triggerAttackRelease: (n: string, d: number, t: number, v: number) => void;
  applyConfig: (c: WobbleBassConfig) => void;
}
interface Preset { name: string; genre: string; updates: Partial<InstrumentConfig> & { wobbleBass: WobbleBassConfig } }

let Tone: typeof import('tone');
let factory: typeof import('@/engine/factories/CommunitySynthFactory');
let store: typeof import('@/stores/useInstrumentStore').useInstrumentStore;
let DEFAULTS: WobbleBassConfig;
let presets: Preset[];

beforeAll(async () => {
  installRealWebAudio();
  Tone = await import('tone');
  factory = await import('@/engine/factories/CommunitySynthFactory');
  store = (await import('@/stores/useInstrumentStore')).useInstrumentStore;
  DEFAULTS = (await import('@/types/instrument/defaults')).DEFAULT_WOBBLE_BASS;
  const { FACTORY_PRESETS, getFactoryPresetGroupKey } = await import('@/constants/factoryPresets');
  presets = FACTORY_PRESETS.filter((p) => p.synthType === 'WobbleBass').map((p) => {
    // What PresetDropdown.applyPreset sends.
    const { type: _type, synthType: _synthType, ...updates } = p;
    void _type; void _synthType;
    return { name: p.name ?? '', genre: JSON.stringify(getFactoryPresetGroupKey(p)), updates: updates as Preset['updates'] };
  });
  expect(presets.length).toBeGreaterThanOrEqual(51);
}, 300000);

const RATE_STEP = 60 / 140 / 4;
const START = 0.1;
const NOTES = 12;

async function render(config: WobbleBassConfig, play: 'held' | 'sixteenths', from: WobbleBassConfig = config, heldSeconds = 1.75): Promise<Float32Array> {
  const buf = await Tone.Offline(({ transport }) => {
    transport.bpm.value = 140;
    const wb = factory.createWobbleBass({ id: 1, synthType: 'WobbleBass', wobbleBass: from } as never) as unknown as Wobble;
    wb.connect(Tone.getDestination());
    if (from !== config) wb.applyConfig(config);
    if (play === 'held') wb.triggerAttack('A2', START, 1);
    else for (let i = 0; i < NOTES; i++) wb.triggerAttackRelease('A2', RATE_STEP * 0.6, START + i * RATE_STEP, 1);
  }, play === 'held' ? START + heldSeconds : START + NOTES * RATE_STEP, 1, 44100);
  return buf.getChannelData(0);
}

const db = (power: number) => 10 * Math.log10(power + 1e-12);
const rms = (x: Float32Array, at: number, size: number) => {
  let sum = 0;
  const first = Math.max(0, Math.floor(at * 44100));
  for (let i = first; i < first + size; i++) sum += (x[i] ?? 0) ** 2;
  return db(sum / size);
};

/** Brightness in octaves: the amplitude weighted mean of log2(Hz) from 40 Hz up. */
function brightness(x: Float32Array, at: number, size = 2048): number {
  const re = new Float64Array(size), im = new Float64Array(size);
  const first = Math.floor(at * 44100);
  for (let i = 0; i < size; i++) re[i] = (x[first + i] ?? 0) * (0.5 - 0.5 * Math.cos((2 * Math.PI * i) / size));
  fft(re, im);
  let sum = 0, total = 0;
  for (let k = 1; k < size / 2; k++) {
    const hz = (k * 44100) / size;
    if (hz < 40) continue;
    const a = Math.hypot(re[k], im[k]);
    sum += a * Math.log2(hz); total += a;
  }
  return total > 1e-6 ? sum / total : 0;
}

/** Level from 400 Hz to 4 kHz in 23 ms: the part of a psytrance bass that has to snap shut. */
function mids(x: Float32Array, at: number, size = 1024): number {
  const re = new Float64Array(size), im = new Float64Array(size);
  const first = Math.floor(at * 44100);
  for (let i = 0; i < size; i++) re[i] = (x[first + i] ?? 0) * (0.5 - 0.5 * Math.cos((2 * Math.PI * i) / size));
  fft(re, im);
  let sum = 0;
  for (let k = Math.ceil((400 * size) / 44100); k < (4000 * size) / 44100; k++) sum += re[k] ** 2 + im[k] ** 2;
  return db((2 * sum) / (size * size * 0.375));
}

const spread = (values: number[]) => {
  const s = [...values].sort((a, b) => a - b);
  return s[Math.floor(s.length * 0.9)] - s[Math.floor(s.length * 0.1)];
};

/** Level above 150 Hz, which is all that a laptop speaker plays, over the first second of the note. */
function smallSpeaker(x: Float32Array): number {
  const size = 32768;
  const re = new Float64Array(size), im = new Float64Array(size);
  for (let i = 0; i < size; i++) re[i] = x[Math.floor(START * 44100) + i] * (0.5 - 0.5 * Math.cos((2 * Math.PI * i) / size));
  fft(re, im);
  let sum = 0;
  for (let k = Math.ceil((150 * size) / 44100); k < size / 2; k++) sum += re[k] ** 2 + im[k] ** 2;
  return db((2 * sum) / (size * size * 0.375));
}

/**
 * Register of a held A2 (Tone 110 Hz) over the first second: the lowest partial within 30 dB of the strongest
 * (the fundamental the ear takes), and the power below 150 Hz, 150-600 Hz and above 600 Hz.
 */
function register(x: Float32Array) {
  const size = 32768;
  const re = new Float64Array(size), im = new Float64Array(size);
  for (let i = 0; i < size; i++) re[i] = x[Math.floor(START * 44100) + i] * (0.5 - 0.5 * Math.cos((2 * Math.PI * i) / size));
  fft(re, im);
  const power = Array.from({ length: size / 2 }, (_, k) => re[k] ** 2 + im[k] ** 2);
  const hz = (k: number) => (k * 44100) / size;
  const band = (lo: number, hi: number) => db(power.reduce((sum, p, k) => (hz(k) >= lo && hz(k) < hi ? sum + p : sum), 0) * 2 / (size * size * 0.375));
  const strongest = Math.max(...power.slice(Math.ceil((20 * size) / 44100)));
  let k = Math.ceil((20 * size) / 44100);
  while (k < size / 2 - 1 && !(power[k] > strongest / 1000 && power[k] >= power[k - 1] && power[k] >= power[k + 1])) k++;
  const low = band(20, 150), mid = band(150, 600), high = band(600, 22050);
  // What a small speaker hears (150-1200 Hz): the A1 series (odd multiples of 55 Hz) against the A2 series (multiples
  // of 110 Hz). Without the A1 series the ear puts the note an octave up: the beep the owner heard.
  const series = (from: number, step: number) => {
    let sum = 0;
    for (let f = from; f < 1200; f += step) {
      if (f < 150) continue;
      for (let b = Math.floor(((f - 3) * size) / 44100); b <= ((f + 3) * size) / 44100; b++) sum += power[b];
    }
    return sum;
  };
  const octaveUp = db(series(110, 110)) - db(series(55, 110));
  return { fundamental: hz(k), low, mid, high, top: high - low, octaveUp };
}

/**
 * Bass register of a held A2: the fundamental at or below A1 (55 Hz, osc1 at octave -1), the band above 600 Hz at most
 * 25 dB over the band below 150 Hz (the band pass screech presets reach 22 dB), and the A2 series at most 20 dB over
 * the A1 series (old Jungle Sub Roll 35 dB; Glass Movement's ratio 7 bell 15 dB; Synthwave Octaves 7 dB).
 */
const REGISTER = { fundamentalHz: 60, topDb: 25, octaveUpDb: 20 };
const outOfRegister = (r: ReturnType<typeof register>) =>
  r.fundamental > REGISTER.fundamentalHz || r.top > REGISTER.topDb || r.octaveUp > REGISTER.octaveUpDb;

function measure(held: Float32Array, line: Float32Array) {
  const times = Array.from({ length: 60 }, (_, i) => START + 0.15 + i * 0.026);
  const last = START + (NOTES - 3) * RATE_STEP; // a settled 16th
  const env = Array.from({ length: 21 }, (_, i) => rms(line, last + i * 0.005, 441));
  const top = Math.max(...env);
  const peakAt = env.indexOf(top);
  const fall = env.findIndex((v, i) => i > peakAt && v < top - 10);
  return {
    held: rms(held, START + 0.2, 60000),
    line: rms(line, last - RATE_STEP, Math.floor(RATE_STEP * 3 * 44100)),
    move: spread(times.map((t) => brightness(held, t))),
    pump: spread(times.map((t) => rms(held, t, 2205))),
    attack: env.findIndex((v) => v > top - 3) * 5,
    decay10: fall < 0 ? 999 : (fall - peakAt) * 5,
    gap: rms(line, last + RATE_STEP - 0.009, 330) - top,
    onset: brightness(held, START + 0.002) - brightness(held, START + 0.45),
    small: smallSpeaker(held),
    vary: spread(Array.from({ length: 8 }, (_, i) => brightness(line, START + (i + 2) * RATE_STEP + 0.01))),
    mids: mids(line, last + 0.002),
    shut: mids(line, last + 0.002) - mids(line, last + 0.038), // the gate is open for 64 ms
    snap: brightness(line, last + 0.002, 1024) - brightness(line, last + 0.045, 1024),
  };
}

/** Presets the owner passed by ear on 2026-12-21 although their filter moves less than MIN_DEPTH of Classic Wobble. */
const PASSED_BY_EAR = new Set(['Jungle Sub Roll', '2-Step Organ Bass', 'Electro Zap', 'Techno Rumble', 'Glass Movement']);
const MIN_DEPTH = 0.6;
/** A preset without LFO is a pluck: its brightness must fall this many octaves in the first 0.4 s. */
const MIN_NOTE_SWEEP = 1.2;

/** Octaves of brightness movement: inside one LFO cycle (median of the cycles), or over the note when the LFO is off. */
async function depth(config: WobbleBassConfig): Promise<number> {
  if (!config.wobbleLFO.enabled) {
    const x = await render(config, 'held');
    const note = Array.from({ length: 40 }, (_, i) => brightness(x, START + 0.003 + i * 0.01, 1024));
    return Math.max(...note.slice(0, 20)) - Math.min(...note);
  }
  const { lfoRate } = factory.wobbleFilterModulation(config, 140);
  // Sample and hold takes one random step per cycle: four steps are one movement.
  const cycle = (config.wobbleLFO.shape === 'sample_hold' ? 4 : 1) / lfoRate;
  const seconds = Math.min(14, Math.max(1.75, 0.35 + 2 * cycle));
  const x = await render(config, 'held', config, seconds);
  const cycles: number[] = [];
  for (let t = START + 0.3; t + cycle + 0.024 <= START + seconds; t += cycle) {
    cycles.push(spread(Array.from({ length: 40 }, (_, i) => brightness(x, t + (i * cycle) / 40, 1024))));
  }
  return cycles.sort((a, b) => a - b)[cycles.length >> 1];
}

const report = (line: string) => { if (process.env.WOBBLE_TABLE) appendFileSync(process.env.WOBBLE_TABLE, line + '\n'); };

describe('Wobble Bass presets', () => {
  it('one preset after another through the store leaves nothing of the one before', () => {
    store.getState().createInstrument({ synthType: 'WobbleBass', name: 'Wobble' } as Partial<InstrumentConfig>);
    const id = store.getState().instruments.at(-1)!.id;
    const wrong: string[] = [];
    for (const { name, updates } of [...presets, ...[...presets].reverse()]) {
      heard.config = heard.volume = null;
      store.getState().updateInstrument(id, updates);
      const reached = heard.config as WobbleBassConfig | null;
      if (JSON.stringify(reached) !== JSON.stringify({ ...reached, ...updates.wobbleBass })) wrong.push(`${name}: not applied`);
      if (heard.volume !== updates.volume) wrong.push(`${name}: volume`);
      for (const [section, value] of Object.entries(DEFAULTS)) {
        const own = (updates.wobbleBass as unknown as Record<string, unknown>)[section];
        if (own === undefined) wrong.push(`${name}: inherits ${section}`);
        else if (typeof value === 'object') {
          for (const key of Object.keys(value)) if (!(key in (own as object))) wrong.push(`${name}: inherits ${section}.${key}`);
        }
      }
    }
    report(`inherit: ${[...new Set(wrong)].join('; ') || 'none'}`);
    expect([...new Set(wrong)]).toEqual([]);
  });

  it('every preset sits in the bass register', async () => {
    // Jungle Sub Roll before 6a50b14e91, which the owner heard as beepy: osc2 an octave above osc1, FM ratio 2.
    const jungle = presets.find((p) => p.name === 'Jungle Sub Roll')!.updates.wobbleBass;
    const oldJungle: WobbleBassConfig = {
      ...jungle,
      osc2: { ...jungle.osc2, octave: 0, level: 80 },
      sub: { ...jungle.sub, octave: -1, level: 40 },
      fm: { ...jungle.fm, amount: 30, ratio: 2 },
    };
    const old = register(await render(oldJungle, 'held'));
    report(`register old Jungle Sub Roll | ${Object.values(old).map((v) => v.toFixed(1)).join(' | ')}`);
    const wrong: string[] = [];
    report('register: name | fundamental Hz | <150 Hz dB | 150-600 Hz dB | >600 Hz dB | >600 minus <150 dB | A2 series over A1 series 150-1200 Hz dB');
    for (const { name, updates } of presets) {
      const r = register(await render(updates.wobbleBass, 'held'));
      report(`register ${name} | ${Object.values(r).map((v) => v.toFixed(1)).join(' | ')}`);
      if (outOfRegister(r)) wrong.push(`${name}: fundamental ${r.fundamental.toFixed(0)} Hz, >600 Hz ${r.top.toFixed(1)} dB over <150 Hz, A2 series ${r.octaveUp.toFixed(1)} dB over A1`);
    }
    expect(outOfRegister(old)).toBe(true);
    expect(wrong).toEqual([]);
  }, 600000);

  it('every preset sounds, and moves in a held note or snaps in a 16th line', async () => {
    const wrong: string[] = [];
    report('name | genre | held dB | line dB | move oct | pump dB | attack ms | decay10 ms | gap dB | onset oct | >150 Hz dB | note-to-note oct | mids dB | mids fall in 36 ms dB | snap oct | after-previous dB');
    let previous = presets.at(-1)!.updates.wobbleBass;
    for (const { name, genre, updates } of presets) {
      const config = updates.wobbleBass;
      const line = await render(config, 'sixteenths');
      const m = measure(await render(config, 'held'), line);
      const after = await render(config, 'sixteenths', previous);
      const lateDb = measure(after, after).line - m.line;
      previous = config;
      report([name, genre, ...Object.values(m).map((v) => v.toFixed(1)), lateDb.toFixed(1)].join(' | '));
      if (m.held < -30 || m.line < -30) wrong.push(`${name}: silent`);
      if (m.small < -26) wrong.push(`${name}: only sub, ${m.small.toFixed(1)} dB above 150 Hz`);
      if (Math.max(m.move, m.onset, m.snap) < 0.5) wrong.push(`${name}: static`);
      if (config.wobbleLFO.enabled && config.wobbleLFO.shape === 'sample_hold' && m.vary < 0.1) wrong.push(`${name}: every 16th is the same random step`);
      if (genre.includes('Psy') && (m.shut < 10 || m.gap > -20)) {
        wrong.push(`${name}: no psy snap (mids fall ${m.shut.toFixed(1)} dB in 36 ms, ${m.gap.toFixed(0)} dB between 16ths)`);
      }
    }
    expect(wrong).toEqual([]);
  }, 900000);

  // Owner 2026-12-21: "some move but its definitely far from wobble and some still sound pretty flat".
  it('every preset wobbles at least 60 % as deep per LFO cycle as Classic Wobble', async () => {
    const classic = await depth(presets.find((p) => p.name === 'Classic Wobble')!.updates.wobbleBass);
    report(`depth Classic Wobble | ${classic.toFixed(2)}`);
    const wrong: string[] = [];
    for (const { name, updates } of presets) {
      const { wobbleLFO } = updates.wobbleBass;
      const d = await depth(updates.wobbleBass);
      report(`depth ${name} | ${d.toFixed(2)}`);
      if (PASSED_BY_EAR.has(name)) continue;
      // Psy Twister's 16ths change step by step while the filter snaps shut inside each note: its 16ths must differ.
      if (name === 'Psy Twister') {
        const line = await render(updates.wobbleBass, 'sixteenths');
        const { vary } = measure(line, line);
        report(`vary ${name} | ${vary.toFixed(2)}`);
        if (vary < 0.5) wrong.push(`${name}: 16ths differ by only ${vary.toFixed(2)} octaves`);
        continue;
      }
      const min = wobbleLFO.enabled ? classic * MIN_DEPTH : MIN_NOTE_SWEEP;
      if (d < min) wrong.push(`${name}: moves ${d.toFixed(2)} octaves, needs ${min.toFixed(2)}`);
    }
    expect(classic).toBeGreaterThan(2);
    expect(wrong).toEqual([]);
  }, 900000);
});
