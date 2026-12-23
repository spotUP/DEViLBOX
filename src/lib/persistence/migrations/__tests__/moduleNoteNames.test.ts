import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import type { TrackerSong } from '@/engine/TrackerReplayer';
import type { Pattern } from '@/types/tracker';
import { samplePlaybackRate } from '@engine/samplePlaybackRate';
import { getCellFileOffset, type UADEPatternLayout } from '@engine/uade/UADEPatternEncoder';
import { parseDigiBoosterProFile } from '@/lib/import/formats/DigiBoosterProParser';
import { parseFaceTheMusicFile } from '@/lib/import/formats/FaceTheMusicParser';
import { decodePTM } from '@/lib/import/formats/PTMParser';
import { decodeTCBTracker } from '@/lib/import/formats/TCBTrackerParser';
import { baselineOf, hashCell } from '@/lib/song/gridBaseline';
import { noteValueToPitch } from '@/lib/tracker/noteValue';
import { migrateModuleNoteNames, type ModuleNoteBytes } from '../moduleNoteNames';

const CASES: [string, number, (b: ArrayBuffer) => TrackerSong | null][] = [
  ['digibooster-pro/invisibility.dbm', 12, (b) => parseDigiBoosterProFile(new Uint8Array(b), 'x.dbm')],
  ['protracker-iff/rew_vibr.ptm', 12, (b) => decodePTM(b, 'x.ptm')],
  ['tcb-tracker/cannonfodder.tcb', 36, (b) => decodeTCBTracker(b, 'x.tcb')],
  ['tcb-tracker/m-demo3 3.tcb', 36, (b) => decodeTCBTracker(b, 'x.tcb')],
  ['face-the-music/rock.ftm', 36, (b) => parseFaceTheMusicFile(new Uint8Array(b), 'x.ftm')],
];

function load([file, shift, parse]: (typeof CASES)[number]) {
  const b = readFileSync(`public/data/songs/${file}`);
  const song = parse(b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength) as ArrayBuffer)!;
  // The song as the old code saved it: every note `shift` higher, DBM / PTM samplers ProTracker-named.
  const patterns = structuredClone(song.patterns);
  for (const p of patterns) for (const ch of p.channels) for (const c of ch.rows) {
    const pitch = noteValueToPitch(c.note);
    if (pitch !== null) c.note = pitch + shift;
  }
  const instruments = structuredClone(song.instruments);
  if (shift === 12) for (const i of instruments) if (i.sample && i.metadata?.modPlayback) {
    i.sample.baseNote = 'C3';
    i.metadata.modPlayback.usePeriodPlayback = true;
  }
  return { song, patterns, instruments, baseline: baselineOf(patterns), engine: song as ModuleNoteBytes, shift };
}
const firstNote = (patterns: Pattern[], instrument?: number) => {
  for (const [p, pat] of patterns.entries()) for (const [c, ch] of pat.channels.entries()) for (const [r, cell] of ch.rows.entries()) {
    if (cell.note > 0 && cell.note !== 97 && cell.instrument > 0 && (instrument === undefined || cell.instrument === instrument)) return { p, c, r, cell };
  }
  throw new Error('no note');
};

