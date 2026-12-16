// Builds public/data/songs/goat-tracker-ultra/test/sid303-devilfish.sng: one section (2 song positions) per Devil Fish
// feature of sid303DevilFish.ts, the plain 303 first as the reference, all features together last. Same base knobs in
// every section, so only the feature changes. Regenerate: SID303_SONG_WRITE=1 npx vitest run sid303DevilFishSong.
import { describe, expect, it } from 'vitest';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { compileSid303, DEFAULT_SID303, type Sid303Config } from '../sid303';
import { DEVILFISH_PRESETS, type DevilFishConfig } from '../sid303DevilFish';
import { buildDemoSong, flatSections, flatSongPath, measureDrumOnsets, measureDrums, sid303SetNames, SONG_DIR, tracePositions, type DemoSection } from './sid303DemoSongBuilder';

const SONG = join(SONG_DIR, 'sid303-devilfish.sng');
// Devil Fish Classic knobs (cutoff 8/255 = 368 Hz on the 8580, envelope 0.3, accent 0.3, decay 0.35): the accent
// peaks at register 84 (about 3.7 kHz), so a full accent sweep (+128) still rises 1.4 octaves to 212 (9.5 kHz).
// Owner: "no sweeps, every pattern sounds the same" with cutoff 40/255, envelope 0.5, accent 0.85: the accent
// already peaked at 213 and every sweep clipped at 255 after 42 registers (9.5 to 11 kHz).
const BASE: Sid303Config = { ...DEFAULT_SID303, ...DEVILFISH_PRESETS[0].knobs };
// Every feature off: the accent decays like a normal note, no sweep, no soft attack, no filter modulation.
const OFF: DevilFishConfig = { accentDecay: BASE.decay, accentSweep: 0, sweepSpeed: 'normal', softAttack: 0, filterFm: 0 };
const df = (name: string, d: Partial<DevilFishConfig>): DemoSection => ({ name, cfg: { ...BASE, devilFish: { ...OFF, ...d } } });
const DEVILFISH_SECTIONS: DemoSection[] = [
  { name: 'Plain 303', cfg: BASE },
  df('Accent Decay (long)', { accentDecay: 0.8 }),
  df('Accent Sweep fast', { accentSweep: 1, sweepSpeed: 'fast' }),
  df('Accent Sweep normal', { accentSweep: 1, sweepSpeed: 'normal' }),
  df('Accent Sweep slow', { accentSweep: 1, sweepSpeed: 'slow' }),
  df('Soft Attack', { softAttack: 0.6 }),
  df('Filter Modulation', { filterFm: 0.6 }),
  df('All combined', { accentDecay: 0.8, accentSweep: 0.5, sweepSpeed: 'slow', softAttack: 0.35, filterFm: 0.4 }),
  // The sections above share BASE. Last: the Josh Wink "Higher State of Consciousness"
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
    // Owner: "drums extremely weak and cut off". Before: kick 0.50 of the 303 over 120 ms, 4 frames; clap 0.40, 2 frames.
    const d = measureDrums(m, c);
    expect([d.kick.ratio >= 0.7, d.clap.ratio >= 0.7, d.kick.frames >= 8, d.clap.frames >= 8], JSON.stringify(d)).toEqual([true, true, true, true]);
    // Owner: "drums and 303 out of sync". The kit's instrument release ran for the note-init frame, so the gate-on wrapped
    // the ADSR rate counter: kick and clap sounded 2.7 frames after the 303 note, the closed hat 2.68. Every hit now
    // sounds one frame after the note (the test-bit frame), within 0.1 frame.
    const onsets = measureDrumOnsets(m, c);
    expect(onsets.length).toBeGreaterThan(40);
    expect(onsets.filter(o => !(o >= 1 && o < 1.1)), JSON.stringify(onsets)).toEqual([]);
    t.forEach((x, pos) => { expect([pos, x.gate303 > 0, x.gateDrum > 0, x.gateHat > 0]).toEqual([pos, true, true, true]);
      // Owner: "drums sound cut off". A hat on the kick's channel hard-restarted it after one row (6 frames).
      expect(x.drumRun, `pos ${pos} kick gate frames`).toBeGreaterThan(6); });
    const sec = (s: number) => t[s * 2]; // first position of a section: the line on A, same notes in every section
    const same = (a: number[], b: number[]) => a.length === b.length && a.every((v, i) => v === b[i]);
    for (const s of [1, 2, 3, 4, 6, 7]) expect([s, same(sec(s).cutoffs, sec(0).cutoffs)]).toEqual([s, false]);
    expect([...sec(5).ad303].some(ad => ad >> 4 > 0)).toBe(true);
    expect([...sec(0).ad303].every(ad => ad >> 4 === 0)).toBe(true);
    expect(Math.max(...sec(8).cutoffs)).toBeGreaterThan(Math.max(...sec(0).cutoffs));
    // Owner: "no sweeps". The sweep sections' accents must rise well past the plain accent peak, not clip at the top.
    const peak = (s: number) => Math.max(...sec(s).cutoffs);
    for (const s of [2, 3, 4]) expect([s, peak(s) - peak(0) >= 96]).toEqual([s, true]);
    // The three speeds give three different trajectories (fast reaches the top first).
    expect(new Set([2, 3, 4].map(s => sec(s).cutoffs.join())).size).toBe(3);
    // Owner: "microstutters" at positions 12-13. Filter Modulation only raises the cutoff over the plain 303: it used to
    // drop to register 0 every other frame (a 25 Hz chop at full resonance).
    expect(sec(6).cutoffs.every((v, i) => v >= sec(0).cutoffs[i])).toBe(true);
  }, 60000);

  // Owner: "Add flat copies" (knobs act live while the demo plays); same notes, every section flat (303F).
  it('flat copy: committed file is the generated song, every set is 303F and the player runs the envelope live', async () => {
    const FLAT = flatSongPath(SONG);
    const flat = flatSections(DEVILFISH_SECTIONS);
    expect(flat.every(s => s.cfg.flat)).toBe(true);
    const { m, c, bytes } = await buildDemoSong('SID 303 Devil Fish flat', flat);
    if (process.env.SID303_SONG_WRITE === '1') writeFileSync(FLAT, bytes);
    expect(Buffer.from(readFileSync(FLAT)).equals(Buffer.from(bytes))).toBe(true);
    const names = sid303SetNames(m, c);
    expect([names.length, names.filter(n => n.startsWith('303F ')).length]).toEqual([flat.length, flat.length]);
    const t = tracePositions(m, c, flat.length * 2);
    t.forEach((x, pos) => expect([pos, x.gate303 > 0, new Set(x.cutoffs).size > 4]).toEqual([pos, true, true]));
  }, 60000);
});
