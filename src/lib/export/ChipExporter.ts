/**
 * ChipExporter - Unified interface for all chip music export formats
 *
 * Provides a single entry point for exporting captured hardware register logs
 * to various retro music formats (VGM, ZSM, SAP, TIunA, GYM, NSF, GBS, SPC).
 */

import { FurnaceChipEngine, FurnaceChipType } from '../../engine/chips/FurnaceChipEngine';
import { FurnaceDispatchEngine } from '../../engine/furnace-dispatch/FurnaceDispatchEngine';
import { VGM_MAPPED_PLATFORMS, dispatchCaptureToLog, ym2610RomBlocks } from './dispatchRegCapture';
import type { VGMDataBlock } from './VGMExporter';
import { parseRegisterLog, exportToVGM, type VGMExportOptions, type RegisterWrite } from './VGMExporter';
import { exportToZSM, canExportZSM, type ZSMExportOptions } from './ZSMExporter';
import { exportToSAP, canExportSAP, type SAPExportOptions } from './SAPExporter';
import { exportToTIunA, canExportTIunA, type TIunAExportOptions } from './TIunAExporter';
import { exportToGYM, canExportGYM, type GYMExportOptions } from './GYMExporter';
import { exportToNSF, canExportNSF, type NSFExportOptions } from './NSFExporter';
import { exportToGBS, canExportGBS, type GBSExportOptions } from './GBSExporter';
import { exportToSPC, canExportSPC, type SPCExportOptions } from './SPCExporter';
import { exportToS98, canExportS98, type S98ExportOptions } from './S98Exporter';
import { exportToSNDH, exportToYM, canExportSNDH, type SNDHExportOptions } from './SNDHExporter';
import { exportToPSG, exportToTAYM, canExportPSG, type PSGExportOptions } from './PSGExporter';

export type ChipExportFormat = 'vgm' | 'zsm' | 'sap' | 'tiuna' | 'gym' | 'nsf' | 'gbs' | 'spc' | 's98' | 'sndh' | 'ym' | 'psg' | 'taym';

export interface ChipExportOptions {
  format: ChipExportFormat;
  title?: string;
  author?: string;
  loopPoint?: number;

  // Format-specific options
  vgm?: Partial<VGMExportOptions>;
  zsm?: Partial<ZSMExportOptions>;
  sap?: Partial<SAPExportOptions>;
  tiuna?: Partial<TIunAExportOptions>;
  gym?: Partial<GYMExportOptions>;
  nsf?: Partial<NSFExportOptions>;
  gbs?: Partial<GBSExportOptions>;
  spc?: Partial<SPCExportOptions>;
  s98?: Partial<S98ExportOptions>;
  sndh?: Partial<SNDHExportOptions>;
  ym?: Partial<SNDHExportOptions>;
  psg?: Partial<PSGExportOptions>;
  taym?: Partial<PSGExportOptions>;
}

export interface ChipExportResult {
  data: Blob;
  filename: string;
  mimeType: string;
  format: ChipExportFormat;
}

/**
 * Chip names for human-readable output
 */
const CHIP_NAMES: Record<number, string> = {
  [FurnaceChipType.OPN2]: 'YM2612 (Genesis)',
  [FurnaceChipType.OPM]: 'YM2151 (Arcade)',
  [FurnaceChipType.OPL3]: 'YMF262 (OPL3)',
  [FurnaceChipType.PSG]: 'SN76489 (PSG)',
  [FurnaceChipType.NES]: 'NES APU',
  [FurnaceChipType.GB]: 'Game Boy DMG',
  [FurnaceChipType.PCE]: 'HuC6280 (PCE)',
  [FurnaceChipType.SCC]: 'K051649 (SCC)',
  [FurnaceChipType.AY]: 'AY-3-8910',
  [FurnaceChipType.AY8930]: 'AY8930',
  [FurnaceChipType.OPLL]: 'YM2413 (OPLL)',
  [FurnaceChipType.SID]: 'SID',
  [FurnaceChipType.TIA]: 'TIA (Atari 2600)',
  [FurnaceChipType.POKEY]: 'POKEY (Atari 8-bit)',
  [FurnaceChipType.VERA]: 'VERA (X16)',
  [FurnaceChipType.SNES]: 'SPC700 (SNES)',
};

/**
 * Format descriptions
 */
