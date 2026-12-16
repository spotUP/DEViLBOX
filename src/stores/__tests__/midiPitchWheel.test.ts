/** The MIDI pitch wheel bends the target instrument's synth; without pitchBend() it stays on the joystick map. */
import { describe, it, expect, vi, beforeEach } from 'vitest';

const live: unknown[] = [];
vi.mock('@/engine/ToneEngine', () => ({
  getToneEngine: () => ({ instancesOf: () => live }),
}));
const routeParameterToEngine = vi.fn();
vi.mock('@/midi/performance/parameterRouter', async (orig) => ({
  ...(await orig<object>()),
  routeParameterToEngine: (...a: unknown[]) => routeParameterToEngine(...a),
}));

describe('MIDI pitch wheel in tracker context', { timeout: 60000 }, () => {
  beforeEach(() => { live.length = 0; });

  it('reaches the synth pitchBend() as -1..1, centre 0', async () => {
    const { routeTrackerPitchWheel } = await import('@/stores/useMIDIStore');
    const { useInstrumentStore } = await import('@/stores/useInstrumentStore');
    const state = useInstrumentStore.getState();
    state.setCurrentInstrument(state.createInstrument({ synthType: 'DX7' } as never));
    const synth = { pitchBend: vi.fn() };
    live.push(synth);
    routeTrackerPitchWheel(8191);
    routeTrackerPitchWheel(0);
    routeTrackerPitchWheel(-8192);
    expect(routeParameterToEngine).not.toHaveBeenCalled();
    expect(synth.pitchBend.mock.calls).toEqual([[1], [0], [-1]]);
  });

  it('falls back to the joystick map when the synth has no pitchBend()', async () => {
    const { routeTrackerPitchWheel, useMIDIStore } = await import('@/stores/useMIDIStore');
    const { JOYSTICK_MAP } = await import('@/midi/knobBanks');
    live.push({});
    const param = JOYSTICK_MAP[useMIDIStore.getState().knobBank]?.x?.param;
    expect(param).toBeDefined();
    routeTrackerPitchWheel(8191);
    expect(routeParameterToEngine).toHaveBeenCalledWith(param, 1);
  });
});
