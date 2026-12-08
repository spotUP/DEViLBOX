/**
 * A standalone MusicLine instrument (no MusicLine song loaded) plays from the shipped template song
 * (MusicLineEngine.ensurePreview falls back to MUSICLINE_TEMPLATE_URL) through the real WASM preview
 * backend, and an editor write (volume) is heard in the next key.
 */
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { createRequire } from 'node:module';
import { MUSICLINE_TEMPLATE_URL } from '../musicLineTemplate';

const root = process.cwd();

interface MusicLineWasm {
  _malloc(n: number): number; _free(p: number): void;
  _ml_preview_load(ptr: number, len: number): number;
  _ml_preview_note_on(ins: number, note: number, vel: number): void;
  _ml_preview_stop(): void;
  _ml_dump_inst_offsets(buf: number): number;

  _ml_preview_render(out: number, n: number): number;
  _ml_read_inst_u16(ins: number, off: number): number;
  _ml_write_inst_u16(ins: number, off: number, v: number): void;
  HEAPU8: Uint8Array; HEAPF32: Float32Array;
}

async function load(): Promise<MusicLineWasm> {
  const dir = resolve(root, 'public/musicline');
  const mod: { exports: unknown } = { exports: {} };
  new Function('module', 'exports', 'require', '__dirname', '__filename', readFileSync(resolve(dir, 'MusicLine.js'), 'utf8'))(
    mod, mod.exports, createRequire(import.meta.url), dir, resolve(dir, 'MusicLine.js'));
  return (mod.exports as (o: { wasmBinary: Buffer }) => Promise<MusicLineWasm>)({ wasmBinary: readFileSync(resolve(dir, 'MusicLine.wasm')) });
}

function keyRms(m: MusicLineWasm, ins: number): number {
  const buf = m._malloc(512 * 8);
  m._ml_preview_note_on(ins, 60, 100);
  let sum = 0; let n = 0;
  for (let i = 0; i < 40; i++) {
    m.HEAPF32.fill(0, buf >> 2, (buf >> 2) + 1024);
    m._ml_preview_render(buf, 512);
    for (let j = 0; j < 1024; j++) { const s = m.HEAPF32[(buf >> 2) + j]; sum += s * s; n++; }
  }
  m._ml_preview_stop(); m._free(buf);
  return Math.sqrt(sum / n);
}

describe('MusicLine standalone template', () => {
  it('a key plays, and a volume edit changes it', async () => {
    const m = await load();
    const file = readFileSync(resolve(root, 'public', MUSICLINE_TEMPLATE_URL.slice(1)));
    const p = m._malloc(file.length); m.HEAPU8.set(file, p);
    expect(m._ml_preview_load(p, file.length)).toBe(1);
    m._free(p);
    // Editor offsets are the .mli file layout; the worklet maps them onto the in-memory Inst struct:
    // 58..61 (Volume, Transpose, SlideSpeed) from Volume, 64.. (Env through Loo, contiguous) from Env.
    const ob = m._malloc(4 * 64); m._ml_dump_inst_offsets(ob);
    const o = Array.from(new Int32Array(m.HEAPU8.buffer, ob, 34)); m._free(ob);
    const [volOff, envOff] = [o[6], o[14]];
    // Env, Vib, Tre, Arp, Tra, Pha, Mix, Res, Fil, Loo at file offsets 64, 88, 100, 112, 116, 134, 148, 162, 176, 190
    expect([14, 16, 18, 20, 22, 24, 26, 28, 30, 32].map(i => o[i] - envOff)).toEqual([0, 24, 36, 48, 52, 70, 84, 98, 112, 126]);
    const vol = m._ml_read_inst_u16(0, volOff);
    const before = keyRms(m, 0);
    m._ml_write_inst_u16(0, volOff, Math.max(1, vol >> 3));
    const after = keyRms(m, 0);
    console.log(`[musicline] rms vol${vol}=${before.toFixed(4)} edited=${after.toFixed(4)}`);
    expect(before).toBeGreaterThan(0.001);
    expect(after).toBeLessThan(before * 0.3);
    // Volume 0 silences the key: the preview backend must not play the loaded tune under it.
    m._ml_write_inst_u16(0, volOff, 0);
    expect(keyRms(m, 0)).toBeLessThan(0.001);
  });
});
