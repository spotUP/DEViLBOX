// Builds public/data/songs/goat-tracker-ultra/test/sid303-screams.sng: one section (2 song positions) per squelch and
// scream mode of sid303AcidModes.ts (groups 'Squelch' and 'Scream'), the plain 303 first as the reference, all acid
// features together last. Regenerate: SID303_SONG_WRITE=1 npx vitest run sid303ScreamsSong.
import { describe, expect, it } from 'vitest';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { compileSid303, DEFAULT_SID303, type Sid303Config } from '../sid303';
import { ACID_MODES, ACID_PASS_BAND_BITS, type AcidConfig } from '../sid303AcidModes';
import { buildDemoSong, flatSections, flatSongPath, measureDrums, sid303SetNames, SONG_DIR, tracePositions, type DemoSection } from './sid303DemoSongBuilder';

const SONG = join(SONG_DIR, 'sid303-screams.sng');
// 'Sound' presets are the general acid palette; this song is the squelch and scream modes. 13 sections x 4 instruments + 5 kit voices fit in 63.
const MODES = ACID_MODES.filter(a => a.group !== 'Sound');
// The filter table holds 255 rows: the combined section reuses Accented Scream's filter program and adds the saw + pulse mix.
const SCREAM = MODES.find(a => a.name === 'Accented Scream')!;
const COMBINED_ACID: AcidConfig = { ...SCREAM.acid, sawPulse: true, pulseWidth: 0.45 };
const SCREAM_SECTIONS: DemoSection[] = [
  { name: 'Plain 303', cfg: DEFAULT_SID303 },
  ...MODES.map(a => ({ name: a.name, cfg: { ...DEFAULT_SID303, ...a.knobs, acid: a.acid } })),
  { name: 'All combined', cfg: { ...DEFAULT_SID303, ...SCREAM.knobs, acid: COMBINED_ACID } },
];
const withoutAcid = ({ acid: _, ...cfg }: Sid303Config): Sid303Config => cfg;

describe('SID 303 screams demo song', () => {
  it('has every squelch and scream mode, and each changes the patch against the same knobs without it', () => {
    expect(MODES.length).toBe(ACID_MODES.filter(a => a.group === 'Squelch' || a.group === 'Scream').length);
    expect(SCREAM_SECTIONS.map(s => s.name).slice(1, -1)).toEqual(MODES.map(a => a.name));
    for (const s of SCREAM_SECTIONS.slice(1)) {
      const p = compileSid303(s.cfg, 1, 1), ref = compileSid303(withoutAcid(s.cfg), 1, 1);
      expect([s.name, JSON.stringify(p) === JSON.stringify(ref)]).toEqual([s.name, false]);
      expect([s.name, p.voices[0].filter.left[0] & 0x70]).toEqual([s.name, ACID_PASS_BAND_BITS[s.cfg.acid!.passBand]]);
    }
  });

  it('committed file is the generated song, and the player sets each mode\'s filter type', async () => {
    const { m, c, bytes } = await buildDemoSong('SID 303 Screams', SCREAM_SECTIONS);
    if (process.env.SID303_SONG_WRITE === '1') writeFileSync(SONG, bytes);
    expect(existsSync(SONG)).toBe(true);
    expect(Buffer.from(readFileSync(SONG)).equals(Buffer.from(bytes))).toBe(true);
    const t = tracePositions(m, c, SCREAM_SECTIONS.length * 2);
    // Owner: "drums extremely weak and cut off". Before: kick 0.50 of the 303 over 120 ms, 4 frames; clap 0.40, 2 frames.
    const d = measureDrums(m, c);
    expect([d.kick.ratio >= 0.7, d.clap.ratio >= 0.7, d.kick.frames >= 8, d.clap.frames >= 8], JSON.stringify(d)).toEqual([true, true, true, true]);
    t.forEach((x, pos) => {
      expect([pos, x.gate303 > 0, x.gateDrum > 0, x.gateHat > 0]).toEqual([pos, true, true, true]);
      expect(x.drumRun, `pos ${pos} kick gate frames`).toBeGreaterThan(6); // a hat on the kick's channel cut it after one row
      const acid = SCREAM_SECTIONS[pos >> 1].cfg.acid;
      expect([pos, [...x.filterType]]).toEqual([pos, [acid ? ACID_PASS_BAND_BITS[acid.passBand] : 0x10]]);
    });
  }, 60000);

  // Owner: "Add flat copies": one flat set, command B sets each section's knobs. Modes whose envelope is rise /
  // riseFall / wah have no live law and are left out (flatSections).
  it('flat copy: committed file is the generated song, one 303F set, knob commands switch the sections', async () => {
    const FLAT = flatSongPath(SONG);
    const flat = flatSections(SCREAM_SECTIONS);
    const { m, c, bytes } = await buildDemoSong('SID 303 Screams flat', flat, true);
    if (process.env.SID303_SONG_WRITE === '1') writeFileSync(FLAT, bytes);
    expect(Buffer.from(readFileSync(FLAT)).equals(Buffer.from(bytes))).toBe(true);
    expect(flat.length).toBeGreaterThan(1);
    expect(sid303SetNames(m, c).map(n => n.slice(0, 4))).toEqual(['303F']);
    const t = tracePositions(m, c, flat.length * 2);
    t.forEach((x, pos) => {
      const acid = flat[pos >> 1].cfg.acid;
      // > 2, not > 4: Short Chirp decays in a few frames, so its live sweep has 3 distinct cutoffs per position
      expect([pos, x.gate303 > 0, new Set(x.cutoffs).size > 2, [...x.filterType]]).toEqual([pos, true, true, [acid ? ACID_PASS_BAND_BITS[acid.passBand] : 0x10]]);
    });
  }, 60000);
});
