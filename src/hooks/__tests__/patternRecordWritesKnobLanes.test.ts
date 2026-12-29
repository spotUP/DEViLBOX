/** The pattern's REC button records knob moves too, through the recorder of automation Record (owner, 2026-12-29). */
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { act, cleanup, renderHook } from '@testing-library/react';
import { useAutomationRecording } from '@hooks/useAutomationRecording';
import { useAutomationStore, useTrackerStore } from '@stores';
import { useAudioStore } from '@stores/useAudioStore';
import { useEditorStore } from '@stores/useEditorStore';
import { useHistoryStore } from '@stores/useHistoryStore';
import { useInstrumentStore } from '@stores/useInstrumentStore';
import { useTransportStore } from '@stores/useTransportStore';
import { getManualOverrideManager } from '@engine/ManualOverrideManager';
import { masterFxLaneFlush } from '@engine/automation/MasterFxAutomationParams';
import type { EffectConfig, InstrumentConfig } from '@typedefs/instrument';

const synth = (decay: number, name = 'S'): InstrumentConfig => ({
  id: 1, name, type: 'synth', synthType: 'Synth', effects: [], volume: -12, pan: 0,
  oscillator: { type: 'sawtooth', detune: 0, octave: 0 }, envelope: { attack: 10, decay, sustain: 50, release: 300 },
} as unknown as InstrumentConfig);
const turnKnob = (decay: number, name?: string) => act(() => useInstrumentStore.setState({ instruments: [synth(decay, name)] }));

const clouds = (parameters: Record<string, number>) =>
  ({ id: 'fx1', type: 'Clouds', enabled: true, wet: 100, parameters }) as unknown as EffectConfig;
const setClouds = (parameters: Record<string, number>) => act(() => useAudioStore.setState({ masterEffects: [clouds(parameters)] }));
const CLOUDS = { position: 0.3, size: 0.5, density: 0.8, texture: 0.3 };

const rec = (recordMode: boolean) => act(() => useEditorStore.setState({ recordMode }));
const automationRecord = (on: boolean) => act(() => useAutomationStore.getState().setRecordMode(on));
const lanes = () => useAutomationStore.getState().curves.map((c) => [c.channelIndex, c.parameter, c.points.map((p) => p.row)]);

beforeEach(() => {
  useAutomationStore.getState().reset();
  useHistoryStore.getState().clearHistory();
  getManualOverrideManager().clearAll();
  useInstrumentStore.setState({ instruments: [synth(200)], currentInstrumentId: 1 });
  useAudioStore.setState({ masterEffects: [clouds(CLOUDS)] });
  useTrackerStore.setState({
    patterns: [{ id: 'p', length: 64, channels: [{ instrumentId: 1, rows: [] }] }], currentPatternIndex: 0, patternOrder: [0],
  } as unknown as Partial<ReturnType<typeof useTrackerStore.getState>>);
  useTransportStore.setState({ isPlaying: true, currentRow: 4 });
  useEditorStore.setState({ recordMode: false });
  renderHook(() => useAutomationRecording());
});
afterEach(() => {
  cleanup();
  masterFxLaneFlush.active = false;
  useTransportStore.setState({ isPlaying: false });
  useEditorStore.setState({ recordMode: false });
  useAutomationStore.getState().reset();
});

it('REC writes instrument, MIDI and master effect knobs into their lanes, and one undo removes the pass', async () => {
  rec(true);
  turnKnob(1000);
  act(() => getManualOverrideManager().setOverride('mixer.volume', 0.7, 1));
  setClouds({ ...CLOUDS, size: 0.9 });
  expect(lanes()).toEqual([[0, 'polysynth.envelope.decay', [4]], [0, 'mixer.volume', [4]], [-1, 'masterFx.fx1.size', [4]]]);
  act(() => useTransportStore.setState({ isPlaying: false }));
  expect(useHistoryStore.getState().undoStack).toHaveLength(1);
  act(() => { useTrackerStore.getState().undoEdit(); });
  await vi.waitFor(() => expect(lanes()).toEqual([]));
});

it('writes nothing with REC off, or with REC on while the song is stopped', () => {
  turnKnob(1000);
  setClouds({ ...CLOUDS, size: 0.9 });
  rec(true);
  act(() => useTransportStore.setState({ isPlaying: false }));
  turnKnob(500);
  setClouds(CLOUDS);
  expect(lanes()).toEqual([]);
  act(() => useTransportStore.setState({ isPlaying: true }));
  rec(false);
  turnKnob(1000);
  expect(lanes()).toEqual([]);
});

it('does not record a lane that writes its value back, an instrument preset or an effect preset', () => {
  rec(true);
  masterFxLaneFlush.active = true;
  setClouds({ ...CLOUDS, size: 0.9 });
  masterFxLaneFlush.active = false;
  turnKnob(1000, 'Preset');
  setClouds({ position: 0.1, size: 0.1, density: 0.2, texture: 0.9 });
  expect(lanes()).toEqual([]);
  automationRecord(true); // automation Record draws an effect preset, as it did before
  setClouds(CLOUDS);
  expect(lanes()).toHaveLength(4);
});

it('one of the two buttons going off does not end the pass of the other', () => {
  rec(true);
  automationRecord(true);
  turnKnob(1000);
  automationRecord(false);
  expect(useHistoryStore.getState().undoStack).toHaveLength(0);
  act(() => useTransportStore.setState({ currentRow: 8 }));
  turnKnob(500);
  expect(lanes()).toEqual([[0, 'polysynth.envelope.decay', [4, 8]]]);
  rec(false);
  expect(useHistoryStore.getState().undoStack).toHaveLength(1);
});
