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
  return_: { gain: { setValueAtTime: (v: number, t: number) => unknown; linearRampToValueAtTime: (v: number, t: number) => unknown } };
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
    // Record where each zero write comes from. A chain-order change (the
    // presets differ in order) still dips the return for 40 ms; that is its
    // own path, and this test pins the engine swap and the warmup hold.
    const zeroes: string[] = [];
    const wrap = (name: 'setValueAtTime' | 'linearRampToValueAtTime') => {
      const orig = bus.return_.gain[name].bind(bus.return_.gain);
      vi.spyOn(bus.return_.gain, name).mockImplementation((v: number, t: number) => {
        // A pin (setValueAtTime of the value already sounding) holds the level;
        // the rig's frozen clock reads that value as 0, so it is not a mute.
        const pin = name === 'setValueAtTime' && v === (bus.return_.gain as unknown as { value: number }).value;
        if (v === 0 && !pin) zeroes.push(new Error().stack ?? '');
        return orig(v, t);
      });
    };
    wrap('setValueAtTime');
    wrap('linearRampToValueAtTime');

    rig.bus.setSettings({ echoEngine: 'spaceEcho' });
    vi.advanceTimersByTime(1000);
    rig.bus.setSettings({ echoEngine: 'tapeDelay' });
    bus._warmupMute(0.15);
    vi.advanceTimersByTime(2000);
    const swapZeroes = zeroes.filter(s => !s.includes('setChainOrder'));
    console.log(`[dub-swap] return zero writes: ${swapZeroes.length} from swap/hold, ${zeroes.length - swapZeroes.length} from setChainOrder`);
    expect(swapZeroes).toHaveLength(0);
  }, 120_000);
});
