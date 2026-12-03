/**
 * Regression: the BP SoundMon grid did not show the notes the replayer plays.
 *
 * Symptoms (tools/uade-audit/gridVsPaula.ts on testmod.bp3):
 *   - notes below C-1 read as C-1. The parser named a period through
 *     ProTracker's octaves only, so a bass line 23 11 23 11 (B-1 B-0) showed
 *     B-1 C-1, and 13 11 13 8 showed four C-1s;
 *   - option 10 (transposes off, Soundmon2.2.s bpnext) was ignored, so a
 *     row that switches the step transpose off showed the transposed note;
 *   - the codec's fallback for an edited cell wrote note - 36, two octaves
 *     away from the name it reads back.
 *
 * SoundMonNotes.ts now holds the table and the one mapping both ways (named
 * by the period played, periodNotes 428 = C-2). Parser, codec and exporter
 * all use it.
 *
 * The expected sequences were read from UADE's Paula write log while the real
 * replayer played the file (gridVsPaula note-on rules). The replayer runs the
 * step's four columns on Paula voices 3, 2, 1, 0 (bpnext counts d0 down while
 * it walks the voices up); grid channel k is Paula voice k (step column 3 - k,
 * soundMonStepIndex). Synth voices restart
 * their waveform on every tick, so both sides collapse consecutive repeats.
 */
import { soundedGridNote } from '@/engine/uade/soundedGridNote';
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'fs';
import { join } from 'path';
import { parseSoundMonFile } from '../formats/SoundMonParser';
import { bpNoteToNote, noteToBpNote } from '../formats/SoundMonNotes';
import { encodeSoundMonCell } from '@/engine/uade/encoders/SoundMonEncoder';
import type { TrackerSong } from '@/engine/TrackerReplayer';

function bytes(rel: string): Uint8Array {
  return new Uint8Array(readFileSync(join(process.cwd(), rel)));
}
async function parse(data: Uint8Array, name: string): Promise<TrackerSong> {
  const ab = data.buffer.slice(data.byteOffset, data.byteOffset + data.byteLength) as ArrayBuffer;
  return parseSoundMonFile(ab, name);
}

/**
 * A channel's sounded notes in song order, consecutive repeats collapsed. The grid shows the typed
 * note (owner 2026-12-01); the sounded note adds the step transpose the player applies at play time.
 */
function channelPitches(song: TrackerSong, ch: number, count: number): number[] {
  const out: number[] = [];
  const layout = song.uadePatternLayout!;
  for (const p of song.songPositions) {
    song.patterns[p].channels[ch].rows.forEach((cell, row) => {
      if (out.length === count || cell.note <= 0 || cell.note >= 97) return;
      const sounded = soundedGridNote(layout, cell.note, p, row, ch);
      if (sounded !== out[out.length - 1]) out.push(sounded);
    });
    if (out.length === count) return out;
  }
  return out;
}

describe('BP SoundMon grid plays what the replayer plays', () => {
  it('names SoundMon pitches by the period they play (note 1 = 856 = C-1 = 13)', () => {
    expect(bpNoteToNote(1)).toBe(13);
    expect(bpNoteToNote(-1)).toBe(11);  // 960
    expect(bpNoteToNote(-11)).toBe(1);  // 1712 = C-0
    expect(bpNoteToNote(25)).toBe(37);  // 214 = C-3
    for (let n = -11; n <= 48; n++) if (n !== 0) expect(noteToBpNote(bpNoteToNote(n))).toBe(n);
  });

  it('testmod.bp3: the voices open with the notes Paula plays, below C-1 included', async () => {
    const song = await parse(bytes('public/data/songs/bp-soundmon-3/testmod.bp3'), 'testmod.bp3');
    expect(channelPitches(song, 3, 12)).toEqual([13, 11, 13, 8, 13, 11, 13, 8, 13, 11, 13, 8]); // Paula voice 3
    expect(channelPitches(song, 1, 30)).toEqual([                                              // Paula voice 1
      37, 39, 37, 39, 37, 39, 37, 39, 25, 13, 25, 13, 25, 13, 25, 13,
      25, 13, 25, 13, 25, 13, 25, 13, 23, 11, 23, 11, 23, 11]);
  });

  it('nicktune1.bp: the voices open with the notes Paula plays', async () => {
    const song = await parse(bytes('public/data/songs/bp-soundmon-2/nicktune1.bp'), 'nicktune1.bp');
    expect(channelPitches(song, 3, 16)).toEqual([39, 42, 41, 37, 34, 42, 41, 37, 39, 42, 41, 37, 34, 42, 41, 37]); // voice 3
    expect(channelPitches(song, 2, 4)).toEqual([37, 46, 37, 46]);                                                   // voice 2
    expect(channelPitches(song, 1, 8)).toEqual([15, 27, 15, 27, 15, 27, 15, 27]);                                   // voice 1
  });

  it('option 10 with a high nibble plays the row without the step transpose; the grid shows both typed', async () => {
    // nicktune1 step 0, column 0 (Paula voice 3): pattern 1, transpose 0, rows 0/2 = notes 27/30.
    const data = bytes('public/data/songs/bp-soundmon-2/nicktune1.bp').slice();
    const songLength = (data[30] << 8) | data[31];
    data[512 + 3] = 5;                               // step 0, column 0: transpose +5
    const row0 = 512 + songLength * 16;              // pattern 1, row 0
    data[row0 + 1] = (data[row0 + 1] & 0xf0) | 10;   // option 10 ...
    data[row0 + 2] = 0x10;                           // ... high nibble: transpose off
    const song = await parse(data, 'nicktune1.bp');
    const rows = song.patterns[0].channels[3].rows;
    expect(rows[0].note).toBe(bpNoteToNote(27));     // typed
    expect(rows[2].note).toBe(bpNoteToNote(30));     // typed; the +5 applies at play time
    const layout = song.uadePatternLayout!;
    expect(layout.playTranspose!(0, 0, 3)).toBe(0);  // option 10: transpose off
    expect(layout.playTranspose!(0, 2, 3)).toBe(5);  // transposed
  });

  it('grid channel 0 reads step column 3, the one Paula voice 0 plays (bpnext moveq #3,d0)', async () => {
    const data = bytes('public/data/songs/bp-soundmon-2/nicktune1.bp');
    const song = await parse(data, 'nicktune1.bp');
    const songLength = (data[30] << 8) | data[31];
    const patterns = song.uadePatternLayout!;
    const blocks = patterns.patternDataFileOffset;
    const steps = blocks - songLength * 16;
    const stepPattern = (col: number) => (data[steps + col * 4] << 8) | data[steps + col * 4 + 1];
    for (let ch = 0; ch < 4; ch++) {
      const p = stepPattern(3 - ch);
      expect(patterns.getCellFileOffset!(0, 0, ch)).toBe(p === 0 ? 0 : blocks + (p - 1) * 48);
    }
  });

  it('the codec writes an edited note back as the value that plays it', () => {
    const cell = { note: 11, instrument: 4, volume: 0, effTyp: 0, eff: 0, effTyp2: 0, eff2: 0 };
    expect(encodeSoundMonCell(cell)[0]).toBe(0xff); // -1 plays 960 = A#-0 = note 11
  });
});
