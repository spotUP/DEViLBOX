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
