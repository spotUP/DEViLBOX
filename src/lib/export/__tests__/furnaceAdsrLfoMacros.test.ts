/**
 * ADSR and LFO macros survive an instrument edit. Furnace keeps the kind of a macro in its `open` bits (2 = ADSR, 4 = LFO)
 * and the envelope parameters in the macro values. The store dropped the bits, so a saved .fur / .fui of an edited
 * instrument (and the live chip) played the parameters as a plain sequence.
 */
import { beforeAll, describe, expect, it } from 'vitest';
import { exportFurnaceModule } from '../FurnaceModuleExporter';
import { exportNativeSong } from '../nativeExportRouter';
import { furnaceInstrumentFile } from '../furnaceInstrumentFiles';
import { encodeFurnaceInstrument } from '../FurnaceInstrumentEncoder';
import { parseFurnaceFile } from '@lib/import/parsers/FurnaceToSong';
import { FurnaceParser } from '@lib/import/formats/FurnaceParser';
import { parseInstrument } from '@lib/import/formats/furnace/FurnaceInstrumentParser';
import { instrumentsFromFileWasm, loadFurFileWasm } from '@lib/import/wasm/FurnaceFileOps';
import { FurnaceDispatchPlatform } from '@/engine/furnace-dispatch/platforms';
import { macroValuesFromPre245, macroValuesToPre245 } from '@/lib/furnace/macroUnits';
import { BinaryReader } from '@/utils/BinaryReader';
import { installFurnaceFileOpsWasm, readSong } from '@lib/import/__tests__/furnaceFileOpsWasmHarness';

const macrosOf = (ins2: Uint8Array) => {
  const ins = parseInstrument(new BinaryReader(ins2.slice().buffer as ArrayBuffer));
  const view = (list: typeof ins.macros) => list.map((m) => ({ code: m.code, kind: m.type & 14, data: m.data, loop: m.loop, speed: m.speed, delay: m.delay }));
  return { macros: view(ins.macros), ops: (ins.opMacroArrays ?? []).map(view) };
};
const fileMacros = async (bytes: ArrayBuffer) => (await loadFurFileWasm(bytes)).instrumentBinaries.map(macrosOf);
const hasKind = (m: ReturnType<typeof macrosOf>) => [m.macros, ...m.ops].some((l) => l.some((x) => x.kind & 6));

// Real songs: 2600 volume ADSR, Amiga volume ADSR + LFO, ESFM operator macros, Mega Drive pitch LFO.
const SONGS = ['a2600/Balmeranda.fur', 'amiga/serendipid.fur', 'esfm/haunted_castle.fur', 'genesis/All Good Times.fur'];

describe('ADSR and LFO macros of an edited Furnace instrument', () => {
  beforeAll(installFurnaceFileOpsWasm);

  it.each(SONGS)('%s: .fur keeps kind and values', async (rel) => {
    const raw = readSong(`furnace/${rel}`);
    const before = await fileMacros(raw.slice(0));
    expect(before.some(hasKind)).toBe(true);
    const song = await parseFurnaceFile(raw.slice(0), rel);
    for (const i of song.instruments) if (i.furnace) i.name = `${i.name.slice(0, 12)} x`;
    const out = await exportNativeSong(song);
    expect(await fileMacros(new Uint8Array(out!.data).buffer as ArrayBuffer)).toEqual(before);
  }, 120_000);

  it.each(SONGS)('%s: .fui keeps kind and values', async (rel) => {
    const raw = readSong(`furnace/${rel}`);
    const before = await fileMacros(raw.slice(0));
    const song = await parseFurnaceFile(raw.slice(0), rel);
    const index = before.findIndex(hasKind);
    const inst = song.instruments.find((i) => i.furnace?.furnaceIndex === index)!;
    const { fui } = await furnaceInstrumentFile('Edited', inst.furnace!);
    expect(macrosOf(fui)).toEqual(before[index]);
    // and back into the editor's store form
    const [again] = await instrumentsFromFileWasm(fui.slice().buffer as ArrayBuffer, 'x.fui');
    const cfg = FurnaceParser.parse(again.fui.slice().buffer as ArrayBuffer).config;
    expect(cfg.macros.map((m) => [m.code, (m.open ?? 0) & 14, m.data])).toEqual(before[index].macros.map((m) => [m.code, m.kind, m.data]));
  }, 120_000);

  it('a module written for Furnace 0.6.8.3 reads back with the same envelope', async () => {
    const song = await parseFurnaceFile(readSong('devilbox/afterburn-run.fur'), 'afterburn-run.fur');
    const inst = song.instruments.find((i) => i.furnace?.macros.some((m) => m.code === 0))!;
    const vol = inst.furnace!.macros.find((m) => m.code === 0)!;
    // misc/fragments_turbosound.fur instrument 1: AY volume ADSR
    Object.assign(vol, { open: 3, data: [0, 15, 3840, 0, 436, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0], loop: -1, release: -1 });
    const extendedFm = song.furnaceNative?.chipIds.includes(FurnaceDispatchPlatform.YM2610_EXT) ?? false;
    const { bytes, warnings } = exportFurnaceModule({ ...song, extendedFm });
    const back = (await fileMacros(new Uint8Array(bytes).buffer as ArrayBuffer)).flatMap((m) => m.macros).filter((m) => m.kind & 6);
    expect(back).toEqual([expect.objectContaining({ code: 0, kind: 2, data: vol.data })]);
    expect(warnings.join('\n')).toMatch(/ADSR or LFO/);
  }, 120_000);

  it('the live chip gets the kind of the macro', async () => {
    const song = await parseFurnaceFile(readSong('furnace/amiga/serendipid.fur'), 'serendipid.fur');
    const cfg = song.instruments.find((i) => i.furnace?.macros.some((m) => (m.open ?? 0) & 4))!.furnace!;
    const plain = encodeFurnaceInstrument({ ...cfg, macros: cfg.macros.map((m) => ({ ...m, open: 0 })) }, 'x');
    const live = encodeFurnaceInstrument(cfg, 'x');
    const diff = [...live].map((b, k) => [b, plain[k]]).filter(([a, b]) => a !== b);
    expect(diff.some(([a]) => (a & 6) === 4)).toBe(true);
  }, 120_000);

  it('every value an old file can hold survives new units and back', () => {
    for (const [low, high] of [[0, 15], [15, 0], [0, 127], [-25, 25], [40, -7], [0, 255], [9, 9]]) {
      for (let n = 0; n < 256; n++) {
        const adsr = macroValuesFromPre245([low, high, n, 3, n, n, 4, n, n, 0, 0, 0, 0, 0, 0, 0], 3);
        expect(macroValuesFromPre245(macroValuesToPre245(adsr, 3), 3)).toEqual(adsr);
        for (let wave = 0; wave < 3; wave++) {
          const lfo = macroValuesFromPre245([low, high, 0, 0, 0, 0, 0, 0, 0, 0, 0, n, wave, 5, 0, 0], 5);
          expect(macroValuesFromPre245(macroValuesToPre245(lfo, 5), 5)).toEqual(lfo);
        }
      }
    }
  });
});
