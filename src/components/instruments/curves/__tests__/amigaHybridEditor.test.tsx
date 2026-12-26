/**
 * The Amiga Hybrid patch editor: the parameter table agrees with the player's limits, every parameter has a control and a
 * MIDI route, and every plot moves with its knobs.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { fireEvent, render } from '@testing-library/react';
import {
  HYBRID_FREEZE_PARAMS, HYBRID_PARAMS, HYBRID_PATCH, hybridFreezeMemory, hybridFreezeParam, hybridFreezeStart, hybridValue, hybridValueText, withHybridFreezeValue, withHybridValue, type AmigaHybridConfig, type HybridKind,
} from '@/engine/amigahybrid/amigaHybridParams';
import { getEditorMode } from '@components/instruments/editors/UnifiedInstrumentEditor';
import { useInstrumentStore } from '@/stores/useInstrumentStore';
import { routeParameterToEngine } from '@/midi/performance/parameterRouter';
import type { InstrumentConfig } from '@/types/instrument';
import { AmigaHybridControls } from '../../controls/AmigaHybridControls';
import { hybridFilterCoefficients, hybridGrit, hybridLadder, hybridPlots, hybridVowelGain } from '../amigaHybridCurves';
import { zMagnitudeDb } from '../wasmSubtractiveModels';

vi.mock('@components/controls/Knob', () => ({
  Knob: (p: { paramKey?: string; max: number; label?: string; onChange: (v: number) => void }) =>
    <button data-knob={p.paramKey} onClick={() => p.onChange(p.max)}>{p.label}</button>,
}));

const KINDS: HybridKind[] = [0, 1, 2, 3];
/** Everything switched on and in the middle, so that each knob has something to change. */
const patch = (kind: HybridKind, value = 100): AmigaHybridConfig => {
  let params = new Array<number>(HYBRID_PATCH).fill(0);
  for (const def of HYBRID_PARAMS[kind]) params = withHybridValue(params, def, def.bit !== undefined ? 1 : def.options ? ((kind === 1 || kind === 3) && def.offset === 13 ? 1 : 0) : Math.min(value, def.max));
  return { kind, params, patch: 64, period: 124 };
};

let strokes: string[] = [];
let path: number[] = [];
const ctx = (record: boolean) => new Proxy({} as Record<string, unknown>, {
  get: (_t, prop: string) => {
    if (prop === 'beginPath') return () => { path = []; };
    if (prop === 'moveTo' || prop === 'lineTo') return (x: number, y: number) => { path.push(Math.round(x * 100), Math.round(y * 100)); };
    if (prop === 'stroke') return () => { if (record && path.length > 4) strokes.push(path.join()); };
    return () => {};
  },
  set: () => true,
});

beforeEach(() => {
  strokes = [];
  vi.stubGlobal('ResizeObserver', class {
    cb: (e: Array<{ contentRect: { width: number } }>) => void;
    constructor(cb: (e: Array<{ contentRect: { width: number } }>) => void) { this.cb = cb; }
    observe() { this.cb([{ contentRect: { width: 300 } }]); }
    disconnect() {}
  });
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(function (this: HTMLCanvasElement) {
    return ctx(this.style.width === '100%') as never;
  });
});
afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks(); });

describe('the parameter table', () => {
  it('has every byte the player reads, with the limits of the player', () => {
    const text = readFileSync(resolve(__dirname, '../../../../../amiga-hybrid/core/hy_limits.h'), 'utf8');
    const limits = text.slice(text.indexOf('= {')).match(/\d+/g)!.map(Number);
    for (const kind of [0, 1, 2] as const) { // a frozen instrument is a subtractive one
      const ours = new Array<number>(HYBRID_PATCH).fill(0);
      for (const def of HYBRID_PARAMS[kind]) ours[def.offset] = def.bit !== undefined ? ours[def.offset] | (1 << def.bit) : def.min < 0 ? 255 : def.max;
      if (kind === 2) { ours[20] = 255; ours[21] |= 2; } // two settings of older files; the player ignores them and they have no control
      expect(ours, `kind ${kind}`).toEqual(limits.slice(kind * HYBRID_PATCH, (kind + 1) * HYBRID_PATCH));
      expect(new Set(HYBRID_PARAMS[kind].map((d) => d.key)).size).toBe(HYBRID_PARAMS[kind].length);
    }
  });

  it('sets one parameter and leaves the other bits', () => {
    for (const kind of KINDS) for (const def of HYBRID_PARAMS[kind]) for (const v of [def.min, def.max]) {
      const before = patch(kind).params, after = withHybridValue(before, def, v);
      expect(hybridValue(after, def), def.key).toBe(v);
      for (const other of HYBRID_PARAMS[kind]) if (other !== def) expect(hybridValue(after, other)).toBe(hybridValue(before, other));
    }
  });
});

