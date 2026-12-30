/** The 1982 letter rules read EA as in HEAR, so SAM sang "where is my heer-t" (owner, 2026-12-28). */
import { describe, it, expect } from 'vitest';
// @ts-expect-error -- SamJs is a JavaScript library without types
import SamJs from '../../sam/samjs';

describe('SAM letter rules for HEAR before T and D', () => {
  it.each([
    ['HEART', '/HAA5RT'], ['HEARTS', '/HAA5RTS'], ['HEARTH', '/HAA5RTH'],
    ['HEARD', '/HER5D'], ['HEAR', '/HIY5R'], ['HART', '/HAA5RT'],
  ])('%s is spoken as %s', (word, phonemes) => {
    expect(SamJs.convert(word).trim()).toBe(phonemes);
  });
});

/** The last TH rule took the T of SWEET and the H of HEART as one sound: "swee-theert". */
describe('SAM letter rules for a compound with T before H', () => {
  it.each(['SWEET HEART', 'LIGHT HOUSE', 'KNIGHT HOOD', 'HOT HEAD', 'POT HOLE', 'FOOT HOLD', 'SHORT HAND', 'MEAT HOOK', 'ANT HILL'])(
    '%s keeps its T and its H when written as one word', (words) => {
      expect(SamJs.convert(words.replace(' ', ''))).toMatch(/T\/H/);
    });

  it('says sweetheart with the heart of HEART', () => {
    expect(SamJs.convert('SWEETHEART').trim()).toBe('SWIY4T/HAA5RT');
    expect(SamJs.convert('SWEETHEARTS').trim()).toBe('SWIY4T/HAA5RTS');
  });

  it.each(['EARTH', 'WEATHER', 'MOTHER', 'THOUSAND', 'THREAD', 'CATHOLIC', 'THEATER', 'THAN', 'THOUGHT', 'WITHHOLD'])(
    '%s keeps its TH', (word) => {
      expect(SamJs.convert(word)).not.toMatch(/T\/H/);
      expect(SamJs.convert(word)).toMatch(/TH|DH/);
    });
});

/** Compared over 303,897 words, spoken forms from the CMU dictionary: the compound rules had taken the TH of these. */
describe('SAM letter rules around HEART and THOLE hit no other word', () => {
  it.each(['THOLE', 'THOLEPIN', 'ANETHOLE', 'BERTHOLD', 'BARTHOLD', 'SOUTHOLD'])('%s keeps its TH', (word) => {
    expect(SamJs.convert(word)).toMatch(/TH/);
    expect(SamJs.convert(word)).not.toMatch(/T\/H/);
  });

  it.each(['NIGHT HAWK', 'SHORT HAIR', 'PORT HOLE', 'SHORT HANDED', 'UNIT HOLDER'])('%s keeps its T and its H as one word', (words) => {
    expect(SamJs.convert(words.replace(' ', ''))).toMatch(/T\/H/);
  });

  it.each([
    ['DISHEARTENED', 'DIHS/HAA5RTIY4ND'], ['BIGHEARTED', 'BIHG/HAA5RTIXD'], ['MISHEARD', 'MIHS/HER5D'], ['MISHEAR', 'MIHS/HIY5R'],
    ['HEARSE', '/HER5S'], ['REHEARSAL', 'RIY/HER5SUL'], ['REHEARSING', 'RIY/HER5SIHNX'], ['HEARKEN', '/HAA5RKEHN'],
    ['HEARS', '/HIY5RZ'], ['HEARSAY', '/HIY5RSEY5'], ['SHEARS', 'SHIY5RZ'], ['REHEAR', 'RIY/HIY5R'],
  ])('%s is spoken as %s', (word, phonemes) => {
    expect(SamJs.convert(word).trim()).toBe(phonemes);
  });
});

/** The last 27 words of the CMU dictionary with a T and an H that SAM said with TH. */
describe('SAM letter rules for names and compounds with T before H', () => {
  it.each((
    'ALTHAUS ALTHOFF GITHUB GOTTHELF GROTHAUS HOLTHAUS KRAUTHAMMER LIGHTHALL LIGHTHIZER MATTHAU MATTHAUSEN NIGHTHORSE OLTHOFF OSTHOFF ' +
    'POTTHOFF POTTHURST PUTHOFF SAATHOFF TUTHILL WALTHOSE WERTHEIM WERTHEIMER WESTHAMPTON WESTHEIMER WESTHOFF WORTHOG WURSTHAUS'
  ).split(' '))('%s keeps its T and its H', (word) => {
    expect(SamJs.convert(word)).toMatch(/T\/H/);
  });
  it.each(['NORTHAMPTON', 'SOUTHAMPTON', 'MATTHEW', 'WORTHIER', 'AUTHOR', 'THOSE'])('%s keeps its TH', (word) => {
    expect(SamJs.convert(word)).toMatch(/TH|DH/);
    expect(SamJs.convert(word)).not.toMatch(/T\/H/);
  });
});

/** The vowel in front of -LESS is that of the word without it, and its silent E stays silent. */
describe('SAM letter rules for -ELESS', () => {
  it.each([['NAMELESS', 'NEYMLEHS'], ['HOMELESS', '/HOW5MLEHS'], ['CARELESSLY', 'KEH4RLEHSLIY'], ['BLESS', 'BLEHS']])('%s is spoken as %s', (word, phonemes) => {
    expect(SamJs.convert(word).trim()).toBe(phonemes);
  });
});
