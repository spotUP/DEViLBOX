/**
 * Pins the chop generator's output as it was before the Round 2 Phase C fill controls,
 * styles, pitch tricks and channel split. chopPatternPinned.json was written by the
 * pre-change generator. With every new option unset, old seeds must keep their pattern
 * bit for bit, for every old style, density and variation, in both slice methods.
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, it, expect } from 'vitest';
import { pinnedOutputs } from './chopFixture';
import { chopEventsToCells, generateChopPattern } from '../BreakPatternGenerator';

describe('chop generator output is pinned for old options', () => {
  it('events for every old style, three seeds, four density/variation pairs, and cells in both slice methods', () => {
    const pinned: unknown = JSON.parse(readFileSync(join(__dirname, 'chopPatternPinned.json'), 'utf8'));
    expect(pinnedOutputs(generateChopPattern, chopEventsToCells)).toEqual(pinned);
  });
});
