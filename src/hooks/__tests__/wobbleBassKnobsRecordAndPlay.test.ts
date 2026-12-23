/**
 * Most Wobble Bass knobs had no lane name: turned while recording, they recorded nothing. Each knob of the panel and
 * of the editor is turned here during playback, and its lane must give the synth the same value back.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, renderHook } from '@testing-library/react';
import { useAutomationRecording } from '@hooks/useAutomationRecording';
import { laneTargetNote } from '@hooks/useChannelAutomationParams';
import { useAutomationStore, useTrackerStore } from '@stores';
import { useHistoryStore } from '@stores/useHistoryStore';
import { useInstrumentStore } from '@stores/useInstrumentStore';
import { useTransportStore } from '@stores/useTransportStore';
import { getManualOverrideManager } from '@engine/ManualOverrideManager';
import { holdToneParameter, releaseToneParameters } from '@engine/tone/SynthParameterUpdates';
import { WOBBLE_BASS_LAYOUT } from '@/constants/synthLayouts/wobbleBass';
import { WOBBLE_SYNC_STEPS } from '@/lib/automation/laneSteps';
import { laneValueText } from '@/lib/automation/laneNames';
import { laneValueAtRow, type LaneInfo } from '@/lib/automation/laneSnapshot';
import { getNKSParametersForSynth } from '@/midi/performance/synthParameterMaps';
import { DEFAULT_WOBBLE_BASS, type InstrumentConfig, type WobbleBassConfig } from '@typedefs/instrument';

type Node = Record<string, unknown>;
const read = (config: unknown, path: string): unknown => path.split('.').reduce<unknown>((n, k) => (n as Node)[k], config);
const turned = (config: WobbleBassConfig, path: string, value: unknown): WobbleBassConfig => {
  const [section, key] = path.split('.') as [keyof WobbleBassConfig, string];
  return { ...config, [section]: { ...(config[section] as object), [key]: value } };
};
const bass = (wobbleBass: WobbleBassConfig): InstrumentConfig =>
  ({ id: 1, name: 'Bass', type: 'synth', synthType: 'WobbleBass', effects: [], volume: -12, pan: 0, wobbleBass }) as unknown as InstrumentConfig;

/** Knobs only the full editor shows, with their range. */
const EDITOR_ONLY: Array<[string, number, number]> = [
  ['unison.stereoSpread', 0, 100], ['filter.keyTracking', 0, 100], ['wobbleLFO.phase', 0, 360], ['fm.envelope', 0, 100],
  ['wobbleLFO.fmAmount', 0, 100], ['distortion.tone', 0, 100], ['wobbleLFO.pitchAmount', 0, 100], ['formant.lfoAmount', 0, 100],
];
const layoutKnobs = WOBBLE_BASS_LAYOUT.tabs!.flatMap((t) => t.sections).flatMap((s) => s.controls)
  .flatMap((c) => (c.type === 'knob' && !c.key.startsWith('~') ? [[c.key, c.min, c.max] as [string, number, number]] : []));
const knobs = [...new Map([...layoutKnobs, ...EDITOR_ONLY].map((k) => [k[0], k])).values()];

const lanes = () => useAutomationStore.getState().curves;
const setBass = (config: WobbleBassConfig) => act(() => useInstrumentStore.setState({ instruments: [bass(config)] }));

beforeEach(() => {
  useAutomationStore.getState().reset();
  useHistoryStore.getState().clearHistory();
  getManualOverrideManager().clearAll?.();
  useInstrumentStore.setState({ instruments: [bass(DEFAULT_WOBBLE_BASS)], currentInstrumentId: 1 });
  useTrackerStore.setState({
    patterns: [{ id: 'p', length: 64, channels: [{ instrumentId: 1, rows: [] }, { instrumentId: 9, rows: [] }, { instrumentId: null, rows: [{ instrument: 1 }] }] }],
    currentPatternIndex: 0, patternOrder: [0],
  } as unknown as Partial<ReturnType<typeof useTrackerStore.getState>>);
  useTransportStore.setState({ isPlaying: true, currentRow: 4 });
  useAutomationStore.getState().setRecordMode(true);
});
afterEach(() => { cleanup(); useTransportStore.setState({ isPlaying: false }); useAutomationStore.getState().reset(); });

