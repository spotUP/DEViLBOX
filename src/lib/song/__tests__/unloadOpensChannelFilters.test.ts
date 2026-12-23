/** A filter the outgoing song (or a knob) left closed must not mute the treble or bass of the next song. */
import { describe, it, expect, vi } from 'vitest';
import { setDevilboxAudioContext } from '@utils/audio-context';

const { stop } = vi.hoisted(() => ({ stop: vi.fn() }));
vi.mock('@/engine/ToneEngine', () => ({ getToneEngine: () => ({ releaseAll: vi.fn() }) }));
vi.mock('@/lib/uprough/auditionPlayer', () => ({ stopAudition: vi.fn() }));
vi.mock('@/engine/replayer/NativeEngineRouting', () => ({ releaseEngineSubscriptions: vi.fn() }));
vi.mock('@/engine/TrackerReplayer', () => ({ getTrackerReplayer: () => ({ stop, releaseSong: vi.fn() }) }));
vi.mock('@/lib/import/AdPlugPlayer', () => ({ getAdPlugPlayer: () => ({ stop: vi.fn() }) }));

import { getChannelFilterManager } from '@/engine/ChannelFilterManager';
import { unloadSong } from '../songLifecycle';

/** Jumps to the target at once, so `value` is where the filter ends up. */
function param() {
  const p = { value: 0, cancelScheduledValues: () => {}, setTargetAtTime: (v: number) => { p.value = v; } };
  return p;
}

describe('unloadSong', () => {
  it('leaves every channel filter off and at its resting Q, also when the last stop closed one', async () => {
    setDevilboxAudioContext({
      currentTime: 0,
      createBiquadFilter: () => ({ type: '', frequency: param(), Q: param(), connect: () => {} }),
    } as unknown as AudioContext);
    const filters = getChannelFilterManager();
    filters.setPosition(0, 1);
    filters.setResonance(0, 1);
    stop.mockImplementation(() => filters.setPosition(1, -1));

    await unloadSong();

    for (const channel of [0, 1]) {
      const { hpf, lpf, position } = filters.getOrCreate(channel);
      expect([position, hpf.frequency.value, lpf.frequency.value, hpf.Q.value, lpf.Q.value]).toEqual([0, 20, 20000, 1, 1]);
    }
  });
});
