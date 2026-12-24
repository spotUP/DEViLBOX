/**
 * A key on a PumaTracker instrument sounds the pitch the song plays for that grid note and instrument. Puma's instrument
 * pitch script ("insf") sets a D0 note offset that the note holds: st-castle instruments 1 and 3 play 12 semitones under
 * the grid note from note-on, st-castle 2 opens D0 0 for 2 ticks and then holds D0 -24 (12 under), lv1a 9, 10, 11 play 7
 * under and 12 plays 9 under. The parser now reads that offset into the
 * Sampler's modPlayback.relativeNote and keyboardPeriod adds it, so the key matches the song. A 32-byte wave's grid note is
 * the heard one, two octaves above its period, so its relativeNote is 24 lower still.
 * The lv1a offset instruments sit only in tracks the order list never plays (played: 4, 6, 7, 13, 14, 15; counted from
 * the grid and from the file's order + track bytes), so they get the parse check only; the song comparison runs on
 * st-castle 1, 2 and 3 with lv1a 4 as the script-free control.
 *
 * Measured, both sides real: the song through the PumaTracker worklet + WASM with one channel audible, from the DMA start
 * of the instrument's first note on that channel, past the script's lead-in ticks (`held`: the ticks before the held
 * pitch command); the key through ToneEngine (renderKeys) at the cell's sounded grid note. Pitch = fundamentalHz over
 * three ticks; script-free instruments are the control.
 */
import { describe, it, expect } from 'vitest';
import { startWorklet, songBuffer, stereoOutputs } from './workletHarness';
import { renderKeys } from './uadeKeyHarness';
import { fundamentalHz, FPT } from './keyboardPreviewHarness';
import { parsePumaTrackerFile } from '@/lib/import/formats/PumaTrackerParser';
import { soundedGridNote } from '@/engine/uade/soundedGridNote';
import { isPitchedNote, noteValueToMidi } from '@/lib/tracker/noteValue';

const NAMES = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];
const toneName = (note: number) => { const m = noteValueToMidi(note)!; return `${NAMES[m % 12]}${Math.floor(m / 12) - 1}`; };
const WINDOW = 3 * FPT;

// held: ticks the pitch script plays before its held command (st-castle 2: D0 0 for 2 ticks, then D0 -24 held).
const CASES: Array<{ file: string; ins: number; shift: number; held: number }> = [
  { file: 'st-castle.puma', ins: 1, shift: -36, held: 0 },
  { file: 'st-castle.puma', ins: 3, shift: -36, held: 0 },
  { file: 'st-castle.puma', ins: 2, shift: -36, held: 2 },
  { file: 'liquid kids - lv1a.puma', ins: 4, shift: -24, held: 0 },
];

// Offset instruments no order plays: the parsed note-on offset only (no song note to compare against).
const UNPLAYED: Array<{ file: string; ins: number; shift: number }> = [
  { file: 'liquid kids - lv1a.puma', ins: 9, shift: -31 },
  { file: 'liquid kids - lv1a.puma', ins: 10, shift: -31 },
  { file: 'liquid kids - lv1a.puma', ins: 11, shift: -31 },
  { file: 'liquid kids - lv1a.puma', ins: 12, shift: -33 },
];

