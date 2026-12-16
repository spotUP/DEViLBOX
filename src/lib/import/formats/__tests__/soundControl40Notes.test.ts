/**
 * Sound Control 4.0 note range (SC40-HIGH-NOTES-EXPORT). The player (NostalgicPlayer SoundControl40_50Player.cs) plays
 * note byte octave<<4|semitone through a 96-entry period table, BasePeriod >> 2..9: C-0..B-4 in the grid. A note above
 * B-3 used to encode to byte 0 (the wait marker), so export turned it into a wait.
 */
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { parseSoundControlFile } from '../SoundControlParser';
import { exportSoundControl } from '@/lib/export/SoundControlExporter';
import { setGridBaseline, baselineOf } from '@/lib/song/gridBaseline';
import { sc40NoteToXm, xmToSc40Note } from '@/engine/uade/encoders/SoundControlEncoder';

const template = new Uint8Array(readFileSync('public/templates/soundControl.sc'));

describe('Sound Control 4.0 note range', () => {
  it('note byte 0x40 plays period 856 (C-1, note 13); every grid note C-0..B-4 has a byte that reads back to it', () => {
    expect(sc40NoteToXm(0x40)).toBe(13);
    for (let note = 1; note <= 60; note++) expect(sc40NoteToXm(xmToSc40Note(note)), `note ${note}`).toBe(note);
    expect(xmToSc40Note(61), 'C-5 is past the period table').toBe(0);
  });

  it('the grid refuses a note the module cannot hold', () => {
    const layout = parseSoundControlFile(template, 'x.sc')!.uadePatternLayout!;
    expect(layout.storeNote?.(0, 0, 0, 55)).toEqual({ note: 55 });
    expect(layout.storeNote?.(0, 0, 0, 61)).toBeNull();
  });

  it('a note above B-3 exports and reloads as the same note', async () => {
    const song = parseSoundControlFile(template, 'x.sc')!;
    setGridBaseline(baselineOf(song.patterns));
    const note = 55; // F#-4, above ProTracker's B-3
    song.patterns[0].channels[0].rows[0] = { ...song.patterns[0].channels[0].rows[0], note, instrument: 1, volume: 64 };
    const out = await exportSoundControl(song);
    expect(out.warnings, out.warnings.join(';')).toEqual([]);
    const back = parseSoundControlFile(new Uint8Array(await out.data.arrayBuffer()), 'x.sc')!;
    expect(back.patterns[0].channels[0].rows[0].note).toBe(note);
  });
});