describe('Wobble Bass knobs in a lane', () => {
  it.each(knobs)('%s records on both channels, plays back the same value and is one undo', (path, min, max) => {
    renderHook(() => useAutomationRecording());
    for (const place of [0, 0.3, 1]) {
      let value = min + place * (max - min);
      if (path === 'unison.voices') value = Math.round(value);
      if (read(useInstrumentStore.getState().instruments[0].wobbleBass, path) === value) continue;
      const start = useInstrumentStore.getState().instruments[0];
      setBass(turned(start.wobbleBass!, path, value));
      const recorded = lanes();
      expect(recorded.map((c) => c.channelIndex)).toEqual([0, 2]);
      const applyConfig = vi.fn();
      const instance = { applyConfig };
      holdToneParameter(instance, start, recorded[0].parameter, recorded[0].points[0].value);
      const played = Number(read(applyConfig.mock.lastCall?.[0], path));
      expect(Math.abs(played - value)).toBeLessThan((max - min) * 1e-4);
      expect(start.wobbleBass).toEqual(turned(start.wobbleBass!, path, read(start.wobbleBass, path)));
      releaseToneParameters(instance, start);
      expect(read(applyConfig.mock.lastCall?.[0], path)).toBe(read(start.wobbleBass, path));
    }
    act(() => useTransportStore.setState({ isPlaying: false }));
    expect(useHistoryStore.getState().undoStack).toHaveLength(1);
  });

  it('the tempo sync records as held steps that read as their name', () => {
    renderHook(() => useAutomationRecording());
    const place = (sync: string) => WOBBLE_SYNC_STEPS.indexOf(sync as never) / 15;
    setBass(turned(DEFAULT_WOBBLE_BASS, 'wobbleLFO.sync', '1/8T'));
    act(() => useTransportStore.setState({ currentRow: 6 }));
    setBass(turned(DEFAULT_WOBBLE_BASS, 'wobbleLFO.sync', '1/16'));
    const [lane] = lanes();
    expect(lane).toMatchObject({ parameter: 'wobblebass.lfo.sync', mode: 'steps' });
    expect(lane.points.map((p) => laneValueText(p.value, lane.parameter))).toEqual(['1/8T', '1/16']);
    expect(useAutomationStore.getState().getValueAtRow(lane.id, 5)).toBeCloseTo(place('1/8T'), 6);
    for (const sync of WOBBLE_SYNC_STEPS) {
      const applyConfig = vi.fn();
      holdToneParameter({ applyConfig }, bass(DEFAULT_WOBBLE_BASS), lane.parameter, place(sync));
      expect(read(applyConfig.mock.lastCall?.[0], 'wobbleLFO.sync')).toBe(sync);
      expect(laneValueText(place(sync), lane.parameter)).toBe(sync);
    }
    useAutomationStore.getState().thinCurve(lane.id);
    expect(lanes()[0].points).toHaveLength(2);
  });

  it('a value between two steps is never shown', () => {
    const lane = { parameter: 'wobblebass.lfo.sync', held: false, value: 0.5, samples: [0, 0, 1, 1] } as unknown as LaneInfo;
    expect(laneValueAtRow(lane, 0)).toBe(0);
  });

  it('the rate lane says that it needs the free setting', () => {
    setBass(turned(DEFAULT_WOBBLE_BASS, 'wobbleLFO.sync', '1/4'));
    expect(laneTargetNote(0, 'wobblebass.lfo.rate')).toContain('Sync is free');
    setBass(turned(DEFAULT_WOBBLE_BASS, 'wobbleLFO.sync', 'free'));
    expect(laneTargetNote(0, 'wobblebass.lfo.rate')).toBeNull();
  });

  it('every parameter has its own place on the performance pages', () => {
    const list = getNKSParametersForSynth('WobbleBass');
    expect(new Set(list.map((p) => `${p.page}/${p.index}`)).size).toBe(list.length);
    expect(new Set(list.map((p) => p.id)).size).toBe(list.length);
    expect(list.every((p) => p.index < 8)).toBe(true);
  });
});
