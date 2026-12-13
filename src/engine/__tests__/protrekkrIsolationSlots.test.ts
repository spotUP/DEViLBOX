/**
 * ProTrekkr mixes its tracks (and their delay/chorus sends) in C, so an isolation slot needs the track taken
 * out there: the shim's ptk_isolate mask makes replay.cpp skip it in the mix, while its track buffer still
 * feeds the slot. Real worklet + real WASM.
 */
import { describe, it, expect, beforeAll } from 'vitest';
import { loadSharedWorkletScripts, songBuffer, startWorklet, stereoOutputs } from './workletHarness';
import { ProTrekkrEngine } from '@/engine/protrekkr/ProTrekkrEngine';

beforeAll(loadSharedWorkletScripts);

type Proc = { process: (i: unknown[], o: Float32Array[][]) => boolean; voices: number };

function energy(proc: Proc, blocks: number) {
  let main = 0, slot = 0;
  for (let q = 0; q < blocks; q++) {
    const out = stereoOutputs(37);
    proc.process([], out);
    for (let i = 0; i < 128; i++) {
      main += out[0][0][i] ** 2 + out[0][1][i] ** 2;
      slot += out[1][0][i] ** 2 + out[1][1][i] ** 2;
    }
  }
  return { main, slot };
}

describe('ProTrekkr isolation slots', { timeout: 120000 }, () => {
  it('the engine offers isolation slots', () => {
    expect(ProTrekkrEngine.prototype.supportsIsolationSlots.call(Object.create(ProTrekkrEngine.prototype))).toBe(true);
  });

  it('an isolated track leaves the main mix and plays on its slot; every track isolated leaves main silent', async () => {
    const { proc, send } = await startWorklet('protrekkr', 'ProTrekkr');
    await send({ type: 'loadModule', moduleData: songBuffer('public/data/songs/protrekkr/devenirunpoulet.ptk') });
    await send({ type: 'play' });
    const p = proc as unknown as Proc;
    const before = energy(p, 400);
    expect(before.main).toBeGreaterThan(0);

    await send({ type: 'addIsolation', slotIndex: 0, channelMask: 1 });
    const one = energy(p, 400);
    expect(one.main).toBeGreaterThan(before.main * 0.05);   // the other tracks still play

    let all = 0;
    for (let t = 0; t < p.voices; t++) all |= 1 << t;
    await send({ type: 'addIsolation', slotIndex: 0, channelMask: all });
    energy(p, 1500);                                          // delay and reverb tails die out
    const none = energy(p, 400);
    expect(none.slot).toBeGreaterThan(0);
    expect(none.main).toBeLessThan(before.main * 1e-6);
  });
});
