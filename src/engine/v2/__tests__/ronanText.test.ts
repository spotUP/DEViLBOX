import { describe, expect, it } from 'vitest';
import { KNOWN_PHONEMES } from '@engine/speech/Reciter';
import { isRonanText, RONAN_KNOWN_CODES, textToRonan, vowelsToRonan } from '../ronanText';

const notes = (text: string): number => (textToRonan(text).match(/!/g) ?? []).length;

describe('English to V2 phoneme text', () => {
  it('gives one note to each syllable', () => {
    for (const [word, count] of [['la', 1], ['hello world', 3], ['happy', 2], ['little', 2], ['button', 2], ['water', 2],
      ['people', 2], ['singing', 2], ['machine', 2], ['we are the robots', 5], ['strong', 1]] as const) {
      expect(notes(word), `${word}: ${textToRonan(word)}`).toBe(count);
    }
  });

  it('holds the open part of a double vowel and speaks its glide at the note end', () => {
    expect(textToRonan('day')).toBe('!0deh_ih ');
  });

  it('keeps letters apart that the synth would read as one sound', () => {
    // "n" + "g" would be "ng" (the Reciter itself reads the s and h of "grasshopper" as one "sh")
    expect(textToRonan('ungainly', false)).toContain('n1g');
    // The Reciter gives NX + G here, as in "finger"; the synth's table finds "ng" first and then reads the "g"
    expect(textToRonan('engage', false)).toContain('ehngg');
    expect(textToRonan('singing', false)).not.toMatch(/ngg.*ngg/);
  });

  it('passes phoneme text as typed, and reads "Hello!" as English', () => {
    expect(textToRonan('!DHAX_ !kwIH_k ')).toBe('!DHAX_ !kwIH_k ');
    expect(isRonanText('Hello!')).toBe(false);
    expect(notes('Hello!')).toBe(2);
  });

  it('speaks the whole line on one note when it does not sing', () => {
    expect(textToRonan('hello world', false).match(/[!_]/g)).toEqual(['!']);
  });

  it('keeps a line of the text box a text of its own', () => {
    expect(textToRonan('la\nlo').split('\n')).toHaveLength(2);
  });

  it('knows every sound the Reciter can give', () => {
    expect([...KNOWN_PHONEMES].filter((code) => !RONAN_KNOWN_CODES.has(code) && /[A-Z/]/.test(code))).toEqual([]);
  });

  it('sings a vowel sequence one vowel a note', () => {
    expect(vowelsToRonan(['AA', 'IY', 'OW'])).toBe('!aa_!iy_!oh_uh ');
  });
});