export const FORMAT_INFO: Record<ChipExportFormat, {
  name: string;
  extension: string;
  mimeType: string;
  description: string;
  supportedChips: number[];
}> = {
  vgm: {
    name: 'Video Game Music',
    extension: 'vgm',
    mimeType: 'application/octet-stream',
    description: 'Universal format supporting 40+ chips. Compatible with VGMPlay, foobar2000, and most retro players.',
    supportedChips: [
      FurnaceChipType.OPN2, FurnaceChipType.OPM, FurnaceChipType.OPL3,
      FurnaceChipType.PSG, FurnaceChipType.AY, FurnaceChipType.GB,
      FurnaceChipType.NES, FurnaceChipType.PCE, FurnaceChipType.SCC,
      FurnaceChipType.OPLL, FurnaceChipType.AY8930, FurnaceChipType.POKEY
    ]
  },
  zsm: {
    name: 'ZSound Music (Commander X16)',
    extension: 'zsm',
    mimeType: 'application/octet-stream',
    description: 'Native format for Commander X16. Supports YM2151 + VERA PSG/PCM.',
    supportedChips: [FurnaceChipType.OPM, FurnaceChipType.VERA]
  },
  sap: {
    name: 'Slight Atari Player',
    extension: 'sap',
    mimeType: 'application/octet-stream',
    description: 'Atari 8-bit music format for POKEY chip.',
    supportedChips: [FurnaceChipType.POKEY]
  },
  tiuna: {
    name: 'TIunA (Atari 2600)',
    extension: 'tia',
    mimeType: 'application/octet-stream',
    description: 'Simple format for Atari 2600 TIA chip.',
    supportedChips: [FurnaceChipType.TIA]
  },
  gym: {
    name: 'Genesis YM2612 Music',
    extension: 'gym',
    mimeType: 'application/octet-stream',
    description: 'Sega Genesis/Mega Drive format. Supports YM2612 (FM) + SN76489 (PSG).',
    supportedChips: [FurnaceChipType.OPN2, FurnaceChipType.PSG]
  },
  nsf: {
    name: 'NES Sound Format',
    extension: 'nsf',
    mimeType: 'application/octet-stream',
    description: 'Nintendo Entertainment System music format with embedded 6502 driver.',
    supportedChips: [FurnaceChipType.NES]
  },
  gbs: {
    name: 'Game Boy Sound',
    extension: 'gbs',
    mimeType: 'application/octet-stream',
    description: 'Nintendo Game Boy music format with embedded Z80 driver.',
    supportedChips: [FurnaceChipType.GB]
  },
  spc: {
    name: 'SNES SPC700',
    extension: 'spc',
    mimeType: 'application/octet-stream',
    description: 'Super Nintendo music format with SPC700 driver and 64KB RAM dump.',
    supportedChips: [FurnaceChipType.SNES]
  },
  s98: {
    name: 'Sound Format 98',
    extension: 's98',
    mimeType: 'application/octet-stream',
    description: 'Japanese FM register dump format. Supports YM2203/2608/2612/2151/2413/AY/SN76489.',
    supportedChips: [
      FurnaceChipType.OPN2, FurnaceChipType.OPM, FurnaceChipType.AY,
      FurnaceChipType.OPLL, FurnaceChipType.PSG, FurnaceChipType.OPL3
    ]
  },
  sndh: {
    name: 'Atari ST SNDH',
    extension: 'sndh',
    mimeType: 'application/octet-stream',
    description: 'Atari ST music format for YM2149 (AY-compatible) chip.',
    supportedChips: [FurnaceChipType.AY]
  },
  ym: {
    name: 'YM6 (AY/YM register dump)',
    extension: 'ym',
    mimeType: 'application/octet-stream',
    description: 'Leonard YM6 register dump at 50 Hz with the song clock in the header. Plays in ST-Sound, Ay_Emul and ZXTune.',
    supportedChips: [FurnaceChipType.AY]
  },
  psg: {
    name: 'PSG (AY register dump)',
    extension: 'psg',
    mimeType: 'application/octet-stream',
    description: 'Bulba PSG dump of the AY-3-8910 registers at 50 Hz. Plays in ZXTune, AYEmul and Vortex Tracker.',
    supportedChips: [FurnaceChipType.AY]
  },
  taym: {
    name: 'TAYM (AY container)',
    extension: 'taym',
    mimeType: 'application/octet-stream',
    description: 'TAYM container holding the AY register dump (PSG0 chunk), no timers.',
    supportedChips: [FurnaceChipType.AY]
  }
};

/**
 * Analyze register log and determine available export formats
 */
