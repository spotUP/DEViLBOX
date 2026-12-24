/**
 * Furnace instrument files (.fui, .dmp) written from the editor's instrument state. The bytes are written by
 * Furnace's own C++ (fileops WASM): the store's FurnaceConfig becomes an INS2 block (encodeInstrumentAsINS2, the
 * encoder the .fur exporters use), DivInstrument::readInsData reads it, putInsData2 / saveDMP write the file. The .fui
 * also carries the instrument's wavetables its wave macro uses (Furnace's LW feature + WAVE blocks).
 */
import type { FurnaceConfig } from '@typedefs/instrument';
import { encodeInstrumentAsINS2, type FurnaceInstrument } from '@lib/import/formats/furnace/FurnaceInstrumentParser';
import { instrumentFromIns2Wasm, type FurnaceInstrumentFile } from '@lib/import/wasm/FurnaceFileOps';
import { toFileMacro } from './FurnaceModuleExporter';
import { resolveInsType } from './FurnaceInstrumentEncoder';
import { FURNACE_NOTE_COUNT, readNoteMapEntry } from '@/lib/furnace/noteMap';

/** The file-level view of a store instrument: every chip block the config carries, FM operators when it has them. */
function toFileInstrument(name: string, cfg: FurnaceConfig): FurnaceInstrument {
  const { gb, c64, snes, n163, amiga, fds, es5506, multipcm, soundUnit, esfm, sid2 } = cfg;
  return {
    name,
    // An instrument of a loaded file holds the file's own type in chipType; resolveInsType reads it as a chip (1 = OPM).
    type: cfg.divInsType ?? (cfg.furnaceIndex !== undefined ? cfg.chipType : resolveInsType(cfg)),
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
export function furnaceIns2(name: string, cfg: FurnaceConfig): Uint8Array {
  return encodeInstrumentAsINS2(toFileInstrument(name, cfg), FILEOPS_ENGINE_VERSION);
}

export function furnaceInstrumentFile(name: string, cfg: FurnaceConfig): Promise<FurnaceInstrumentFile> {
  const waves = cfg.wavetables.map((w) => ({ data: w.data, max: w.max ?? Math.max(1, ...w.data) }));
  return instrumentFromIns2Wasm(furnaceIns2(name, cfg), waves);
}
