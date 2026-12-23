/**
 * The CLUB button off takes the room out of the graph.
 *
 * Switching it off only faded the wet sound: a 2.5 s convolution of the whole
 * mix then ran unheard until the page was closed (EFFECT-CHAIN-FAST, 2026-12-23).
 */
import { describe, it, expect, afterAll } from 'vitest';
import { makeDubBusRig, releaseDubBusRigClock } from '@/test/audio/dubBusRig';

afterAll(releaseDubBusRigClock);

describe('the CLUB button', () => {
  it('feeds the room only while it is on', async () => {
    const rig = await makeDubBusRig(2);
    const dry = rig.node('masterConvolverDry');
    const fed = new Set<unknown>();
    const connect = dry.connect.bind(dry) as (to: AudioNode) => AudioNode;
    const disconnect = dry.disconnect.bind(dry) as (to: AudioNode) => void;
    dry.connect = ((to: AudioNode) => { fed.add(to); return connect(to); }) as typeof dry.connect;
    dry.disconnect = ((to: AudioNode) => { fed.delete(to); disconnect(to); }) as typeof dry.disconnect;
    const at: number[] = [];
    await rig.render([
      { at: 0.1, run: () => rig.bus.setClubSim(true) },
      { at: 0.4, run: () => { at.push(fed.size); rig.bus.setClubSim(false); } },
      { at: 0.5, run: () => { at.push(fed.size); rig.bus.setClubSim(true); } }, // back on inside the fade
      { at: 1.0, run: () => { at.push(fed.size); rig.bus.setClubSim(false); } },
      { at: 1.6, run: () => { at.push(fed.size); } },
    ]);
    expect(at).toEqual([1, 1, 1, 0]);
  }, 60000);
});
