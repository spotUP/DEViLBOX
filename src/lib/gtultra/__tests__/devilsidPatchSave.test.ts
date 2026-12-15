// DevilSID 303 patch per song: gsong.c saves the extension-register patch and the instrument note flags in ID block
// 0x9e, gt_load_sng restores them, and a SID song without a patch saves byte-identical (no block). GoatTracker WASM, headless.
import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join } from 'node:path';

const DIR = join(__dirname, '../../../../public/gtultra');
const SONG = join(__dirname, '../../../../public/data/songs/goat-tracker-ultra/test/sid303-acid-test.sng');
interface M { cwrap: (n: string, r: string | null, a: string[]) => (...a: number[]) => number; _malloc: (n: number) => number; HEAPU8: Uint8Array }

async function engine() {
  const js = readFileSync(join(DIR, 'GTUltra.js'), 'utf8');
  const f = new Function('require', '__dirname', '__filename', `${js}\nreturn createGTUltra;`)(createRequire(import.meta.url), DIR, join(DIR, 'GTUltra.js')) as (o: object) => Promise<M>;
  const m = await f({ wasmBinary: readFileSync(join(DIR, 'GTUltra.wasm')), locateFile: () => '/x', print: () => {}, printErr: () => {} });
  const c = m.cwrap.bind(m);
  c('gt_init', null, ['number', 'number'])(48000, 1);
  const buf = m._malloc(65536);
  return {
    loadSng: (b: Uint8Array) => { m.HEAPU8.set(b, buf); return c('gt_load_sng', 'number', ['number', 'number'])(buf, b.length); },
    saveSng: () => { const n = c('gt_save_sng', 'number', ['number', 'number'])(buf, 65536); return m.HEAPU8.slice(buf, buf + n); },
    setEngine: c('gt_set_engine', null, ['number']), getEngine: c('gt_get_engine', 'number', []),
    patchClear: c('gt_devilsid_patch_clear', null, []), patchSet: c('gt_devilsid_patch_set', 'number', ['number', 'number']),
    patchCount: c('gt_devilsid_patch_count', 'number', []),
    setFlags: c('gt_devilsid_set_instr_flags', null, ['number', 'number']), getFlags: c('gt_devilsid_get_instr_flags', 'number', ['number']),
  };
}

describe('DevilSID 303 patch saved per song', () => {
  const song = new Uint8Array(readFileSync(SONG));

  it('a SID song without a patch saves byte-identical', async () => {
    const e = await engine();
    expect(e.loadSng(song)).toBe(1);
    expect(e.patchCount()).toBe(0);
    expect(Buffer.from(e.saveSng()).equals(Buffer.from(song))).toBe(true);
  });

  it('patch and note flags round-trip through block 0x9e; loading another song clears them', async () => {
    const e = await engine();
    e.loadSng(song);
    e.setEngine(2);
    e.patchSet(0x211, 0x30); e.patchSet(0x216, 0x80); e.patchSet(0x21f, 0x60); e.patchSet(0x211, 0x28);
    e.setFlags(1, 0x80); e.setFlags(2, 0x81); e.setFlags(3, 0x82);
    expect(e.patchCount()).toBe(3);
    const saved = e.saveSng();
    // engine block (2 bytes) + 0x9e: id, version, count lo/hi, 3 x 3 bytes, 64 flag bytes
    expect(saved.length).toBe(song.length + 2 + 1 + 1 + 2 + 9 + 64);
    e.loadSng(song);
    expect(e.patchCount()).toBe(0);
    expect(e.getFlags(2)).toBe(0);
    e.loadSng(saved);
    expect(e.getEngine()).toBe(2);
    expect(e.patchCount()).toBe(3);
    expect([e.getFlags(1), e.getFlags(2), e.getFlags(3), e.getFlags(4)]).toEqual([0x80, 0x81, 0x82, 0]);
    expect(Buffer.from(e.saveSng()).equals(Buffer.from(saved))).toBe(true);
  });
});
