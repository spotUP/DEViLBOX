/**
 * Every synth type has a knob page of its own, and every entry of the pages in standalonePages.ts names a parameter
 * the synth really has, with the synth's own range and default.
 */
import { readFileSync } from 'node:fs';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import type { InstrumentConfig, SynthType } from '@typedefs/instrument';

const live = new Map<number, Record<string, unknown>>();
const applied: unknown[] = [];
vi.mock('@engine/ToneEngine', () => ({
  getToneEngine: () => new Proxy({ instruments: live, updateComplexSynthParameters: (_id: number, c: unknown) => { applied.push(c); }, updateMAMEChipParam: (_id: number, key: string, value: number) => { applied.push({ [key]: value }); }, updateUpRoughSoftsynthParameters: (_id: number, c: unknown) => { applied.push(c); } }, {
    get: (t, k) => (k in t ? (t as Record<string | symbol, unknown>)[k] : () => undefined),
  }),
}));

import { useInstrumentStore } from '@/stores';
import { WHOLE_SONG_SYNTH_TYPES } from '@/engine/wholeSongSynths';
import { SYNTH_TYPE_TO_NKS } from '../nksTaxonomy';
import { GENERIC_NKS_PARAMETERS, SYNTH_PARAMETER_MAPS } from '../synthParameterMaps';
import { NO_KNOB_PAGE, STANDALONE_PAGES, STANDALONE_ROUTES, VOLUME_ONLY_TYPES } from '../standalonePages';
import { hasRoute, routeParameterToEngine } from '../parameterRouter';
import type { NKSParameter } from '../types';
import { MINITONE303_PARAMS } from '@/engine/minitone303/miniTone303Params';
import { ATEK303_PARAMS } from '@/engine/atek303/atek303Params';
import { DFD_ACID_LIVE_PARAMS } from '@/engine/dfd-acid/dfdAcidParams';
import { readFm1DubWasmData } from '@/engine/fm1dub/fm1dubWasm';
import { readFm1AmbWasmData } from '@/engine/fm1amb/fm1ambWasm';
import { readKWasubWasmData } from '@/engine/kwasub/kwasubWasm';
import { readDubplateWasmData } from '@/engine/dubplate/dubplateWasm';
import { readLoafBreakerWasmData } from '@/engine/loafbreaker/loafbreakerWasm';
import { REBIRTH_808_LAYOUT, REBIRTH_909_LAYOUT, drumKitDefaults } from '@/engine/rebirthdrums/rebirthDrumLayout';
import { DEFAULT_REBIRTH303_VALUES } from '@/engine/rerebirth303/ReBirth303Synth';
import { INSERT_PARAMS } from '@/engine/uprough/effects/insertEffects';
import { VFX_PARAM_DEFAULTS } from '@/engine/vfx/VFXSynth';
import { HELM_PARAMETER_ORDER } from '@/lib/helmPresetLoader';
import { OBXF_PARAMETER_ORDER } from '@/engine/vstbridge/obxfParams';
import { SYNTH_REGISTRY } from '@/engine/vstbridge/synth-registry';
import { CHIP_SYNTH_DEFS } from '@/constants/chipParameters';
import { VL1_LAYOUT } from '@/constants/synthLayouts/vl1';
import { FLUIDSYNTH_LAYOUT } from '@/constants/synthLayouts/fluidsynth';
import { DEFAULT_NARRATOR, DEFAULT_OSC_BASS, DEFAULT_CRUSH_BASS, DEFAULT_SONAR_PING, DEFAULT_RADIO_RISER, DEFAULT_SUB_SWELL } from '@typedefs/instrument';

interface Known { min?: number; max?: number; def?: number }
const wasm = async (read: (js: string, bin: Buffer) => Promise<{ params: Array<{ min: number; max: number; def: number }> }>, file: string) =>
  Object.fromEntries((await read(readFileSync(`public/${file}.js`, 'utf8'), readFileSync(`public/${file}.wasm`))).params.map((p, i) => [String(i), p]));
const table = (rows: ReadonlyArray<{ id: string; lo: number; hi: number; def: number }>) => Object.fromEntries(rows.map((p) => [p.id, { min: p.lo, max: p.hi, def: p.def }]));
const defaults = (values: object) => Object.fromEntries(Object.entries(values).map(([k, def]) => [k, { def: Number(def) }]));
const layout = (l: { sections?: Array<{ controls: Array<{ key: string }> }>; tabs?: Array<{ sections: Array<{ controls: Array<{ key: string }> }> }> }) =>
  Object.fromEntries([...(l.sections ?? []), ...(l.tabs ?? []).flatMap((t) => t.sections)].flatMap((s) => s.controls).map((c) => [c.key, {}]));

