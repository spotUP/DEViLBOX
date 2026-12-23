import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { parseOktalyzerFile } from '@/lib/import/formats/OktalyzerParser';
import { baselineOf, hashCell } from '@/lib/song/gridBaseline';
import { migrateOktalyzerCells, migrateOktalyzerOrder } from '../oktalyzerCells';

const OLD: Record<number, number> = { 1: 0x0F, 2: 0x0B, 10: 0x0C, 11: 0x01, 12: 0x02, 13: 0x03, 17: 0x0A };

/** The song as the old code saved it: raw sample numbers, the old command table, the n-th sample body for sample n. */
function saved(name: string) {
  const b = readFileSync(`public/data/songs/oktalyzer/${name}`);
  const file = b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength) as ArrayBuffer;
  const song = parseOktalyzerFile(file, name);
  const patterns = structuredClone(song.patterns);
  patterns.forEach((pat, p) => pat.channels.forEach((ch, c) => ch.rows.forEach((cell, r) => {
    const at = song.uadePatternLayout!.getCellFileOffset!(p, r, c);
    const effTyp = OLD[b[at + 2]] ?? 0;
    Object.assign(cell, { instrument: b[at + 1], effTyp, eff: effTyp ? b[at + 3] : 0 });
  })));
  const instruments = structuredClone(song.instruments);
  const bodies = song.instruments.filter((i) => i.sample!.loopEnd > 0);
  instruments.forEach((inst, n) => { if (bodies[n]) inst.sample = structuredClone(bodies[n].sample); });
  return { file, song, patterns, instruments, baseline: baselineOf(patterns) };
}

describe('a saved Oktalyzer song opens with the instruments, commands and samples its module plays', () => {
  it.each(['45.okta', 'les granges brulees.okta'])('%s equals a fresh load, and a second run changes nothing', (name) => {
    const s = saved(name);
    expect(s.patterns).not.toEqual(s.song.patterns);
    for (let run = 0; run < 2; run++) {
      migrateOktalyzerCells(s.patterns, s.instruments, s.file, s.baseline);
      expect(s.patterns).toEqual(s.song.patterns);
      expect(s.baseline).toEqual(baselineOf(s.song.patterns));
      expect(s.instruments.slice(0, 12).map((i) => i.sample!.url)).toEqual(s.song.instruments.slice(0, 12).map((i) => i.sample!.url));
    }
  });

  it('an edited cell stays an edit and keeps the sample it played', () => {
    const s = saved('45.okta');
    const cell = s.patterns[0].channels[1].rows[3];
    Object.assign(cell, { note: 30, instrument: cell.instrument === 4 ? 5 : 4 });
    const typed = cell.instrument;
    migrateOktalyzerCells(s.patterns, s.instruments, s.file, s.baseline);
    expect(cell).toMatchObject({ note: 30, instrument: typed + 1 });
    expect(s.baseline[0][s.patterns[0].channels[0].rows.length + 3]).not.toBe(hashCell(cell));
  });

  it('a song order cut at the pattern count gets its full length back, an edited order stays', () => {
    const s = saved('45.okta');
    const full = s.song.songPositions;
    expect(full).toHaveLength(18);
    expect(migrateOktalyzerOrder(full.slice(0, 11), s.file)).toEqual(full);
    expect(migrateOktalyzerOrder(full, s.file)).toEqual(full);
    expect(migrateOktalyzerOrder([4, 5], s.file)).toEqual([4, 5]);
    expect(migrateOktalyzerOrder(full.slice(0, 11), null)).toHaveLength(11);
  });

  it('a song of another format is left alone', () => {
    const s = saved('45.okta');
    const before = structuredClone(s.patterns);
    migrateOktalyzerCells(s.patterns, s.instruments, null, s.baseline);
    expect(s.patterns).toEqual(before);
  });
});
