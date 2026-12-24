/**
 * Musashi arms setjmp around every 68k instruction. With Emscripten's default
 * setjmp each instruction leaves wasm for a JavaScript `invoke_*` import,
 * which made the shared host several times slower. MusashiHost.cmake builds
 * with SUPPORT_LONGJMP=wasm; a shipped engine that imports `invoke_*` was
 * built without it.
 */
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

const ENGINES = ['public/eagleplayer/EaglePlayer.wasm', 'public/stonetracker/StoneTracker.wasm', 'public/amiga-hybrid/AmigaHybrid.wasm'];

describe('engines on the Musashi host', () => {
  it.each(ENGINES)('%s runs 68k instructions without calling JavaScript', async (path) => {
    const module = await WebAssembly.compile(new Uint8Array(readFileSync(resolve(__dirname, '../../..', path))));
    const imports = WebAssembly.Module.imports(module).map((i) => i.name);
    expect(imports.filter((name) => /^invoke_|longjmp/.test(name))).toEqual([]);
  });
});
