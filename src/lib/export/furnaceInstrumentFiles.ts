/**
 * Furnace instrument files (.fui, .dmp) written from the editor's instrument state. The bytes are written by
 * Furnace's own C++ (fileops WASM): the store's FurnaceConfig becomes an INS2 block (encodeInstrumentAsINS2, the
 * encoder the .fur exporters use), DivInstrument::readInsData reads it, putInsData2 / saveDMP write the file. The .fui
 * also carries the instrument's wavetables its wave macro uses (Furnace's LW feature + WAVE blocks).
 */
import type { FurnaceConfig, SynthType } from '@typedefs/instrument';
import { getDefaultFurnaceConfig } from '@engine/factories/furnaceDefaultConfig';
import { encodeInstrumentAsINS2, type FurnaceInstrument } from '@lib/import/formats/furnace/FurnaceInstrumentParser';
import { instrumentFromIns2Wasm, type FurnaceInstrumentFile } from '@lib/import/wasm/FurnaceFileOps';
import { toFileMacro } from './FurnaceModuleExporter';
import { resolveInsType } from './FurnaceInstrumentEncoder';
import { FURNACE_NOTE_COUNT, readNoteMapEntry } from '@/lib/furnace/noteMap';

/**
 * Furnace's instrument type for DEViLBOX chip ids that resolveInsType passes through as they are (sysDef.cpp, first
 * instrument type of each system). Only for saving: the chip upload keeps the types it was measured with.
 */
const CHIP_FILE_TYPE: Readonly<Record<number, number>> = {
  3: 0, 4: 34, 5: 2, 6: 5, 7: 18, 8: 17, 9: 12, 10: 3, 15: 8, 16: 15, 17: 34, 18: 9, 19: 22, 20: 36, 21: 27, 24: 29,
  27: 39, 28: 41, 29: 42, 30: 46, 31: 53, 32: 40, 33: 10, 34: 52, 35: 64, 37: 48, 38: 18, 39: 45, 40: 50, 41: 25,
  42: 65, 43: 44, 44: 16, 51: 59, 52: 60, 54: 47, 55: 31, 56: 11, 57: 20, 58: 35, 59: 43, 60: 28, 61: 4, 62: 21,
  63: 21, 64: 49, 65: 58, 66: 30, 68: 56, 69: 21, 71: 65, 72: 4,
};

function fileInsType(cfg: FurnaceConfig, synthType: SynthType | undefined): number {
  if (cfg.divInsType !== undefined) return cfg.divInsType;
  // An instrument of a loaded file holds the file's own type in chipType; resolveInsType reads it as a chip (1 = OPM).
  if (cfg.furnaceIndex !== undefined) return cfg.chipType;
  // Projects saved before divInsType was stored hold a loaded .fui's type there too: only the synth's own id is a chip id.
  const isChipId = synthType !== undefined && getDefaultFurnaceConfig(synthType)?.chipType === cfg.chipType;
  return (isChipId ? CHIP_FILE_TYPE[cfg.chipType] : undefined) ?? resolveInsType(cfg);
}

/** The file-level view of a store instrument: every chip block the config carries, FM operators when it has them. */
function toFileInstrument(name: string, cfg: FurnaceConfig, synthType?: SynthType): FurnaceInstrument {
  const { gb, c64, snes, n163, amiga, fds, es5506, multipcm, soundUnit, esfm, sid2 } = cfg;
  return {
    name,
    type: fileInsType(cfg, synthType),
    fm: cfg,
    macros: cfg.macros.filter((m) => m.data.length > 0).map(toFileMacro),
    samples: [],
    wavetables: [],
    opMacroArrays: cfg.opMacroArrays?.map((a) => a.filter((m) => m.data.length > 0).map(toFileMacro)),
    ...{ snes, fds, es5506, multipcm, soundUnit, esfm, sid2 },
    // These four have other names in the store than in the file parser.
    gb: gb && { ...gb, hwSeqLen: gb.hwSeq?.length ?? 0, hwSeq: gb.hwSeq ?? [] },
    c64: c64 && {
      ...c64, cut: c64.filterCutoff ?? 0, res: c64.filterResonance ?? c64.filterRes ?? 0,
      lp: c64.filterLP, bp: c64.filterBP, hp: c64.filterHP, ch3off: c64.filterCh3Off,
    },
    n163: n163 && { ...n163, perChanPos: n163.perChPos },
    powerNoise: cfg.powerNoiseOctave !== undefined ? { octave: cfg.powerNoiseOctave } : undefined,
    amiga: amiga && {
      ...amiga,
      noteMap: amiga.useNoteMap ? Array.from({ length: FURNACE_NOTE_COUNT }, (_, n) => readNoteMapEntry(amiga.noteMap?.[n], n)) : undefined,
    },
  } as unknown as FurnaceInstrument;
}

/** DIV_ENGINE_VERSION of the fileops WASM: it reads every INS2 block as this version, note maps of 180 notes included. */
const FILEOPS_ENGINE_VERSION = 258;

/** The store instrument as an INS2 block, the form Furnace's readInsData takes. */
export function furnaceIns2(name: string, cfg: FurnaceConfig, synthType?: SynthType): Uint8Array {
  return encodeInstrumentAsINS2(toFileInstrument(name, cfg, synthType), FILEOPS_ENGINE_VERSION);
}

/** `synthType` is the synth that plays the instrument: it tells a chip id from a file type in `cfg.chipType`. */
export function furnaceInstrumentFile(name: string, cfg: FurnaceConfig, synthType?: SynthType): Promise<FurnaceInstrumentFile> {
  const waves = cfg.wavetables.map((w) => ({ data: w.data, max: w.max ?? Math.max(1, ...w.data) }));
  return instrumentFromIns2Wasm(furnaceIns2(name, cfg, synthType), waves);
}
