/**
 * Every New Song format starts from a template that is a working song in that
 * format (plan 2026-11-01-new-song-any-format, N10). For each descriptor with
 * `newSong`: the template file exists, parses as its own format, exports through
 * exportNativeSong (the Export dialog's and MCP's dispatcher), and the export parses again with the same pattern and
 * channel counts. That the wizard and MCP reach these templates through
 * startNewSong and openSong is proven once in newSongInFormat.test.ts (N11).
 */
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { listNewSongFormats } from '@lib/formats/EditableFormatRegistry';
import '@lib/formats/EditableFormatRegistry.builtins';
import { exportNativeSong } from '@lib/export/nativeExportRouter';
import { normalizeExport, parseAs, readFixture } from '@lib/export/__tests__/exporterHarness.shared';
import { installWasmNodeFetches } from '@lib/import/__tests__/helpers/dwNodeFetch';

/**
 * Templates this test cannot judge. Furnace saves through its own WASM writer
 * (saveEditedFurFileWasm), which loads by script tag and cannot run under node;
 * newSongTemplateDispatch.test.ts checks its blank opens with 6 channels.
 * GoatTracker's .sng opens in the GTUltra editor and saves from that engine, never
 * through parseModuleToSong or exportNativeSong: goatTrackerNewSong.test.ts.
 */
const NOT_JUDGED = new Set(['furnace', 'goattracker']);
const formats = listNewSongFormats().filter((f) => !NOT_JUDGED.has(f.formatId));

describe('New Song templates', () => {
  // The DW and Ben Daglish parsers walk the song in their replayer's WASM to match
  // the grid, and the Digital Mugician parser loads public/digmug/DigMugEdit; in the
  // browser those bundles are fetched from public/, here from disk.
  let restoreFetch: () => void = () => {};
  // exportNativeSong imports the store graph lazily; under vitest the first cold
  // transform of that graph takes about a minute, which would land on whichever
  // row exports first. Load it once here so each row times only its own work.
  beforeAll(async () => {
    restoreFetch = installWasmNodeFetches([['davidwhittaker', 'DavidWhittaker'], ['bd', 'Bd'], ['digmug', 'DigMugEdit'], ['amiga-hybrid', 'AmigaHybrid']]);
    await import('@stores/useFormatStore');
  }, 180_000);
  afterAll(() => restoreFetch());

  it('offers at least the 45 formats with a committed template', () => {
    expect(formats.length).toBeGreaterThanOrEqual(45);
  });

  it.each(formats.map((f) => [f.formatId, f.template] as const))(
    '%s: %s parses, exports and re-imports with the same shape',
    async (_formatId, template) => {
      const rel = join('public', template);
      expect(existsSync(rel), `${rel} missing`).toBe(true);
      const song = await parseAs(rel, readFixture(rel));
      expect(song.patterns.length).toBeGreaterThan(0);

      // The product's one native-export dispatcher (Export dialog, MCP export_native).
      const res = await exportNativeSong(song);
      expect(res, `${template}: no native exporter for the template song`).not.toBeNull();
      const out = await normalizeExport(res!.data);
      expect(out.length).toBeGreaterThan(0);

      const again = await parseAs(rel, out);
      expect(again.patterns.length).toBe(song.patterns.length);
      expect(again.patterns[0].channels.length).toBe(song.patterns[0].channels.length);
    },
  );
});