describe('the plots', () => {
  it('move with every parameter that shapes the sound', () => {
    // Levels, sends and the sample's own settings have no plot; key follow is zero at C-4, the note the plots show.
    const without = new Set(['voice', 'sends', 'sample']);
    for (const kind of KINDS) for (const def of HYBRID_PARAMS[kind]) {
      if (without.has(def.group) || def.key === 'keyFollow') continue;
      const config = patch(kind);
      const next = { ...config, params: withHybridValue(config.params, def, def.bit !== undefined ? 0 : def.options ? 2 % def.options.length || 1 : hybridValue(config.params, def) === def.max ? def.min : def.max) };
      const points = (c: AmigaHybridConfig): string => JSON.stringify(hybridPlots(c, ['a', 'b'])[def.group]?.map((p) => [p.curve.xDomain, p.series]));
      expect(points(next), `${kind} ${def.key}`).not.toBe(points(config));
    }
  });

  it('the acid voice names its own cutoff and decay', () => {
    const def = (key: string) => HYBRID_PARAMS[2].find((d) => d.key === key)!;
    expect([hybridValueText(def('cutoff'), 0, 124), hybridValueText(def('cutoff'), 255, 124)]).toEqual(['314 Hz', '2.4 kHz']);
    expect([hybridValueText(def('filterDecay'), 0, 124), hybridValueText(def('filterDecay'), 255, 124)]).toEqual(['30 ms', '3.0 s']);
    expect(hybridValueText(def('glide'), 255, 124)).toBe(hybridValueText(def('glide'), 255, 124));
    // The ladder rings above its cutoff knob's floor and falls beyond it, at both rates of the filter.
    for (const twice of [false, true]) {
      const [low, ring, high] = hybridLadder(2, 255, 124, [100, 786, 6000], twice).map(([, db]) => db);
      expect(ring).toBeGreaterThan(low + 6);
      expect(high).toBeLessThan(ring - 24);
    }
  });

  it('are finite at both ends of every range', () => {
    for (const kind of KINDS) for (const value of [-128, 0, 127, 255]) {
      const all = Object.values(hybridPlots(patch(kind, value), ['a', 'b'])).flat().flatMap((p) => [...p.curve.xDomain, ...p.series.flatMap((s) => s.points.flat())]);
      expect(all.every(Number.isFinite), `${kind} at ${value}`).toBe(true);
    }
  });

  it('the filter formula is the loop of the player', () => {
    // [position, its frequency]: 160 by the two-integrator law, 298 the top
    for (const [position, cutoffHz] of [[160, (28604 / Math.PI) * Math.asin(2 ** (-95 / 32) / 2)], [298, (28604 / 6) * 2 ** (43 / 32)]]) for (const type of [0, 1, 2]) {
      const resonance = 200, fs = 28604, g = Math.tan((Math.PI * cutoffHz) / fs);
      const [from, to] = [[256, 92], [256, 104], [240, 160]][type];
      const k = (from + ((to - from) * resonance) / 255 + Math.max(0, position - 255) / 2) / 256;
      let s1 = 0, s2 = 0;
      const response = Array.from({ length: 4096 }, (_, n) => {
        const x = n ? 0 : 1, band = (s1 + g * (x - s2)) / (1 + g * (g + k)), low = s2 + g * band;
        s1 = 2 * band - s1;
        s2 = low + g * band;
        return [low, band, x - low - k * band][type];
      });
      const { b, a } = hybridFilterCoefficients(type, position, resonance);
      for (const hz of [100, 600, 3000, 9000]) {
        const w = (2 * Math.PI * hz) / fs;
        const re = response.reduce((s, v, n) => s + v * Math.cos(w * n), 0), im = response.reduce((s, v, n) => s - v * Math.sin(w * n), 0);
        expect(zMagnitudeDb(b, a, hz, fs), `type ${type}, position ${position} at ${hz}`).toBeCloseTo(Math.max(-60, 20 * Math.log10(Math.hypot(re, im))), 2); // -60: floor of the plot
      }
    }
  });

  it('the vowel filter is loudest at the first or second formant of its vowel, at both mix rates, and dry at 0', () => {
    const formants = [[700, 1100], [550, 1800], [300, 2300], [450, 800], [350, 900]];
    for (const period of [124, 161]) {
      formants.forEach((near, i) => {
        const vowel = (i * 255) / 4, all = Array.from({ length: 780 }, (_, n) => 100 + n * 10);
        const top = all.reduce((best, hz) => (hybridVowelGain(vowel, 1, hz, period) > hybridVowelGain(vowel, 1, best, period) ? hz : best));
        expect(Math.min(...near.map((f) => Math.abs(top / f - 1))), `${period} ${i}: ${top} Hz`).toBeLessThan(0.08);
      });
      expect(hybridVowelGain(90, 0, 1000, period)).toBeCloseTo(1, 9);
    }
  });

  it('the grit formula is the tables of the player, and 0 is off', () => {
    const tables = readFileSync(resolve(__dirname, '../../../../../amiga-hybrid/core/hy_tables.i'), 'utf8');
    /** The whole block of a table: the label of tab_shape stands at its middle. */
    const words = (name: string): number[] => tables.split('\n\n').find((block) => block.includes(`\n${name}:\n`))!.match(/\$[0-9a-f]+/g)!.map((w) => parseInt(w.slice(1), 16));
    const [grit, shape] = [words('tab_grit'), words('tab_shape').map((w) => (w << 16) >> 16)];
    expect([grit.length, shape.length]).toEqual([512, 4096]);
    for (const byte of [1, 64, 128, 255]) for (const x of [-0.9, -0.2, 0.05, 0.3, 1]) {
      // .acidgrit and .postDrive of hy_core.s: a quarter of the level * gain / 256, held in the table, then / 16 is the entry; the gains after it are x 4 / 65536.
      const at = Math.min(32767, Math.max(-32768, (Math.round((x * 32767) / 4) * grit[2 * byte]) >> 8)) >> 4;
      expect(Math.abs(hybridGrit(byte, x) - (shape[at + 2048] / 32768) * (grit[2 * byte + 1] / 16384)), `${byte} at ${x}`).toBeLessThan(0.01);
    }
    expect([-1, 0.2, 1].map((x) => hybridGrit(0, x))).toEqual([-1, 0.2, 1]);
  });

  it('the ladder formula is the loop of the player', () => {
    // The row of the player's table for 3 octaves above 200 Hz: four steps x 32768, the feedback x 48.
    const words = readFileSync(resolve(__dirname, '../../../../../amiga-hybrid/core/hy_tables.i'), 'utf8').split('\ntab_acid:\n')[1].match(/\$[0-9a-f]+/g)!;
    const [ring, ...g] = [4, 0, 1, 2, 3].map((i) => parseInt(words[3 * 16 * 5 + i].slice(1), 16) / (i === 4 ? 48 : 32768));
    const resonance = 128, fs = 3546895 / 124, skew = (1 - Math.exp((-3 * resonance) / 255)) / (1 - Math.exp(-3));
    const loudness = 1 + (skew * (465 + (226 * 3) / 8)) / 256;
    const s = [0, 0, 0, 0];
    let slow = 0;
    const response = Array.from({ length: 8192 }, (_, n) => {
      const input = (n ? 0 : 1) - slow;
      slow += input / 64;
      let x = input - ring * skew * s[3];
      for (let i = 0; i < 4; i++) { s[i] += g[i] * (x - s[i]); x = s[i]; }
      return x;
    });
    for (const hz of [100, 900, 4000]) {
      const w = (2 * Math.PI * hz) / fs;
      const re = response.reduce((t, v, n) => t + v * Math.cos(w * n), 0), im = response.reduce((t, v, n) => t - v * Math.sin(w * n), 0);
      expect(hybridLadder(3, resonance, 124, [hz])[0][1], `${hz} Hz`).toBeCloseTo(20 * Math.log10(loudness * Math.hypot(re, im)), 1);
    }
  });
});

