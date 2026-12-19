/**
 * Owner rule 2026-12-01: the grid shows what HivelyTracker shows. The track editor shows the TYPED step note; the
 * per-position transpose lives in the position list and is applied only at play time (engine, PatternAccessor).
 * Before the fix hivelyStepToCell folded `step.note + pos.transpose[ch]` into every cell.
 * Owner decision 2026-12-19: the NAMES are HivelyTracker's too, lowest note C-1 (docs/FORMAT_TYPED_NOTE_GRID.md).
 */
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { parseHivelyFile } from '../HivelyParser';
import { exportAsHively } from '@/lib/export/HivelyExporter';
import { noteValueName, parseNoteName } from '@/lib/tracker/noteValue';
import { typingOctaveFor } from '@/lib/amiga/periodNotes';
import { typedPitch } from '@/lib/tracker/formatEntryPlan';
import { typedNoteValue } from '@/components/shared/format-editor-types';
import { HIVELY_COLUMNS, HIVELY_PERFLIST_COLUMNS } from '@/components/hively/hivelyAdapter';
import { hvlNoteForKey } from '@/engine/hively/HivelySynth';
import { encodeAHXCell, hivelyHVLEncoder } from '@/engine/uade/encoders/HivelyEncoder';

/** HivelyTracker's own name table, copied from notenames[] in its gui.c (line 191). Literal, because the commit hook's snapshot leaves that source tree out. */
const HT_NAMES = [
  '---',
  'C-1', 'C#1', 'D-1', 'D#1', 'E-1', 'F-1', 'F#1', 'G-1', 'G#1', 'A-1', 'A#1', 'B-1',
  'C-2', 'C#2', 'D-2', 'D#2', 'E-2', 'F-2', 'F#2', 'G-2', 'G#2', 'A-2', 'A#2', 'B-2',
  'C-3', 'C#3', 'D-3', 'D#3', 'E-3', 'F-3', 'F#3', 'G-3', 'G#3', 'A-3', 'A#3', 'B-3',
  'C-4', 'C#4', 'D-4', 'D#4', 'E-4', 'F-4', 'F#4', 'G-4', 'G#4', 'A-4', 'A#4', 'B-4',
  'C-5', 'C#5', 'D-5', 'D#5', 'E-5', 'F-5', 'F#5', 'G-5', 'G#5', 'A-5', 'A#5', 'B-5',
];
const parse = (f: string) => {
  const b = readFileSync(f);
  return parseHivelyFile(b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength) as ArrayBuffer, f);
};

const FILES = ['public/data/songs/ahx/amanda.ahx', 'public/data/songs/hivelytracker/hexplosion.hvl'];

describe('Hively grid shows the typed track note, not the transposed pitch', () => {
  for (const f of FILES) {
    it(`${f}: every cell holds the typed step note and save is byte-exact`, async () => {
      const b = readFileSync(f);
      const bytes = new Uint8Array(b);
      const song = parseHivelyFile(b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength) as ArrayBuffer, f);
      const native = song.hivelyNative!;
      let transposedSteps = 0;
      native.positions.forEach((pos, p) => {
        for (let ch = 0; ch < native.channels; ch++) {
          const steps = native.tracks[pos.track[ch]]?.steps ?? [];
          steps.forEach((s, r) => {
            if (s.note < 1 || s.note > 60) return;
            if (pos.transpose[ch]) transposedSteps++;
            expect(song.patterns[p].channels[ch].rows[r].note, `pos ${p} ch ${ch} row ${r}`).toBe(s.note + 12);
          });
        }
      });
      expect(transposedSteps, 'fixture must carry a non-zero position transpose on a note').toBeGreaterThan(0);
      const out = new Uint8Array(await exportAsHively(song, { format: f.endsWith('.ahx') ? 'ahx' : 'hvl' }).data.arrayBuffer());
      expect(out.length).toBe(bytes.length);
      expect(Buffer.from(out).equals(Buffer.from(bytes))).toBe(true);
    });
  }
});

describe('Hively notes carry HivelyTracker\'s names (note 1 = C-1, 60 = B-5)', () => {
  it('the original table reads as expected', () => {
    expect([HT_NAMES.length, HT_NAMES[0], HT_NAMES[1], HT_NAMES[25], HT_NAMES[60]]).toEqual([61, '---', 'C-1', 'C-3', 'B-5']);
  });

  for (const f of FILES) {
    it(`${f}: every stored note is named as in HivelyTracker, and its key plays that stored note`, () => {
      const song = parse(f);
      const native = song.hivelyNative!;
      const col = HIVELY_COLUMNS[0];
      let notes = 0;
      native.positions.forEach((pos, p) => pos.track.slice(0, native.channels).forEach((t, ch) => native.tracks[t]?.steps.forEach((s, r) => {
        if (s.note < 1 || s.note > 60) return;
        notes++;
        const cell = song.patterns[p].channels[ch].rows[r];
        expect(noteValueName(cell.note), `pos ${p} ch ${ch} row ${r}`).toBe(HT_NAMES[s.note]);
        expect(col.formatter(s.note)).toBe(HT_NAMES[s.note]);
        expect(hvlNoteForKey(cell.note + 11)).toBe(s.note); // MIDI key = grid note + 11
      })));
      expect(notes).toBeGreaterThan(100);
    });

    it(`${f}: export from the grid alone reloads with the same names`, async () => {
      const song = parse(f);
      const { data } = exportAsHively({ ...song, hivelyNative: undefined }, { format: f.endsWith('.ahx') ? 'ahx' : 'hvl' });
      const again = parseHivelyFile(await data.arrayBuffer(), f);
      const names = (x: typeof song) => x.songPositions.map((pi) => x.patterns[pi].channels.map((c) => c.rows.map((r) => r.note)));
      expect(names(again)).toEqual(names(song));
    });
  }

  it('every note 1-60 can be named, typed and stored, in both views and both encoders', () => {
    for (let n = 1; n <= 60; n++) {
      const cellNote = parseNoteName(HT_NAMES[n])!;
      for (const col of [HIVELY_COLUMNS[0], HIVELY_PERFLIST_COLUMNS.find((c) => c.type === 'note')!]) {
        expect(col.formatter(n)).toBe(HT_NAMES[n]);
        expect(typedNoteValue(col, cellNote - 1)).toBe(n);
      }
      const cell = { note: cellNote, instrument: 1, volume: 0, effTyp: 0, eff: 0, effTyp2: 0, eff2: 0 };
      expect(encodeAHXCell(cell)[0] >> 2).toBe(n);
      expect(hivelyHVLEncoder.encodePattern([cell], 0)[0]).toBe(n);
    }
  });

  it('Z in a fresh AHX/HVL song types C-3 = byte 25, as HivelyTracker\'s basekey 24 does', () => {
    const octave = typingOctaveFor('AHX');
    expect(typingOctaveFor('HVL')).toBe(octave);
    const value = typedNoteValue(HIVELY_COLUMNS[0], typedPitch('z', octave)!);
    expect(value).toBe(25);
    expect(HIVELY_COLUMNS[0].formatter(value!)).toBe('C-3');
  });
});
