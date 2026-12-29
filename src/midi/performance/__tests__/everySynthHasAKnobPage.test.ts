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
  getToneEngine: () => new Proxy({ instruments: live, updateComplexSynthParameters: (_id: number, c: unknown) => { applied.push(c); }, updateMAMEChipParam: (_id: number, key: string, value: number) => { applied.push({ [key]: value }); }, updateUpRoughSoftsynthParameters: (_id: number, c: unknown) => { applied.push(c); }, updateBuzzmachineParameters: (_id: number, c: unknown) => { applied.push(c); }, updateTB303Parameters: (_id: number, c: unknown) => { applied.push(c); } }, {
    get: (t, k) => (k in t ? (t as Record<string | symbol, unknown>)[k] : () => undefined),
  }),
}));

// Server rendering has no knob face; the Aeolus test reads the stop names only
vi.mock('@components/controls/Knob', () => ({ Knob: () => null }));

import { useInstrumentStore } from '@/stores';
import { WHOLE_SONG_SYNTH_TYPES } from '@/engine/wholeSongSynths';
import { SYNTH_TYPE_TO_NKS } from '../nksTaxonomy';
import { GENERIC_NKS_PARAMETERS, SYNTH_PARAMETER_MAPS } from '../synthParameterMaps';
import { NO_KNOB_PAGE, STANDALONE_PAGES, STANDALONE_ROUTES, VOLUME_ONLY_TYPES } from '../standalonePages';
import { hasRoute, routeParameterToEngine } from '../parameterRouter';
import type { NKSParameter } from '../types';
import { MINITONE303_PARAMS } from '@/engine/minitone303/miniTone303Params';
import { HYBRID_PARAMS } from '@/engine/amigahybrid/amigaHybridParams';
import { ATEK303_PARAMS } from '@/engine/atek303/atek303Params';
import { DFD_ACID_LIVE_PARAMS } from '@/engine/dfd-acid/dfdAcidParams';
import { UP_ROUGH_TING_PARAMS, UP_ROUGH_TING_PUNCHES } from '@/engine/upRoughTing/upRoughTingParams';
import { TING_VOICE_PARAMS } from '@/engine/upRoughTing/upRoughTingVoice';
import { readFm1DubWasmData } from '@/engine/fm1dub/fm1dubWasm';
import { readFm1AmbWasmData } from '@/engine/fm1amb/fm1ambWasm';
import { readKWasubWasmData } from '@/engine/kwasub/kwasubWasm';
import { readDubplateWasmData } from '@/engine/dubplate/dubplateWasm';
import { readLoafBreakerWasmData } from '@/engine/loafbreaker/loafbreakerWasm';
import { REBIRTH_808_LAYOUT, REBIRTH_909_LAYOUT, drumKitDefaults } from '@/engine/rebirthdrums/rebirthDrumLayout';
import { DEFAULT_REBIRTH303_VALUES } from '@/engine/rerebirth303/ReBirth303Synth';
import { INSERT_PARAMS } from '@/engine/uprough/effects/insertEffects';
import { VFX_PARAM_DEFAULTS } from '@/engine/vfx/VFXSynth';
import { VFX_EFFECT_FIELDS } from '@/engine/vfx/vfxEffectTable';
import { HELM_PARAMETER_ORDER } from '@/lib/helmPresetLoader';
import { OBXF_PARAMETER_ORDER } from '@/engine/vstbridge/obxfParams';
import { MELODICA_PARAMETER_ORDER, TONEWHEEL_PARAMETER_ORDER } from '@/engine/vstbridge/reedAndOrganParams';
import { DEFAULT_AMSYNTH } from '@/engine/amsynth/AMSynthSynth';
import { AEOLUS_ENGINE_PARAM, DEFAULT_AEOLUS } from '@/engine/aeolus/AeolusSynth';
import { BUZZMACHINE_INFO, BuzzmachineType } from '@/engine/buzzmachines/BuzzmachineEngine';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { AeolusControls } from '@/components/instruments/controls/AeolusControls';
import { AEOLUS_LAYOUT } from '@/constants/synthLayouts/aeolus';
import { DEFAULT_TUNEFISH } from '@typedefs/tunefishInstrument';
import { AMSYNTH_LAYOUT } from '@/constants/synthLayouts/amsynth';
import { TUNEFISH_LAYOUT } from '@/constants/synthLayouts/tunefish';
import { SYNTH_REGISTRY } from '@/engine/vstbridge/synth-registry';
import { CHIP_SYNTH_DEFS } from '@/constants/chipParameters';
import { VL1_LAYOUT } from '@/constants/synthLayouts/vl1';
import { FLUIDSYNTH_LAYOUT } from '@/constants/synthLayouts/fluidsynth';
import { DEFAULT_NARRATOR, DEFAULT_OSC_BASS, DEFAULT_CRUSH_BASS, DEFAULT_SONAR_PING, DEFAULT_RADIO_RISER, DEFAULT_SUB_SWELL, DEFAULT_V2_SPEECH, DEFAULT_INSTEREO1, DEFAULT_INSTEREO2, DEFAULT_TB303 } from '@typedefs/instrument';

