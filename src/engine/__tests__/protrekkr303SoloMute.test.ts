/**
 * A ProTrekkr 303 unit plays inside its home track (replay.cpp adds it to that track's signal), but the grid
 * shows it on its own channel ("303 Unit 1/2") with its own mute (ptk_303_set_mute). Soloing a 303 channel
 * mutes every track, home track included; the unit must still sound. Real worklet + real WASM.
 */
import { describe, it, expect, beforeAll } from 'vitest';
import { loadSharedWorkletScripts, songBuffer, startWorklet, stereoOutputs } from './workletHarness';

beforeAll(loadSharedWorkletScripts);

type Proc = { process: (i: unknown[], o: Float32Array[][]) => boolean; voices: number };

function energy(proc: Proc, blocks: number): number {
  let e = 0;
  for (let q = 0; q < blocks; q++) {
    const out = stereoOutputs(37);
    proc.process([], out);
    for (let i = 0; i < 128; i++) e += out[0][0][i] ** 2 + out[0][1][i] ** 2;
  }
  return e;
}

describe('ProTrekkr 303 solo and mute', { timeout: 120000 }, () => {
  it('a soloed 303 unit sounds with every track muted; muting both units then silences the song', async () => {
    const { proc, send } = await startWorklet('protrekkr', 'ProTrekkr');
    await send({ type: 'loadModule', moduleData: songBuffer('public/data/songs/protrekkr-2/unit5 (303s units test).ptk') });
    await send({ type: 'play' });
    const p = proc as unknown as Proc;
    let allTracks = 0;
    for (let t = 0; t < p.voices; t++) allTracks |= 1 << t;

    const full = energy(p, 800); // unmuted song, the yardstick for a unit that really sounds
    // Solo "303 Unit 1": every track muted, unit 2 muted, unit 1 open.
    await send({ type: 'setMuteMask', mutedVoices: allTracks });
    await send({ type: 'set303Mute', unit: 0, on: false });
    await send({ type: 'set303Mute', unit: 1, on: true });
    const solo1 = energy(p, 800);
    expect(solo1).toBeGreaterThan(full * 0.01); // a muted home track used to leave only residue here

    // Solo "303 Unit 2" the same way.
    await send({ type: 'set303Mute', unit: 0, on: true });
    await send({ type: 'set303Mute', unit: 1, on: false });
    expect(energy(p, 800)).toBeGreaterThan(0);

    // Everything muted: silent once the tails die out.
    await send({ type: 'set303Mute', unit: 1, on: true });
    energy(p, 1500);
    expect(energy(p, 400)).toBeLessThan(solo1 * 1e-6);
  });
});
