import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { parseKdmFile } from '@/lib/import/formats/KdmParser';
import { decodeKdmModule, kdmArrayOffset } from '@/lib/import/formats/kdmGrid';
import { parseMEDFile } from '@/lib/import/formats/MEDParser';
import { parseS3MFile } from '@/lib/import/formats/S3MParser';
import { extendedGridToS3M } from '@/lib/import/formats/s3mExtendedEffect';
import { PSA_FX } from '@/lib/import/formats/commandStreamEffectGlyphs';
import { baselineOf } from '@/lib/song/gridBaseline';
import type { Pattern, TrackerCell } from '@/types/tracker';
import { migrateModuleCommands, type ModuleCommandBytes } from '../moduleCommands';

const read = (name: string): ArrayBuffer => new Uint8Array(readFileSync(join(process.cwd(), 'public/data/songs', name))).slice().buffer;
const each = (patterns: Pattern[], f: (cell: TrackerCell, p: number, c: number, r: number) => void): void =>
  patterns.forEach((pat, p) => pat.channels.forEach((ch, c) => ch.rows.forEach((cell, r) => f(cell, p, c, r))));

interface Saved { engine: ModuleCommandBytes; fresh: Pattern[]; patterns: Pattern[] }

function kdm(): Saved {
  const file = read('ken-silverman-kdm/kdmsong.kdm');
  const m = decodeKdmModule(new Uint8Array(file))!;
  const fresh = parseKdmFile(new Uint8Array(file), 'kdmsong.kdm')!.patterns;
  const patterns = structuredClone(fresh);
  m.place.forEach((at, i) => {
    patterns[at.pattern].channels[at.channel].rows[at.row].instrument = m.image[12 + 4 * m.image[kdmArrayOffset(m, 0) + i]] + 1;
  });
  return { engine: { kdmFileData: file }, fresh, patterns };
}

/** Barbatruc: the set speed of 28h was a tempo, every Sxy the Exy of the same digits. */
function s3m(): Saved {
  const file = read('ad-lib/Screamtracker 3 AdLib/Barbatruc/authentic adlib attempt.s3m');
  const fresh = parseS3MFile(file.slice(0), 'song.s3m').patterns;
  const patterns = structuredClone(fresh);
  each(patterns, (cell) => {
    if (cell.effTyp === PSA_FX.speed) cell.effTyp = 0x0F;
    else if (cell.effTyp === 0x0E) cell.eff = extendedGridToS3M(cell.eff) ?? cell.eff;
  });
  return { engine: { libopenmptFileData: file }, fresh, patterns };
}

/** A real MMD1 with a hold, a waveform jump and a note off written into its first three rows. */
function med(): Saved {
  const file = read('octamed-mmd1/funky nightmare.mmd1');
  const at = parseMEDFile(file.slice(0), 'song.mmd1').uadePatternLayout!.getCellFileOffset!;
  const bytes = new Uint8Array(file);
  [[0x8, 0x23], [0xE, 0x05], [0xF, 0xFF]].forEach((command, row) => bytes.set(command, at(0, row, 0) + 2));
  const fresh = parseMEDFile(file.slice(0), 'song.mmd1').patterns;
  const patterns = structuredClone(fresh);
  const rows = patterns[0].channels[0].rows;
  expect(rows[2]).toMatchObject({ effTyp: 0x0E, eff: 0xC0 });
  Object.assign(rows[0], { effTyp: 0x8, eff: 0x23 });
  Object.assign(rows[1], { effTyp: 0xE, eff: 0x05 });
  Object.assign(rows[2], { effTyp: 0, eff: 0 });
  // Every other hold, waveform jump and note off of the song, as it was saved.
  each(patterns, (cell, p, c, r) => {
    const o = at(p, r, c), empty = cell.effTyp === 0 && cell.eff === 0;
    if (empty && (bytes[o + 2] === 0x8 || bytes[o + 2] === 0xE)) Object.assign(cell, { effTyp: bytes[o + 2], eff: bytes[o + 3] });
    if (bytes[o + 2] === 0xF && bytes[o + 3] === 0xFF) Object.assign(cell, { effTyp: 0, eff: 0 });
  });
  return { engine: { uadeEditableFileData: file }, fresh, patterns };
}

describe.each([['KDM', kdm], ['S3M', s3m], ['MED', med]])('a %s song saved by an earlier version opens with what its module plays', (_name, saved) => {
  it('equals a fresh load, and a second run changes nothing', () => {
    const s = saved();
    const baseline = baselineOf(s.patterns);
    expect(s.patterns).not.toEqual(s.fresh);
    for (let run = 0; run < 2; run++) {
      migrateModuleCommands(s.patterns, s.engine, baseline);
      expect(s.patterns).toEqual(s.fresh);
      expect(baseline).toEqual(baselineOf(s.fresh));
    }
  });

  it('a cell the user changed stays, and without the module everything stays', () => {
    const s = saved();
    const baseline = baselineOf(s.patterns);
    const cell = s.patterns[0].channels[0].rows[1];
    Object.assign(cell, { instrument: 99, effTyp: 0x0C, eff: 0x11 });
    const kept = structuredClone(s.patterns);
    migrateModuleCommands(s.patterns, {}, baseline);
    expect(s.patterns).toEqual(kept);
    migrateModuleCommands(s.patterns, s.engine, baseline);
    expect(cell).toMatchObject({ instrument: 99, effTyp: 0x0C, eff: 0x11 });
  });
});

it('a tempo typed into a song of today stays a tempo', () => {
  const s = s3m();
  const patterns = structuredClone(s.fresh);
  const baseline = baselineOf(patterns);
  each(patterns, (cell) => { if (cell.effTyp === PSA_FX.speed) cell.effTyp = 0x0F; });
  const kept = structuredClone(patterns);
  migrateModuleCommands(patterns, s.engine, baseline);
  expect(patterns).toEqual(kept);
});
