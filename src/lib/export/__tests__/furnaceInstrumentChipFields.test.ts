/**
 * An edited Furnace instrument keeps its chip settings in the saved .fur and .fui. The writer dropped the sample map,
 * the PowerNoise octave, the wave synth, the C64 filter, the X1-010 bank and the NES DPCM map: an instrument that only
 * got a new name came back without them.
 */
import { beforeAll, describe, expect, it } from 'vitest';
import { exportNativeSong } from '../nativeExportRouter';
import { furnaceInstrumentFile } from '../furnaceInstrumentFiles';
import { parseFurnaceFile } from '@lib/import/parsers/FurnaceToSong';
import { encodeInstrumentAsINS2, parseInstrument, type FurnaceInstrument } from '@lib/import/formats/furnace/FurnaceInstrumentParser';
import { loadFurFileWasm } from '@lib/import/wasm/FurnaceFileOps';
import { BinaryReader } from '@/utils/BinaryReader';
import { installFurnaceFileOpsWasm, readSong } from '@lib/import/__tests__/furnaceFileOpsWasmHarness';

const parse = (ins2: Uint8Array): FurnaceInstrument => parseInstrument(new BinaryReader(ins2.slice().buffer as ArrayBuffer));
/** Everything but name, macros (own test), lists and the raw copy. */
const chipFields = (ins2: Uint8Array) => {
  const { type, fm, gb, c64, snes, n163, fds, es5506, multipcm, soundUnit, esfm, powerNoise, sid2, amiga } = parse(ins2);
  const { ws, x1BankSlot, sid3, nes } = fm ?? {};
  return { type, gb, c64, snes, n163, fds, es5506, multipcm, soundUnit, esfm, powerNoise, sid2, amiga, ws, x1BankSlot, sid3, nes };
};
const fileFields = async (bytes: ArrayBuffer) => (await loadFurFileWasm(bytes)).instrumentBinaries.map(chipFields);

type Fields = ReturnType<typeof chipFields>;
const SONGS: [string, (f: Fields) => boolean][] = [
  ['misc/StrobesPowerNoise.fur', (f) => !!f.powerNoise?.octave],
  ['snes/XCHQ_SPC700.fur', (f) => !!f.amiga?.useNoteMap],
  ['genesis/Shovel_Knight_Title.fur', (f) => !!f.amiga?.useNoteMap],
  ['c64/ChaosTune.fur', (f) => !!f.c64],
  ['amiga/a_wave_powerhouse.fur', (f) => !!(f.ws as { enabled?: boolean } | undefined)?.enabled],
  ['arcade/REPROGRAMMED.fur', (f) => !!f.x1BankSlot],
  ['arcade/Hexionology.fur', (f) => !!f.nes],
];

describe('chip settings of an edited Furnace instrument', () => {
  beforeAll(installFurnaceFileOpsWasm);

  it.each(SONGS)('%s: .fur and .fui keep them', async (rel, uses) => {
    const raw = readSong(`furnace/${rel}`);
    const before = await fileFields(raw.slice(0));
    const index = before.findIndex(uses);
    expect(index).toBeGreaterThanOrEqual(0);
    const song = await parseFurnaceFile(raw.slice(0), rel);
    const { fui } = await furnaceInstrumentFile('Edited', song.instruments.find((i) => i.furnace?.furnaceIndex === index)!.furnace!);
    // Furnace's own .fui writer leaves out the blocks the instrument's chip does not use.
    const inFui = Object.fromEntries(Object.entries(chipFields(fui)).filter(([k, v]) => v !== undefined && before[index][k as keyof Fields] !== undefined));
    expect(before[index]).toMatchObject(inFui);
    for (const i of song.instruments) if (i.furnace) i.name = `${i.name.slice(0, 12)} x`;
    const out = await exportNativeSong(song);
    expect(await fileFields(new Uint8Array(out!.data).buffer as ArrayBuffer)).toEqual(before);
  }, 120_000);

  it('Namco 163 per-channel wave positions are written with the bytes Furnace reads', () => {
    const n163 = { wave: 2, wavePos: 4, waveLen: 32, waveMode: 3, perChanPos: true, chPos: [0, 16, 32, 48, 64, 80, 96, 112], chLen: [4, 8, 12, 16, 20, 24, 28, 32] };
    const back = parse(encodeInstrumentAsINS2({ name: 'n', type: 17, macros: [], samples: [], wavetables: [], n163 } as FurnaceInstrument, 232));
    expect(back.n163).toEqual(n163);
  });
});
