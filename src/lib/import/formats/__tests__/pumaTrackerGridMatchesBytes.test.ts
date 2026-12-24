/**
 * Owner report 2026-12-02: "the puma grid is made up bogus". The parser copied each track entry's note, instrument and
 * effect onto every row of the entry's duration, named the note byte three octaves high (12 + noteX2 / 2, OpenMPT's C-5
 * base) and invented a follow-on portamento on rows the file does not hold.
 *
 * The player (third-party/nuade/players/pumatracker/pumatracker.c read_track_entry) reads an entry at its first row only and
 * plays the period k_periods[noteX2 / 2]. This test reads the files with its own byte reader and checks every cell of the
 * grid against it: the entry row holds the entry, the rows after it are empty, and the note is the period's name
 * (byte 0x62 = k_periods[49] = 428 = C-2 = note 25), two octaves up when the instrument loops a built-in 32-byte wave: Paula
 * repeats it as one cycle, so byte 0x62 is heard as C-4.
 */
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'fs';
import { parsePumaTrackerFile } from '../PumaTrackerParser';
import { exportPumaTrackerFile } from '@/lib/export/PumaTrackerExporter';
import { baselineOf, setGridBaseline } from '@/lib/song/gridBaseline';
import { periodToNote } from '@/lib/amiga/periodNotes';

const DIR = 'public/data/songs/pumatracker';
const ab = (f: string): ArrayBuffer => { const b = readFileSync(`${DIR}/${f}`); return b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength) as ArrayBuffer; };

/** Semitones per instrument: the first volume event is C0 <slot>, slots 0-9 are samples, the higher ones 32-byte waves. */
function waveShifts(b: Uint8Array): number[] {
  const out: number[] = [];
  for (let i = 0; i + 8 < b.length; i++) if (String.fromCharCode(...b.subarray(i, i + 4)) === 'inst' && b[i + 4] === 0xC0) out.push(b[i + 5] >= 10 ? 24 : 0);
  return out;
}

/** Independent reader: the entries of each track, at their first row; null on the rows an entry holds after its first. */
function readTracks(b: Uint8Array): { orders: number; tracks: Array<Array<[number, number, number] | null>> } {
  const r16 = (o: number) => (b[o] << 8) | b[o + 1];
  const orders = r16(12) + 1, count = r16(14);
  let pos = 80 + orders * 14;
  const tracks: Array<Array<[number, number, number] | null>> = [];
  for (let p = 0; p < count; p++) {
    pos += 4; // "patt"
    const rows: Array<[number, number, number] | null> = new Array(32).fill(null);
    for (let row = 0; row < 32; pos += 4) { rows[row] = [b[pos], b[pos + 1], b[pos + 2]]; row += b[pos + 3]; }
    tracks.push(rows);
  }
  return { orders, tracks };
}