/** The parameters each synth has, read from the synth's own side. */
const OWN: Partial<Record<SynthType, () => Record<string, Known> | Promise<Record<string, Known>>>> = {
  MiniTone303: () => table(MINITONE303_PARAMS),
  Atek303: () => table(ATEK303_PARAMS),
  DfdAcid: () => table(DFD_ACID_LIVE_PARAMS),
  Fm1Dub: () => wasm(readFm1DubWasmData as never, 'fm1dub/Fm1Dub'),
  Fm1Amb: () => wasm(readFm1AmbWasmData as never, 'fm1amb/Fm1Amb'),
  KWasub: () => wasm(readKWasubWasmData as never, 'kwasub/KWasub'),
  Dubplate: () => wasm(readDubplateWasmData as never, 'dubplate/Dubplate'),
  LoafBreaker: () => wasm(readLoafBreakerWasmData as never, 'loafbreaker/LoafBreaker'),
  VibeHost: () => Object.fromEntries((JSON.parse(readFileSync('public/vibe/fw/obervave/params.json', 'utf8')) as Array<Known & { index: number }>).map((p) => [`p${p.index}`, p])),
  ReRebirth303: () => defaults(DEFAULT_REBIRTH303_VALUES),
  ReRebirth808: () => defaults(drumKitDefaults(REBIRTH_808_LAYOUT)),
  ReRebirth909: () => defaults(drumKitDefaults(REBIRTH_909_LAYOUT)),
  Narrator: () => defaults(DEFAULT_NARRATOR),
  VL1: () => layout(VL1_LAYOUT as never),
  FluidSynth: () => layout(FLUIDSYNTH_LAYOUT as never),
  UpRoughSoftsynth: () => Object.fromEntries(INSERT_PARAMS.map((p) => [p.key, { min: p.min ?? 0, max: p.max ?? p.options!.length - 1, def: p.default }])),
  VFX: () => defaults(VFX_PARAM_DEFAULTS),
  MAMEVFX: () => defaults(VFX_PARAM_DEFAULTS),
  OscBass: () => defaults(DEFAULT_OSC_BASS),
  CrushBass: () => defaults(DEFAULT_CRUSH_BASS),
  SonarPing: () => defaults(DEFAULT_SONAR_PING),
  RadioRiser: () => defaults(DEFAULT_RADIO_RISER),
  SubSwell: () => defaults(DEFAULT_SUB_SWELL),
  Helm: () => Object.fromEntries(HELM_PARAMETER_ORDER.map((n) => [n, {}])),
  Sorcer: () => Object.fromEntries([...readFileSync('juce-wasm/sorcer/SorcerWASM.cpp', 'utf8')
    .matchAll(/\{\s*"[^"]+",\s*([-\d.]+)f?,\s*([-\d.]+)f?,\s*([-\d.]+)f?\s*\}/g)].map((m, i) => [String(i), { def: Number(m[1]), min: Number(m[2]), max: Number(m[3]) }])),
  OBXf: () => {
    const defs = [...readFileSync('juce-wasm/obxf/OBXfWASM.cpp', 'utf8').split('PARAM_DEFAULTS[] = {')[1].split('};')[0].matchAll(/([\d.]+)f\b/g)].map((m) => Number(m[1]));
    expect(defs).toHaveLength(OBXF_PARAMETER_ORDER.length);
    return Object.fromEntries(OBXF_PARAMETER_ORDER.map((n, i) => [n, { min: 0, max: 1, def: defs[i] }]));
  },
  // Only the keys the synth keeps; it ignores the rest of its panel
  CZ101: () => {
    const received = readFileSync('src/engine/cz101/CZ101Synth.ts', 'utf8').split('KNOB_KEYS: ReadonlySet<string> = new Set([')[1].split(']')[0];
    return Object.fromEntries(Object.entries(chip('CZ101')).filter(([k]) => k === 'volume' || received.includes(`'${k}'`)));
  },
  MAMEDOC: () => ({ ...chip('MAMEES5503'), volume: { min: 0, max: 1, def: 1 } }),
};
/** A chip's own list; chipKnobsReachEngine.test.ts proves that each entry reaches its synth. */
const chip = (type: string): Record<string, Known> => Object.fromEntries((CHIP_SYNTH_DEFS[type]?.parameters ?? [])
  .filter((p) => p.type !== 'text' && p.type !== 'vowelEditor').map((p) => [p.key, { min: p.min, max: p.max, def: p.default }]));
/** Ids the router handles by prefix, before its table. */
const PREFIX_ROUTED = /^(miniTone303|atek303|dfdAcid|fm1dub|fm1amb|kwasub|dubplate|loafbreaker)\.\w+$|^vibeHost\.p\d+$/;

const keyOf = (p: NKSParameter) => p.id.slice(p.id.indexOf('.') + 1);
const volumeOnly = new Set<string>(VOLUME_ONLY_TYPES);
const ownPages = Object.entries(STANDALONE_PAGES).filter(([t]) => !volumeOnly.has(t)) as Array<[SynthType, NKSParameter[]]>;

let frames: FrameRequestCallback[] = [];
beforeEach(() => { frames = []; vi.stubGlobal('requestAnimationFrame', (f: FrameRequestCallback) => frames.push(f)); });

describe('knob pages', () => {
  it('gives every synth type a page of its own or a written reason', () => {
    const missing = (Object.keys(SYNTH_TYPE_TO_NKS) as SynthType[]).filter((t) => {
      const map = SYNTH_PARAMETER_MAPS[t];
      return NO_KNOB_PAGE[t] ? !!map : !map?.length || map === GENERIC_NKS_PARAMETERS;
    });
    expect(missing).toEqual([]);
  });

  it.each(ownPages)('%s names only parameters the synth has, with its range and default', async (type, page) => {
    const own = await (OWN[type] ?? (CHIP_SYNTH_DEFS[type] && (() => chip(type))))?.();
    expect(own, `${type} has no parameter source in this test`).toBeDefined();
    for (const p of page) {
      const known = own![keyOf(p)];
      expect(known, `${type} has no parameter ${p.id}`).toBeDefined();
      for (const [field, mine] of [['min', p.min], ['max', p.max], ['def', p.defaultValue]] as const) {
        if (known[field] !== undefined) expect(mine, `${p.id} ${field}`).toBeCloseTo(known[field]!, 5);
      }
    }
  });

  it.each([...Object.keys(CHIP_SYNTH_DEFS).filter((t) => t in SYNTH_TYPE_TO_NKS && !NO_KNOB_PAGE[t as SynthType]), 'MAMEDOC'] as SynthType[])('%s offers its whole own parameter list and no other synth\'s', async (type) => {
    const own = await (OWN[type]?.() ?? chip(type));
    expect(SYNTH_PARAMETER_MAPS[type]!.map(keyOf).sort()).toEqual(Object.keys(own).sort());
  });

  it.each(['Helm', 'Sorcer', 'OBXf'] as const)('%s plays its saved knobs after a load', (type) => {
    const bridge = SYNTH_REGISTRY.get(type)!;
    expect(bridge.configKey).toBe('parameters');
    for (const p of SYNTH_PARAMETER_MAPS[type]!) expect(bridge.paramMapping, p.id).toHaveProperty(keyOf(p));
  });

  it.each(ownPages)('%s fills its pages in order, with a route for each knob', (_type, page) => {
    page.forEach((p, i) => {
      expect([p.page, p.index]).toEqual([Math.floor(i / 8), i % 8]);
      expect(p.name.length).toBeLessThanOrEqual(31);
      expect(p.defaultValue).toBeGreaterThanOrEqual(p.min);
      expect(p.defaultValue).toBeLessThanOrEqual(p.max);
      expect(hasRoute(p.id) || PREFIX_ROUTED.test(p.id), `${p.id} has no route`).toBe(true);
    });
    expect(new Set(page.map((p) => p.id)).size).toBe(page.length);
    expect(new Set(page.map((p) => p.name)).size).toBe(page.length);
  });

  it('gives volume alone only to song replayers and hosts', () => {
    const others = VOLUME_ONLY_TYPES.filter((t) => !WHOLE_SONG_SYNTH_TYPES.has(t));
    expect(others).toEqual([
      'WAM', 'WAMFaustFlute', 'WAMOBXd', 'WAMSynth101', 'WAMTinySynth', 'SuperCollider', 'ModularSynth',
      'SunTronicSynth', 'HippelStSynth', 'MedleySynth', 'LMESynth', 'SynTrackerSynth', 'GlueMonSynth', 'MajorTomSynth', 'AProSysSynth', 'JxsSynth',
    ]);
  });

  it.each(['Helm', 'Sorcer', 'OBXf'] as const)('%s keeps a knob moved from a controller in the song', (synthType) => {
    useInstrumentStore.setState({
      instruments: [{ id: 1, name: 'x', type: 'synth', synthType, volume: -12, pan: 0, effects: [], parameters: {} } as unknown as InstrumentConfig],
      currentInstrumentId: 1,
    });
    const knob = SYNTH_PARAMETER_MAPS[synthType]![0];
    routeParameterToEngine(knob.id, 1, 1);
    const run = frames; frames = []; run.forEach((f) => f(0));
    expect(useInstrumentStore.getState().instruments[0].parameters).toEqual({ [keyOf(knob)]: knob.max });
  });

  const typeOf = (id: string) => ownPages.find(([, page]) => page.some((p) => p.id === id))![0];
  it.each(STANDALONE_ROUTES.map(([id, r]): [string, typeof r] => [id, r]))('%s reaches the synth in its own units', (id, route) => {
    const synthType = typeOf(id);
    const set = vi.fn();
    live.clear();
    live.set((1 << 16) | 0xffff, { set });
    applied.length = 0;
    useInstrumentStore.setState({
      instruments: [{ id: 1, name: 'x', type: 'synth', synthType, volume: -12, pan: 0, effects: [], parameters: {} } as unknown as InstrumentConfig],
      currentInstrumentId: 1,
    });
    routeParameterToEngine(id, 1, 1);
    const run = frames; frames = []; run.forEach((f) => f(0));
    const top = route.transform(1);
    const read = (o: unknown, path: string[]) => path.reduce<unknown>((v, k) => (v as Record<string, unknown> | undefined)?.[k], o);
    const [block, ...rest] = route.path.split('.');
    expect(read(useInstrumentStore.getState().instruments[0], [block, ...rest])).toBe(top);
    expect(read(applied.at(-1), rest)).toBe(top);
    expect(set).not.toHaveBeenCalled();
  });
});
