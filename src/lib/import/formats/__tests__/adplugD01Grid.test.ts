/**
 * EdLib D01 grid comes from the bbmp D01 replayer's own events (not OPL capture):
 * 10 channels (9 OPL tracks + sample track), notes over many rows, octaves where
 * the music sounds (fnum table shared with every OPL grid: n=48 -> C-4).
 */
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, it, expect, beforeAll, afterAll, vi } from 'vitest';
import { extractAdPlugPatterns, invalidateAdPlugModule } from '../AdPlugWasmExtractor';

const root = path.resolve(__dirname, '../../../../..');
const dir = path.join(root, 'public/data/songs/ad-lib/EdLib D01/JCH');

function bytes(p: string): ArrayBuffer {
  const b = readFileSync(p);
  return b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength) as ArrayBuffer;
}

describe('EdLib D01 native grid', () => {
  beforeAll(() => {
    vi.spyOn(console, 'log').mockImplementation(() => {});
    vi.stubGlobal('fetch', async (url: string) => {
      const file = path.join(root, 'public', url.split('?')[0]);
      const type = file.endsWith('.wasm') ? 'application/wasm' : 'text/javascript';
      return new Response(readFileSync(file), { headers: { 'Content-Type': type } });
    });
  });
  afterAll(() => { invalidateAdPlugModule(); vi.unstubAllGlobals(); vi.restoreAllMocks(); });

  for (const name of ['crooner', 'gorgeous', 'the alibi']) {
    it(`${name}.d01 shows real notes across many rows`, async () => {
      const s01 = path.join(dir, `${name}.s01`);
      const song = await extractAdPlugPatterns(bytes(path.join(dir, `${name}.d01`)), `${name}.d01`,
        [{ name: `${name}.s01`, data: bytes(s01) }]);
      expect(song).not.toBeNull();
      const pats = song!.patterns;
      expect(pats[0].channels.length).toBe(10);
      const noteRows = new Set<number>();
      const octaves: number[] = [];
      pats.forEach((p, pi) => p.channels.slice(0, 9).forEach((ch) => ch.rows.forEach((c, r) => {
        if (c.note > 0 && c.note < 97) { noteRows.add(pi * 64 + r); octaves.push(Math.floor((c.note - 1) / 12)); }
      })));
      expect(noteRows.size).toBeGreaterThan(64);
      octaves.sort((a, b) => a - b);
      const median = octaves[octaves.length >> 1];
      expect(median).toBeGreaterThanOrEqual(2);
      expect(median).toBeLessThanOrEqual(6);
    }, 60_000);
  }
});
