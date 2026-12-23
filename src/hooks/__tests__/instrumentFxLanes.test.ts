/** Lanes of an instrument's own effects: picked, recorded from the knob, saved and loaded, named after the effect is gone. */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, renderHook } from '@testing-library/react';
import { useAutomationRecording } from '@hooks/useAutomationRecording';
import { getAutomatableParamsForChannel, toggleChannelAutomationParam, useChannelAutomationParams } from '@hooks/useChannelAutomationParams';
import { useAutomationStore, useTrackerStore } from '@stores';
import { useInstrumentStore } from '@stores/useInstrumentStore';
import { useTransportStore } from '@stores/useTransportStore';
import { getManualOverrideManager } from '@engine/ManualOverrideManager';
import { readLaneBase } from '@engine/automation/laneBase';
import { laneLabel } from '@/lib/automation/laneNames';
import type { EffectConfig, InstrumentConfig } from '@typedefs/instrument';

// Loading instruments reaches the audio engine, which jsdom has no context for.
vi.mock('@engine/ToneEngine', () => {
  const engine = new Proxy({ instruments: new Map(), instancesOf: () => [] } as Record<string | symbol, unknown>,
    { get: (own, key) => (key in own ? own[key] : () => undefined) });
  return { getToneEngine: () => engine };
});

const fx = (id: string, type: string, parameters: Record<string, number>): EffectConfig => (
  { id, category: 'tonejs', type, enabled: true, wet: 40, parameters } as unknown as EffectConfig);
const lead = (effects: EffectConfig[]): InstrumentConfig => ({
  id: 1, name: 'Lead', type: 'synth', synthType: 'Synth', effects, volume: -12, pan: 0,
  oscillator: { type: 'sawtooth', detune: 0, octave: 0 }, envelope: { attack: 10, decay: 200, sustain: 50, release: 300 },
} as unknown as InstrumentConfig);
const chain = (drive = 0.4): EffectConfig[] => [fx('d1', 'Distortion', { drive }), fx('r1', 'Reverb', { decay: 1.5, preDelay: 0.01 }), fx('d2', 'Distortion', { drive: 0 })];
const DRIVE = 'instrumentFx.d1.drive';
const lanes = () => useAutomationStore.getState().curves;

beforeEach(() => {
  useInstrumentStore.setState({ instruments: [lead(chain())], currentInstrumentId: 1 });
  useTrackerStore.setState({
    patterns: [{ id: 'fx', channels: [{ instrumentId: 1, rows: [] }] }], currentPatternIndex: 0,
  } as unknown as Partial<ReturnType<typeof useTrackerStore.getState>>);
  useTransportStore.setState({ isPlaying: true, currentRow: 4 });
  useAutomationStore.setState({ curves: [] });
  getManualOverrideManager().clearAll();
});
afterEach(() => { cleanup(); useAutomationStore.getState().setRecordMode(false); });

describe('lanes of instrument effects', () => {
  it('are offered with the knob names, without the knobs that rebuild the effect', () => {
    const names = getAutomatableParamsForChannel(0, 0).filter((p) => p.key.startsWith('instrumentFx.')).map((p) => p.name);
    expect(names).toEqual(['Distortion (Slot 1): Drive', 'Distortion (Slot 1): Mix', 'Reverb: Mix', 'Distortion (Slot 3): Drive', 'Distortion (Slot 3): Mix']);
  });

  it('start where the knob stands when picked', () => {
    toggleChannelAutomationParam(0, 'fx', DRIVE);
    expect(lanes()[0]).toMatchObject({ channelIndex: 0, parameter: DRIVE });
    expect(lanes()[0].points[0].value).toBeCloseTo(0.4, 5);
  });

  it('are recorded from the knob, and a new effect chain records nothing', () => {
    useAutomationStore.getState().setRecordMode(true);
    renderHook(() => useAutomationRecording());
    useInstrumentStore.setState({ instruments: [lead(chain(0.75))] });
    expect(lanes().map((c) => [c.channelIndex, c.parameter, c.points[0].row])).toEqual([[0, DRIVE, 4]]);
    expect(lanes()[0].points[0].value).toBeCloseTo(0.75, 5);
    expect(getManualOverrideManager().isOverridden(DRIVE, 1)).toBe(true);
    useInstrumentStore.setState({ instruments: [lead([fx('n1', 'Distortion', { drive: 1 })])] });
    expect(lanes()).toHaveLength(1);
  });

  it('survive save and reload on the same effect', async () => {
    const store = useAutomationStore.getState();
    store.addPoint(store.addCurve('fx', 0, DRIVE), 8, 0.6);
    const saved = JSON.parse(JSON.stringify({ curves: lanes(), instruments: useInstrumentStore.getState().instruments }));
    store.reset();
    useInstrumentStore.setState({ instruments: [] });
    useInstrumentStore.getState().loadInstruments(saved.instruments, { skipPreload: true });
    await vi.waitFor(() => expect(useInstrumentStore.getState().instruments).toHaveLength(1));
    useAutomationStore.getState().loadCurves(saved.curves);
    const loaded = lanes().find((c) => c.parameter === DRIVE)!;
    expect(loaded.points.map((p) => [p.row, p.value])).toEqual([[8, 0.6]]);
    expect(readLaneBase(loaded.parameter, 0, 1)).toBeCloseTo(0.4, 5);
    expect(laneLabel(loaded.parameter)).toBe('Distortion: Drive');
  });

  it('say the effect is missing once it is removed, and never show another effect', () => {
    const store = useAutomationStore.getState();
    store.addPoint(store.addCurve('fx', 0, DRIVE), 0, 0.6);
    useInstrumentStore.setState({ instruments: [lead(chain().slice(1))] });
    expect(readLaneBase(DRIVE, 0, 1)).toBeNull();
    expect(laneLabel(DRIVE)).toBe('Effect Missing: Drive');
    const { groups } = renderHook(() => useChannelAutomationParams(0)).result.current;
    expect(groups.find((g) => g.label === 'Effect Missing')?.params.map((p) => p.key)).toEqual([DRIVE]);
    expect(groups.find((g) => g.label === 'Distortion')?.params.map((p) => p.key)).toEqual(['instrumentFx.d2.drive', 'instrumentFx.d2.wet']);
  });
});
