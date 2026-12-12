// A FamiTracker module (.ftm .0cc .dnm, or any name) loads through the Furnace WASM loader and its native export refuses
// by name: there is no FamiTracker writer. Before 2026-12-12 a .dnm whose WASM parse failed surfaced the TS .fur
// parser's "Invalid Furnace file header", a FamiTracker module under another name was not recognised, and export had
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

    it('native export refuses by name', async () => {
      const { exportNativeSong, selectNativeExporter } = await import('../nativeExportRouter');
      expect(selectNativeExporter(song)?.id).toBe('famiTrackerNoWriter');
      await expect(exportNativeSong(song)).rejects.toThrow(/FamiTracker .* has no module writer/);
    });
  });
});
