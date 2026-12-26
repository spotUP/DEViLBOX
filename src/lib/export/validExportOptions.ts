/**
 * The one answer to "which export options are valid for the loaded song". The Export dialog shows exactly
 * these buttons (invalid ones are hidden, not disabled); MCP export tools ask the same function.
 * Per-format ROM/AY/Furnace conditions stay with their own exporters (passed in as flags); the tracker-module
 * conditions are derived here from what the writers do:
 *  - MOD/XM/IT/S3M (OpenMPTExporter) write sample data for Sampler/Player instruments only, and truncate
 *    channels above the format limit (ModuleExportPanel CHANNEL_MAX): a synth-only song would come out silent.
 *  - Chip log (VGM/SAP/...) is built from recorded chip register writes, so only a song with synth voices has any.
 */
import type { ExportMode } from '@/hooks/dialogs/useExportDialog';
import type { SynthType } from '@/types/instrument';
import { writesAsModuleSample } from './moduleSampleInstruments';

/** Channel limits of the OpenMPT module writers (same table the module panel clamps to). */
export const MODULE_CHANNEL_MAX = { mod: 32, xm: 32, it: 64, s3m: 32 } as const;

export interface ValidExportInput {
  /** Largest channel count over all patterns. */
  maxChannels: number;
  instrumentCount: number;
  /** synthType of each instrument. */
  synthTypes: readonly SynthType[];
  /** Formats the song's own native player exporters accept. */
  nativeAvailable: boolean;
  adfAvailable: boolean;
  isFurnaceEditor: boolean;
  furnaceModuleAvailable: boolean;
  furnaceAyAvailable: { arcade: boolean; vectrex: boolean; zx128: boolean; zxbeeper: boolean };
  gbRom: boolean; mdRom: boolean; dosCom: boolean; msxRom: boolean; pceRom: boolean; c64Prg: boolean; smsRom: boolean;
  nesRom: boolean; quadTone: boolean; tad: boolean;
  /** A .pt3 module is loaded: its own data on Bulba's PT3 player. */
  zxPt3: boolean;
  /** An SNDH song is loaded: its own 68000 driver in an Atari ST program. */
  atariStPrg: boolean;
  /** A GoatTracker Ultra song with its engine running: the engine's own player builds (.prg / .sid / .bin). */
  gtPlayer?: boolean;
  /** An .nsf / .nsfe file is loaded: its own 6502 driver on a cartridge. */
  nsfCart?: boolean;
}

export function validExportOptions(i: ValidExportInput): Set<ExportMode> {
  const v = new Set<ExportMode>(['song', 'audio', 'midi', 'patternBundle']); // valid for every song (the bundle is the library's, not the song's)
  if (i.instrumentCount > 0) { v.add('instrument'); v.add('sfx'); v.add('nano'); }
  const hasSamples = i.synthTypes.some((synthType) => writesAsModuleSample({ synthType }));
  for (const f of ['mod', 'xm', 'it', 's3m'] as const) {
    if (hasSamples && i.maxChannels <= MODULE_CHANNEL_MAX[f]) v.add(f);
  }
  if (hasSamples && i.maxChannels <= 4) v.add('hyb'); // by way of a four-channel MOD; a loaded .hyb has no Sampler and saves as native
  if (i.synthTypes.some((synthType) => !writesAsModuleSample({ synthType }))) v.add('chip');
  const add = (ok: boolean, ...modes: ExportMode[]) => { if (ok) modes.forEach((m) => v.add(m)); };
  add(i.isFurnaceEditor || i.furnaceModuleAvailable, 'fur', 'furText', 'dmf');
  add(i.furnaceAyAvailable.arcade || i.furnaceAyAvailable.vectrex || i.furnaceAyAvailable.zx128 || i.furnaceAyAvailable.zxbeeper, 'furAy');
  add(i.furnaceAyAvailable.zx128 || i.zxPt3, 'zxTap');
  add(i.furnaceAyAvailable.vectrex, 'vectrexCart');
  add(i.furnaceAyAvailable.zxbeeper, 'zxBeeperTap');
  add(i.gbRom, 'gbRom'); add(i.mdRom, 'mdRom'); add(i.dosCom, 'dosCom'); add(i.msxRom, 'msxRom'); add(i.pceRom, 'pceRom'); add(i.c64Prg, 'c64Prg'); add(i.atariStPrg, 'atariStPrg'); add(!!i.gtPlayer, 'gtPlayer');
  add(i.smsRom, 'smsRom', 'ggRom'); add(i.nesRom, 'nesRom', 'nsfe'); add(!!i.nsfCart, 'nsfCart');
  add(i.quadTone, 'zxQuadToneTap'); add(i.tad, 'snesRom', 'tad');
  add(i.nativeAvailable, 'native'); add(i.adfAvailable, 'adf');
  return v;
}
