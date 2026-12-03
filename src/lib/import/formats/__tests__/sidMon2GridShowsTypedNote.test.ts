/**
 * SidMon 2 grid shows the TYPED note (owner rule 2026-12-01): a cell holds the pattern note as SidMon 2's editor
 * shows it, never the note plus the step transpose. The transpose stays in the track data and the Sd2 WASM player
 * adds it at play time. So the grid note minus the stored note byte is one constant over the whole song.
 */
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'fs';
import { join } from 'path';
import { parseSidMon2File } from '../SidMon2Parser';

const FILES = ['bruno_time.sid2', 'ice7-intro.sid2'];

describe('SidMon 2 grid shows the typed note', () => {
  for (const name of FILES) {
    it(`${name}: every note cell is its stored note byte at one fixed offset`, async () => {
      const raw = new Uint8Array(readFileSync(join(process.cwd(), 'public/data/songs/sidmon-2', name)));
      const song = (await parseSidMon2File(raw.buffer.slice(raw.byteOffset, raw.byteOffset + raw.byteLength) as ArrayBuffer, name))!;
      const notes = song.uadeVariableLayout!.noteBytes!;
      expect(notes.length).toBeGreaterThan(0);
      const offsets = new Set<number>();
      for (const n of notes) {
        expect(song.patterns[n.pattern].channels[n.channel].rows[n.row].note).toBe(n.note);
        offsets.add(n.note - raw[n.offset]);
      }
      expect([...offsets]).toHaveLength(1);
    });
  }
});