export function getAvailableFormats(writes: RegisterWrite[]): ChipExportFormat[] {
  const formats: ChipExportFormat[] = [];

  // VGM supports almost everything
  const vgmChips = FORMAT_INFO.vgm.supportedChips;
  if (writes.some(w => vgmChips.includes(w.chipType))) {
    formats.push('vgm');
  }

  // ZSM requires OPM or VERA
  if (canExportZSM(writes)) {
    formats.push('zsm');
  }

  // SAP requires POKEY
  if (canExportSAP(writes)) {
    formats.push('sap');
  }

  // TIunA requires TIA
  if (canExportTIunA(writes)) {
    formats.push('tiuna');
  }

  // GYM requires YM2612 or PSG
  if (canExportGYM(writes)) {
    formats.push('gym');
  }

  // NSF requires NES APU
  if (canExportNSF(writes)) {
    formats.push('nsf');
  }

  // GBS requires Game Boy
  if (canExportGBS(writes)) {
    formats.push('gbs');
  }

  // SPC requires SNES/SPC700
  if (canExportSPC(writes)) {
    formats.push('spc');
  }

  // S98 supports most FM chips
  if (canExportS98(writes)) {
    formats.push('s98');
  }

  // SNDH requires AY/YM2149
  if (canExportSNDH(writes)) {
    formats.push('sndh', 'ym');
  }

  if (canExportPSG(writes)) {
    formats.push('psg', 'taym');
  }

  return formats;
}

/** Formats for a set of chip types (a song's chips before any capture): the same checks as a capture with one write per chip. */
export function formatsForChipTypes(chipTypes: readonly number[]): ChipExportFormat[] {
  return getAvailableFormats(chipTypes.map((chipType) => ({ timestamp: 0, chipType, port: 0, data: 0 })));
}

/**
 * Get statistics about the captured log
 */
export function getLogStatistics(writes: RegisterWrite[]): {
  totalWrites: number;
  duration: number;
  usedChips: { type: number; name: string; writes: number }[];
  frameRate: number;
} {
  const chipCounts = new Map<number, number>();

  for (const write of writes) {
    chipCounts.set(write.chipType, (chipCounts.get(write.chipType) || 0) + 1);
  }

  const usedChips = Array.from(chipCounts.entries())
    .map(([type, count]) => ({
      type,
      name: CHIP_NAMES[type] || `Unknown (${type})`,
      writes: count
    }))
    .sort((a, b) => b.writes - a.writes);

  const maxTimestamp = writes.reduce((max, w) => Math.max(max, w.timestamp), 0);
  const duration = maxTimestamp / 44100; // Assuming 44100Hz sample rate

  return {
    totalWrites: writes.length,
    duration,
    usedChips,
    frameRate: 60 // Default assumption
  };
}

/**
 * Export captured log to specified format
 */
export async function exportChipMusic(
  logData: Uint8Array,
  options: ChipExportOptions
): Promise<ChipExportResult> {
  const writes = parseRegisterLog(logData);

  if (writes.length === 0) {
    throw new Error('No register writes found in log data');
  }

  const formatInfo = FORMAT_INFO[options.format];
  let data: Uint8Array;

  switch (options.format) {
    case 'vgm':
      data = exportToVGM(writes, {
        title: options.title,
        author: options.author,
        loopPoint: options.loopPoint,
        ...options.vgm
      });
      break;

    case 'zsm':
      data = exportToZSM(writes, {
        loopPoint: options.loopPoint,
        ...options.zsm
      });
      break;

    case 'sap':
      if (!canExportSAP(writes)) throw new Error('SAP needs POKEY register writes; this capture has none');
      data = exportToSAP(writes, {
        name: options.title,
        author: options.author,
        loopPoint: options.loopPoint,
        ...options.sap
      });
      break;

    case 'tiuna':
      data = exportToTIunA(writes, {
        title: options.title,
        author: options.author,
        loopFrame: options.loopPoint,
        ...options.tiuna
      });
      break;

    case 'gym':
      data = exportToGYM(writes, {
        title: options.title,
        author: options.author,
        ...options.gym
      });
      break;

    case 'nsf':
      data = exportToNSF(writes, {
        title: options.title,
        artist: options.author,
        ...options.nsf
      });
      break;

    case 'gbs':
      data = exportToGBS(writes, {
        title: options.title,
        author: options.author,
        ...options.gbs
      });
      break;

    case 'spc':
      data = exportToSPC(writes, {
        title: options.title,
        artist: options.author,
        ...options.spc
      });
      break;

    case 's98':
      data = exportToS98(writes, {
        title: options.title,
        artist: options.author,
        ...options.s98
      });
      break;

    case 'sndh':
      data = exportToSNDH(writes, {
        title: options.title,
        composer: options.author,
        ...options.sndh
      });
      break;

    case 'ym':
      data = exportToYM(writes, {
        title: options.title,
        composer: options.author,
        ...options.ym
      });
      break;

    case 'psg':
      data = exportToPSG(writes, { ...options.psg });
      break;

    case 'taym':
      data = exportToTAYM(writes, { title: options.title, ...options.taym });
      break;

    default:
      throw new Error(`Unsupported export format: ${options.format}`);
  }

  const filename = `${options.title || 'export'}.${formatInfo.extension}`;

  return {
    data: new Blob([data.buffer as ArrayBuffer], { type: formatInfo.mimeType }),
    filename,
    mimeType: formatInfo.mimeType,
    format: options.format
  };
}

