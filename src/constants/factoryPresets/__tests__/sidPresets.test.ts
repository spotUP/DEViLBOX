// @vitest-environment node
/**
 * The SID preset banks, taken from FACTORY_PRESETS the way the preset dropdown takes them, encoded by the product
 * instrument encoder and rendered offline by the shipped Furnace dispatch WASM (no mocks, no speakers): every preset
 * sounds, does not clip, and the Bass, Lead and Pad presets play the key that is pressed.
 * Set SID_BANK_REPORT=<file> to write the measured table.
 */
import { describe, it, expect, beforeAll } from 'vitest';
import { readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { createRequire } from 'node:module';
import { FACTORY_PRESETS, getFactoryPresetGroupKey } from '../index';
import { SID_PRESET_BANKS, SID_BANK_PRESETS, sidSynthPresets, type SidBankSynthType } from '../sidPresets';
import { getPresetsForSynthType } from '../../synthPresets/allPresets';
import { updateFurnaceInstrument } from '@lib/export/FurnaceInstrumentEncoder';
import { DivCmd, dispatchNoteOfMidi } from '@/engine/furnace-dispatch/FurnaceDispatchEngine';
import { FurnaceDispatchPlatform as P } from '@/engine/furnace-dispatch/platforms';
import { SYNTH_TO_DISPATCH } from '@/engine/furnace-dispatch/synthPlatforms';
import { maxVolumeOfChannel } from '@/engine/furnace-dispatch/channelVolume';
import type { FurnaceConfig, InstrumentPreset } from '@typedefs/instrument';

type Preset = InstrumentPreset['config'];
const TYPES = Object.keys(SID_PRESET_BANKS) as SidBankSynthType[];
const GROUPS = ['Bass', 'Lead', 'Pad', 'Arpeggio', 'Drums', 'Effects'];

/** The presets of a synth type as PresetDropdown lists them. */
const menuPresets = (synthType: string): Preset[] => FACTORY_PRESETS.filter((p) => p.synthType === synthType);
/** What PresetDropdown.applyPreset hands to the instrument: the preset without type and synthType, spread on top. */
function applied(preset: Preset): { furnace?: FurnaceConfig } {
  const { type: _type, synthType: _synthType, ...config } = preset;
  void _type; void _synthType;
  return { ...{ id: 1, name: 'New', volume: -12, pan: 0, effects: [] }, ...config } as { furnace?: FurnaceConfig };
}
/** The chip a synth type plays on. A C64SID voice with a Furnace config plays on the 6581 (InstrumentFactory). */
const platformOf = (synthType: string): number => (synthType === 'C64SID' ? P.C64_6581 : SYNTH_TO_DISPATCH[synthType]);

// c64 fields FurnaceInstrumentEncoder writes into the instrument
const C64_APPLIED = new Set(['triOn', 'sawOn', 'pulseOn', 'noiseOn', 'a', 'd', 's', 'r', 'duty', 'ringMod', 'oscSync', 'toFilter',
  'initFilter', 'dutyIsAbs', 'filterIsAbs', 'noTest', 'resetDuty', 'filterResonance', 'filterCutoff', 'filterLP', 'filterBP',
  'filterHP', 'filterCh3Off']);
// macro slots the platform reads each tick (c64.cpp: vol arp duty wave pitch ex1-ex8 alg; sid3.cpp adds pan)
const C64_MACROS = new Set([0, 1, 2, 3, 4, 5, 6, 7, 8, 15, 16, 17, 18, 19]);
const SID3_MACROS = new Set([0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19]);

describe('SID preset banks in the preset menu', () => {
  it.each(TYPES)('%s lists at least 30 presets, the old ones kept', (synthType) => {
    const listed = menuPresets(synthType);
    expect(listed.length).toBeGreaterThanOrEqual(30);
    for (const p of SID_PRESET_BANKS[synthType]) expect(listed).toContain(p);
    const names = listed.map((p) => p.name);
    expect(new Set(names).size).toBe(names.length);
  });

  it('keeps the presets that were there before', () => {
    expect(menuPresets('FurnaceC64').length - SID_PRESET_BANKS.FurnaceC64.length).toBe(6);
    expect(menuPresets('FurnaceSID6581').length - SID_PRESET_BANKS.FurnaceSID6581.length).toBe(14);
    expect(menuPresets('FurnaceSID8580').length - SID_PRESET_BANKS.FurnaceSID8580.length).toBe(12);
  });

  it('every new preset has a group, and every group is filled in every bank', () => {
    for (const synthType of TYPES) {
      const groups = SID_PRESET_BANKS[synthType].map((p) => getFactoryPresetGroupKey(p)?.category);
      for (const g of groups) expect(GROUPS).toContain(g);
      for (const g of GROUPS) expect(groups.filter((x) => x === g).length).toBeGreaterThanOrEqual(5);
    }
  });

  it('a picked preset carries only fields the engine applies', () => {
    for (const preset of SID_BANK_PRESETS) {
      const furnace = applied(preset).furnace!;
      expect(furnace, preset.name).toBeDefined();
      const sid3 = preset.synthType === 'FurnaceSID3';
      const allowedBlocks = sid3 ? ['chipType', 'divInsType', 'sid3', 'macros'] : ['chipType', 'c64', 'macros'];
      for (const key of Object.keys(furnace)) expect(allowedBlocks, `${preset.synthType} ${preset.name}: ${key}`).toContain(key);
      for (const key of Object.keys(furnace.c64 ?? {})) expect(C64_APPLIED.has(key), `${preset.name}: c64.${key}`).toBe(true);
      for (const m of furnace.macros ?? []) {
        expect((sid3 ? SID3_MACROS : C64_MACROS).has(m.code!), `${preset.name}: macro ${m.code}`).toBe(true);
        expect(m.data.length).toBeGreaterThan(0);
        expect(m.data.length).toBeLessThanOrEqual(255);
      }
    }
  });

  it('a SID3 preset keeps its voice in the record the panel edits, with no macro that holds a panel value', () => {
    const panelMacros = new Set([2, 3, 6, 7, 8, 15, 16, 17, 19]); // width, wave, attack, decay, special wave, sustain, rate, release, mix
    for (const preset of SID_PRESET_BANKS.FurnaceSID3) {
      const { sid3, macros } = preset.furnace!;
      expect(sid3, preset.name).toBeDefined();
      expect((macros ?? []).filter((m) => panelMacros.has(m.code!) && m.data?.length === 1), preset.name).toEqual([]);
    }
  });

  it('no two presets of a bank have the same settings', () => {
    for (const synthType of TYPES) {
      const prints = SID_PRESET_BANKS[synthType].map((p) => JSON.stringify(p.furnace));
      expect(new Set(prints).size).toBe(prints.length);
    }
  });

  it('the by-synth-type list is the same bank, not a copy', () => {
    for (const synthType of TYPES) {
      const list = getPresetsForSynthType(synthType);
      expect(list.map((p) => p.name)).toEqual(SID_PRESET_BANKS[synthType].map((p) => p.name));
      list.forEach((p, i) => expect(p.config.furnace).toBe(SID_PRESET_BANKS[synthType][i].furnace));
      expect(sidSynthPresets(synthType)?.length).toBe(list.length);
    }
  });
});

// ── Render ───────────────────────────────────────────────────────────────────

const DIR = resolve(__dirname, '../../../../public/furnace-dispatch');
const RATE = 44100;
const BLOCK = 735; // one 60 Hz tick
/** The worklet's POST_AMP for these chips. */
const postAmp = (platform: number): number => (platform === P.C64_6581 || platform === P.C64_8580 ? 3 : 1);

/* eslint-disable @typescript-eslint/no-explicit-any */
let m: any;
let heap: () => ArrayBuffer;

async function loadWasm(): Promise<void> {
  const jsCode = readFileSync(resolve(DIR, 'FurnaceDispatch.js'), 'utf8');
  const wasmBinary = readFileSync(resolve(DIR, 'FurnaceDispatch.wasm'));
  const factory = new Function('require', '__dirname', '__filename', `${jsCode}; return createFurnaceDispatch;`)(
    createRequire(import.meta.url), DIR, resolve(DIR, 'FurnaceDispatch.js'));
  let mem: WebAssembly.Memory | null = null;
  const orig = WebAssembly.instantiate;
  (WebAssembly as any).instantiate = async (...a: any[]) => {
    const r = await (orig as any)(...a);
    mem = (r.instance ?? r).exports.memory;
    return r;
  };
  try { m = await factory({ wasmBinary, print: () => {}, printErr: () => {} }); } finally { (WebAssembly as any).instantiate = orig; }
  heap = () => mem!.buffer;
  m._furnace_init(RATE);
}

const HOLD = 1.0, TOTAL = 1.5;

/** Left output of the preset on a fresh chip: key down at 0, up after HOLD seconds. */
function render(preset: Preset, midi: number): Float32Array {
  const platform = platformOf(preset.synthType!);
  const h = m._furnace_dispatch_create(platform, RATE);
  expect(h).toBeGreaterThan(0);
  const quiet = console.log, quietWarn = console.warn;
  console.log = () => {}; console.warn = () => {};
  let data: Uint8Array;
  try { data = updateFurnaceInstrument(applied(preset).furnace!, preset.name ?? '', 0); } finally { console.log = quiet; console.warn = quietWarn; }
  const p = m._malloc(data.length);
  new Uint8Array(heap()).set(data, p);
  m._furnace_dispatch_set_instrument_full(h, 0, p, data.length);
  m._free(p);
  const outL = m._malloc(BLOCK * 4), outR = m._malloc(BLOCK * 4);
  const ticks = Math.ceil(TOTAL * 60);
  const out = new Float32Array(ticks * BLOCK);
  // The same three commands FurnaceDispatchSynth.triggerAttack sends
  m._furnace_dispatch_cmd(h, DivCmd.INSTRUMENT, 0, 0, 1);
  m._furnace_dispatch_cmd(h, DivCmd.VOLUME, 0, maxVolumeOfChannel(platform, 0), 0);
  m._furnace_dispatch_cmd(h, DivCmd.NOTE_ON, 0, dispatchNoteOfMidi(midi), 0);
  for (let t = 0; t < ticks; t++) {
    if (t === HOLD * 60) m._furnace_dispatch_cmd(h, DivCmd.NOTE_OFF, 0, 0, 0);
    m._furnace_dispatch_tick(h);
    m._furnace_dispatch_render(h, outL, outR, BLOCK);
    out.set(new Float32Array(heap(), outL, BLOCK), t * BLOCK);
  }
  m._free(outL); m._free(outR);
  m._furnace_dispatch_destroy?.(h);
  const amp = postAmp(platform);
  return out.map((x) => x * amp);
}

/** Loudest swing around the mean of each tick: a chip's resting DC level is not sound. */
function swing(audio: Float32Array, from: number, to: number): number {
  let peak = 0;
  for (let b = Math.floor(from * 60); b < Math.floor(to * 60); b++) {
    const s = audio.subarray(b * BLOCK, (b + 1) * BLOCK);
    const mean = s.reduce((a, x) => a + x, 0) / s.length;
    for (const x of s) peak = Math.max(peak, Math.abs(x - mean));
  }
  return peak;
}

/**
 * Pitch from the median time between crossings of the middle level, with hysteresis. A pulse-width sweep moves one edge
 * of the wave and leaves the other on the oscillator's own cycle, so the edge with the steadier spacing is measured.
 * The median, not a count: a width step that meets the oscillator adds one short blip (measured on the SID3: every
 * falling edge 674 samples apart, 65.4 Hz, and one gap split into 209 + 465), which a count read as 67.4 Hz.
 */
function frequency(audio: Float32Array): number {
  let lo = Infinity, hi = -Infinity;
  for (const x of audio) { lo = Math.min(lo, x); hi = Math.max(hi, x); }
  // The middle of the range, not the mean: the mean of a narrow pulse lies at its resting level.
  const middle = (lo + hi) / 2;
  const gate = (hi - lo) * 0.15;
  const median = (v: number[]): number => [...v].sort((a, b) => a - b)[Math.floor(v.length / 2)];
  const edges = [1, -1].map((sign) => {
    const at: number[] = [];
    let armed = false;
    audio.forEach((x, i) => {
      const y = (x - middle) * sign;
      if (y < -gate) armed = true;
      else if (armed && y > gate) { armed = false; at.push(i); }
    });
    const gaps = at.slice(1).map((x, i) => x - at[i]);
    if (!gaps.length) return { period: 0, spread: Infinity };
    const period = median(gaps);
    return { period, spread: median(gaps.map((g) => Math.abs(g - period))) };
  });
  const { period } = edges[0].spread <= edges[1].spread ? edges[0] : edges[1];
  return period > 0 ? RATE / period : 0;
}

interface Row { synth: string; group: string; name: string; midi: number; early: number; held: number; tail: number; peak: number; hz: number; earlyHz: number; cents: number | null }

describe('SID preset banks rendered by the Furnace dispatch WASM', () => {
  const rows: Row[] = [];
  beforeAll(async () => {
    await loadWasm();
    for (const preset of SID_BANK_PRESETS) {
      const group = getFactoryPresetGroupKey(preset)!.category!;
      const midi = group === 'Bass' ? 36 : 60;
      const audio = render(preset, midi);
      const hz = frequency(audio.subarray(RATE * 0.45, RATE * 0.95));
      const want = 440 * 2 ** ((midi - 69) / 12);
      rows.push({
        synth: preset.synthType!, group, name: preset.name!, midi,
        early: swing(audio, 0, 0.3), held: swing(audio, 0.5, 0.95), tail: swing(audio, 1.4, 1.5),
        earlyHz: frequency(audio.subarray(RATE * 0.05, RATE * 0.15)),
        peak: audio.reduce((a, x) => Math.max(a, Math.abs(x)), 0), hz,
        cents: hz > 0 ? Math.round(1200 * Math.log2(hz / want)) : null,
      });
    }
    if (process.env.SID_BANK_REPORT) writeFileSync(process.env.SID_BANK_REPORT, JSON.stringify(rows, null, 1));
  }, 600_000);

  it('rendered every preset', () => {
    expect(rows.length).toBe(SID_BANK_PRESETS.length);
  });

  it('no preset is silent', () => {
    expect(rows.filter((r) => Math.max(r.early, r.held) < 0.02).map((r) => `${r.synth} ${r.name} ${r.early.toFixed(4)}`)).toEqual([]);
  });

  it('no preset clips', () => {
    expect(rows.filter((r) => r.peak >= 1).map((r) => `${r.synth} ${r.name} ${r.peak.toFixed(3)}`)).toEqual([]);
  });

  it('a held Bass, Lead or Pad preset keeps sounding and plays the pressed key', () => {
    const pitched = rows.filter((r) => ['Bass', 'Lead', 'Pad'].includes(r.group));
    expect(pitched.filter((r) => r.held < 0.02).map((r) => `${r.synth} ${r.name} held ${r.held.toFixed(4)}`)).toEqual([]);
    expect(pitched.filter((r) => r.cents === null || Math.abs(r.cents) > 35).map((r) => `${r.synth} ${r.name} ${r.hz.toFixed(1)} Hz ${r.cents} cents`)).toEqual([]);
  });

  it('a tom plays its own pitch, not the pressed key', () => {
    // Low Tom falls from E3 to G#2 (165 to 104 Hz); the pressed key is C4 (262 Hz)
    const toms = rows.filter((r) => r.name === 'Low Tom');
    expect(toms.length).toBe(5);
    expect(toms.filter((r) => r.earlyHz < 95 || r.earlyHz > 170).map((r) => `${r.synth} ${r.earlyHz.toFixed(1)} Hz`)).toEqual([]);
  });

  it('a drum has died away before the key is released', () => {
    expect(rows.filter((r) => r.group === 'Drums' && r.held > r.early * 0.25).map((r) => `${r.synth} ${r.name} ${r.early.toFixed(3)} -> ${r.held.toFixed(3)}`)).toEqual([]);
  });
});
