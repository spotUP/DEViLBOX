/**
 * TR-707 silent in the tracker (owner 2026-10-20: "tr-707 plays silent").
 *
 * The chip maps drums to MIDI 35-56 (B-1 to G#-2 in GM drum layout), and the tracker's
 * default octave writes C-4 = MIDI 60. getDrumHit returned nullptr for every note
 * outside that window, so noteOn did nothing. Notes outside the window now fold onto
 * it by octave, so C-4 plays the bass drum (as MIDI 36 does), C#4 the rimshot and so on.
 *
 * Drives the shipped bundle (public/mame/TR707.{js,wasm}) with the real ROMs from
 * public/roms/tr707/tr707.zip, the same files the app loads.
 */
import { describe, it, expect } from 'vitest';
import { TR707_CHIP_AVAILABLE, createTR707Chip, readTR707ROM } from '@/test/audio/tr707Chip';

/** Peak output over 0.25 s after one noteOn on a fresh chip. */
async function peakAfterNote(note: number): Promise<number> {
  const chip = await createTR707Chip(44100);
  chip.loadROM(0, await readTR707ROM());
  return chip.render(note, 127, 0.25)[0].reduce((peak, v) => Math.max(peak, Math.abs(v)), 0);
}

describe('TR-707 plays the notes the tracker writes', () => {
  it.skipIf(!TR707_CHIP_AVAILABLE)('C-4, C#4, D-4 and C-1 all sound, like their in-window octaves', async () => {
    const inWindow = await peakAfterNote(36); // bass drum, always mapped
    expect(inWindow).toBeGreaterThan(0.01);
    for (const note of [60, 61, 62, 24]) {
      expect(await peakAfterNote(note), `MIDI ${note}`).toBeGreaterThan(0.01);
    }
    // C-4 folds onto the same bass drum as MIDI 36.
    expect(await peakAfterNote(60)).toBeCloseTo(inWindow, 5);
  }, 60_000);
});
