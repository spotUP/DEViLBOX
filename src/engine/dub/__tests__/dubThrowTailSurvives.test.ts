/**
 * Owner 2026-12-05, AutoDub on rumors riddim with the tapeDelay engine:
 * "i dont hear any skanks echoing out", and "there is an audio gap when i
 * switch tape delay type or persona while playing".
 *
 * 1. A throw's feedback boost must outlive the action releasers: the
 *    mini-drain zeroed the echo feedback the moment the last releaser fired,
 *    which cut every skank throw (an onsetThrow, no releaser) to one repeat.
 * 2. A settings write during a throw keeps the boost on top of the knob.
 * 3. An engine or preset switch never mutes the master insert (the dry mix).
 * 4. An engine or preset switch never mutes the wet return: the old engine
 *    crossfades into the new one instead of a 400 ms hole.
 */
import { describe, it, expect, vi, beforeAll, afterAll } from 'vitest';
import { loadDubBus, makeDubBusRig, releaseDubBusRigClock } from '@/test/audio/dubBusRig';

beforeAll(async () => { await loadDubBus(); }, 400_000);
afterAll(() => releaseDubBusRigClock());

interface BusInternals {
  echo: { setIntensity: (v: number) => void; setIntensityInstant: (v: number) => void };
  _miniDrainIfIdle: () => void;
  _warmupMute: (s?: number) => void;
  masterInsertActive: boolean;
  masterInsertEnvelope: GainNode;
  return_: { gain: ParamLike };
  input: { gain: ParamLike };
  spring: { wetGain: { gain: ParamLike }; unmuteOutput: (s?: number) => void };
}

interface ParamLike {
  value: number;
  setValueAtTime: (v: number, t: number) => unknown;
  linearRampToValueAtTime: (v: number, t: number) => unknown;
}

/** Record every write of 0 to a gain param, except a pin of the value already
 *  sounding (the rig's frozen clock reads a held level as 0, so a pin is not a mute). */
function recordZeroWrites(param: ParamLike): string[] {
  const zeroes: string[] = [];
  for (const name of ['setValueAtTime', 'linearRampToValueAtTime'] as const) {
    const orig = param[name].bind(param);
    vi.spyOn(param, name).mockImplementation((v: number, t: number) => {
      const pin = name === 'setValueAtTime' && v === param.value;
      if (v === 0 && !pin) zeroes.push(new Error().stack ?? '');
      return orig(v, t);
    });
  }
  return zeroes;
}

describe('skank throw tail and live switches', () => {
  it('mini-drain leaves a running throw boost alone', async () => {
    const rig = await makeDubBusRig(1);
    rig.bus.setSettings({ enabled: true, echoEngine: 'tapeDelay', echoIntensity: 0.38 });
    vi.advanceTimersByTime(2000);
    const bus = rig.bus as unknown as BusInternals;
    const set = vi.spyOn(bus.echo, 'setIntensity');
    const instant = vi.spyOn(bus.echo, 'setIntensityInstant');
    const last = () => set.mock.calls[set.mock.calls.length - 1][0];

    rig.bus.modulateFeedback(0.12, 1500);
    bus._miniDrainIfIdle(); // an unrelated move's releaser fires mid-tail
    expect(instant).not.toHaveBeenCalled();
    expect(last()).toBeCloseTo(0.5, 5);

    rig.bus.setSettings({ echoIntensity: 0.4 }); // persona/knob write mid-tail
    expect(last()).toBeCloseTo(0.52, 5);

    vi.advanceTimersByTime(1600);
    expect(last()).toBeCloseTo(0.4, 5);
  }, 120_000);

  it('engine and preset switches keep the master insert open', async () => {
    const rig = await makeDubBusRig(1);
    rig.bus.setSettings({ enabled: true, echoEngine: 'tapeDelay' });
    vi.advanceTimersByTime(2000);
    const bus = rig.bus as unknown as BusInternals;
    bus.masterInsertActive = true;
    const env = vi.spyOn(bus.masterInsertEnvelope.gain, 'setValueAtTime');

    rig.bus.setSettings({ echoEngine: 'spaceEcho' });
    bus._warmupMute(0.15);
    vi.advanceTimersByTime(2000);
    const zeroes = env.mock.calls.filter(([v]) => v === 0);
    console.log(`[dub-swap] master insert zero writes: ${zeroes.length}`);
    expect(zeroes).toHaveLength(0);
  }, 120_000);

  it('engine and preset switches keep the wet return open', async () => {
    const rig = await makeDubBusRig(1);
    rig.bus.setSettings({ enabled: true, echoEngine: 'tapeDelay', returnGain: 0.9 });
    vi.advanceTimersByTime(2000);
    const bus = rig.bus as unknown as BusInternals;
    const zeroes = recordZeroWrites(bus.return_.gain);

    rig.bus.setSettings({ echoEngine: 'spaceEcho' });
    vi.advanceTimersByTime(1000);
    rig.bus.setSettings({ echoEngine: 'tapeDelay' });
    bus._warmupMute(0.15);
    vi.advanceTimersByTime(2000);
    console.log(`[dub-swap] return zero writes: ${zeroes.length}`);
    expect(zeroes).toHaveLength(0);
  }, 120_000);

  it('a chain-order change (Perry persona) keeps the return and the input open', async () => {
    const rig = await makeDubBusRig(1);
    rig.bus.setSettings({ enabled: true, echoEngine: 'tapeDelay', returnGain: 0.9, chainOrder: 'echoSpring' });
    vi.advanceTimersByTime(2000);
    const bus = rig.bus as unknown as BusInternals;
    const ret = recordZeroWrites(bus.return_.gain);
    const inp = recordZeroWrites(bus.input.gain);

    rig.bus.setSettings({ chainOrder: 'springEcho' });
    vi.advanceTimersByTime(30); // a second reorder inside the crossfade
    rig.bus.setSettings({ chainOrder: 'parallel' });
    vi.advanceTimersByTime(2000);
    console.log(`[dub-order] return zero writes: ${ret.length}, input zero writes: ${inp.length}`);
    expect(ret).toHaveLength(0);
    expect(inp).toHaveLength(0);
  }, 120_000);

  it('a preset switch ramps the spring output back in, never steps it', async () => {
    const rig = await makeDubBusRig(1);
    rig.bus.setSettings({ enabled: true, echoEngine: 'tapeDelay' });
    vi.advanceTimersByTime(2000);
    const bus = rig.bus as unknown as BusInternals;
    const unmute = vi.spyOn(bus.spring, 'unmuteOutput');
    const ramp = vi.spyOn(bus.spring.wetGain.gain, 'linearRampToValueAtTime');

    bus._warmupMute(0.15);
    vi.advanceTimersByTime(2000);
    expect(unmute).toHaveBeenCalledTimes(1);
    expect(unmute.mock.calls[0][0]).toBeGreaterThan(0.1);
    // One ramp down (mute), then a ramp up to a non-zero wet level (unmute).
    const targets = ramp.mock.calls.map(([v]) => v);
    expect(targets[0]).toBe(0);
    expect(targets[targets.length - 1]).toBeGreaterThan(0);
  }, 120_000);
});
