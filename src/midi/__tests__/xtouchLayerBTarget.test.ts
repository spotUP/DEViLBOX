/**
 * T23: X-Touch Layer B row 1 (notes 71-77) plays the per-channel dub ops on the
 * channel your hand is on, exactly as the deck's op panel does.
 *
 * The bug: the router passed channelId undefined to DubRouter.fire, and every
 * per-channel op returns null on that, so the buttons did nothing.
 */
import { describe, it, expect, beforeEach, vi } from 'vitest';

const fire = vi.fn<(moveId: string, channelId: number | undefined, params?: unknown, source?: string) => { dispose: () => void } | null>();
vi.mock('../../engine/dub/DubRouter', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../engine/dub/DubRouter')>()),
  fire: (...a: Parameters<typeof fire>) => fire(...a),
}));

// parameterRouter first: DubRouter.ts imports it statically, so loading it from inside the mock's
// importOriginal would bind its lazy import('DubRouter') to the real module and bypass the mock.
import { routeParameterToEngine } from '../performance/parameterRouter';
import '../../engine/dub/DubRouter'; // load once up front, as the app does; a cold lazy load can outlast any fixed wait
import { useDubStore } from '../../stores/useDubStore';
import { useTrackerStore } from '../../stores/useTrackerStore';

const settle = () => new Promise(r => setTimeout(r, 30));
// The router fires after an async import, so assertions poll instead of trusting a fixed sleep.
const eventually = (check: () => void) => vi.waitFor(check, { timeout: 5000, interval: 10 });
const press = async (param: string) => { routeParameterToEngine(param, 1); await settle(); };
const release = async (param: string) => { routeParameterToEngine(param, 0); await settle(); };
const firedChannels = (moveId: string) => fire.mock.calls.filter(c => c[0] === moveId).map(c => c[1]);

describe('Layer B per-channel ops aim at the touched channel', () => {
  beforeEach(async () => {
    fire.mockReset();
    fire.mockImplementation(() => ({ dispose: vi.fn() }));
    useDubStore.getState().clearOpTarget();
    useTrackerStore.setState({
      patterns: [{ channels: [{}, {}, {}, {}] }] as unknown as ReturnType<typeof useTrackerStore.getState>['patterns'],
      currentPatternIndex: 0,
    });
    // Reset edge state left by an earlier test.
    for (const p of ['dub.channelThrow', 'dub.bassEmphasis', 'dub.springSlam']) routeParameterToEngine(p, 0);
    await settle();
  });

  it('touch fader 3 then note 71 fires channelThrow on channel index 2 only', async () => {
    useDubStore.getState().touchOpTarget(2);
    await press('dub.channelThrow');
    await eventually(() => expect(firedChannels('channelThrow')).toEqual([2]));
  });

  it('no touch fires on every visible channel, like the on-screen panel', async () => {
    await press('dub.channelThrow');
    await eventually(() => expect(firedChannels('channelThrow')).toEqual([0, 1, 2, 3]));
  });

  it('a target past the channel count falls back to every channel', async () => {
    useDubStore.getState().touchOpTarget(9);
    await press('dub.channelThrow');
    await eventually(() => expect(firedChannels('channelThrow')).toEqual([0, 1, 2, 3]));
  });

  it('releasing a held op disposes every per-channel handle', async () => {
    const disposers = [vi.fn(), vi.fn(), vi.fn(), vi.fn()];
    let i = 0;
    fire.mockImplementation(() => ({ dispose: disposers[i++] }));
    await press('dub.bassEmphasis');
    await eventually(() => expect(firedChannels('bassEmphasis')).toEqual([0, 1, 2, 3]));
    await release('dub.bassEmphasis');
    await eventually(() => { for (const d of disposers) expect(d).toHaveBeenCalledTimes(1); });
  });

  it('an explicit .chN and a global move are not re-aimed', async () => {
    useDubStore.getState().touchOpTarget(2);
    await press('dub.channelThrow.ch1');
    await press('dub.springSlam');
    await eventually(() => expect(firedChannels('channelThrow')).toEqual([1]));
    await eventually(() => expect(firedChannels('springSlam')).toEqual([undefined]));
  });

  it('a lane event with no channel is passed through unchanged', async () => {
    routeParameterToEngine('dub.channelThrow', 1, undefined, 'lane');
    await settle();
    await eventually(() => expect(firedChannels('channelThrow')).toEqual([undefined]));
  });
});
