/**
 * Most synth panel knobs recorded no lane: a turn while recording was heard and then lost, because only the parameters
 * of a hand-written list had one. Every knob of every panel layout is turned here, recorded, and played back.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { InstrumentConfig, SynthType } from '@typedefs/instrument';

const live = vi.hoisted(() => {
  const calls: unknown[][] = [];
  const voice = new Uint8Array(156).fill(7);
  const synth = {
    set: (...args: unknown[]) => { calls.push(['set', ...args]); },
    applyConfig: (config: unknown) => { calls.push(['applyConfig', config]); },
    setVcedParam: (parameter: number, value: number) => { calls.push(['setVcedParam', parameter, value]); },
    readVoice: () => Promise.resolve(voice),
    loadSysex: () => undefined,
    volume: { value: 0, rampTo: (value: number) => { calls.push(['volume', value]); } },
  };
  return { calls, synth, instances: [synth] as object[] };
});
vi.mock('@engine/ToneEngine', () => ({
  getToneEngine: () => new Proxy({
    instruments: new Map([[(1 << 16) | 0xffff, live.synth]]),
    instancesOf: () => live.instances,
    getInstrumentSynthType: () => useInstrumentStore.getState().instruments[0].synthType,
  } as Record<string | symbol, unknown>, {
    get: (target, key) => (key in target ? target[key] : (...args: unknown[]) => { live.calls.push([String(key), ...args]); }),
  }),
}));

import { AutomationPlayer } from '@/engine/AutomationPlayer';
import { SYNTH_LAYOUTS } from '@/constants/synthLayouts';
import { catalogSynthConfig, SYNTH_INFO } from '@/constants/synthCategories';
import { buildInstrumentConfig, routeEngineUpdate, useInstrumentStore } from '@/stores/useInstrumentStore';
import { getInitialConfig } from '@/stores/instrument/presetOps';
import { getToneEngine } from '@engine/ToneEngine';
import { isToneParameterSynth } from '@/engine/tone/toneParameterPath';
import { toneVoiceOptions } from '@/engine/tone/toneSynthKnobs';
import { knobLaneMoves, knobValue } from '@/midi/performance/parameterRouter';
import { getNKSParametersForSynth } from '@/midi/performance/synthParameterMaps';
import { getAutomatableParamsForChannel } from '@/hooks/useChannelAutomationParams';
import { useTrackerStore } from '@/stores/useTrackerStore';
import { knobLane, knobLaneRefusal, readAt, replacedAt } from '../layoutLanes';
import { laneLabel } from '../laneNames';
import type { Pattern } from '@typedefs';

interface Knob { layout: string; type: SynthType; path: string; min: number; max: number }

const knobs: Knob[] = Object.entries(SYNTH_LAYOUTS).flatMap(([layout, panel]) => {
  const type = (SYNTH_INFO as Record<string, { type: SynthType } | undefined>)[layout]?.type ?? layout as SynthType;
  const sections = [...(panel.sections ?? []), ...(panel.tabs ?? []).flatMap((tab) => tab.sections)];
  const byPath = new Map<string, Knob>();
  for (const control of sections.flatMap((section) => section.controls)) {
    if (control.type !== 'knob' && control.type !== 'slider') continue;
    const path = control.key.startsWith('~') ? control.key.slice(1) : [panel.configKey, control.key].filter(Boolean).join('.');
    byPath.set(path, { layout, type, path, min: control.min ?? 0, max: control.max ?? 1 });
  }
  return [...byPath.values()];
});

const instrumentOf = ({ layout, type }: Pick<Knob, 'layout' | 'type'>): InstrumentConfig => {
  const config = buildInstrumentConfig(1, {
    ...getInitialConfig(type), ...(layout in SYNTH_INFO ? catalogSynthConfig(layout as SynthType) : {}), synthType: type, type: 'synth',
  } as Partial<InstrumentConfig>);
  // The listed V2 Speech layout is that of the SAM voice; a new instrument speaks with the V2 voice, which shows another one.
  return type === 'V2Speech' && config.v2Speech ? { ...config, v2Speech: { ...config.v2Speech, engine: undefined } } : config;
};

const turned = (config: InstrumentConfig, { path, min, max }: Knob, place: number): InstrumentConfig =>
  replacedAt(config, path.split('.'), min + (max - min) * place) as InstrumentConfig;

const pattern = { id: 'p', length: 1, channels: [{ instrumentId: 1, rows: [{ note: 0, instrument: 0, volume: 0, effTyp: 0, eff: 0, effTyp2: 0, eff2: 0 }] }] } as unknown as Pattern;

function playLane(player: AutomationPlayer, parameter: string, value: number): unknown[][] {
  live.calls.length = 0;
  player.setPattern(pattern);
  player.setAutomationData({ p: { 0: { [parameter]: {
    id: 'l', patternId: 'p', channelIndex: 0, parameter, mode: 'curve', interpolation: 'linear', enabled: true, points: [{ row: 0, value }],
  } } } });
  player.processPatternRow(0);
  return [...live.calls];
}

const numbersIn = (node: unknown): number[] => (typeof node === 'number' ? [node]
  : node && typeof node === 'object' && !ArrayBuffer.isView(node) ? Object.values(node).flatMap(numbersIn) : []);

beforeEach(() => { live.calls.length = 0; live.instances = [live.synth]; });

it('every knob a running engine follows records a lane, and the rest have a stated reason', () => {
  const lost: string[] = [];
  const silent = knobs.filter((knob) => {
    const before = instrumentOf(knob);
    const moves = knobLaneMoves(turned(before, knob, 0.2), turned(before, knob, 0.6));
    if (moves.length === 0 && knobLaneRefusal(knob.type, knob.path) === null) lost.push(`${knob.layout} ${knob.path}`);
    return moves.length === 0;
  });
  expect(lost).toEqual([]);
  const reasons: Record<string, number> = {};
  for (const { type, path } of silent) {
    const reason = knobLaneRefusal(type, path)!;
    reasons[reason] = (reasons[reason] ?? 0) + 1;
  }
  expect({ knobs: knobs.length, laned: knobs.length - silent.length, reasons }).toMatchInlineSnapshot(`
    {
      "knobs": 1771,
      "laned": 1559,
      "reasons": {
        "a note takes it from the stored sound when it starts": 3,
        "no engine reads the instrument pan while it plays": 103,
        "no part of the synth uses it": 14,
        "one shared player renders the whole song": 30,
        "the Furnace update does not read this block": 28,
        "the synth reads it only when it is built": 1,
        "the synth shows another panel, which does not use this knob": 33,
      },
    }
  `);
});

it('a lane without a named parameter plays the value the knob recorded, leaves the stored sound alone, and lets go on stop', () => {
  const failed: string[] = [];
  for (const knob of knobs) {
    if (isToneParameterSynth(knob.type) || knobLaneRefusal(knob.type, knob.path)) continue;
    const stored = turned(instrumentOf(knob), knob, 0.2);
    const move = knobLaneMoves(stored, turned(stored, knob, 0.6))[0];
    if (!move?.param.startsWith('knob.')) continue;
    useInstrumentStore.setState({ instruments: [stored] });
    const player = new AutomationPlayer();
    const has = (calls: unknown[][], place: number) => {
      const wanted = knob.min + (knob.max - knob.min) * place;
      const rounded = knob.type === 'DX7' && knob.path !== 'volume' ? Math.round(wanted) : wanted;
      return calls.flatMap((call) => numbersIn(call.slice(1))).some((n) => Math.abs(n - rounded) < 1e-6 * Math.max(1, Math.abs(rounded)));
    };
    const played = has(playLane(player, move.param, move.value), 0.6);
    const untouched = useInstrumentStore.getState().instruments[0] === stored;
    live.calls.length = 0;
    player.releaseLanes();
    if (!played || !untouched || !has(live.calls, 0.2)) failed.push(`${knob.layout} ${knob.path} ${played} ${untouched}`);
  }
  expect(failed).toEqual([]);
});

it('a Tone.js knob lane changes what the voice is told', () => {
  const failed: string[] = [];
  for (const knob of knobs) {
    if (!isToneParameterSynth(knob.type) || knob.path === 'volume' || knobLaneRefusal(knob.type, knob.path)) continue;
    const base = instrumentOf(knob);
    const stored = turned({
      ...base,
      lfo: { ...base.lfo, enabled: true, waveform: 'sine', rate: 5, pitchAmount: 50, volumeAmount: 50, filterAmount: 50 },
      pitchEnvelope: { ...base.pitchEnvelope, enabled: true, amount: 12, attack: 10, decay: 10, sustain: 50, release: 10 },
    } as InstrumentConfig, knob, 0.2);
    const [move] = knobLaneMoves(stored, turned(stored, knob, 0.6));
    if (!move?.param.startsWith('knob.')) continue;
    useInstrumentStore.setState({ instruments: [stored] });
    const player = new AutomationPlayer();
    const at = (value: number) => JSON.stringify(playLane(player, move.param, value));
    if (at(move.value) === at(0.9)) failed.push(`${knob.layout} ${knob.path}`);
  }
  expect(failed).toEqual([]);
});

describe('refused knobs', () => {
  it('have no live update in the store either', () => {
    const wrong = knobs.filter((knob) => {
      // One update carries its whole block, dead knobs included.
      if (knob.type === 'DrumMachine' || knob.type === 'Synare') return false;
      if (isToneParameterSynth(knob.type) || knob.path === 'pan' || !knobLaneRefusal(knob.type, knob.path)) return false;
      const before = instrumentOf(knob);
      const after = turned(before, knob, 0.6);
      const root = knob.path.split('.')[0];
      live.calls.length = 0;
      routeEngineUpdate(getToneEngine(), 1, after, { [root]: (after as unknown as Record<string, unknown>)[root] }, before);
      return live.calls.length > 0;
    });
    expect(wrong.map((knob) => `${knob.layout} ${knob.path}`)).toEqual([]);
  });

  it('of the PolySynth change nothing in its voice options; portamento does, in the running synth', () => {
    for (const knob of knobs.filter((k) => k.type === 'PolySynth' && k.path.startsWith('polySynth.'))) {
      const config = instrumentOf(knob);
      if (knob.path === 'polySynth.portamento') {
        const after = turned(config, knob, 0.6);
        live.calls.length = 0;
        routeEngineUpdate(getToneEngine(), 1, after, { polySynth: after.polySynth }, config);
        expect(live.calls.length).toBeGreaterThan(0);
        continue;
      }
      expect(toneVoiceOptions('Synth', turned(config, knob, 0.6))).toEqual(toneVoiceOptions('Synth', turned(config, knob, 0.2)));
    }
  });
});

it('a knob that had a named lane keeps that name and gets no second one', () => {
  for (const [layout, path, name] of [
    ['VL1', 'vl1.attack', null], ['WobbleBass', 'wobbleBass.filter.cutoff', 'wobblebass.filter.cutoff'], ['SuperSaw', 'superSaw.detune', 'supersaw.detune'],
  ] as const) {
    const knob = knobs.find((k) => k.layout === layout && k.path === path);
    if (!knob) continue;
    const stored = instrumentOf(knob);
    const moves = knobLaneMoves(turned(stored, knob, 0.2), turned(stored, knob, 0.6)).map((m) => m.param);
    expect(moves).toHaveLength(1);
    expect(moves[0].startsWith('knob.')).toBe(false);
    if (name) expect(moves[0].toLowerCase()).toBe(name);
  }
});

it('a value in the first DX7 lane does not stop a second lane or a new channel instance', () => {
  const dx7 = { ...instrumentOf({ layout: 'DX7', type: 'DX7' }) };
  useInstrumentStore.setState({ instruments: [dx7] });
  const player = new AutomationPlayer();
  playLane(player, 'knob.dx7.vced.134', 1);
  expect(live.calls).toEqual([['setVcedParam', 134, 31]]);
  expect(playLane(player, 'knob.dx7.vced.134', 1)).toEqual([]);
  live.instances = [live.synth, { ...live.synth }];
  expect(playLane(player, 'knob.dx7.vced.134', 1)).toHaveLength(2);
  player.releaseLanes();
});

it('a DX7 bank voice gets its own value back on stop, which the song does not store', async () => {
  useInstrumentStore.setState({ instruments: [instrumentOf({ layout: 'DX7', type: 'DX7' })] });
  const player = new AutomationPlayer();
  playLane(player, 'knob.dx7.vced.134', 1);
  live.calls.length = 0;
  player.releaseLanes();
  await Promise.resolve();
  await Promise.resolve();
  expect(live.calls).toEqual([['setVcedParam', 134, 7]]);
});

it('the lane picker offers the knob lanes by the words on the panel', () => {
  const instrument = instrumentOf({ layout: 'DubSiren', type: 'DubSiren' });
  useInstrumentStore.setState({ instruments: [instrument] });
  useTrackerStore.setState({ patterns: [pattern], currentPatternIndex: 0 });
  const params = getAutomatableParamsForChannel(0, 0);
  const own = params.filter((p) => p.key.startsWith('knob.dubSiren.'));
  expect(own.length).toBeGreaterThan(5);
  expect(new Set(own.map((p) => p.name)).size).toBe(own.length);
  expect(params.filter((p) => getNKSParametersForSynth('DubSiren').some((n) => n.id === p.key)).length)
    .toBe(getNKSParametersForSynth('DubSiren').filter((n) => n.isAutomatable).length);
  const cutoff = own.find((p) => p.key.endsWith('.filter.frequency')) ?? own[0];
  const lane = knobLane(instrument, cutoff.key)!;
  expect(knobValue(cutoff.key, replacedAt(instrument, lane.path, lane.max) as InstrumentConfig)).toBe(1);
  expect(readAt(instrument, lane.path)).toBeTypeOf('number');
  expect(laneLabel('knob.dubSiren.filter.frequency')).toBe('Filter Frequency');
});
