/**
 * An 8 Voices instrument edit reaches the playing song (voices8_set_song, the worklet's 'swapModule'):
 * the edited song file (Voices8Exporter's C++ voices8WithSamples) replaces the player's bytes mid-song,
 * and from that point the player sounds exactly as the edited song played from the start would.
 */
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { voices8WithSamples, voices8Grid, type Voices8EditModule } from '@/engine/voices8/voices8Wasm';

interface PlayModule extends Voices8EditModule {
  _voices8_render(out: number, frames: number): number;
  _voices8_set_song(ptr: number, size: number): number;
  _voices8_close(): void;
  HEAPF32: Float32Array;
}

const ROOT = process.cwd();
const EDIT_JS = pathToFileURL(join(ROOT, 'public/voices8/Voices8Edit.js')).href;
const create = async (): Promise<PlayModule> => {
  const mod = (await import(/* @vite-ignore */ EDIT_JS)) as { default: (o: object) => Promise<PlayModule> };
  return mod.default({ locateFile: (f: string) => join(ROOT, 'public/voices8', f) });
};
const raw = new Uint8Array(readFileSync(join(ROOT, 'public/data/songs/8 Voices', 'Demo-SongI')));
const RATE = 48000;
const BEFORE = RATE * 3; // frames played before the edit
const AFTER = RATE * 4;

function withBytes<T>(m: PlayModule, bytes: Uint8Array, f: (ptr: number) => T): T {
  const ptr = m._malloc(bytes.length);
  m.HEAPU8.set(bytes, ptr);
  try { return f(ptr); } finally { m._free(ptr); }
}
function render(m: PlayModule, frames: number): Float32Array {
  const out = m._malloc(frames * 8);
  expect(m._voices8_render(out, frames)).toBe(frames);
  const got = m.HEAPF32.slice(out >> 2, (out >> 2) + frames * 2);
  m._free(out);
  return got;
}
/** Play `start` for BEFORE frames, then (if given) swap `swap` in, then return the next AFTER frames. */
function play(m: PlayModule, start: Uint8Array, swap?: Uint8Array): Float32Array {
  expect(withBytes(m, start, (p) => m._voices8_open(p, start.length, RATE))).toBe(1);
  render(m, BEFORE);
  if (swap) expect(withBytes(m, swap, (p) => m._voices8_set_song(p, swap.length))).toBe(1);
  const tail = render(m, AFTER);
  m._voices8_close();
  return tail;
}
const differs = (a: Float32Array, b: Float32Array) => a.some((v, i) => v !== b[i]);

describe('8 Voices live sample edit', () => {
  it('an edited sample of the same length is heard at once, exactly as the edited song plays', async () => {
    const m = await create();
    const grid = await voices8Grid(raw, async () => m);
    // Every used slot's sample inverted: whatever plays after the edit sounds different.
    const slots = grid.samples.flatMap((s, slot) => (s.length > 0
      ? [{ slot, name: s.name, pcm: s.pcm.map((v) => (v === -128 ? 127 : -v)) }] : []));
    const edited = voices8WithSamples(m, raw, slots);
    expect(edited.some((v, i) => v !== raw[i])).toBe(true);

    const original = play(m, raw);
    const swapped = play(m, raw, edited);
    const reference = play(m, edited);
    expect(differs(swapped, original)).toBe(true);
    expect(Array.from(swapped)).toEqual(Array.from(reference));
  });

  it('a shortened sample moves the later slots and the song plays on with the new bytes', async () => {
    const m = await create();
    const grid = await voices8Grid(raw, async () => m);
    const s = grid.samples[1];
    expect(s.length).toBeGreaterThan(1000);
    const edited = voices8WithSamples(m, raw, [{ slot: 1, name: s.name, pcm: s.pcm.slice(0, 1000) }]);
    // Demo-SongI is cut short (slots 9-11 missing); the saved song holds every slot at its header length.
    const full = 0x502 + grid.patterns.length * 0x800 + grid.samples.reduce((n, x) => n + x.length, 0);
    expect(edited.length).toBe(full - (s.length - 1000));
    expect(differs(play(m, raw, edited), play(m, raw))).toBe(true);
  });
});
