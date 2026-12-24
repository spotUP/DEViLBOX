/**
 * TR-808, CZ-101 and D-50 MIDI controls must turn the control the panel shows, in the panel's units.
 *
 * Most of their ids had no route (or named controls the synths do not have), the CZ-101 got
 * 0-1 where its registers take 0-127, and two knobs moved in one frame kept only the last.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import type { InstrumentConfig, SynthType } from '@typedefs/instrument';

const heard = new Map<string, number>();
const live = new Map<number, { set(key: string, value: number): void; get(key: string): number | undefined }>();
vi.mock('@engine/ToneEngine', () => ({
  getToneEngine: () => new Proxy({ instruments: live, updateMAMEChipParam: (_id: number, key: string, value: number) => { heard.set(key, value); } }, {
    get: (t, k) => (k in t ? (t as Record<string | symbol, unknown>)[k] : () => undefined),
  }),
}));

import { useInstrumentStore } from '@/stores';
import { useDrumPadStore } from '@/stores/useDrumPadStore';
import { routeParameterToEngine, routeDrumPadModulation } from '../parameterRouter';
import { TR808_NKS_PARAMETERS } from '../remainingParameterMaps';
import { CEM3394_NKS_PARAMETERS } from '../synthParameterMaps';
import { KNOB_BANKS } from '../../knobBanks';
import { getDrumPadXYMapping } from '../../drumpadXYMap';
import { CHIP_SYNTH_DEFS } from '@/constants/chipParameters';
import { getInstrumentLayout } from '@/constants/synthLayouts';

let frames: FrameRequestCallback[] = [];
const nextFrame = () => { const run = frames; frames = []; run.forEach((f) => f(0)); };

function load(synthType: SynthType): void {
  heard.clear();
  live.clear();
  live.set(1 << 16, { set: (k, v) => { heard.set(k, v); }, get: (k) => heard.get(k) });
  useInstrumentStore.setState({
    instruments: [{ id: 1, name: 'x', type: 'synth', synthType, volume: -12, pan: 0, effects: [], parameters: {} } as unknown as InstrumentConfig],
    currentInstrumentId: 1,
  });
}
const stored = () => useInstrumentStore.getState().instruments[0].parameters as Record<string, number>;
const controls = (synthType: SynthType): Array<{ key: string; max?: number }> => synthType === 'CEM3394'
  ? CHIP_SYNTH_DEFS.CEM3394.parameters
  : (getInstrumentLayout({ synthType } as InstrumentConfig)?.tabs ?? []).flatMap((t) => t.sections).flatMap((s) => s.controls);

beforeEach(() => {
  frames = [];
  vi.stubGlobal('requestAnimationFrame', (f: FrameRequestCallback) => frames.push(f));
});

const bank = (name: 'TR808' | 'CZ101' | 'CEM3394') => KNOB_BANKS[name].map((k) => k.param as string).filter((p) => !/^(mixer|masterFx)\./.test(p));
const ROUTES: Array<[SynthType, string, number]> = [
  ...bank('TR808').map((id): [SynthType, string, number] => ['TR808', id, 100]),
  ...TR808_NKS_PARAMETERS.map((p): [SynthType, string, number] => ['TR808', p.id, 100]),
  ...bank('CZ101').map((id): [SynthType, string, number] => ['CZ101', id, id.includes('waveform') ? 7 : id.endsWith('depth') && id.includes('dco') ? 63 : 127]),
  ['D50', 'd50.volume', 1],
  ...CEM3394_NKS_PARAMETERS.map((p): [SynthType, string, number] => ['CEM3394', p.id, p.max]),
  ...bank('CEM3394').map((id): [SynthType, string, number] => ['CEM3394', id, CEM3394_NKS_PARAMETERS.find((p) => p.id === id)!.max]),
];

describe('MIDI knobs of the 808, CZ-101, D-50 and CEM3394', () => {
  it.each(ROUTES)('%s %s turns one panel control over its full range', (synthType, id, max) => {
    load(synthType);
    routeParameterToEngine(id, 1, 1);
    nextFrame();
    const [key] = [...heard.keys()];
    expect(heard).toEqual(new Map([[key, max]]));
    expect(stored()).toEqual({ [key]: max });
    if (synthType === 'CEM3394') expect(controls(synthType).find((c) => c.key === key)).toMatchObject({ max });
    if (key !== 'master_volume') expect(controls(synthType).map((c) => c.key)).toContain(key);
  });

  it('gives every 808 voice knob its own MIDI parameter', () => {
    load('TR808');
    for (const p of TR808_NKS_PARAMETERS) routeParameterToEngine(p.id, 0.5, 1);
    nextFrame();
    const missing = controls('TR808').map((c) => c.key).filter((k) => !k.startsWith('~') && !k.endsWith('_selector') && !(k in stored()));
    expect(missing).toEqual([]);
  });

  it('keeps both of two knobs turned in the same frame', () => {
    load('TR808');
    routeParameterToEngine('tr808.kick', 0.2, 1);
    routeParameterToEngine('tr808.snare', 0.3, 1);
    routeParameterToEngine('tr808.kick', 0.4, 1);
    nextFrame();
    expect(stored()).toEqual({ kick_level: 40, snare_level: 30 });
  });

  it.each([['TR808', 100], ['CZ101', 127]] as const)('%s: the pad joystick moves two controls the panel has', (synthType, max) => {
    const xy = getDrumPadXYMapping(synthType);
    const keys = controls(synthType).map((c) => c.key);
    expect(keys).toContain(xy.x.param);
    expect(keys).toContain(xy.y.param);
    load(synthType);
    const state = useDrumPadStore.getState();
    const program = state.programs.get(state.currentProgramId)!;
    const pad = { ...program.pads[0], instrumentId: 1, synthConfig: undefined };
    useDrumPadStore.setState({ programs: new Map([[state.currentProgramId, { ...program, pads: [pad] }]]) });
    routeDrumPadModulation(1, 0.5, [pad.id]);
    nextFrame();
    expect(heard.get(xy.x.param)).toBe(max);
    expect(heard.get(xy.y.param)).toBe(max / 2);
  });
});
