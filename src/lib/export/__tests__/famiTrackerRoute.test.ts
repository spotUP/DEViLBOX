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

    // It plays through Furnace: the UADE carrier switched on the UADE engine and its live-edit path (bridge reports
    // 'uade-editable', export dialog, restore) for a song UADE never plays.
    it('carries its bytes in furnaceFileData only, never the UADE carrier', () => {
      expect(song.furnaceFileData?.byteLength).toBe(bytes.byteLength);
      expect(song.uadeEditableFileData).toBeUndefined();
      expect(song.uadeEditableFileName).toBeUndefined();
    });

    it('native export writes a .fur that reopens with the grid edits', async () => {
      const { exportNativeSong, selectNativeExporter } = await import('../nativeExportRouter');
      const { loadFurFileWasm } = await import('@lib/import/wasm/FurnaceFileOps');
      expect(selectNativeExporter(song)?.id).toBe('furnaceFile');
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

    it('native export keeps an order edit and an instrument edit, and leaves the other instruments as loaded', async () => {
      const { exportNativeSong } = await import('../nativeExportRouter');
      const { loadFurFileWasm } = await import('@lib/import/wasm/FurnaceFileOps');
      const { instrumentsFromLoaded } = await import('@lib/import/parsers/FurnaceToSong');
      const sub = song.furnaceNative!.subsongs[0];
      const orig = await loadFurFileWasm(new Uint8Array(bytes).buffer as ArrayBuffer);
      const newPat = (sub.orders[1][0] + 1) % 256;
      sub.orders[1][0] = newPat;
      // a parameter edit too, not only the name: the first macro step of the first instrument that has a macro
      const ins = song.instruments.find((i) => i.furnace?.furnaceIndex !== undefined && (i.furnace.macros[0]?.data.length ?? 0) > 0)!;
      expect(ins).toBeDefined();
      const editedIdx = ins.furnace!.furnaceIndex!;
      ins.name = 'Edited lead';
      const macro = ins.furnace!.macros[0];
      const newStep = macro.data[0] === 5 ? 6 : 5;
      macro.data[0] = newStep;
      const out = await exportNativeSong(song);
      const back = await loadFurFileWasm(new Uint8Array(out!.data).buffer as ArrayBuffer);
      expect(back.nativeData.subsongs[0].orders[1][0]).toBe(newPat);
      expect(back.nativeData.subsongs[0].orders[0]).toEqual(sub.orders[0].slice(0, sub.ordersLen));
      const backIns = await instrumentsFromLoaded(back);
      const backEdited = backIns.find((i) => i.furnace?.furnaceIndex === editedIdx);
      expect(backEdited?.name).toBe('Edited lead');
      expect(backEdited?.furnace?.macros.find((m) => m.code === macro.code)?.data[0]).toBe(newStep);
      // unedited instruments are Furnace's own bytes, not the TS encoder's
      for (let i = 0; i < orig.instrumentBinaries.length; i++) if (i !== editedIdx) expect(back.instrumentBinaries[i]).toEqual(orig.instrumentBinaries[i]);
    }, 120_000);
  });

  it('a multi-subsong .ftm keeps every subsong\'s orders through export', async () => {
    servePublicWasm();
    const ftm = readFileSync(path.resolve(__dirname, '../../../..', 'public/data/songs/famitracker/kremlantis_vrc7.ftm'));
    const { parseModuleToSong } = await import('@lib/import/parseModuleToSong');
    const { exportNativeSong } = await import('../nativeExportRouter');
    const { loadFurFileWasm } = await import('@lib/import/wasm/FurnaceFileOps');
    const s = await parseModuleToSong(new File([new Uint8Array(ftm)], 'kremlantis_vrc7.ftm'));
    const subs = s.furnaceNative!.subsongs;
    const last = subs[subs.length - 1];
    last.orders[0][0] = (last.orders[0][0] + 1) % 256;
    const back = await loadFurFileWasm(new Uint8Array((await exportNativeSong(s))!.data).buffer as ArrayBuffer);
    expect(back.nativeData.subsongs.length).toBe(subs.length);
    subs.forEach((sub, i) => {
      expect(back.nativeData.subsongs[i].ordersLen).toBe(sub.ordersLen);
      expect(back.nativeData.subsongs[i].orders[0].slice(0, sub.ordersLen)).toEqual(sub.orders[0].slice(0, sub.ordersLen));
    });
  }, 120_000);
});
