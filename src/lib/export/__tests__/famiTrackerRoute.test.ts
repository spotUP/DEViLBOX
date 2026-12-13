// A FamiTracker module (.ftm .0cc .dnm, or any name) loads through the Furnace WASM loader and its native export is a
// real .fur from Furnace's writer with the grid edits (there is no FamiTracker writer). 23ddde9d94 refused it outright.
// Before 2026-12-12 a .dnm whose WASM parse failed surfaced the TS .fur parser's "Invalid Furnace file header", a FamiTracker module under another name was not recognised, and export had
// no carrier to tell it from a .fur.
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { beforeAll, describe, expect, it } from 'vitest';
import { servePublicWasm } from '../../../test/servePublicWasm';
import { detectFormatFromContent } from '@lib/import/FormatRegistry';
import type { TrackerSong } from '@engine/TrackerReplayer';

const REL = 'public/data/songs/famitracker/base_alpha.dnm';
const bytes = readFileSync(path.resolve(__dirname, '../../../..', REL));

describe('FamiTracker route', () => {
  it.each(['base_alpha.dnm', 'base_alpha.0cc', 'base_alpha.ftm', 'base_alpha.bin'])('%s with FamiTracker magic is detected as famitracker', (name) => {
    expect(detectFormatFromContent(name, new Uint8Array(bytes))?.key).toBe('famitracker');
  });

  describe('loaded through the product path', () => {
    let song: TrackerSong;
    beforeAll(async () => {
      servePublicWasm();
      const { parseModuleToSong } = await import('@lib/import/parseModuleToSong');
      song = await parseModuleToSong(new File([new Uint8Array(bytes)], 'base_alpha.dnm'));
    }, 120_000);

    it('parses the real .dnm through the Furnace WASM loader', () => {
      expect(song.furnaceNative).toBeTruthy();
      expect(song.patterns.length).toBeGreaterThan(0);
    });

    it('native export writes a .fur that reopens with the grid edits', async () => {
      const { exportNativeSong, selectNativeExporter } = await import('../nativeExportRouter');
      const { loadFurFileWasm } = await import('@lib/import/wasm/FurnaceFileOps');
      expect(selectNativeExporter(song)?.id).toBe('famiTrackerFur');
      const native = song.furnaceNative!;
      const sub = native.subsongs[0];
      const [pi, pat] = [...sub.channels[0].patterns][0];
      const before = new Map([...sub.channels[0].patterns].map(([i, p]) => [i, p.rows.map((r) => ({ ...r }))]));
      pat.rows[0] = { ...pat.rows[0], note: 49, ins: 0, vol: 9 }; // C-4 as a grid edit
      const out = await exportNativeSong(song);
      expect(out?.filename).toMatch(/\.fur$/);
      const bytes = out!.data;
      expect(new TextDecoder().decode(bytes.subarray(0, 16))).toBe('-Furnace module-');
      const back = await loadFurFileWasm(new Uint8Array(bytes).buffer as ArrayBuffer);
      const ch0 = back.nativeData.subsongs[0].channels[0];
      expect(ch0.patterns.get(pi)!.rows[0]).toMatchObject({ note: 49, ins: 0, vol: 9 });
      // every other cell of channel 0 comes back as loaded
      for (const [i, rows] of before) {
        rows.forEach((r, ri) => { if (i !== pi || ri !== 0) expect(ch0.patterns.get(i)!.rows[ri]).toEqual(r); });
      }
      expect(back.nativeData.subsongs[0].ordersLen).toBe(sub.ordersLen);
    }, 120_000);
  });
});
