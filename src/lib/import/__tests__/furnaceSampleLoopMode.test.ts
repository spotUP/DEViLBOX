// The WASM loader filled samples[].loopMode with the loop on/off flag (1 = looping), but every consumer
// (FurnaceModuleExporter SMP2, the dispatch engine) reads loopMode as DivSample's loop direction (1 = backward):
// every looping sample of a WASM-loaded .fur exported and played backward. It must match the TS parser's direction.
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { servePublicWasm } from '../../../test/servePublicWasm';

describe('Furnace WASM sample loop direction', () => {
  it.each(['amiga/Ibiza.fur', 'genesis/Equinox Intro.fur'])('%s: loop points and direction match the file', async (rel) => {
    servePublicWasm();
    const buf = readFileSync(path.resolve(__dirname, '../../../../public/data/songs/furnace', rel));
    const { loadFurFileWasm } = await import('@lib/import/wasm/FurnaceFileOps');
    const { parseFurnaceSong, toSequencerSamples } = await import('@lib/import/formats/FurnaceSongParser');
    const wasm = (await loadFurFileWasm(new Uint8Array(buf).buffer as ArrayBuffer)).samples;
    const ts = toSequencerSamples(await parseFurnaceSong(new Uint8Array(buf).buffer as ArrayBuffer));
    expect(wasm.some((s) => s.loopStart >= 0)).toBe(true);
    expect(wasm.map(({ loopStart, loopEnd, loopMode }) => ({ loopStart, loopEnd, loopMode })))
      .toEqual(ts.map(({ loopStart, loopEnd, loopMode }) => ({ loopStart, loopEnd, loopMode })));
  }, 120_000);
});
