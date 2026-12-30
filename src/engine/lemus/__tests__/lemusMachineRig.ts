/** Runs a shipped lemus synth module (SH-101, TB-303) in node, and the checks both share. */
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { expect } from 'vitest';
import { getNormalizedVolume } from '@engine/factories/volumeNormalization';
import { lemusPresetValues, type LemusMachine } from '../lemusMachines';

export const RATE = 48000, BLOCK = 128;
/** Room for the largest memory a machine saves (public/lemus/Lemus.worklet.js) */
const STATE_BYTES = 40960;
const root = resolve(__dirname, '../../../..');
export type Values = Readonly<Record<string, number>>;

interface Module {
  _lemus_create(rate: number, seed: number): number;
  _lemus_set_rom(i: number, p: number, size: number): number;
  _lemus_get_num_params(): number;
  _lemus_param_name(i: number): number;
  _lemus_param_min(i: number): number;
  _lemus_param_max(i: number): number;
  _lemus_param_default(i: number): number;
  _lemus_param_continuous(i: number): number;
  _lemus_set_param(i: number, v: number): void;
  /** Only a machine that takes the tracker's 303 steps has it */
  _lemus_note_step?(note: number, velocity: number, mode: number): void;
  _lemus_note_on(note: number, velocity: number): void;
  _lemus_note_off(note: number): void;
  _lemus_all_notes_off(): void;
  _lemus_bend(semitones: number): void;
  _lemus_transport(bpm: number, playing: number): void;
  _lemus_process(input: number, l: number, r: number, n: number): void;
  _lemus_lamps(): number;
  _lemus_levels(p: number, capacity: number): number;
  _lemus_save_state(p: number, capacity: number): number;
  _lemus_load_state(p: number, size: number): number;
  _malloc(n: number): number;
  _free(p: number): void;
  UTF8ToString(p: number): string;
  HEAPF32: Float32Array;
  HEAPU8: Uint8Array;
}

/** A program of our own for the machine's CPU (lemus-wasm/tools/test-programs.json): it runs the ROM path without the unit's ROM */
export function testProgram(id: 'sh101' | 'tb303' | 'tr909' | 'hr16' | 'ry30' | 'r100', size = 2048, at = 0): Uint8Array {
  const rom = new Uint8Array(size);
  rom.set(Buffer.from((JSON.parse(readFileSync(resolve(root, 'lemus-wasm/tools/test-programs.json'), 'utf8')) as Record<string, string>)[id], 'hex'), at);
  return rom;
}

export const RETRIGGER = 0, SLIDE = 1, HAMMER = 2;

/** `side`: which channel `render` gives, 0 left */
export function lemusRig(machine: LemusMachine, side: 0 | 1 = 0) {
  const name = 'module' in machine && machine.module ? machine.module : machine.id;
  const js = readFileSync(resolve(root, `public/lemus/${name}.js`), 'utf8');
  const wasmBinary = readFileSync(resolve(root, `public/lemus/${name}.wasm`));
  const factory = new Function(`${js}\nreturn createLemus;`)() as (o: object) => Promise<Module>;
  return async (values: Values = {}) => {
    const m = await factory({ wasmBinary });
    expect(m._lemus_create(RATE, 0)).toBe(0);
    const l = m._malloc(BLOCK * 4), r = m._malloc(BLOCK * 4), bytes = m._malloc(STATE_BYTES);
    const set = (v: Values) => Object.entries(v).forEach(([key, x]) => {
      const i = machine.params.findIndex((p) => p.key === key);
      if (i < 0) throw new Error(`no parameter ${key}`);
      m._lemus_set_param(i, x);
    });
    set(values);
    return {
      m, set,
      on: (note: number, mode = RETRIGGER, velocity = 90) => (m._lemus_note_step ? m._lemus_note_step(note, velocity, mode) : m._lemus_note_on(note, velocity)),
      off: (note: number) => m._lemus_note_off(note),
      rom: (data: Uint8Array) => { m.HEAPU8.set(data, bytes); return m._lemus_set_rom(0, bytes, data.length); },
      gate: () => (m._lemus_lamps() & 1) === 1,
      render(seconds: number): Float32Array {
        const out = new Float32Array(Math.ceil((seconds * RATE) / BLOCK) * BLOCK);
        for (let at = 0; at < out.length; at += BLOCK) { m._lemus_process(0, l, r, BLOCK); const from = (side ? r : l) >> 2; out.set(m.HEAPF32.subarray(from, from + BLOCK), at); }
        return out;
      },
      save: () => Array.from(m.HEAPU8.subarray(bytes, bytes + m._lemus_save_state(bytes, STATE_BYTES))),
      load(state: number[]) { m.HEAPU8.set(state, bytes); return m._lemus_load_state(bytes, state.length); },
    };
  };
}
export type Unit = Awaited<ReturnType<ReturnType<typeof lemusRig>>>;

export const peak = (x: Float32Array) => x.reduce((m, v) => Math.max(m, Math.abs(v)), 0);
export const rmsDb = (x: Float32Array) => 10 * Math.log10(x.reduce((s, v) => s + v * v, 0) / x.length);
export const same = (a: Float32Array, b: Float32Array) => a.length === b.length && a.every((v, i) => v === b[i]);
const noteHz = (note: number) => 440 * 2 ** ((note - 69) / 12);

