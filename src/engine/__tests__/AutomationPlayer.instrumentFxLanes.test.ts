/**
 * A lane on a knob of an instrument's own effect: it moves the sound, it finds its effect by id wherever the effect
 * stands, and on stop the stored knob is back. Real Tone on an OfflineAudioContext; nothing opens an output device.
 */
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type * as ToneNS from 'tone';
import { installRealWebAudio } from '@/test/audio/realWebAudio';
import type { Pattern } from '@typedefs';
import type { LaneBlend } from '@typedefs/automation';
import type { EffectConfig, InstrumentConfig } from '@typedefs/instrument';
import { renderOffline, toneAmplitude } from '../tone/__tests__/toneKnobRender';

const engine = vi.hoisted(() => ({ updateInstrumentEffectParams: (_id: string, _config: unknown): void => {} }));
vi.mock('@/engine/ToneEngine', () => ({ getToneEngine: () => engine }));

let Tone: typeof ToneNS;
let FilterEffect: typeof import('../factories/dbGainFilter').FilterEffect;
let Player: typeof import('@/engine/AutomationPlayer').AutomationPlayer;
let store: typeof import('@/stores/useInstrumentStore').useInstrumentStore;
let overrides: typeof import('@/engine/ManualOverrideManager').getManualOverrideManager;
let update: typeof import('../tone/MasterEffectsChain').updateInstrumentEffectParams;
let applyDiff: typeof import('../tone/EffectParameterEngine').applyEffectParametersDiff;
let groupInstrumentEffects: typeof import('../tone/ChannelRoutedEffects').groupInstrumentEffects;
let instrumentFxWithLanes: typeof import('../automation/InstrumentFxAutomationParams').instrumentFxWithLanes;

const nodes = new Map<string, { node: ToneNS.ToneAudioNode; config: EffectConfig }>();

beforeAll(async () => {
  installRealWebAudio();
  Tone = await import('tone');
  FilterEffect = (await import('../factories/dbGainFilter')).FilterEffect;
  Player = (await import('@/engine/AutomationPlayer')).AutomationPlayer;
  store = (await import('@/stores/useInstrumentStore')).useInstrumentStore;
  overrides = (await import('@/engine/ManualOverrideManager')).getManualOverrideManager;
  update = (await import('../tone/MasterEffectsChain')).updateInstrumentEffectParams;
  applyDiff = (await import('../tone/EffectParameterEngine')).applyEffectParametersDiff;
  groupInstrumentEffects = (await import('../tone/ChannelRoutedEffects')).groupInstrumentEffects;
  instrumentFxWithLanes = (await import('../automation/InstrumentFxAutomationParams')).instrumentFxWithLanes;
  engine.updateInstrumentEffectParams = (id, config) => update(nodes, applyDiff, id, config as EffectConfig);
});

const dist = (id: string, parameters: Record<string, number> = { drive: 0 }): EffectConfig => (
  { id, category: 'tonejs', type: 'Distortion', enabled: true, wet: 100, parameters } as unknown as EffectConfig);
const lead = (...effects: EffectConfig[]): InstrumentConfig => (
  { id: 1, name: 'Lead', type: 'synth', synthType: 'Synth', effects, volume: -12, pan: 0 } as unknown as InstrumentConfig);

function player(parameter: string, blend: LaneBlend = 'replace'): InstanceType<typeof Player> {
  const p = new Player();
  p.setAutomationData({ p: { 0: { [parameter]: {
    id: 'l', patternId: 'p', channelIndex: 0, parameter, mode: 'curve', interpolation: 'linear', enabled: true, blend,
    points: [{ row: 0, value: 0 }, { row: 16, value: 0.8 }],
  } } } });
  const row = { note: 0, instrument: 0, volume: 0, effTyp: 0, eff: 0, effTyp2: 0, eff2: 0 };
  p.setPattern({ id: 'p', length: 17, channels: [{ instrumentId: 1, rows: Array.from({ length: 17 }, () => row) }] } as unknown as Pattern);
  return p;
}

beforeEach(() => { nodes.clear(); overrides().clearAll(); });

