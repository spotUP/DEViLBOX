/**
 * Turns every knob of every page through the real router and looks at the stored instrument: a knob that only calls
 * set() on the live synth is heard and then missing from the saved song. In a file of its own, because some routes
 * finish after an import and would leave a waiting store write for the next test.
 */
import { it, expect, vi } from 'vitest';
import type { InstrumentConfig, SynthType } from '@typedefs/instrument';

const live = new Map<number, Record<string, unknown>>();
vi.mock('@engine/ToneEngine', () => ({
  getToneEngine: () => new Proxy({ instruments: live }, { get: (t, k) => (k in t ? (t as Record<string | symbol, unknown>)[k] : () => undefined) }),
}));

import { useInstrumentStore } from '@/stores';
import { createDefaultInstrument } from '@/stores/instrument/presetOps';
import { applySynthTypeDefaults } from '@/stores/instrument/synthTypeDefaults';
import { SYNTH_LAYOUTS } from '@/constants/synthLayouts';
import { SYNTH_PARAMETER_MAPS } from '../synthParameterMaps';
import { KlysSynth } from '@engine/klystrack/KlysSynth';
import { flushKlysInstrumentEdits } from '@/components/klystrack/klysInstrumentEdit';
import { FurnaceDispatchSynth } from '@engine/furnace-dispatch/FurnaceDispatchSynth';
import { FurnaceDispatchPlatform as P } from '@engine/furnace-dispatch/FurnaceDispatchEngine';
import { knobLaneMoves, knobValue, ownKnobLanes, routeParameterToEngine } from '../parameterRouter';
import { NKSParameterType, type NKSParameter } from '../types';

let frames: FrameRequestCallback[] = [];
vi.stubGlobal('requestAnimationFrame', (f: FrameRequestCallback) => frames.push(f));
// Some routes read their knob table from a wasm; there is no server here, and those knobs are not judged below
vi.stubGlobal('fetch', () => new Promise(() => {}));
const keyOf = (p: NKSParameter) => p.id.slice(p.id.indexOf('.') + 1);

/**
 * Known faults, by the first type that has the page: how many of its knobs only call set() on the live synth, so a turn
 * is not in the saved song (and does nothing where set() lacks the key). Lower a number when knobs get a route in
 * STORED_KNOB_ROUTES; never raise one. WaveSabreSynth: the Falcon has no filter
 * and no pulse width; a Slaughter stores all. SoundMonSynth: the exporter derives adsrControl, and no field holds egControl.
 * The rest have no field in the instrument, by the source of the synth:
 * MetalSynth frequency: the note sets it. DrumMachine accent, ChipSynth pitchBend, StringMachine detune and chorus,
 * GranularSynth drift: no setting of that kind; GranularSynth loop: the voice always loops.
 * Every Furnace page has panning: the mixer channel owns it. FurnaceNES noiseFreq: the note sets it. FurnaceGB sweep time
 * and direction: only steps of the hardware sequence hold them.
 * SidMon1Synth: its two waves are tables of 32 values. DavidWhittakerSynth relative: the replayer has no such value.
 * HivelySynth pan: the channel's. TFMXSynth, UADESynth: the subsong belongs to the loaded song. ChiptuneModule, ZxtuneSynth,
 * AsapSynth, OrganyaSynth: they play a whole song file and have no block in the instrument.
 */
const NOT_STORED: Record<string, number> = {
  MetalSynth: 1, DrumMachine: 1, ChipSynth: 1, StringMachine: 2, GranularSynth: 2,
  Furnace: 1,
  FurnaceNES: 2, FurnaceGB: 3, FurnaceC64: 1, ChiptuneModule: 3,
  WaveSabreSynth: 8, SoundMonSynth: 2, SidMon1Synth: 2, TFMXSynth: 1, DavidWhittakerSynth: 1,
  HivelySynth: 1, UADESynth: 1, ZxtuneSynth: 2,
  AsapSynth: 1, OrganyaSynth: 2,
};
/** Knobs that store more than the panel of the synth can show: the store path and the reach of the knob. */
const PAST_THE_PANEL: string[] = [];
const leaves = (o: unknown, pre = '', out: Record<string, unknown> = {}): Record<string, unknown> => {
  if (o && typeof o === 'object' && !ArrayBuffer.isView(o)) for (const [k, v] of Object.entries(o)) leaves(v, pre ? `${pre}.${k}` : k, out);
  else out[pre] = o;
  return out;
};

