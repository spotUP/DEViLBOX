// @vitest-environment node
/** The fifth keyed instrument of a song takes the copy of another: its first key must not glide from that one's last key. */
import { expect, it } from 'vitest';
import { resolve } from 'node:path';
import { ROOT } from './workletHarness';

it.each(['period', 'note'])('a copy taken from another instrument starts without a %s to glide from', async (unit) => {
  const { KeyVoices } = await import(/* @vite-ignore */ resolve(ROOT, 'public/shared/keyVoices.js'));
  const last = new Map<number, number>(), struckFrom: [note: number, from: number][] = [];
  const voices = new KeyVoices({
    HEAPU8: new Uint8Array(64), _malloc: () => 1, _free: () => {},
    _x_create: () => { last.set(last.size + 1, 0); return last.size; },
    _x_destroy: () => {}, _x_preview_stop: () => {},
    [`_x_preview_set_${unit}`]: (handle: number, value: number) => { last.set(handle, value); },
    [`_x_preview_get_${unit}`]: (handle: number) => last.get(handle),
    _x_preview_note: (handle: number, _instrument: number, note: number) => { struckFrom.push([note, last.get(handle)!]); last.set(handle, note); },
  }, 'x', 48000);
  voices.load(new ArrayBuffer(8));
  for (const key of [1, 2, 3, 4, 5]) { voices.noteOn(key, key, 10 * key); voices.noteOff(key); }
  voices.noteOn(5, 5, 55);
  expect(struckFrom).toEqual([[10, 0], [20, 0], [30, 0], [40, 0], [50, 0], [55, 50]]);
  expect(last.size).toBe(4);
});