/** Cents from the pitch of `note`, from the autocorrelation over eight periods */
export function cents(x: Float32Array, note: number): number {
  const hz = noteHz(note), periods = 8, middle = (periods * RATE) / hz;
  const at = (lag: number) => { let s = 0; for (let i = 0; i + lag < x.length; i++) s += x[i] * x[i + lag]; return s / (x.length - lag); };
  let best = -Infinity, lagOfBest = 0;
  for (let lag = Math.floor(middle * 0.97); lag <= middle * 1.03; lag++) { const v = at(lag); if (v > best) { best = v; lagOfBest = lag; } }
  const a = at(lagOfBest - 1), c = at(lagOfBest + 1);
  return 1200 * Math.log2((periods * RATE) / (lagOfBest + (a - c) / (2 * (a - 2 * best + c))) / hz);
}

export async function checkTable(machine: LemusMachine): Promise<void> {
  const { m } = await lemusRig(machine)();
  const wasm = Array.from({ length: m._lemus_get_num_params() }, (_, i) =>
    [m.UTF8ToString(m._lemus_param_name(i)), Math.fround(m._lemus_param_min(i)), Math.fround(m._lemus_param_max(i)), Math.fround(m._lemus_param_default(i)), m._lemus_param_continuous(i)]);
  expect(wasm).toEqual(machine.params.map((p) => [p.name, Math.fround(p.min), Math.fround(p.max), Math.fround(p.def), p.continuous ? 1 : 0]));
  for (const p of machine.params) if (p.choices) expect(p.choices.length, p.key).toBe(p.max - p.min + 1);
}

/** What a control changes: every one that needs no ROM is heard, and none that is marked for the ROM does anything without it */
export async function checkEveryControl(machine: LemusMachine, rich: Values, play: (u: Unit) => Float32Array, silent: Record<string, Values> = {}, make: (values: Values) => Promise<Unit> = lemusRig(machine)): Promise<void> {
  const render = async (values: Values) => play(await make(values));
  const plain = await render(rich);
  expect(same(plain, await render(rich)), 'the same patch renders the same').toBe(true);
  const deaf: string[] = [], alive: string[] = [];
  for (const p of machine.params) {
    const base = { ...rich, ...silent[p.key] }, now = base[p.key] ?? p.def;
    const other = p.continuous ? now + (now > (p.min + p.max) / 2 ? -1 : 1) * 0.3 * (p.max - p.min) : now === p.max ? p.min : p.max;
    const changed = !same(silent[p.key] ? await render(base) : plain, await render({ ...base, [p.key]: other }));
    if (p.needsRom && changed) alive.push(p.key);
    if (!p.needsRom && !changed) deaf.push(p.key);
  }
  expect(deaf, 'not heard').toEqual([]);
  expect(alive, 'marked as needing the ROM, but heard without it').toEqual([]);
}

/** 10 to 16 presets, all as loud as Default on one line, each its own sound */
export async function checkPresets(machine: LemusMachine, synthType: string, line: ReadonlyArray<readonly [number, number, number] | null>): Promise<void> {
  const make = lemusRig(machine);
  expect(machine.presets.length).toBeGreaterThanOrEqual(10);
  expect(machine.presets.length).toBeLessThanOrEqual(16);
  expect(new Set(machine.presets.map((p) => p.name)).size).toBe(machine.presets.length);
  const sounds: Array<{ name: string; x: Float32Array }> = [];
  for (const preset of machine.presets) {
    for (const [key, value] of Object.entries(preset.values)) {
      const p = machine.params.find((q) => q.key === key);
      expect(p, `${preset.name} ${key}`).toBeDefined();
      expect(value !== p!.def && value >= p!.min && value <= p!.max && !p!.needsRom, `${preset.name} ${key}`).toBe(true);
    }
    const u = await make(Object.fromEntries(lemusPresetValues(machine, preset).map((v, i) => [machine.params[i].key, v])));
    u.render(0.1);
    const parts: number[] = [];
    line.forEach((step, i) => {
      if (!step) { parts.push(...u.render(0.12)); return; }
      const [note, accent, slide] = step, joins = line[(i + 1) % line.length]?.[2];
      u.on(note, slide ? SLIDE : RETRIGGER, accent ? 127 : 90);
      parts.push(...u.render(joins ? 0.12 : 0.09));
      if (!joins) { u.off(note); parts.push(...u.render(0.03)); }
    });
    sounds.push({ name: preset.name, x: Float32Array.from(parts) });
  }
  const level = rmsDb(sounds[0].x), trim = getNormalizedVolume(synthType, 0);
  for (const { name, x } of sounds) {
    console.log(`[MEASURED] ${machine.id} ${name}: ${(rmsDb(x) + trim).toFixed(1)} dBFS RMS, peak ${(20 * Math.log10(peak(x)) + trim).toFixed(1)} dBFS with the house trim`);
    expect(Math.abs(rmsDb(x) - level), `${name} against Default`).toBeLessThan(1);
  }
  expect(Math.abs(level + trim + 16.5), 'the house level').toBeLessThan(1);
  // What is left when one preset is taken out of another: under -20 dB nobody would tell them apart
  sounds.forEach((a, i) => sounds.slice(i + 1).forEach((b) => {
    expect(rmsDb(a.x.map((v, k) => v - b.x[k])) - rmsDb(a.x), `${a.name} against ${b.name}`).toBeGreaterThan(-20);
  }));
}
