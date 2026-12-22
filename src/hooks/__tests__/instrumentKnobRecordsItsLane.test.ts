/**
 * Turning an instrument knob while recording wrote no lane: nothing ever told the override manager that a knob moved,
 * and its recorder wrote to the first channel instead of the one that plays the instrument.
 */
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { cleanup, renderHook } from '@testing-library/react';
import { useAutomationRecording } from '@hooks/useAutomationRecording';
import { useAutomationStore, useTrackerStore } from '@stores';
import { useInstrumentStore } from '@stores/useInstrumentStore';
import { useTransportStore } from '@stores/useTransportStore';
import { getManualOverrideManager } from '@engine/ManualOverrideManager';
import { routeParameterToEngine } from '@/midi/performance/parameterRouter';
import type { InstrumentConfig } from '@typedefs/instrument';

const synth = (id: number, decay = 200): InstrumentConfig => ({
  id, name: `S${id}`, type: 'synth', synthType: 'Synth', effects: [], volume: -12, pan: 0,
  oscillator: { type: 'sawtooth', detune: 0, octave: 0 }, envelope: { attack: 10, decay, sustain: 50, release: 300 },
} as unknown as InstrumentConfig);

const lanes = () => useAutomationStore.getState().curves.filter((c) => c.patternId === 'knob');

beforeEach(() => {
  useInstrumentStore.setState({ instruments: [synth(1), synth(2)], currentInstrumentId: 2 });
  useTrackerStore.setState({
    patterns: [{ id: 'knob', channels: [{ instrumentId: 1, rows: [] }, { instrumentId: null, rows: [{ instrument: 2 }] }] }],
    currentPatternIndex: 0,
  } as unknown as Partial<ReturnType<typeof useTrackerStore.getState>>);
  useTransportStore.setState({ isPlaying: true, currentRow: 4 });
  useAutomationStore.setState({ curves: [] });
  getManualOverrideManager().clearAll?.();
});
afterEach(() => { cleanup(); useAutomationStore.getState().setRecordMode(false); });

describe('an instrument knob turned during playback', () => {
  it('records a lane on the channel that plays the instrument, and its lane stands down', () => {
    useAutomationStore.getState().setRecordMode(true);
    renderHook(() => useAutomationRecording());
    useInstrumentStore.setState({ instruments: [synth(1), synth(2, 1000)] });
    expect(lanes().map((c) => [c.channelIndex, c.parameter])).toEqual([[1, 'polysynth.envelope.decay']]);
    expect(lanes()[0].points[0].row).toBe(4);
    expect(lanes()[0].points[0].value).toBeCloseTo(0.5, 3);
    const manager = getManualOverrideManager();
    expect(manager.isOverridden('polysynth.envelope.decay', 2)).toBe(true);
    expect(manager.isOverridden('polysynth.envelope.decay', 1)).toBe(false);
  });

  it('records nothing for a loaded preset or without record armed', () => {
    renderHook(() => useAutomationRecording());
    useInstrumentStore.setState({ instruments: [synth(1), synth(2, 1000)] });
    expect(lanes()).toEqual([]);
    useAutomationStore.getState().setRecordMode(true);
    useInstrumentStore.setState({ instruments: [synth(1), { ...synth(2, 500), name: 'Preset' }] });
    expect(lanes()).toEqual([]);
  });

  it('a MIDI knob on a Tone.js synth turns the editor knob, and two in one frame both land', async () => {
    routeParameterToEngine('envelope.decay' as never, 0.5, 2);
    routeParameterToEngine('envelope.sustain' as never, 0.25, 2);
    await new Promise((done) => setTimeout(done, 100));
    expect(useInstrumentStore.getState().instruments[1].envelope).toEqual({ attack: 10, decay: 1000, sustain: 25, release: 300 });
  });
});