const klysSet = (param: string, value: number) =>
  KlysSynth.prototype.set.call({ instrumentId: 1, _disposed: false } as unknown as KlysSynth, param, value);

it('stores each knob of every page, within the range of the panel, except the faults listed above', () => {
  const notStored: Record<string, number> = {};
  const pastThePanel: string[] = [];
  const seen = new Set<unknown>();
  for (const [type, page] of Object.entries(SYNTH_PARAMETER_MAPS) as Array<[SynthType, NKSParameter[]]>) {
    if (!page || seen.has(page)) continue;
    seen.add(page);
    let fresh = createDefaultInstrument(1);
    applySynthTypeDefaults(fresh, type, false);
    if (type === 'KlysSynth') {
      // The first turn stores the whole default instrument: start from one that has it
      useInstrumentStore.setState({ instruments: [structuredClone(fresh)], currentInstrumentId: 1 });
      klysSet('attack', 0.5);
      flushKlysInstrumentEdits();
      fresh = structuredClone(useInstrumentStore.getState().instruments[0]);
    }
    const shown = SYNTH_LAYOUTS[type];
    const panel = new Map([...(shown?.sections ?? []), ...(shown?.tabs ?? []).flatMap((t) => t.sections)].flatMap((s) => s.controls).map((c) => [c.key, c as { min?: number; max?: number }]));
    for (const p of page) {
      const turn = (to: number) => {
        // KlysSynth.set() is what stores the turn
        const set = vi.fn(type === 'KlysSynth' ? klysSet : undefined);
        live.clear();
        live.set((1 << 16) | 0xffff, { set });
        useInstrumentStore.setState({ instruments: [structuredClone(fresh)], currentInstrumentId: 1 });
        const before = leaves(useInstrumentStore.getState().instruments[0]);
        routeParameterToEngine(p.id, to, 1);
        const run = frames; frames = []; run.forEach((f) => f(0));
        flushKlysInstrumentEdits(); // set() runs in that frame and stores in the next one
        const after = leaves(useInstrumentStore.getState().instruments[0]);
        return { after, changed: Object.keys(after).filter((k) => !Object.is(after[k], before[k])), set };
      };
      const [low, high] = [turn(0), turn(1)];
      // A field with the same value at both ends came with the first turn, not from this knob
      const paths = [...new Set([...low.changed, ...high.changed])].filter((k) => !Object.is(low.after[k], high.after[k]));
      if (!paths.length && high.set.mock.calls.length) notStored[type] = (notStored[type] ?? 0) + 1;
      if (type === 'KlysSynth') continue; // stores packed words (two multipliers in one byte); page and panel share KLYS_FIELDS
      for (const path of paths) {
        const [a, b] = [Number(low.after[path]), Number(high.after[path])];
        const control = panel.get(keyOf(p)) ?? panel.get(path.split('.').at(-1)!);
        // A knob that starts at 0 where the panel starts at 1 ms is not a fault
        const slack = ((control?.max ?? 0) - (control?.min ?? 0)) * 0.001;
        if (control?.max !== undefined && (b > control.max + slack || (Number.isInteger(p.min) && p.type === NKSParameterType.INT && a < control.min! - slack))) {
          pastThePanel.push(`${p.id} ${a}..${b}, panel ${control.min}..${control.max}`);
        }
      }
    }
  }
  expect(notStored).toEqual(NOT_STORED);
  expect(pastThePanel.sort()).toEqual(PAST_THE_PANEL);
}, 60000);

