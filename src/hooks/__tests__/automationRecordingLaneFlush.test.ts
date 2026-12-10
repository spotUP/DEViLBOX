/**
 * Lane playback writes master effect values into the store on stop and seek
 * (flushMasterFxLaneValues). The stop flush runs before the transport reports
 * stopped, the seek flush while playing, so with record armed those writes
 * would be recorded back as Global lane points. They run under
 * masterFxLaneFlush and must be ignored; a real knob move must still record.
 */
import { describe, it, expect, afterEach } from 'vitest';
import { renderHook, cleanup } from '@testing-library/react';
import { useAutomationRecording } from '@hooks/useAutomationRecording';
import { useAutomationStore, useTrackerStore } from '@stores';
import { useTransportStore } from '@stores/useTransportStore';
import { useAudioStore } from '@stores/useAudioStore';
import { masterFxLaneFlush } from '@engine/automation/MasterFxAutomationParams';
import type { EffectConfig } from '@typedefs/instrument';

const fx = (frequency: number) =>
  ({ id: 'fx1', type: 'Filter', enabled: true, wet: 100, parameters: { frequency } }) as unknown as EffectConfig;

function setFrequency(frequency: number) {
  useAudioStore.setState({ masterEffects: [fx(frequency)] });
}

const laneCurves = () => useAutomationStore.getState().curves.filter((c) => c.channelIndex === -1);

afterEach(() => {
  cleanup();
  masterFxLaneFlush.active = false;
  useAutomationStore.getState().setRecordMode(false);
});

describe('recording ignores lane flush writes', () => {
  it('records a knob move but not a lane flush while playback reports playing', () => {
    useAudioStore.setState({ masterEffects: [fx(1000)] });
    useTrackerStore.setState({ patterns: [{ id: 'p1', channels: [] }], currentPatternIndex: 0 } as unknown as Partial<ReturnType<typeof useTrackerStore.getState>>);
    useTransportStore.setState({ isPlaying: true, currentRow: 4 });
    useAutomationStore.getState().setRecordMode(true);
    renderHook(() => useAutomationRecording());
    const before = laneCurves().length;

    masterFxLaneFlush.active = true;
    setFrequency(2000);
    masterFxLaneFlush.active = false;
    expect(laneCurves().length).toBe(before);

    setFrequency(3000);
    const curve = laneCurves().find((c) => c.parameter === 'masterFx.fx1.frequency');
    expect(curve?.points.some((p) => p.row === 4)).toBe(true);
  });
});
