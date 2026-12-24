/**
 * A channel's filter lane has the same range as the MIDI filter knob: 0 is full high-pass, 0.5 is off, 1 is full
 * low-pass. The lane value went into the filter manager (-1..+1) as it was, so 0.5 closed the low-pass half way.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';

const setPosition = vi.hoisted(() => vi.fn());

vi.mock('@/engine/wholeSongAutomation', () => ({ applyWholeSongAutomation: () => false }));
vi.mock('@/engine/automation/laneBase', () => ({ readLaneBase: () => null }));
vi.mock('@/engine/pitchWheel', () => ({ applyPitchWheel: () => {}, applyAftertouch: () => {} }));
vi.mock('@/engine/ToneEngine', () => ({ getToneEngine: () => ({ instruments: new Map() }) }));
vi.mock('@/engine/ChannelFilterManager', () => ({
  getChannelFilterManager: () => ({
    setPosition,
    setResonance: vi.fn(),
    // The MIDI route sets every channel; here there is one.
    setAll: (_param: string, value: number) => setPosition(0, value),
  }),
}));

import { AutomationPlayer } from '../AutomationPlayer';
import { getManualOverrideManager } from '../ManualOverrideManager';
import { routeParameterToEngine } from '@/midi/performance/parameterRouter';
import type { AutomationCurve } from '@/types/automation';
import type { Pattern } from '@/types/tracker';

const PARAMETER = 'mixer.filterPosition';

function playLane(value: number): void {
  const curve = {
    id: 'c', patternId: 'p', channelIndex: 0, parameter: PARAMETER, mode: 'curve', interpolation: 'linear', enabled: true,
    points: [{ row: 0, value }, { row: 3, value }],
  } as unknown as AutomationCurve;
  const player = new AutomationPlayer();
  player.setPattern({ id: 'p', name: 'P', length: 4, channels: [{ id: 'ch0', name: 'ch0', instrumentId: 1, rows: Array.from({ length: 4 }, () => ({ note: 0, instrument: 0, volume: 0, effTyp: 0, eff: 0, effTyp2: 0, eff2: 0 })) }] } as unknown as Pattern);
  player.setAutomationData({ p: { 0: { [PARAMETER]: curve } } });
  player.processPatternRow(0);
}

describe('a channel filter lane has the range of the MIDI filter knob', () => {
  beforeEach(() => {
    setPosition.mockClear();
    getManualOverrideManager().clearAll(); // the knob turn of the case before holds the lane off for a moment
  });

  it.each([[0, -1], [0.5, 0], [1, 1]])('lane %s sets position %s, as the knob does', (value, position) => {
    playLane(value);
    expect(setPosition.mock.calls).toEqual([[0, position]]);
    setPosition.mockClear();
    routeParameterToEngine(PARAMETER, value);
    expect(setPosition.mock.calls).toEqual([[0, position]]);
  });
});