describe('PumaTracker key preview sounds the song pitch (pitch script note offset)', { timeout: 300_000 }, () => {
  for (const c of UNPLAYED) {
    it(`${c.file} instrument ${c.ins} parses its pitch script offset (${c.shift} semitones)`, async () => {
      const path = `public/data/songs/pumatracker/${c.file}`;
      const song = await parsePumaTrackerFile(songBuffer(path), path);
      expect(song.instruments.find((i) => i.id === c.ins)?.metadata?.modPlayback?.relativeNote).toBe(c.shift);
    });
  }
  for (const c of CASES) {
    it(`${c.file} instrument ${c.ins} (script ${c.shift} semitones)`, async () => {
      const path = `public/data/songs/pumatracker/${c.file}`;
      const song = await parsePumaTrackerFile(songBuffer(path), path);
      const inst = song.instruments.find((i) => i.id === c.ins)!;

      // The instrument's first note in play order: its channel, its index among that channel's notes, its sounded note.
      let hit: { ch: number; k: number; note: number } | null = null;
      const seen = [0, 0, 0, 0];
      // The grid holds the typed note and instrument; the order's transposes are play-time (docs/FORMAT_TYPED_NOTE_GRID.md).
      const layout = song.uadeVariableLayout;
      expect(layout?.playInstrumentTranspose, 'PumaTracker layout reports the order instrument transpose').toBeDefined();
      for (const p of song.songPositions) {
        for (let row = 0; row < song.patterns[p].length && !hit; row++) {
          for (let ch = 0; ch < 4 && !hit; ch++) {
            const cell = song.patterns[p].channels[ch].rows[row];
            if (!isPitchedNote(cell.note)) continue;
            // The player's instrument: (typed + order instrTranspose) & 0x1F on a non-zero typed instrument.
            const played = cell.instrument ? (cell.instrument + layout!.playInstrumentTranspose!(p, row, ch)) & 0x1F : 0;
            if (played === c.ins) hit = { ch, k: seen[ch], note: soundedGridNote(layout, cell.note, p, row, ch) };
            seen[ch]++;
          }
        }
        if (hit) break;
      }
      expect(hit, 'instrument plays in the song').not.toBeNull();
      const { ch, k, note } = hit!;

      const { proc, send, posted } = await startWorklet('pumatracker', 'PumaTracker', undefined, 'Pumatracker');
      await send({ type: 'loadModule', moduleData: songBuffer(path) });
      for (let o = 0; o < 4; o++) if (o !== ch) await send({ type: 'setChannelGain', channel: o, gain: 0 });
      const songOut = new Float32Array(c.held * FPT + WINDOW + 128);
      let at = -1;
      for (let q = 0; q < 50 * 60 * 400 && at < songOut.length; q++) {
        const o = stereoOutputs(1);
        proc.process([], o);
        while (posted.length) {
          const m = posted.shift() as { type?: string; noteStarts?: number[] };
          if (at < 0 && m.type === 'chLevels' && m.noteStarts && m.noteStarts[ch] > k) at = 0;
        }
        if (at >= 0) for (let i = 0; i < 128 && at < songOut.length; i++) songOut[at++] = o[0][0][i] + o[0][1][i]; // LRRL: either side
      }
      expect(at, 'song reached the note').toBeGreaterThanOrEqual(songOut.length);
      const songOn = songOut.findIndex((v) => Math.abs(v) > 1e-4);
      const heldOn = songOn + c.held * FPT;
      const songHz = fundamentalHz(songOut.subarray(heldOn, heldOn + WINDOW - 128), 40, 3000);

      const keyOut = await renderKeys(inst, [{ note: toneName(note), at: 0 }], 0.3);
      const keyOn = keyOut.findIndex((v) => Math.abs(v) > 1e-4);
      const keyHz = fundamentalHz(keyOut.subarray(keyOn, keyOn + WINDOW - 128), 40, 3000);

      // Before the fix: the same instrument without the parsed offset.
      const bare = structuredClone(inst);
      if (bare.metadata?.modPlayback) bare.metadata.modPlayback.relativeNote = 0;
      const bareOut = await renderKeys(bare, [{ note: toneName(note), at: 0 }], 0.3);
      const bareOn = bareOut.findIndex((v) => Math.abs(v) > 1e-4);
      const bareHz = fundamentalHz(bareOut.subarray(bareOn, bareOn + WINDOW - 128), 40, 3000);

      const cents = 1200 * Math.log2(keyHz / songHz);
      console.log(`[puma key] ${c.file} ins ${c.ins} ch ${ch} note ${note} (${toneName(note)}): song ${songHz.toFixed(1)} Hz, key ${keyHz.toFixed(1)} Hz (${cents.toFixed(0)} cents), without offset ${bareHz.toFixed(1)} Hz (${(1200 * Math.log2(bareHz / songHz)).toFixed(0)} cents)`);
      expect(songHz).toBeGreaterThan(0);
      expect(Math.abs(cents), `key ${keyHz.toFixed(1)} Hz vs song ${songHz.toFixed(1)} Hz`).toBeLessThan(30);
      expect(inst.metadata?.modPlayback?.relativeNote ?? 0, 'parsed note-on offset').toBe(c.shift);
    });
  }
});