/**
 * Recording session manager
 * Handles start/stop recording and export workflow
 */
export class ChipRecordingSession {
  private isRecording = false;
  private engine: FurnaceChipEngine;
  /** Set while recording from the dispatch engine (user-made Furnace chip songs). */
  private dispatch: FurnaceDispatchEngine | null = null;
  /** ROM data blocks of the last dispatch recording (YM2610 sample ROMs), for the VGM export. */
  private romBlocks: VGMDataBlock[] = [];

  constructor() {
    this.engine = FurnaceChipEngine.getInstance();
  }

  /**
   * Start recording register writes
   */
  startRecording(): void {
    if (this.isRecording) {
      console.warn('[ChipRecordingSession] Already recording');
      return;
    }

    // Both sources record from here on and the source is chosen at stop, by
    // what was captured. The dispatch capture must not wait for a chip: a song
    // that was loaded but never played has no dispatch chip yet (the chips are
    // made at play start), and the worklet enables register dump on every chip
    // created while a capture runs.
    const d = FurnaceDispatchEngine.getInstance();
    this.dispatch = d.isInitialized ? d : null;
    this.romBlocks = [];
    if (this.dispatch) this.dispatch.startRegCapture();
    this.engine.setLogging(true);
    this.isRecording = true;
    console.log('[ChipRecordingSession] Recording started');
  }

  /**
   * Stop recording and return captured data
   */
  async stopRecording(): Promise<Uint8Array> {
    if (!this.isRecording) {
      console.warn('[ChipRecordingSession] Not recording');
      return new Uint8Array(0);
    }

    this.isRecording = false;
    if (this.dispatch) {
      const d = this.dispatch;
      this.dispatch = null;
      d.stopRegCapture();
      // The last tick's batch may still be in flight from the worklet.
      await new Promise(resolve => setTimeout(resolve, 100));
      const captured = d.getRegCaptureLog();
      if (captured.length > 0) {
        this.engine.setLogging(false);
        const platform = VGM_MAPPED_PLATFORMS.find(p => d.hasChip(p));
        this.romBlocks = platform === undefined ? [] : ym2610RomBlocks(await d.getSampleRoms(platform));
        return dispatchCaptureToLog(captured, d.regCaptureSampleRate);
      }
    }
    this.engine.setLogging(false);

    const logData = await this.engine.getLog();
    console.log(`[ChipRecordingSession] Recording stopped. Captured ${logData.length} bytes`);

    return logData;
  }

  /** Sample ROM blocks of the last recording; pass as `vgm.dataBlocks` to exportChipMusic. */
  getRomBlocks(): VGMDataBlock[] {
    return this.romBlocks;
  }

  /**
   * Check if currently recording
   */
  getIsRecording(): boolean {
    return this.isRecording;
  }

  /**
   * Record, then export to specified format
   */
  async recordAndExport(
    durationMs: number,
    options: ChipExportOptions
  ): Promise<ChipExportResult> {
    this.startRecording();

    // Wait for specified duration
    await new Promise(resolve => setTimeout(resolve, durationMs));

    const logData = await this.stopRecording();

    return exportChipMusic(logData, options);
  }
}

// Re-export types and functions
export type {
  RegisterWrite,
  VGMExportOptions,
  ZSMExportOptions,
  SAPExportOptions,
  TIunAExportOptions,
  GYMExportOptions,
  NSFExportOptions,
  GBSExportOptions,
  SPCExportOptions
};
export { parseRegisterLog };