describe('the panel', () => {
  it.each(KINDS)('kind %i: every parameter has a control', (kind) => {
    const { container, getAllByText } = render(<AmigaHybridControls config={patch(kind)} onChange={() => {}} />);
    const knobs = [...container.querySelectorAll('[data-knob]')].map((k) => k.getAttribute('data-knob'));
    const defs = [...HYBRID_PARAMS[kind], ...(kind === 1 || kind === 3 ? HYBRID_FREEZE_PARAMS.map((d) => ({ ...d, bit: d.field ? undefined : 0, options: undefined })) : [])];
    expect(knobs.sort()).toEqual(defs.filter((d) => d.bit === undefined && !d.options).map((d) => `amigaHybrid.${d.key}`).sort());
    expect(container.textContent).not.toMatch(/no sound|Rendered voice/);
    for (const def of defs) expect(getAllByText(def.label).length, def.key).toBeGreaterThan(0);
  });

  it('a knob changes its byte, a second one keeps the first, and the drawn plot moves', () => {
    const config = patch(2);
    const seen: number[][] = [];
    const onChange = (u: Partial<AmigaHybridConfig>): void => { seen.push(u.params!); };
    const { container, rerender } = render(<AmigaHybridControls config={config} onChange={onChange} />);
    const before = new Set(strokes);
    expect(before.size).toBeGreaterThan(4);
    fireEvent.click(container.querySelector('[data-knob="amigaHybrid.cutoff"]')!);
    fireEvent.click(container.querySelector('[data-knob="amigaHybrid.resonance"]')!);
    expect(seen[1].flatMap((b, i) => (b === config.params[i] ? [] : [[i, b]]))).toEqual([[13, 255], [14, 255]]);
    strokes = [];
    rerender(<AmigaHybridControls config={{ ...config, params: seen[1] }} onChange={onChange} />);
    expect(strokes.some((s) => !before.has(s))).toBe(true);
  });

  it('says when unison plays one voice, and keeps its knobs', () => {
    const shown = (bytes: Record<number, number>): string => {
      const config = patch(1);
      config.params[13] = 0;
      config.params[40] = 0;
      for (const [at, v] of Object.entries(bytes)) config.params[Number(at)] = v;
      const { container, unmount } = render(<AmigaHybridControls config={config} onChange={() => {}} />);
      expect(container.querySelectorAll('[data-knob^="amigaHybrid.unison"]').length).toBe(3);
      const text = container.textContent ?? '';
      unmount();
      return /Unison plays one voice with ([a-z ]+)\./.exec(text)?.[1] ?? '';
    };
    expect(shown({})).toBe('');
    expect(shown({ 13: 5 })).toBe('a wavetable');
    expect(shown({ 13: 4 })).toBe('noise');
    expect(shown({ 40: 1, 12: 1 })).toBe('phase modulation');
    expect(shown({ 40: 200, 12: 0 })).toBe(''); // oscillator 2 off: no phase modulation
  });

  it('names a wavetable the song does not have', () => {
    const config = patch(1);
    const { container, rerender } = render(<AmigaHybridControls config={config} onChange={() => {}} />);
    expect(container.textContent).not.toContain('is not in this song');
    config.params[13] = 7;
    rerender(<AmigaHybridControls config={{ ...config }} onChange={() => {}} />);
    expect(container.textContent).toContain('Wavetable 3 is not in this song');
  });

  it('opens for an instrument with a patch', () => {
    expect(getEditorMode({ synthType: 'AmigaHybridSynth', amigaHybrid: patch(0) })).toBe('amigahybrid');
    expect(getEditorMode({ synthType: 'AmigaHybridSynth' })).toBe('wasm-info');
  });
});