/** Turns one knob through the router; what the running synth's set() was given comes back in `set`. */
function turned(type: SynthType, id: string, to: number, change: (i: InstrumentConfig) => void = () => {}) {
  const set = vi.fn();
  const late = frames; frames = []; late.forEach((f) => f(0)); // writes the knobs of an earlier test left waiting
  live.clear();
  live.set((1 << 16) | 0xffff, { set });
  const fresh = createDefaultInstrument(1);
  applySynthTypeDefaults(fresh, type, false);
  change(fresh);
  useInstrumentStore.setState({ instruments: [structuredClone(fresh)], currentInstrumentId: 1 });
  const before = useInstrumentStore.getState().instruments[0];
  routeParameterToEngine(id, to, 1);
  const run = frames; frames = []; run.forEach((f) => f(0));
  return { before, after: useInstrumentStore.getState().instruments[0], set };
}

/** The chip command of the live synth, [operator, value]; null when it sends none. */
function commandOf(platformType: number, param: string, value: number): [number, number] | null {
  const dispatch = vi.fn();
  FurnaceDispatchSynth.prototype.set.call(
    { currentChannel: 0, chipKey: platformType, platformType, engine: { dispatch } } as unknown as FurnaceDispatchSynth, param, value);
  return dispatch.mock.calls.length ? [dispatch.mock.calls[0][2], dispatch.mock.calls[0][3]] : null;
}

/** The stored operator each command operator reaches: `orderedOps` and the FM_* cases in Furnace's engine/platform. */
const DISPLAY_ORDER = [0, 2, 1, 3];
const CHIPS: Array<[SynthType, number, number[]]> = [
  ['Furnace', P.GENESIS, DISPLAY_ORDER], ['FurnaceOPN', P.GENESIS, DISPLAY_ORDER], ['FurnaceOPNA', P.YM2608, DISPLAY_ORDER], ['FurnaceOPNB', P.YM2610, DISPLAY_ORDER],
  ['FurnaceOPM', P.ARCADE, DISPLAY_ORDER], ['FurnaceOPZ', P.OPZ, DISPLAY_ORDER],
  ['FurnaceOPL', P.OPL3, [0, 1]], ['FurnaceOPLL', P.OPLL, [0, 1]], ['FurnaceVRC7', P.VRC7, [0, 1]], ['FurnaceESFM', P.ESFM, [0, 1, 2, 3]],
];

it.each(CHIPS)('%s: an FM operator knob stores the operator and the value the live chip gets, and reads them back', (type, platform, order) => {
  const wrong: string[] = [];
  for (const field of ['TL', 'AR', 'DR', 'SL', 'RR', 'DT', 'MULT']) {
    for (const op of [0, 1, 2, 3]) {
      const id = `furnace.fmOp${op}${field}`;
      for (const to of [0, 0.3, 0.8, 1]) {
        const { before, after } = turned(type, id, to);
        const [was, is] = [leaves(before), leaves(after)];
        const command = commandOf(platform, `fmOp${op}${field}`, to);
        const esfmDetune = type === 'FurnaceESFM' && field === 'DT';
        const path = `furnace.${esfmDetune ? 'esfm.' : ''}operators.${order[op]}.${field.toLowerCase()}`;
        const expected = { ...was };
        const heard = command && op < order.length;
        if (heard) expected[path] = command[1] - (esfmDetune ? 0x80 : 0);
        for (const k of new Set([...Object.keys(is), ...Object.keys(expected)])) {
          if (is[k] !== expected[k]) wrong.push(`${id} ${to}: ${k} is ${String(is[k])}, not ${String(expected[k])}`);
        }
        if (!heard) continue;
        // The way back: the lane value of the stored knob gives the same command again
        const shown = knobValue(id, after);
        if (shown === null || commandOf(platform, `fmOp${op}${field}`, shown)?.[1] !== command[1]) wrong.push(`${id} ${to}: shows ${String(shown)}`);
        const onPage = SYNTH_PARAMETER_MAPS[type]!.some((p) => p.id === id);
        const moves = is[path] === was[path] || !onPage ? [] : [{ param: id, value: shown }];
        if (JSON.stringify(knobLaneMoves(before, after)) !== JSON.stringify(moves)) wrong.push(`${id} ${to}: records ${JSON.stringify(knobLaneMoves(before, after))}`);
      }
    }
  }
  expect(wrong).toEqual([]);
});

