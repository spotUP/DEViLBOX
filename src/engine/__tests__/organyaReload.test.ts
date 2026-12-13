// @vitest-environment node
/**
 * One Organya WASM instance plays every .org the user opens, so loading a second
 * song has to work. organya.h left its sample pointers set after freeing them;
 * unload, deinit and the next load each freed them again, and the second load
 * trapped with "memory access out of bounds".
 */
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { resolve } from 'node:path';

const PUBLIC = resolve(__dirname, '../../../public');
const read = (p: string) => readFileSync(resolve(PUBLIC, p));

interface OrganyaModule {
  HEAPU8: Uint8Array;
  HEAPF32: Float32Array;
  _malloc(n: number): number;
  _free(p: number): void;
  _organya_init(p: number, n: number): number;
  _organya_load_soundbank(p: number, n: number): number;
  _organya_render(p: number, frames: number): number;
  _organya_stop(): void;
}

async function createPlayer() {
  const js = read('organya/Organya.js').toString('utf8');
  const factory = new Function('require', '__dirname', '__filename', `${js}\nreturn createOrganya;`)(
    createRequire(import.meta.url), resolve(PUBLIC, 'organya'), resolve(PUBLIC, 'organya/Organya.js'),
  ) as (config: object) => Promise<OrganyaModule>;
  const m = await factory({ wasmBinary: read('organya/Organya.wasm') });
  const withBytes = (bytes: Uint8Array, call: (p: number, n: number) => number) => {
    const p = m._malloc(bytes.length);
    m.HEAPU8.set(bytes, p);
    const result = call(p, bytes.length);
    m._free(p);
    return result;
  };
  expect(withBytes(read('organya/wave100.wdb'), m._organya_load_soundbank)).toBe(0);
  const out = m._malloc(128 * 2 * 4);
  return {
    load: (song: Uint8Array) => withBytes(song, m._organya_init),
    stop: () => m._organya_stop(),
    render: (blocks: number) => {
      const all: number[] = [];
      for (let i = 0; i < blocks; i++) {
        m._organya_render(out, 128);
        all.push(...m.HEAPF32.subarray(out >> 2, (out >> 2) + 256));
      }
      return all;
    },
  };
}

describe('Organya: several songs in one player instance', () => {
  const song = read('data/songs/organya/obj0640-1.org');
  const empty = read('data/songs/organya/cave_story_-_42_-_xxxx.org');

  it.each([false, true])('reloads sound the same as a first load (stop between songs: %s)', async (stop) => {
    const player = await createPlayer();
    expect(player.load(song)).toBe(0);
    const first = player.render(100);
    expect(first.some((v) => Math.abs(v) > 0.01)).toBe(true);

    for (let i = 0; i < 10; i++) {
      if (stop) player.stop();
      expect(player.load(i % 2 ? song : empty)).toBe(0);
      player.render(20);
    }
    if (stop) player.stop();
    expect(player.load(song)).toBe(0);
    expect(player.render(100)).toEqual(first);
  });
});
