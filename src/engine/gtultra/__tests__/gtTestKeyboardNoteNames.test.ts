/**
 * GT-NEWSONG-PITCH: the instrument editor test keyboard sends Tone note names ("C4", "C#4").
 * toGTNote parsed only "C-4"/"C#4", so every white key fell to GT C-0 (about 16 Hz, silent).
 */
import { describe, it, expect, vi } from 'vitest';
import { toGTNote } from '../GTUltraSynth';

vi.mock('@/stores/useFormatStore', () => ({ useFormatStore: { getState: () => ({}) } }));
vi.mock('@/stores/useInstrumentStore', () => ({ useInstrumentStore: { getState: () => ({ instruments: [] }) } }));

const FIRSTNOTE = 0x60;

describe('GT Ultra test keyboard note names', () => {
  it('maps every key of an octave to its own GT note', () => {
    const names = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];
    expect(names.map((n) => toGTNote(`${n}4`))).toEqual(names.map((_, i) => FIRSTNOTE + 48 + i));
  });

  it('keeps tracker "C-4" and flat names on the same note', () => {
    expect(toGTNote('C-4')).toBe(FIRSTNOTE + 48);
    expect(toGTNote('Db3')).toBe(toGTNote('C#3'));
  });
});
