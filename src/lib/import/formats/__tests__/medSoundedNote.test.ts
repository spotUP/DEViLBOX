import { describe, it, expect } from 'vitest';
import { medSoundedNote } from '../medSoundedNote';

const plain = { playTranspose: 0, strans: 0, folds: true, foldAt: 49 };

describe('medSoundedNote (Load_med.cpp :1144 strans, :1130-1135 fold)', () => {
  it('adds playtransp and strans', () => {
    expect(medSoundedNote(37, { ...plain, playTranspose: -2, strans: 5 })).toBe(40);
  });
  it('folds a plain sample at or above the fold point down whole octaves', () => {
    expect(medSoundedNote(48, plain)).toBe(48);
    expect(medSoundedNote(49, plain)).toBe(37);
    expect(medSoundedNote(60, plain)).toBe(48);
    expect(medSoundedNote(61, plain)).toBe(37);
    expect(medSoundedNote(44, { ...plain, strans: 7 })).toBe(39); // 51 folds after strans
  });
  it('uses the MIX fold point and leaves synths and multi-octave samples alone', () => {
    expect(medSoundedNote(60, { ...plain, foldAt: 61 })).toBe(60);
    expect(medSoundedNote(61, { ...plain, foldAt: 61 })).toBe(49);
    expect(medSoundedNote(70, { ...plain, folds: false })).toBe(70);
  });
  it('never goes below grid note 1', () => {
    expect(medSoundedNote(2, { ...plain, strans: -12 })).toBe(1);
  });
});
