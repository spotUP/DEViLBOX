// Builds public/data/songs/goat-tracker-ultra/test/sid303-devilfish.sng: one section (2 song positions) per Devil Fish
// feature of sid303DevilFish.ts, the plain 303 first as the reference, all features together last. Same base knobs in
// every section, so only the feature changes. Regenerate: SID303_SONG_WRITE=1 npx vitest run sid303DevilFishSong.
import { describe, expect, it } from 'vitest';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { compileSid303, DEFAULT_SID303, type Sid303Config } from '../sid303';
import { DEVILFISH_PRESETS, type DevilFishConfig } from '../sid303DevilFish';
import { buildDemoSong, SONG_DIR, tracePositions, type DemoSection } from './sid303DemoSongBuilder';

const SONG = join(SONG_DIR, 'sid303-devilfish.sng');
// "Devil Fish Classic" knobs: high resonance, enough accent that the accent programs are clearly heard.
const BASE: Sid303Config = { ...DEFAULT_SID303, ...DEVILFISH_PRESETS[0].knobs };
// Every feature off: the accent decays like a normal note, no sweep, no soft attack, no filter modulation.
const OFF: DevilFishConfig = { accentDecay: BASE.decay, accentSweep: 0, sweepSpeed: 'normal', softAttack: 0, filterFm: 0 };
const df = (name: string, d: Partial<DevilFishConfig>): DemoSection => ({ name, cfg: { ...BASE, devilFish: { ...OFF, ...d } } });
const DEVILFISH_SECTIONS: DemoSection[] = [
  { name: 'Plain 303', cfg: BASE },
  df('Accent Decay (long)', { accentDecay: 0.8 }),
  df('Accent Sweep fast', { accentSweep: 0.6, sweepSpeed: 'fast' }),
  df('Accent Sweep normal', { accentSweep: 0.6, sweepSpeed: 'normal' }),
  df('Accent Sweep slow', { accentSweep: 0.6, sweepSpeed: 'slow' }),
  df('Soft Attack', { softAttack: 0.6 }),
  df('Filter Modulation', { filterFm: 0.6 }),
  df('All combined', { accentDecay: 0.8, accentSweep: 0.5, sweepSpeed: 'slow', softAttack: 0.35, filterFm: 0.4 }),
  // The sections above share Devil Fish Classic's dark knobs. Last: the Josh Wink "Higher State of Consciousness"
  // scream (replaces the Screaming Devil Fish preset, which the filter table has no room for next to it): cutoff and envelope wide open, full resonance and accent, long slow
  // accent sweep, so the filter rings at the top of its range on every accent.
  { name: 'Higher State of Consciousness', cfg: { ...DEFAULT_SID303, cutoff: 0.55, resonance: 1, envMod: 0.85, decay: 0.6, accent: 1,
    devilFish: { accentDecay: 0.8, accentSweep: 1, sweepSpeed: 'slow', softAttack: 0, filterFm: 0 } } },
];

describe('SID 303 Devil Fish demo song', () => {
  it('every section uses its feature: the patch differs from the plain 303 where that feature acts', () => {
    const plain = compileSid303(BASE, 1, 1);
    const p = DEVILFISH_SECTIONS.map(s => compileSid303(s.cfg, 1, 1));
    const filt = (i: number, v: number) => JSON.stringify(p[i].voices[v].filter);
    const plainFilt = (v: number) => JSON.stringify(plain.voices[v].filter);
    expect(filt(1, 1)).not.toBe(plainFilt(1)); // accent decay: accent program
    for (const i of [2, 3, 4]) expect(filt(i, 1)).not.toBe(plainFilt(1)); // sweeps: accent program
    expect(new Set([2, 3, 4].map(i => filt(i, 1))).size).toBe(3); // three speeds, three programs
    expect(p[5].voices[0].ad >> 4).toBeGreaterThan(0); // soft attack on the normal notes
    expect(plain.voices[0].ad >> 4).toBe(0);
    expect(p[5].voices[1].ad >> 4).toBe(0); // accents keep attack 0
    expect(filt(6, 0)).not.toBe(plainFilt(0)); // filter modulation: normal program too
    expect(filt(6, 0).length).toBeGreaterThan(plainFilt(0).length);
    expect(filt(7, 0)).not.toBe(plainFilt(0));
    expect(filt(7, 1)).not.toBe(plainFilt(1));
    expect(p[7].voices[0].ad >> 4).toBeGreaterThan(0);
  });

  it('committed file is the generated song, and the player shows each feature', async () => {
    const { m, c, bytes } = await buildDemoSong('SID 303 Devil Fish', DEVILFISH_SECTIONS);
    if (process.env.SID303_SONG_WRITE === '1') writeFileSync(SONG, bytes);
    expect(existsSync(SONG)).toBe(true);
    expect(Buffer.from(readFileSync(SONG)).equals(Buffer.from(bytes))).toBe(true);
    const t = tracePositions(m, c, DEVILFISH_SECTIONS.length * 2);
    t.forEach((x, pos) => { expect([pos, x.gate303 > 0, x.gateDrum > 0]).toEqual([pos, true, true]); });
    const sec = (s: number) => t[s * 2]; // first position of a section: the line on A, same notes in every section
    const same = (a: number[], b: number[]) => a.length === b.length && a.every((v, i) => v === b[i]);
    for (const s of [1, 2, 3, 4, 6, 7]) expect([s, same(sec(s).cutoffs, sec(0).cutoffs)]).toEqual([s, false]);
    expect([...sec(5).ad303].some(ad => ad >> 4 > 0)).toBe(true);
    expect([...sec(0).ad303].every(ad => ad >> 4 === 0)).toBe(true);
    expect(Math.max(...sec(8).cutoffs)).toBeGreaterThan(Math.max(...sec(0).cutoffs) * 2);
  }, 60000);
});