describe('a saved DBM / PTM / TCB / Face The Music song opens with the notes its module plays', () => {
  for (const test of CASES) describe(test[0], () => {
    it('grid, baseline and samplers equal a fresh load, and a second run changes nothing', () => {
      const s = load(test);
      expect(firstNote(s.patterns).cell.note).not.toBe(firstNote(s.song.patterns).cell.note);
      for (let run = 0; run < 2; run++) {
        migrateModuleNoteNames(s.patterns, s.instruments, s.engine, s.baseline);
        expect(s.patterns).toEqual(s.song.patterns);
        expect(s.baseline).toEqual(baselineOf(s.song.patterns));
        expect(s.instruments.map((i) => [i.sample?.baseNote, i.metadata?.modPlayback?.usePeriodPlayback]))
          .toEqual(s.song.instruments.map((i) => [i.sample?.baseNote, i.metadata?.modPlayback?.usePeriodPlayback]));
      }
    });

    it('an edited note stays an edit and moves with the rest', () => {
      const s = load(test);
      const { p, c, r, cell } = firstNote(s.patterns);
      cell.note += 1;
      migrateModuleNoteNames(s.patterns, s.instruments, s.engine, s.baseline);
      expect(cell.note).toBe(s.song.patterns[p].channels[c].rows[r].note + 1);
      const flat = s.patterns[p].channels.slice(0, c).reduce((n, ch) => n + ch.rows.length, 0) + r;
      expect(s.baseline[p][flat]).not.toBe(hashCell(cell));
    });

    it('the notes of an instrument swapped for a synth keep the pitch the synth plays', () => {
      const s = load(test);
      const { p, c, r, cell } = firstNote(s.patterns);
      const saved = cell.note;
      s.instruments.find((i) => i.id === cell.instrument)!.synthType = 'TB303';
      migrateModuleNoteNames(s.patterns, s.instruments, s.engine, s.baseline);
      expect(s.patterns[p].channels[c].rows[r].note).toBe(saved);
    });
  });

  it('a song of another format is left alone', () => {
    const s = load(CASES[1]);
    const before = structuredClone(s.patterns);
    migrateModuleNoteNames(s.patterns, s.instruments, {}, s.baseline);
    expect(s.patterns).toEqual(before);
  });
});

describe('the migrated grid still writes the module bytes that play', () => {
  it('TCB: every note byte of the file', () => {
    const s = load(CASES[2]);
    migrateModuleNoteNames(s.patterns, s.instruments, s.engine, s.baseline);
    const layout = s.song.uadePatternLayout as UADEPatternLayout;
    const file = new Uint8Array(s.engine.uadeEditableFileData as ArrayBuffer);
    let notes = 0;
    s.patterns.forEach((p, pi) => p.channels.forEach((ch, c) => ch.rows.forEach((cell, r) => {
      const off = getCellFileOffset(layout, pi, r, c);
      if (off < 0 || !cell.note) return;
      expect(layout.encodeCell(cell, file.subarray(off, off + layout.bytesPerCell))[0]).toBe(file[off]);
      notes++;
    })));
    expect(notes).toBeGreaterThan(50);
  });

  it('PTM and Face The Music and DBM: the packed patterns equal those of a fresh load', () => {
    for (const i of [0, 1, 4]) {
      const s = load(CASES[i]);
      migrateModuleNoteNames(s.patterns, s.instruments, s.engine, s.baseline);
      const encode = s.song.uadeVariableLayout!.encoder.encodePattern;
      s.patterns.forEach((p, pi) => p.channels.forEach((ch, c) =>
        expect(encode(ch.rows, c)).toEqual(encode(s.song.patterns[pi].channels[c].rows, c))));
    }
  });
});

/** DBM is the one format of the four that plays from the grid, so its saved songs do change: this is by how much. */
it('DBM: the old samplers played far above the sample rate, the migrated ones play what OpenMPT plays', () => {
  const s = load(CASES[0]);
  // Old names above B-5 (72) had no period at all; this takes one the period table still held.
  const cell = s.patterns.flatMap((p) => p.channels.flatMap((ch) => ch.rows)).find((c) => c.note > 0 && c.note <= 72 && c.instrument > 0)!;
  const inst = s.instruments.find((i) => i.id === cell.instrument)!;
  const before = samplePlaybackRate(inst, cell.note, undefined, 'MOD');
  const openMptRate = 2 ** ((cell.note - 61) / 12); // OpenMPT's note number: 61 = the sample at its own rate
  migrateModuleNoteNames(s.patterns, s.instruments, s.engine, s.baseline);
  const after = samplePlaybackRate(inst, cell.note, undefined, 'DBM');
  console.log(`[dbm] note ${cell.note}: before ${before.toFixed(3)}, after ${after.toFixed(3)}, OpenMPT ${openMptRate.toFixed(3)}`);
  expect(after).toBeCloseTo(openMptRate, 6);
  expect(before / after).toBeGreaterThan(2);
});