interface Known { min?: number; max?: number; def?: number }
const wasm = async (read: (js: string, bin: Buffer) => Promise<{ params: Array<{ min: number; max: number; def: number }> }>, file: string) =>
  Object.fromEntries((await read(readFileSync(`public/${file}.js`, 'utf8'), readFileSync(`public/${file}.wasm`))).params.map((p, i) => [String(i), p]));
const table = (rows: ReadonlyArray<{ id: string; lo: number; hi: number; def: number }>) => Object.fromEntries(rows.map((p) => [p.id, { min: p.lo, max: p.hi, def: p.def }]));
const defaults = (values: object) => Object.fromEntries(Object.entries(values).map(([k, def]) => [k, { def: Number(def) }]));
// the 12 settings of the chosen VFX effect have no fixed default: the firmware loads it with the effect
const VFX_EFFECT_SETTINGS: Record<string, Known> = Object.fromEntries(Array.from({ length: VFX_EFFECT_FIELDS }, (_, i) => [`fx${i + 1}`, {}]));
const layout = (l: { sections?: Array<{ controls: Array<{ key: string }> }>; tabs?: Array<{ sections: Array<{ controls: Array<{ key: string }> }> }> }) =>
  Object.fromEntries([...(l.sections ?? []), ...(l.tabs ?? []).flatMap((t) => t.sections)].flatMap((s) => s.controls).map((c) => [c.key, {}]));