for (const F of ['st-castle.puma', 'liquid kids - lv1a.puma']) {
  describe(`${F}: the PumaTracker grid holds the file's entries, nothing more`, () => {
    it('every cell of every order equals the byte dump', async () => {
      const b = new Uint8Array(ab(F));
      const { orders, tracks } = readTracks(b);
      const song = await parsePumaTrackerFile(ab(F), F);
      const shifts = waveShifts(b);
      expect(shifts.length).toBe((b[16] << 8) | b[17]);
      let notes = 0, empty = 0, waves = 0;
      for (let o = 0; o < orders; o++) {
        const pat = song.patterns[song.songPositions[o]];
        for (let ch = 0; ch < 4; ch++) {
          const t = tracks[b[80 + o * 14 + ch * 3]];
          for (let r = 0; r < 32; r++) {
            const c = pat.channels[ch].rows[r], e = t[r], at = `order ${o} ch ${ch} row ${r}`;
            const speed = ch === 0 && r === 0 && c.effTyp === 0x0F;
            if (!e) {
              expect([c.note, c.instrument, speed ? 0 : c.effTyp, c.effTyp2], at).toEqual([0, 0, 0, 0]);
              empty++;
              continue;
            }
            const idx = e[0] / 2;
            // k_periods index 25 is 1712 = C-0 = note 1: from there up the index names the note directly.
            const shift = shifts[(e[1] & 0x1F) - 1] ?? 0;
            const pitch = idx - 24 + shift;
            if (idx) { expect(c.note, at).toBe(pitch >= 1 ? pitch : pitch - 1); notes++; if (shift) waves++; }
            else expect(c.note, at).toBe(0);
            expect(c.instrument, at).toBe(e[1] & 0x1F);
            expect(c.effTyp2, at).toBe(0);
          }
        }
      }
      expect(notes, 'the song has notes').toBeGreaterThan(50);
      expect(waves, 'the song plays waves').toBeGreaterThan(50);
      expect(empty, 'continuation rows stay empty').toBeGreaterThan(100);
    });

    it('the note is the name of the period the player plays', async () => {
      const song = await parsePumaTrackerFile(ab(F), F);
      // 0x62 = k_periods[49] = 428 = C-2.
      expect(periodToNote(428)).toBe(25);
      const octaves = new Map<number, number>();
      for (const p of song.patterns) for (const ch of p.channels) for (const c of ch.rows) if (c.note > 0) octaves.set(Math.floor((c.note - 1) / 12), (octaves.get(Math.floor((c.note - 1) / 12)) ?? 0) + 1);
      expect(Math.max(...octaves.keys()), 'no note above octave 5').toBeLessThanOrEqual(5);
    });

    it('an effect at channel 0 row 0 and the order speed both survive the grid and both exports', async () => {
      // Neither real file stores an effect on the entry at channel 0 row 0 of an order that sets a speed, so the effect is
      // typed into the real song's grid next to the speed (second column) and written by the exporter.
      const buf = ab(F);
      const b = new Uint8Array(buf);
      const { orders } = readTracks(b);
      const speedOf = (bytes: Uint8Array, o: number) => bytes[80 + o * 14 + 12];
      const o = Array.from({ length: orders }, (_, i) => i).find((i) => speedOf(b, i) > 0)!;
      expect(o, 'an order sets a speed').toBeDefined();
      const song = await parsePumaTrackerFile(buf, F);
      const p = song.songPositions[o];
      const cell = song.patterns[p].channels[0].rows[0];
      expect([cell.effTyp, cell.eff]).toEqual([0x0F, speedOf(b, o)]);
      setGridBaseline(baselineOf(song.patterns));
      song.patterns[p].channels[0].rows[0] = { ...cell, effTyp2: 0x0C, eff2: 0x20 };
      const patched = exportPumaTrackerFile(song);
      setGridBaseline(null);
      const back = await parsePumaTrackerFile(patched.buffer.slice(patched.byteOffset, patched.byteOffset + patched.byteLength) as ArrayBuffer, F);
      const c1 = back.patterns[back.songPositions[o]].channels[0].rows[0];
      expect([c1.effTyp, c1.eff, c1.effTyp2, c1.eff2], 'grid shows effect and speed').toEqual([0x0C, 0x20, 0x0F, speedOf(b, o)]);
      // Rebuild export (no loaded layout): every order keeps its speed, the edited order keeps its effect.
      back.uadeVariableLayout = undefined;
      const rebuilt = exportPumaTrackerFile(back);
      for (let i = 0; i < orders; i++) expect(speedOf(rebuilt, i), `order ${i} speed`).toBe(speedOf(b, i));
      const again = await parsePumaTrackerFile(rebuilt.buffer.slice(rebuilt.byteOffset, rebuilt.byteOffset + rebuilt.byteLength) as ArrayBuffer, F);
      const c2 = again.patterns[again.songPositions[o]].channels[0].rows[0];
      expect([c2.effTyp, c2.eff, c2.effTyp2, c2.eff2], 'rebuilt grid shows effect and speed').toEqual([0x0C, 0x20, 0x0F, speedOf(b, o)]);
    });

    it('unedited export is byte-identical; an edit inside an entry cuts the entry there', async () => {
      const buf = ab(F);
      const song = await parsePumaTrackerFile(buf, F);
      expect(Buffer.from(exportPumaTrackerFile(song)).equals(Buffer.from(new Uint8Array(buf)))).toBe(true);
      // Find an entry longer than one row on order 0 and type a note on its second row.
      const b = new Uint8Array(buf);
      const { tracks } = readTracks(b);
      const p = song.songPositions[0];
      let ch = -1, row = -1;
      for (let c = 0; c < 4 && ch < 0; c++) {
        const t = tracks[b[80 + c * 3]];
        for (let r = 0; r < 31; r++) if (t[r] && !t[r + 1]) { ch = c; row = r + 1; break; }
      }
      expect(ch, 'order 0 holds an entry longer than one row').toBeGreaterThanOrEqual(0);
      setGridBaseline(baselineOf(song.patterns));
      song.patterns[p].channels[ch].rows[row] = { ...song.patterns[p].channels[ch].rows[row], note: 25, instrument: 1 };
      const out = exportPumaTrackerFile(song);
      setGridBaseline(null);
      const back = await parsePumaTrackerFile(out.buffer.slice(out.byteOffset, out.byteOffset + out.byteLength) as ArrayBuffer, F);
      const q = back.songPositions[0];
      const before = song.patterns[p].channels[ch].rows, after = back.patterns[q].channels[ch].rows;
      expect(after[row].note).toBe(25);
      expect(after[row].instrument).toBe(1);
      for (let r = 0; r < 32; r++) if (r !== row) expect([after[r].note, after[r].instrument], `row ${r}`).toEqual([before[r].note, before[r].instrument]);
    });
  });
}
