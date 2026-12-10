/**
 * Per-voice scopes and meters reach full height on a loud voice.
 *
 * nuade and the Paula-style worklets keep each voice at its level in the mix (0.5: two voices summed per side), so
 * before the display tap was scaled the scopes and meters of these formats stopped at half height. The voice is
 * expected near 1.0 here, as libopenmpt's own channel meters read for a .mod.
 */
import { describe, it, expect, beforeAll } from 'vitest';
import { startWorklet, loadSharedWorkletScripts, songBuffer } from './workletHarness';

const S = 'public/data/songs';
type Load = (b: ArrayBuffer) => Array<Record<string, unknown>>;
const SHARED: Load = (b) => [{ type: 'loadModule', moduleData: b }, { type: 'play' }];
const RJ = `${S}/richard-joseph/cannon fodder (intro)`;
const NUADE_RJ: Load = (b) => [
  { type: 'loadModule', bytes: b, playerId: '', fileName: 'cannon fodder (intro).sng', companions: [{ name: 'cannon fodder (intro).ins', data: songBuffer(`${RJ}.ins`) }] },
  { type: 'play' },
];

const CASES: Array<[string, string, string, string, Load, boolean]> = [
  ['Richard Joseph through nuade', 'nuade', 'Nuade', `${RJ}.sng`, NUADE_RJ, true],
  ['SoundMon own engine', 'soundmon', 'SoundMon', `${S}/bp-soundmon-2/nicktune1.bp`, SHARED, false],
  ['Game Music Creator own engine', 'gmc', 'Gmc', `${S}/game-music-creator/knights_of_sky.gmc`, SHARED, false],
];

beforeAll(loadSharedWorkletScripts);

describe('per-voice display level', () => {
  it.each(CASES)('%s: loudest voice reaches full scale', async (_label, dir, stem, song, load, hasVu) => {
    const { proc, send, posted } = await startWorklet(dir, stem);
    for (const m of load(songBuffer(song))) await send(m);
    for (let i = 0; i < 2250; i++) proc.process([], [[new Float32Array(128), new Float32Array(128)]]);
    const osc = posted.filter((m) => m.type === 'oscData');
    expect(osc.length).toBeGreaterThan(0);
    let scope = 0;
    for (const m of osc) for (const ch of m.channels ?? []) for (const x of ch) scope = Math.max(scope, Math.abs(x) / 32768);
    expect(scope).toBeGreaterThan(0.9);
    if (hasVu) {
      const vu = Math.max(...posted.filter((m) => m.type === 'vu').flatMap((m) => (m as unknown as { levels: number[] }).levels));
      expect(vu).toBeGreaterThan(0.9);
      expect(vu).toBeLessThanOrEqual(1);
    }
  }, 120000);
});