/** The MIN, MAX and DEFAULT tables of a synth's own C++ source, by name. */
const cppTables = (file: string, order: readonly string[]) => {
  const source = readFileSync(file, 'utf8');
  const numbers = (name: string) => source.split(`PARAM_${name}[PARAM_COUNT] = {`)[1].split('};')[0].split(',').map((v) => parseFloat(v));
  const [min, max, def] = [numbers('MINS'), numbers('MAXS'), numbers('DEFAULTS')];
  expect([min.length, max.length, def.length]).toEqual([order.length, order.length, order.length]);
  return Object.fromEntries(order.map((k, i) => [k, { min: min[i], max: max[i], def: def[i] }]));
};
/** The 0-1 tb303 values that the Oomek machines take from the config. */
const oomek = (): Record<string, Known> => {
  const read = readFileSync('src/engine/buzzmachines/BuzzmachineGenerator.ts', 'utf8').split(/applyTB303Config\([^)]*\)[^{;]*\{/)[1].split('\n  }\n')[0];
  const flat = Object.entries(DEFAULT_TB303).flatMap(([k, v]): Array<[string, unknown]> =>
    v && typeof v === 'object' ? Object.entries(v).map(([leaf, x]) => [`${k}.${leaf}`, x]) : [[k, v]]);
  const all: Array<[string, unknown]> = [['tuning', undefined], ['oscillator.waveformBlend', undefined], ...flat];
  return Object.fromEntries(all.filter(([k]) => new RegExp(`\\b${k.split('.').at(-1)}\\b`).test(read))
    .map(([k, def]) => [k, { min: 0, max: 1, def: typeof def === 'number' ? def : undefined }]));
};

/** The parameters each synth has, read from the synth's own side. */
const buzz = (type: BuzzmachineType) => Object.fromEntries(BUZZMACHINE_INFO[type].parameters
  .map((p) => [String(p.index), { min: p.minValue, max: p.maxValue, def: p.defaultValue }]));
const OWN: Partial<Record<SynthType, () => Record<string, Known> | Promise<Record<string, Known>>>> = {
  MiniTone303: () => table(MINITONE303_PARAMS),
  Atek303: () => table(ATEK303_PARAMS),
  AmigaHybridSynth: () => Object.fromEntries(HYBRID_PARAMS[1].filter((d) => d.bit === undefined).map((d) => [d.key, d])),
  DfdAcid: () => table(DFD_ACID_LIVE_PARAMS),
  UpRoughTing: () => Object.fromEntries([
    ...Object.entries(UP_ROUGH_TING_PARAMS).flatMap(([block, rows]) => rows.map((p) => [`${block}.${p.key}`, p])),
    // the voice section; a slot control without its number turns the chosen slot
    ...TING_VOICE_PARAMS.map((p) => [`voice.${p.key.replace(/1$/, '')}`, p]), ['voice.play', { min: 0, max: 1, def: 0 }],
    // the switch of each main effect, and the punches (the value is the pressure)
    ...UP_ROUGH_TING_PARAMS.master.find((p) => p.key === 'effect')!.options!.slice(1).map((_, i) => [`master.effects.${i + 1}`, { min: 0, max: 1, def: 0 }]),
    ...UP_ROUGH_TING_PUNCHES.map((_, i) => [`punch.${i}`, { min: 0, max: 255, def: 0 }]),
    // the live loop
    ...[['loop', 1], ['leave', 1], ['size', 4], ['start', 255]].map(([key, max]) => [`live.${key}`, { min: 0, max: max as number, def: 0 }]),
  ]),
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
  VFX: () => ({ ...defaults(VFX_PARAM_DEFAULTS), ...VFX_EFFECT_SETTINGS }),
  MAMEVFX: () => ({ ...defaults(VFX_PARAM_DEFAULTS), ...VFX_EFFECT_SETTINGS }),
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
  TonewheelOrgan: () => cppTables('juce-wasm/tonewheel/TonewheelOrganSynth.cpp', TONEWHEEL_PARAMETER_ORDER),
  Melodica: () => cppTables('juce-wasm/melodica/MelodicaSynth.cpp', MELODICA_PARAMETER_ORDER),
  Amsynth: () => {
    const panel = new Map((AMSYNTH_LAYOUT.tabs ?? []).flatMap((t) => t.sections).concat(AMSYNTH_LAYOUT.sections ?? [])
      .flatMap((s) => s.controls).map((c) => [c.key, c as Known]));
    return Object.fromEntries(Object.entries(DEFAULT_AMSYNTH).map(([k, def]) => [k, { min: panel.get(k)?.min, max: panel.get(k)?.max, def: Number(def) }]));
  },
  // Only the keys the engine reads; wind pressure and the couplers have no engine parameter
  Aeolus: () => defaults(Object.fromEntries(Object.keys(AEOLUS_ENGINE_PARAM).map((k) => [k, DEFAULT_AEOLUS[k as keyof typeof DEFAULT_AEOLUS]]))),
  V2Speech: () => ({ ...defaults(DEFAULT_V2_SPEECH), textNumber: { def: 0, min: 0, max: 62 } }),
  Buzz4FM2F: () => buzz(BuzzmachineType.MADBRAIN_4FM2F),
  BuzzKick: () => buzz(BuzzmachineType.FSM_KICK),
  BuzzKickXP: () => buzz(BuzzmachineType.FSM_KICKXP),
  BuzzTrilok: () => buzz(BuzzmachineType.JESKOLA_TRILOK),
  BuzzNoise: () => buzz(BuzzmachineType.JESKOLA_NOISE),
  BuzzM3: () => buzz(BuzzmachineType.MAKK_M3),
  BuzzM4: () => buzz(BuzzmachineType.MAKK_M4),
  BuzzDynamite6: () => buzz(BuzzmachineType.MADBRAIN_DYNAMITE6),
  BuzzFreqBomb: () => buzz(BuzzmachineType.ELENZIL_FREQUENCYBOMB),
  BuzzDTMF: () => buzz(BuzzmachineType.CYANPHASE_DTMF),
  Buzz3o3: oomek,
  Buzz3o3DF: oomek,
  InStereo1Synth: () => inStereo(DEFAULT_INSTEREO1),
  InStereo2Synth: () => inStereo(DEFAULT_INSTEREO2),
  TunefishSynth: () => defaults(DEFAULT_TUNEFISH),
  // Only the keys the synth keeps; it ignores the rest of its panel
  CZ101: () => {
    const received = readFileSync('src/engine/cz101/CZ101Synth.ts', 'utf8').split('KNOB_KEYS: ReadonlySet<string> = new Set([')[1].split(']')[0];
    return Object.fromEntries(Object.entries(chip('CZ101')).filter(([k]) => k === 'volume' || received.includes(`'${k}'`)));
  },
  MAMEDOC: () => ({ ...chip('MAMEES5503'), volume: { min: 0, max: 1, def: 1 } }),
};
/** The ranges are those of the panel both versions share. */
const inStereo = (values: object): Record<string, Known> => {
  const panel = readFileSync('src/components/instruments/controls/InStereo2Controls.tsx', 'utf8');
  return Object.fromEntries(Object.entries(values).filter(([, def]) => typeof def === 'number').map(([k, def]) => {
    const knob = [...panel.matchAll(/<Knob\b[^>]*?>/gs)].map((m) => m[0]).find((m) => new RegExp(`'${k}'`).test(m));
    const limit = (n: string) => { const m = knob?.match(new RegExp(`\\b${n}=\\{(-?[\\d.]+)\\}`)); return m ? Number(m[1]) : undefined; };
    return [k, { min: limit('min'), max: limit('max'), def }];
  }));
};
/** A chip's own list; chipKnobsReachEngine.test.ts proves that each entry reaches its synth. */
const chip = (type: string): Record<string, Known> => Object.fromEntries((CHIP_SYNTH_DEFS[type]?.parameters ?? [])
  .filter((p) => p.type !== 'text' && p.type !== 'vowelEditor').map((p) => [p.key, { min: p.min, max: p.max, def: p.default }]));
/** Ids the router handles by prefix, before its table. */
const PREFIX_ROUTED = /^(amigaHybrid|miniTone303|atek303|dfdAcid|fm1dub|fm1amb|kwasub|dubplate|loafbreaker)\.\w+$|^vibeHost\.p\d+$|^upRoughTing\.(pad|group|master|voice|punch|live)\.\w+$|^upRoughTing\.master\.effects\.[1-7]$/;

const keyOf = (p: NKSParameter) => p.id.slice(p.id.indexOf('.') + 1);
const volumeOnly = new Set<string>(VOLUME_ONLY_TYPES);
const ownPages = Object.entries(STANDALONE_PAGES).filter(([t]) => !volumeOnly.has(t)) as Array<[SynthType, NKSParameter[]]>;

/** By the page the app offers, so a synth that borrows another synth's page is checked too. */
const checkedPages = [...new Set([...ownPages.map(([t]) => t), ...Object.keys(OWN) as SynthType[]])].map((t): [SynthType, NKSParameter[]] => [t, SYNTH_PARAMETER_MAPS[t]!]);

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

  it.each(checkedPages)('%s names only parameters the synth has, with its range and default', async (type, page) => {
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

  it.each(['Helm', 'Sorcer', 'OBXf', 'TonewheelOrgan', 'Melodica'] as const)('%s plays its saved knobs after a load', (type) => {
    const bridge = SYNTH_REGISTRY.get(type)!;
    expect(bridge.configKey).toBe('parameters');
    for (const p of SYNTH_PARAMETER_MAPS[type]!) expect(bridge.paramMapping, p.id).toHaveProperty(keyOf(p));
  });

  it.each(ownPages)('%s fills its pages in order, with a route for each knob', (type, page) => {
    page.forEach((p, i) => {
      expect([p.page, p.index]).toEqual([Math.floor(i / 8), i % 8]);
      if (type !== 'AmigaHybridSynth') expect(p.name.length).toBeLessThanOrEqual(31); // Hybrid shows the full words of its panel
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
      'Buzzmachine', 'SunTronicSynth', 'HippelStSynth', 'MedleySynth', 'LMESynth', 'SynTrackerSynth', 'GlueMonSynth', 'MajorTomSynth', 'AProSysSynth', 'JxsSynth',
    ]);
  });

  it.each(['Helm', 'Sorcer', 'OBXf', 'TonewheelOrgan', 'Melodica'] as const)('%s keeps a knob moved from a controller in the song', (synthType) => {
    useInstrumentStore.setState({
      instruments: [{ id: 1, name: 'x', type: 'synth', synthType, volume: -12, pan: 0, effects: [], parameters: {} } as unknown as InstrumentConfig],
      currentInstrumentId: 1,
    });
    const knob = SYNTH_PARAMETER_MAPS[synthType]![0];
    routeParameterToEngine(knob.id, 1, 1);
    const run = frames; frames = []; run.forEach((f) => f(0));
    expect(useInstrumentStore.getState().instruments[0].parameters).toEqual({ [keyOf(knob)]: knob.max });
  });

  const typeOf = (id: string) => (ownPages.find(([, page]) => page.some((p) => p.id === id))
    ?? (Object.entries(SYNTH_PARAMETER_MAPS) as Array<[SynthType, NKSParameter[]]>).find(([, page]) => page.some((p) => p.id === id))
    // a second range on a value the page already has (v2Speech.ronanSpeed): the type of its block
    ?? (Object.entries(SYNTH_PARAMETER_MAPS) as Array<[SynthType, NKSParameter[]]>).find(([, page]) => page.some((p) => p.id.split('.')[0] === id.split('.')[0])))![0];
  it.each(STANDALONE_ROUTES.map(([id, r]): [string, typeof r] => [id, r]))('%s reaches the synth in its own units', (id, route) => {
    const synthType = typeOf(id);
    const set = vi.fn();
    live.clear();
    live.set((1 << 16) | 0xffff, { set });
    applied.length = 0;
    useInstrumentStore.setState({
      instruments: [{ id: 1, name: 'x', type: 'synth', synthType, volume: -12, pan: 0, effects: [], parameters: {}, tb303: DEFAULT_TB303 } as unknown as InstrumentConfig],
      currentInstrumentId: 1,
    });
    routeParameterToEngine(id, 1, 1);
    const run = frames; frames = []; run.forEach((f) => f(0));
    const top = route.transform(1);
    const read = (o: unknown, path: string[]) => path.reduce<unknown>((v, k) => (v as Record<string, unknown> | undefined)?.[k], o);
    const [block, ...rest] = route.path.split('.');
    expect(read(useInstrumentStore.getState().instruments[0], [block, ...rest])).toBe(top);
    // The InStereo synths read the stored instrument again at each note, so nothing is sent to them
    if (synthType !== 'InStereo1Synth' && synthType !== 'InStereo2Synth') expect(read(applied.at(-1), rest)).toBe(top);
    expect(set).not.toHaveBeenCalled();
  });

  it('shows exactly the Aeolus stops the wasm plays, with its names', () => {
    const played = [...readFileSync('aeolus-wasm/src/aeolus_stops.h', 'utf8').matchAll(/_stopname,\s*"([^"]+)"/g)].map((m) => m[1]);
    expect(played).toHaveLength(14);
    const keys = [['great', 7], ['swell', 4], ['pedal', 3]].flatMap(([d, n]) => Array.from({ length: n as number }, (_, i) => `${d}Stop${i}`));
    const isStop = (key: string) => /Stop\d$/.test(key);
    const panel = AEOLUS_LAYOUT.tabs!.flatMap((t) => t.sections).flatMap((s) => s.controls).filter((c) => isStop(c.key));
    expect(panel.map((c) => [c.key, c.label])).toEqual(keys.map((k, i) => [k, played[i]]));
    expect(Object.keys(DEFAULT_AEOLUS).filter(isStop)).toEqual(keys);
    const page = SYNTH_PARAMETER_MAPS.Aeolus!.filter((p) => isStop(p.id));
    expect(page.map((p) => [keyOf(p), p.name.replace(/^(Great|Swell|Pedal) /, '')])).toEqual(keys.map((k, i) => [k, played[i]]));
    const html = renderToStaticMarkup(createElement(AeolusControls, { config: DEFAULT_AEOLUS, onChange: () => {} } as never)).replaceAll('&#x27;', "'");
    for (const name of played) expect(html).toContain(name);
    for (const silent of ["Clarion 4'", "Gemshorn 4'", "Trompette 8'", "Clairon 4'", "Bourdon 8'"]) expect(html).not.toContain(silent);
  });

  it('lets the Tunefish vowel be chosen in the editor and from a controller', () => {
    const vowels = ['A', 'E', 'I', 'O', 'U'];
    const knob = TUNEFISH_LAYOUT.tabs!.flatMap((t) => t.sections).flatMap((s) => s.controls).find((c) => c.key === 'formantMode');
    expect(knob, 'the editor has no vowel control').toMatchObject({ type: 'knob', min: 0, max: 1, step: 0.25 });
    const shown = (knob as { formatValue: (v: number) => string }).formatValue;
    expect([0, 0.25, 0.5, 0.75, 1].map(shown)).toEqual(vowels);
    expect(Object.values(SYNTH_PARAMETER_MAPS).flat().find((p) => p?.id === 'tunefish.formantMode')).toMatchObject({ min: 0, max: 4, valueStrings: vowels });
  });
});