describe('freeze', () => {
  const live = patch(1);
  const set = (config: AmigaHybridConfig, key: string, v: number): AmigaHybridConfig => withHybridFreezeValue(config, hybridFreezeParam(key)!, v, { length: 30, lowest: 40, highest: 60 });

  it('keeps every setting inside its range, the highest note never below the lowest', () => {
    expect(set(live, 'freeze', 1)).toMatchObject({ kind: 3, frozen: { length: 30, lowest: 40, highest: 60 } });
    expect(set(live, 'freezeLength', 0)).toMatchObject({ kind: 1, frozen: { length: 1 } });
    expect(set(live, 'freezeLength', 999).frozen!.length).toBe(100);
    expect(set(live, 'freezeLowest', 0).frozen!.lowest).toBe(1);
    expect(set(live, 'freezeLowest', 200).frozen).toMatchObject({ lowest: 96, highest: 96 });
    expect(set(live, 'freezeHighest', 5).frozen).toMatchObject({ lowest: 40, highest: 40 });
    expect(set(set(live, 'freeze', 1), 'freeze', 0)).toMatchObject({ kind: 1, frozen: { lowest: 40 } });
  });

  it('starts with the notes the instrument plays, also those without an instrument number', () => {
    const row = (note: number, instrument: number) => ({ note, instrument });
    const patterns = [
      { channels: [{ rows: [row(50, 2), row(44, 0), row(97, 0)] }, { rows: [row(20, 1), row(90, 0)] }] },
      { channels: [{ rows: [row(61, 0)] }, { rows: [] }] },
      { channels: [{ rows: [row(5, 2)] }] }, // not in the order
    ];
    expect(hybridFreezeStart(patterns, [0, 1], 2)).toEqual({ length: 30, lowest: 44, highest: 61 });
    expect(hybridFreezeStart(patterns, [0, 1], 3)).toEqual({ length: 30, lowest: 37, highest: 72 });
    expect(hybridFreezeStart([], [], 1)).toEqual({ length: 30, lowest: 37, highest: 72 });
  });

  it('counts the memory as the player does', () => {
    const params = new Array<number>(HYBRID_PATCH).fill(0);
    const second = { length: 10, lowest: 48, highest: 48 };
    expect(hybridFreezeMemory(params, second, 572, false)).toEqual({ renderings: 1, bytes: 57208 });
    params[37] = 7; params[39] = 100;
    expect(hybridFreezeMemory(params, second, 572, false).bytes).toBe(114408);
    expect(hybridFreezeMemory(params, second, 440, true).bytes).toBe(44008); // four channels: one side
    expect(hybridFreezeMemory(params, { length: 40, lowest: 36, highest: 60 }, 572, false)).toEqual({ renderings: 6, bytes: 2745648 });
    params[13] = 5; // unison plays one voice with a wavetable
    expect(hybridFreezeMemory(params, second, 572, false).bytes).toBe(57208);
  });

  it('switch and knobs report both settings, a second knob keeps the first', () => {
    const seen: Array<Partial<AmigaHybridConfig>> = [];
    const { container } = render(<AmigaHybridControls config={live} onChange={(u) => seen.push(u)} />);
    expect(container.textContent).toMatch(/Would take [\d.]+ (mega|kilo)bytes of memory/);
    fireEvent.click(container.querySelector('[data-knob="amigaHybrid.freezeLength"]')!);
    fireEvent.click(container.querySelector('[aria-label="Freeze"][aria-pressed]')!);
    expect(seen).toEqual([{ kind: 1, frozen: { length: 100, lowest: 37, highest: 72 } }, { kind: 3, frozen: { length: 100, lowest: 37, highest: 72 } }]);
  });

  it('every control has a MIDI route', async () => {
    const own = { id: 1, name: '', type: 'synth', synthType: 'AmigaHybridSynth', effects: [], volume: 0, pan: 0, amigaHybrid: live } as unknown as InstrumentConfig;
    useInstrumentStore.setState({ instruments: [own], currentInstrumentId: 1 });
    for (const def of HYBRID_FREEZE_PARAMS) routeParameterToEngine(`amigaHybrid.${def.key}`, 1, 1);
    routeParameterToEngine('amigaHybrid.volume', 0, 1);
    await vi.waitFor(() => expect(useInstrumentStore.getState().instruments[0].amigaHybrid).toMatchObject({ kind: 3, frozen: { length: 100, lowest: 96, highest: 96 } }));
    expect(useInstrumentStore.getState().instruments[0].amigaHybrid!.params[0]).toBe(0);
  });
});

describe('MIDI', () => {
  it.each(KINDS)('kind %i: every parameter has a route, and an instrument on the same patch follows', async (kind) => {
    const instrument = (id: number): InstrumentConfig =>
      ({ id, name: '', type: 'synth', synthType: 'AmigaHybridSynth', effects: [], volume: 0, pan: 0, amigaHybrid: patch(kind) }) as InstrumentConfig;
    useInstrumentStore.setState({ instruments: [instrument(1), instrument(2)], currentInstrumentId: 1 });
    for (const def of HYBRID_PARAMS[kind]) routeParameterToEngine(`amigaHybrid.${def.key}`, 1, 1);
    const values = (id: number): number[] => {
      const { params } = useInstrumentStore.getState().instruments.find((i) => i.id === id)!.amigaHybrid!;
      return HYBRID_PARAMS[kind].map((def) => hybridValue(params, def));
    };
    await vi.waitFor(() => expect(values(1)).toEqual(HYBRID_PARAMS[kind].map((d) => d.max)));
    expect(values(2)).toEqual(values(1));
  });
});
