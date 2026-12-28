/** The first samples of a SAM render were never written and stood at full scale: a click at the start of every word. */
import { expect, it } from 'vitest';
// @ts-expect-error -- SamJs is a JavaScript library without types
import SamJs from '../samjs';

it('starts a word from silence', () => {
  const samples: Float32Array = new SamJs({ speed: 72, phonetic: true }).buf32('DEH', true);
  expect(Math.max(...samples.subarray(0, 4).map(Math.abs))).toBeLessThan(0.05);
  expect(Math.max(...samples.map(Math.abs))).toBeGreaterThan(0.1);
});