it('no other instrument field is written with an ESFM detune, and a fixed operator keeps its frequency', () => {
  expect(Object.keys(turned('FurnaceESFM', 'furnace.fmOp2DT', 1).after.furnace!.esfm!)).toEqual(['noise', 'operators']);
  const fixed = turned('FurnaceESFM', 'furnace.fmOp2DT', 1, (i) => { i.furnace!.esfm!.operators[2].fixed = true; });
  expect(fixed.after).toEqual(fixed.before);
});

it('an instrument still held as the bytes of a .fur file also gets the turn on the running synth', () => {
  expect(turned('FurnaceOPN', 'furnace.fmOp1TL', 0.5).set).not.toHaveBeenCalled();
  const { set, after } = turned('FurnaceOPN', 'furnace.fmOp1TL', 0.5, (i) => { i.furnace!.rawBinaryData = new Uint8Array([0x49, 0x4e, 0x53, 0x32, 0]); });
  expect(set).toHaveBeenCalledWith('fmOp1TL', 0.5);
  expect(after.furnace!.operators[2].tl).toBe(64);
});

it('an edit of a stored knob with another range records the 0-1 lane value, not the clipped setting', () => {
  const { before, after } = turned('DX7', 'dx7.op1Level', 0.5);
  expect(knobLaneMoves(before, after)).toEqual([{ param: 'dx7.op1Level', value: expect.closeTo(0.5, 1) }]);
  expect(ownKnobLanes(after).map((l) => l.path.join('.'))).not.toContain('dx7.vced.121');
});

it('starts the FM detune knobs at no detune, which is stored as 3', () => {
  for (const id of ['furnace.fmOp0DT', 'furnace.fmOp1DT']) {
    const knob = SYNTH_PARAMETER_MAPS.Furnace!.find((p) => p.id === id)!;
    const fresh = createDefaultInstrument(1);
    applySynthTypeDefaults(fresh, 'Furnace', false);
    useInstrumentStore.setState({ instruments: [fresh], currentInstrumentId: 1 });
    routeParameterToEngine(id, knob.defaultValue, 1);
    const run = frames; frames = []; run.forEach((f) => f(0));
    expect(useInstrumentStore.getState().instruments[0].furnace!.operators[DISPLAY_ORDER[Number(id.at(-3))]].dt).toBe(3);
  }
});

it('a Slaughter stores every knob of the WaveSabre page, a Falcon the ones it has', () => {
  const moved = (id: string, change: (i: InstrumentConfig) => void) => {
    const { before, after } = turned('WaveSabreSynth', id, 0.37, change);
    const was = leaves(before);
    return Object.entries(leaves(after)).filter(([k, v]) => v !== was[k]).map(([k]) => k);
  };
  const slaughter = (i: InstrumentConfig) => { i.wavesabre = { type: 'slaughter', slaughter: {} } as unknown as InstrumentConfig['wavesabre']; };
  for (const { id } of SYNTH_PARAMETER_MAPS.WaveSabreSynth!) expect(moved(id, slaughter), id).toHaveLength(1);
  expect(moved('waveSabre.ampAttack', () => {})).toEqual(['wavesabre.falcon.attack1']);
});

it('a TR-909 knob for several drums keeps the rest of the kit', () => {
  const { after } = turned('TR909', 'tr909.tom.tune', 0.25, (i) => { i.tr909 = { tomLow: { decay: 30 }, kick: { level: 60 } } as InstrumentConfig['tr909']; });
  expect(after.tr909).toEqual({ kick: { level: 60 }, tomLow: { decay: 30, tune: 25 }, tomMid: { tune: 25 }, tomHigh: { tune: 25 } });
});

it('SoundMon knobs still reach the running synth with the same 0-1 value', () => {
  expect(turned('SoundMonSynth', 'soundmon.lfoSpeed', 0.4).set).toHaveBeenCalledWith('lfoSpeed', 0.4);
});
