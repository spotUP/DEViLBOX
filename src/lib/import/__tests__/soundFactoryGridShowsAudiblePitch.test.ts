/**
 * Sound Factory (.psf) grid notes sit in the octave the song SOUNDS in, and the
 * imported instruments play at the replayer's rate for that note.
 *
 * Before the fix the grid showed opcode + 13: 36 to 60 semitones above the
 * sound for goldrunner.psf, with 319 notes past the period table (silent on
 * the keyboard). The cell is the typed note: its period comes from the
 * opcode and the instrument's octave (soundfactory.c sf_calc_period), without the voice transpose (playTranspose); a
 * looped wave of L bytes at period P sounds at 3546895 / (P * L) Hz.
 */
import { describe, it, expect, vi } from 'vitest';
import { readFileSync } from 'node:fs';

vi.mock('@lib/import/formats/SoundFactoryParser', async (importOriginal) => {
  const mod = await importOriginal<typeof import('@lib/import/formats/SoundFactoryParser')>();
  return { ...mod, parseSoundFactoryFile: vi.fn(mod.parseSoundFactoryFile) };
});

import { parseModuleToSong } from '@/lib/import/parseModuleToSong';
import { parseSoundFactoryFile } from '@lib/import/formats/SoundFactoryParser';
import { noteToPeriod } from '@/lib/amiga/periodNotes';
import { xmNoteToMidi } from '@/lib/xmConversions';
import { freqToMidi } from '@/engine/mame/MAMEPitchUtils';
import { samplePlaybackRate } from '@/engine/samplePlaybackRate';
import { soundFactoryPeriod } from '@/lib/import/formats/soundFactoryPitch';

const PAL = 3546895;

describe('Sound Factory grid shows the audible pitch', () => {
  it('goldrunner.psf: notes in range, a known cell names its heard note, the instrument plays the replayer rate', async () => {
    const raw = new Uint8Array(readFileSync('public/data/songs/soundfactory/goldrunner.psf'));
    vi.mocked(parseSoundFactoryFile).mockClear();
    const song = await parseModuleToSong(new File([raw], 'goldrunner.psf'));
    expect(vi.mocked(parseSoundFactoryFile)).toHaveBeenCalledTimes(1);

    const notes = song.patterns.flatMap((p) => p.channels.flatMap((c) => c.rows.map((r) => r.note))).filter((n) => n > 0);
    expect(notes.length).toBe(2138); // 2078 stored notes, 60 of them heard twice before the replayer's state repeats
    expect(notes.every((n) => n >= 1 && n <= 96)).toBe(true);
    // Every note inside the period table plays; the old naming left 319 past it.
    // The 9 left are real pitches above B-5 (instrument 1's 8-byte wave at C-7)
    // and one clamp, beyond noteToPeriod's 72-note table.
    expect(notes.filter((n) => noteToPeriod(n) <= 0).length).toBe(8); // one pass of the song (was 12: loop-body notes repeated by the buggy walk)

    // Pattern 0, channel 2, row 5 plays slot 14, the 1280-byte drum another voice defined (the slots are shared). The old
    // per-voice walk missed that definition and named instrument 1 here.
    expect(song.patterns[0].channels[1].rows[5].instrument).toBe(8);

    // Pattern 1, channel 1, row 1 (tick 390): opcode 50 (D, octave 4) on instrument 1, an 8-byte looped wave at sampling
    // period 428, octave 6. The replayer period floor(428 * 0.8909) * 4 = 1524 sounds 3546895 / (1524 * 8) = 290.9 Hz: D4 (MIDI 62), grid note 51.
    const layout = song.uadePatternLayout!;
    const off = layout.getCellFileOffset!(1, 1, 0);
    const opcode = raw[off];
    const cell = song.patterns[1].channels[0].rows[1];
    const inst = song.instruments.find((i) => i.id === cell.instrument)!;
    const pitch = inst.metadata!.soundFactoryPitch!;
    expect({ opcode, instrument: cell.instrument }).toEqual({ opcode: 50, instrument: 1 });
    const period = soundFactoryPeriod(pitch, opcode);
    expect(period).toBe(1524);
    const heardHz = PAL / (period * pitch.sampleLength * 2);
    expect(cell.note).toBe(51);
    expect(Math.abs(xmNoteToMidi(cell.note)! - freqToMidi(heardHz))).toBeLessThan(0.5);

    // The Sampler at that grid note plays the replayer's byte rate (3546895 / 1524
    // = 2327.4 bytes/s) within table rounding.
    const productBytesPerSec = samplePlaybackRate(inst, cell.note) * (inst.sample?.sampleRate ?? 0);
    expect(Math.abs(productBytesPerSec / (PAL / period) - 1)).toBeLessThan(0.015);

    // decodeCell (chip RAM read-back) names the stored opcode the same way.
    expect(layout.decodeCell!(raw.slice(off, off + 3), off).note).toBe(51);
  });
});
