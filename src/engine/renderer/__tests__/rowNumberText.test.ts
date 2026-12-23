// @vitest-environment node
/** Settings > Number Format decides the row-number base on every grid; a design card only sets the digit count. */
import { describe, it, expect } from 'vitest';
import { rowNumberText } from '../TrackerGLRenderer';

describe('rowNumberText', () => {
  it('follows the setting with no card', () => {
    expect(rowNumberText(26, undefined, false)).toBe('26');
    expect(rowNumberText(26, undefined, true)).toBe('1A');
  });
  it('keeps the setting over a hex card (TFMX hex4, Oktalyzer hex2)', () => {
    expect(rowNumberText(26, 'hex4', false)).toBe('0026');
    expect(rowNumberText(26, 'hex2', false)).toBe('26');
    expect(rowNumberText(26, 'hex4', true)).toBe('001A');
  });
  it('keeps the setting over a decimal card (MED dec3)', () => {
    expect(rowNumberText(26, 'dec3', true)).toBe('01A');
    expect(rowNumberText(26, 'dec3', false)).toBe('026');
  });
  it('does not wrap past 255', () => {
    expect(rowNumberText(256, undefined, false)).toBe('256');
    expect(rowNumberText(-26, undefined, true)).toBe('-1A'); // SunVox lines before line 0
  });
});
