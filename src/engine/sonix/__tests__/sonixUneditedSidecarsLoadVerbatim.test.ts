/**
 * An unedited SMUS song must hand the Sonix WASM its sidecars byte-for-byte: SonixEngine runs every
 * load through applyStoreEditsToSonixSidecars (withStoreEdits), so any parse/serialize mismatch rewrites (and can
 * silence) instruments nobody touched.
 *
 * Fixture: public/data/songs/iff-smus/Phil/Amazing3 (22 SampledSound instruments, owner report 2026-12-01).
 */
import { describe, it, expect } from 'vitest';
import { readFileSync, readdirSync } from 'fs';
import { join } from 'path';
import { WASM_ENGINES } from '@engine/replayer/wasmEngineRegistry';
import { withStoreEdits } from '@engine/sonix/SonixEngine';
import { parseSonixFile } from '@lib/import/formats/SonixMusicDriverParser';

const DIR = join(process.cwd(), 'public/data/songs/iff-smus/Phil/Amazing3');

describe('Sonix: unedited sidecars load verbatim', () => {
  it('Amazing3 sidecars reach the WASM unchanged', async () => {
    const companions = new Map<string, ArrayBuffer>();
    for (const f of readdirSync(join(DIR, 'Instruments'))) {
      companions.set(`Instruments/${f}`, new Uint8Array(readFileSync(join(DIR, 'Instruments', f))).buffer as ArrayBuffer);
    }
    const smus = new Uint8Array(readFileSync(join(DIR, 'Amazing3.smus'))).buffer as ArrayBuffer;
    const song = await parseSonixFile(smus, 'Amazing3.smus', companions);
    const sonix = WASM_ENGINES.find((d) => d.key === 'Sonix')!;
    const [sc, , insts] = sonix.getLoadArgs!(song);
    const loaded = withStoreEdits(sc, insts); // what loadTune posts to the WASM
    const changed = loaded
      .filter(({ path, data }) => {
        const orig = song.sonixSidecarFiles!.find((s) => s.path === path)!;
        const a = new Uint8Array(data); const b = new Uint8Array(orig.data);
        return a.length !== b.length || a.some((v, i) => v !== b[i]);
      })
      .map(({ path }) => path);
    expect(changed).toEqual([]);
  });
});
