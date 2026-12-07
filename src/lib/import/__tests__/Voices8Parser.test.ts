// The one known 8 Voices song (Demo-SongI, truncated: samples 9-11 missing) opens by content,
// the C++ loader (voices8-wasm) gives the grid, and the transcribed replayer makes sound.
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { isVoices8Format, parseVoices8File } from '@lib/import/formats/Voices8Parser';
import { isSupportedByHeader } from '@lib/import/FormatRegistry';
import { voices8Grid, type Voices8EditModule } from '@/engine/voices8/voices8Wasm';

const ROOT = process.cwd();
const FILE = join(ROOT, 'public/data/songs/8 Voices/Demo-SongI');
// Built emscripten glue has no .d.ts: import by URL so tsc does not resolve it.
const EDIT_JS = pathToFileURL(join(ROOT, 'public/voices8/Voices8Edit.js')).href;
const create = async (): Promise<Voices8EditModule> => {
  const mod = (await import(/* @vite-ignore */ EDIT_JS)) as { default: (o: object) => Promise<Voices8EditModule> };
  return mod.default({ locateFile: (f: string) => join(ROOT, 'public/voices8', f) });
};

describe('8 Voices', () => {
  const bytes = new Uint8Array(readFileSync(FILE));

  it('is detected from its header, a MOD is not', () => {
    expect(isSupportedByHeader(bytes.subarray(0, 0x1000))).toBe(true);
    expect(isVoices8Format(bytes)).toBe(true);
    const mod = new Uint8Array(0x2000);
    mod.set([0x4d, 0x2e, 0x4b, 0x2e], 1080);
    expect(isVoices8Format(mod)).toBe(false);
  });

  it('reads speed, order list and sample names in C++', async () => {
    const grid = await voices8Grid(bytes, create);
    expect(grid.speed).toBe(6);
    expect(grid.order).toEqual([1, 0, 0, 2, 2, 3, 5, 4, 4, 6, 6, 7, 7, 6, 6]);
    expect(grid.samples.slice(0, 12).map((s) => s.name)).toEqual([
      'guitarlow', 'ddbassdrum', 'Snare', 'Agressiv', 'Guns', 'guitarhigh',
      'PianoO2', 'Hat&Guitar', 'Stoehn', '8-voices', 'Sight', 'click',
    ]);
  });

  it('lays out 8 channels with pattern 0 row 0 cells (note 1 = C-1 = 13, sample + 1)', async () => {
    const song = await parseVoices8File(bytes, 'Demo-SongI', create);
    expect(song.format).toBe('8 Voices');
    expect(song.numChannels).toBe(8);
    expect(song.initialSpeed).toBe(6);
    expect(song.patterns).toHaveLength(8);
    const row0 = song.patterns[0].channels.map((c) => c.rows[0]);
    expect(row0.map((r) => r.instrument)).toEqual([12, 1, 6, 4, 0, 2, 0, 12]);
    expect(row0.map((r) => r.note)).toEqual([13, 39, 27, 37, 0, 37, 0, 37]);
    expect(song.voices8FileData?.byteLength).toBe(bytes.length);
  });

  it('renders sound through the transcribed replayer, also cut short', async () => {
    const m = await create();
    for (const data of [bytes, bytes.subarray(0, 0x502 + 3 * 0x800)]) {
      const ptr = m._malloc(data.length);
      m.HEAPU8.set(data, ptr);
      expect(m._voices8_open(ptr, data.length, 48000)).toBe(1);
      m._free(ptr);
      const frames = 48000 * 4;
      const out = m._malloc(frames * 8);
      expect(m._voices8_render(out, frames)).toBe(frames);
      const pcm = m.HEAPF32.subarray(out >> 2, (out >> 2) + frames * 2);
      let peak = 0;
      for (const v of pcm) peak = Math.max(peak, Math.abs(v));
      if (data === bytes) {
        expect(peak).toBeGreaterThan(0.05);
        expect(m._voices8_duration_ms()).toBeGreaterThan(30000);
      }
      m._free(out);
      m._voices8_close();
    }
  });
});