/** Level of a 3 kHz sine behind the instrument's 1 kHz low pass, after `play` moved the lane (20 Hz at row 0, 5 kHz at row 16). */
async function levelBehindFilter(play: (p: InstanceType<typeof Player>) => void): Promise<number> {
  const rendered = await renderOffline(Tone, 0.6, () => {
    const parameters = { type: 'lowpass' as const, frequency: 1000, rolloff: -24, Q: 1, gain: 0 };
    const config = { id: 'f1', category: 'tonejs', type: 'Filter', enabled: true, wet: 100, parameters } as unknown as EffectConfig;
    store.setState({ instruments: [lead(config)] });
    const node = new FilterEffect(parameters).toDestination();
    nodes.set('65535:f1', { node, config });
    new Tone.Oscillator(3000, 'sine').connect(node).start(0);
    play(player('instrumentFx.f1.frequency'));
  });
  return toneAmplitude(rendered, 3000, 0.3, 0.55);
}

describe('a lane on an instrument effect', () => {
  it('moves the sound, and stop brings the knob back', async () => {
    const knob = await levelBehindFilter(() => {});
    const low = await levelBehindFilter((p) => p.processPatternRow(0));
    const high = await levelBehindFilter((p) => p.processPatternRow(16));
    const stopped = await levelBehindFilter((p) => { p.processPatternRow(16); p.releaseLanes(); });
    console.log('3 kHz level', { knob, low, high, stopped });
    expect(low).toBeLessThan(knob / 10);
    expect(high).toBeGreaterThan(knob * 5);
    expect(stopped / knob).toBeCloseTo(1, 1);
  });

  const sent = (): Array<[string, EffectConfig]> => vi.mocked(engine.updateInstrumentEffectParams).mock.calls as never;
  const spy = (): void => { vi.spyOn(engine, 'updateInstrumentEffectParams').mockClear().mockImplementation(() => {}); };

  it('stays on its effect when effects are reordered, and plays nothing once the effect is removed', () => {
    spy();
    const p = player('instrumentFx.b.drive');
    store.setState({ instruments: [lead(dist('a'), dist('b'))] });
    p.processPatternRow(16);
    store.setState({ instruments: [lead(dist('b'), dist('a'))] });
    p.processPatternRow(16);
    expect(sent().map(([id, c]) => [id, c.parameters.drive])).toEqual([['b', 0.8], ['b', 0.8]]);
    store.setState({ instruments: [lead(dist('a'))] });
    p.processPatternRow(8);
    p.releaseLanes();
    expect(sent()).toHaveLength(2);
  });

  it('leaves the store alone, and gives a knob the song never stored its rest value on stop', () => {
    spy();
    const stored = lead(dist('d1', {}));
    store.setState({ instruments: [stored] });
    const p = player('instrumentFx.d1.drive');
    p.processPatternRow(16);
    expect(store.getState().instruments[0]).toBe(stored);
    p.releaseLanes();
    expect(sent().at(-1)?.[1].parameters.drive).toBe(0.4);
  });

  it('another knob of the effect turned while the lane plays does not push the laned knob back', () => {
    spy();
    store.setState({ instruments: [lead(dist('d1'))] });
    const p = player('instrumentFx.d1.drive');
    p.processPatternRow(16);
    store.getState().updateEffect(1, 'd1', { wet: 30 });
    expect(sent().at(-1)?.[1]).toMatchObject({ wet: 30, parameters: { drive: 0.8 } });
    store.getState().updateEffect(1, 'd1', { parameters: { drive: 0.25 } });
    expect(sent().at(-1)?.[1].parameters.drive).toBe(0.25);
    p.releaseLanes();
  });

  it('a hand on the knob wins over the lane; an add lane moves with the knob', () => {
    spy();
    store.setState({ instruments: [lead(dist('d1', { drive: 0.1 }))] });
    overrides().setOverride('instrumentFx.d1.drive', 0.1, 1);
    player('instrumentFx.d1.drive').processPatternRow(16);
    expect(sent()).toHaveLength(0);
    const add = player('instrumentFx.d1.drive', 'add');
    add.processPatternRow(16);
    expect(sent().at(-1)?.[1].parameters.drive).toBeGreaterThan(0.1);
    add.releaseLanes();
    expect(sent().at(-1)?.[1].parameters.drive).toBe(0.1);
  });

  it('an instrument with a lane shares no slot with one that has the same effects', () => {
    const instruments = [lead(dist('a')), { ...lead(dist('b')), id: 2 }];
    const groups = (parameter: string): number[][] => groupInstrumentEffects(instruments, [], () => true,
      instrumentFxWithLanes([{ parameter, points: [{}] }])).map((g) => g.ids);
    expect(groups('tb303.cutoff')).toEqual([[1, 2]]);
    expect(groups('instrumentFx.b.drive')).toEqual([[1], [2]]);
  });
});
