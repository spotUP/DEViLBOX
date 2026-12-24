/**
 * DEADCTL-UNSETTABLE-STATE: useDJStore.cueMode had no control and no reader, and the
 * split output in DJCueEngine was never called.
 * Invariant: split on = main only in the left channel, cue only in the right, and no
 * second route to the speakers; split off = the plain master route is back.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';

const g = vi.hoisted(() => {
  const edges: Array<[object, object, number]> = [];
  return {
    edges, destination: { name: 'destination' },
    connect: (a: object, b: object, _out = 0, input = 0) => { edges.push([a, b, input]); },
    disconnect: (a: object, b?: object) => {
      for (let i = edges.length - 1; i >= 0; i--) if (edges[i][0] === a && (!b || edges[i][1] === b)) edges.splice(i, 1);
    },
  };
});
vi.mock('tone', () => {
  class Gain {
    gain = { value: 1, rampTo: () => {} };
    connect(b: object) { g.connect(this, b); return this; }
    disconnect() { return this; }
    dispose() {}
  }
  return {
    Gain, connect: g.connect, disconnect: g.disconnect,
    getDestination: () => ({ input: g.destination }),
    getContext: () => ({ rawContext: {
      sinkId: '',
      createMediaStreamDestination: () => ({ stream: {} }),
      createChannelMerger: () => { const m = { disconnect: () => g.disconnect(m) }; return m; },
    } }),
  };
});
class FakeAudio {
  srcObject: unknown = null; autoplay = false; paused = true;
  async setSinkId() {}
  async play() { this.paused = false; }
  pause() { this.paused = true; }
}

import { DJCueEngine } from '../DJCueEngine';

const into = (node: object) => g.edges.filter((e) => e[1] === node);

describe('split output', () => {
  beforeEach(() => {
    g.edges.length = 0;
    vi.stubGlobal('Audio', FakeAudio);
    vi.stubGlobal('HTMLAudioElement', FakeAudio);
    vi.stubGlobal('navigator', { mediaDevices: { enumerateDevices: async () => [] } });
  });

  it('main goes left, cue goes right, the headphone device goes silent, and off restores all of it', async () => {
    const main = { name: 'main' } as unknown as AudioNode;
    g.connect(main, g.destination);
    const cue = new DJCueEngine();
    await cue.init();
    await cue.setCueDevice('headphones');
    expect(cue.isCueOutputPlaying()).toBe(true);

    cue.setSplitStereo(true, main);
    const [toSpeakers, ...rest] = into(g.destination);
    expect(rest).toEqual([]);
    const sides = into(toSpeakers[0]);
    expect(sides.map((e) => e[2]).sort()).toEqual([0, 1]);
    expect(sides.find((e) => e[2] === 0)![0]).toBe(main);
    expect(sides.find((e) => e[2] === 1)![0]).not.toBe(main);
    expect(cue.isCueOutputPlaying()).toBe(false);
    await cue.setCueDevice('headphones');
    expect(cue.isCueOutputPlaying()).toBe(false);

    cue.setSplitStereo(false, main);
    expect(into(g.destination).map((e) => e[0])).toEqual([main]);
    await cue.setCueDevice('headphones');
    expect(cue.isCueOutputPlaying()).toBe(true);
  });
});
