/**
 * Master effect lanes keep playing while AutoDub performs.
 *
 * The AutoDub gate in processPatternRow skips global (-1) curves so recorded
 * dub moves do not fight the live performer. It used to skip every global
 * curve, which silenced master effect lanes (EQ sweeps) whenever AutoDub was
 * on. Only non-masterFx global curves may be skipped.
 */
import { describe, it, expect, vi, afterEach } from 'vitest';

const routeSpy = vi.fn();
const rampSpy = vi.fn();
vi.mock('@/midi/performance/parameterRouter', () => ({
  routeParameterToEngine: (param: string, value: number) => routeSpy(param, value),
  rampMasterFxParameter: (param: string, from: number, to: number) => rampSpy(param, from, to),
  DUB_MOVE_KINDS: {} as Record<string, 'trigger' | 'hold'>,
}));
vi.mock('@/engine/ManualOverrideManager', () => ({
  getManualOverrideManager: () => ({ isOverridden: () => false }),
}));
vi.mock('@/engine/ToneEngine', () => ({
  getToneEngine: () => ({ instruments: new Map() }),
}));
vi.mock('@/engine/ChannelFilterManager', () => ({
  getChannelFilterManager: () => ({ setPosition: vi.fn(), setResonance: vi.fn() }),
}));

import { AutomationPlayer } from '../AutomationPlayer';
import type { AutomationCurve } from '@/types/automation';

function globalCurve(parameter: string): AutomationCurve {
  return {
    id: `curve-${parameter}`, patternId: 'p0', channelIndex: -1, parameter,
    mode: 'curve', interpolation: 'linear', enabled: true,
    points: [{ row: 0, value: 0 }, { row: 16, value: 1 }],
  };
}

afterEach(() => {
  delete (globalThis as { __devilboxDubStore?: unknown }).__devilboxDubStore;
  routeSpy.mockClear();
  rampSpy.mockClear();
});

describe('AutomationPlayer AutoDub gate', () => {
  it('ramps master effect lanes but skips other global curves while AutoDub is on', () => {
    (globalThis as { __devilboxDubStore?: unknown }).__devilboxDubStore = {
      getState: () => ({ autoDubEnabled: true }),
    };
    const player = new AutomationPlayer();
    player.setAutomationData({
      p0: { [-1]: {
        'masterFx.fx1.b1Gain': globalCurve('masterFx.fx1.b1Gain'),
        'dub.echoWet': globalCurve('dub.echoWet'),
      } },
    });
    player.setPattern({
      id: 'p0', name: 'Test', length: 32,
      channels: [{ id: 'ch0', name: 'Ch 1', rows: Array.from({ length: 32 }, () => ({
        note: 0, instrument: 0, volume: 0, effTyp: 0, eff: 0, effTyp2: 0, eff2: 0,
      })) }],
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
    } as any);

    player.processPatternRow(8, { time: 0, duration: 0.1 });

    expect(rampSpy).toHaveBeenCalledTimes(1);
    expect(rampSpy.mock.calls[0][0]).toBe('masterFx.fx1.b1Gain');
    expect(rampSpy.mock.calls[0][1]).toBeCloseTo(0.5);
    expect(routeSpy).not.toHaveBeenCalledWith('dub.echoWet', expect.anything());
  });
});
