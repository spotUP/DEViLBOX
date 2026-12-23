/**
 * OpenMPTExporter — Export TrackerSong to IT/S3M (and optionally XM/MOD) via OpenMPT WASM
 *
 * Uses the reference OpenMPT CSoundFile implementation for byte-perfect output.
 * This replaces the need for TypeScript-based binary serializers.
 */

import { PSA_FX } from '@/lib/import/formats/commandStreamEffectGlyphs';
import type { Pattern } from '@/types/tracker';
import type { TrackerFormat } from '@/engine/TrackerReplayer';
import { lowOctaveExportRefusal } from '@/lib/tracker/noteValue';
import type { InstrumentConfig } from '@/types/instrument';
import * as osl from '@lib/import/wasm/OpenMPTSoundlib';
import type { SaveFormat, PatternCell } from '@lib/import/wasm/OpenMPTSoundlib';
import { mapNoteToOpenMPT } from '@lib/import/wasm/OpenMPTConverter';
import { songUsesAmigaPeriods } from '@/lib/amiga/periodNotes';
import { samplePlaybackRate } from '@/engine/samplePlaybackRate';
import { flowRules, bcdToRow } from '@/lib/tracker/flowRules';
import { cellScratchCommands } from '@engine/dj/DJScratchEngine';
import { capInstrumentName, instrumentNameLimit } from '@/lib/formats/songCapabilities';
import { writesAsModuleSample, instrumentsLeftOutOfModule, leftOutInstrumentsWarning, droppedRowsWarnings } from './moduleSampleInstruments';

export interface OpenMPTExportOptions {
  format: SaveFormat;
  moduleName: string;
  channelLimit?: number;
  initialBPM?: number;
  initialSpeed?: number;
  /** The song's format (TrackerSong.format): decides whether effect X is a scratch command or extra fine portamento. */
  songFormat?: string;
}

export interface OpenMPTExportResult {
  data: Blob;
  filename: string;
  warnings: string[];
}

/** Map DEViLBOX/XM effTyp → OpenMPT CMD_* value */
function mapEffectToOpenMPT(effTyp: number, eff: number): { cmd: number; param: number } {
  switch (effTyp) {
    case 0:  return eff === 0 ? { cmd: 0, param: 0 } : { cmd: 1, param: eff }; // Arpeggio or empty
    case 1:  return { cmd: 2, param: eff };  // PortaUp → CMD_PORTAMENTOUP
    case 2:  return { cmd: 3, param: eff };  // PortaDown → CMD_PORTAMENTODOWN
    case 3:  return { cmd: 4, param: eff };  // TonePorta → CMD_TONEPORTAMENTO
    case 4:  return { cmd: 5, param: eff };  // Vibrato → CMD_VIBRATO
    case 5:  return { cmd: 6, param: eff };  // TonePortaVol → CMD_TONEPORTAVOL
    case 6:  return { cmd: 7, param: eff };  // VibratoVol → CMD_VIBRATOVOL
    case 7:  return { cmd: 8, param: eff };  // Tremolo → CMD_TREMOLO
    case 8:  return { cmd: 9, param: eff };  // Panning → CMD_PANNING8
    case 9:  return { cmd: 10, param: eff }; // Offset → CMD_OFFSET
    case 10: return { cmd: 11, param: eff }; // VolSlide → CMD_VOLUMESLIDE
    case 11: return { cmd: 12, param: eff }; // PosJump → CMD_POSITIONJUMP
    case 12: return { cmd: 13, param: eff }; // Volume → CMD_VOLUME
    case 13: return { cmd: 14, param: eff }; // PatBreak → CMD_PATTERNBREAK
    case 14: return { cmd: 19, param: eff }; // Extended → CMD_MODCMDEX
    case PSA_FX.speed: return { cmd: 16, param: eff }; // CMD_SPEED of 20h and above
    case 15: return eff < 0x20               // Speed or Tempo
      ? { cmd: 16, param: eff }              // CMD_SPEED
      : { cmd: 17, param: eff };             // CMD_TEMPO
    case 16: return { cmd: 23, param: eff }; // GlobalVol → CMD_GLOBALVOLUME
    case 17: return { cmd: 24, param: eff }; // GlobalVolSlide → CMD_GLOBALVOLSLIDE
    case 20: return { cmd: 25, param: eff }; // KeyOff → CMD_KEYOFF
    case 21: return { cmd: 30, param: eff }; // SetEnvPos → CMD_SETENVPOSITION
    case 25: return { cmd: 29, param: eff }; // PanSlide → CMD_PANNINGSLIDE
    case 27: return { cmd: 15, param: eff }; // MultiRetrig → CMD_RETRIG
    case 29: return { cmd: 18, param: eff }; // Tremor → CMD_TREMOR
    case 33: return { cmd: 28, param: eff }; // ExtraFine → CMD_XFINEPORTAUPDOWN
    default: return { cmd: 0, param: 0 };
  }
}

/** Map DEViLBOX volume column byte → OpenMPT volcmd + vol */
function mapVolumeToOpenMPT(vol: number): { volcmd: number; volval: number } {
  if (vol === 0) return { volcmd: 0, volval: 0 };
  if (vol >= 0x10 && vol <= 0x50) return { volcmd: 1, volval: vol - 0x10 }; // Volume set
  if (vol >= 0x60 && vol <= 0x6F) return { volcmd: 3, volval: vol - 0x60 }; // Vol slide up
  if (vol >= 0x70 && vol <= 0x7F) return { volcmd: 4, volval: vol - 0x70 }; // Vol slide down
  if (vol >= 0x80 && vol <= 0x8F) return { volcmd: 5, volval: vol - 0x80 }; // Fine vol up
  if (vol >= 0x90 && vol <= 0x9F) return { volcmd: 6, volval: vol - 0x90 }; // Fine vol down
  if (vol >= 0xA0 && vol <= 0xAF) return { volcmd: 7, volval: vol - 0xA0 }; // Vib speed
  if (vol >= 0xB0 && vol <= 0xBF) return { volcmd: 8, volval: vol - 0xB0 }; // Vib depth
  if (vol >= 0xC0 && vol <= 0xCF) return { volcmd: 2, volval: (vol - 0xC0) << 2 }; // Panning
  if (vol >= 0xF0 && vol <= 0xFF) return { volcmd: 11, volval: vol - 0xF0 }; // Tone porta
  return { volcmd: 0, volval: 0 };
}

/** OpenMPT's name for the notes a ProTracker MOD holds: C-1 (period 856) to B-3 (period 113). */
const MOD_NOTES = { lowest: 49, highest: 84 };
/** The highest OpenMPT note a pattern cell of the format can hold; a higher one is dropped by the writer. */
const HIGHEST_NOTE: Record<SaveFormat, number> = { mod: 120, xm: 108, s3m: 108, it: 120 };

/**
 * How a Sampler reaches the pitch it has in the editor: the playback rate its slot carries on OpenMPT note 61, the
 * semitones its cells move by, and the one note an instrument with a fixed period (an MCMD drum) plays whatever the cell.
 * A MOD file keeps only a sample's finetune, so the whole semitones between its rate and 8287 Hz (period 428) go into the cells.
 * Elsewhere an instrument whose `highest` cell is above the format's notes moves down by octaves and its sample up.
 */
function slotPitch(inst: InstrumentConfig, cellFormat: string | undefined, songFormat: string | undefined, target: SaveFormat, highest: number): { rateAt61: number; shift: number; fixedNote?: number } {
  // Read at period 428 (cell 25): inside every period table, where a rounded period is still within 2 cents.
  const at25 = samplePlaybackRate(inst, 25, undefined, songFormat);
  const fixed = !!inst.metadata?.modPlayback?.usePeriodPlayback && !!inst.metadata.modPlayback.fixedPeriod
    && (!songFormat || songUsesAmigaPeriods(songFormat));
  const rate = fixed ? at25 : at25 * 2 ** ((61 - mapNoteToOpenMPT(25, cellFormat)) / 12);
  const shift = target === 'mod' ? Math.round(12 * Math.log2(rate * (inst.sample?.sampleRate || 8363) / 8287))
    : fixed ? 0 : -12 * Math.max(0, Math.ceil((highest - HIGHEST_NOTE[target]) / 12));
  return { rateAt61: rate * 2 ** (-shift / 12), shift, ...(fixed ? { fixedNote: 61 } : {}) };
}

/**
 * The instrument each channel holds when a pattern first starts, in song order (a cell without a number plays it), and the
 * highest OpenMPT note each instrument plays.
 */
function instrumentUse(patterns: Pattern[], songPositions: number[], cellFormat: string | undefined): { starts: Map<number, number[]>; highest: Map<number, number> } {
  const starts = new Map<number, number[]>();
  const highest = new Map<number, number>();
  const running: number[] = [];
  for (const p of [...songPositions, ...patterns.keys()]) {
    if (starts.has(p) || !patterns[p]) continue;
    starts.set(p, [...running]);
    patterns[p].channels.forEach((ch, c) => {
      for (const cell of ch.rows) {
        if (cell?.instrument) running[c] = cell.instrument;
        const note = cell ? mapNoteToOpenMPT(cell.note, cellFormat) : 0;
        if (running[c] && note <= 120) highest.set(running[c], Math.max(note, highest.get(running[c]) ?? 0));
      }
    });
  }
  return { starts, highest };
}

/**
 * Export patterns and instruments to IT/S3M/XM/MOD using the OpenMPT WASM module.
 */
export async function exportWithOpenMPT(
  patterns: Pattern[],
  instruments: InstrumentConfig[],
  songPositions: number[],
  options: OpenMPTExportOptions,
): Promise<OpenMPTExportResult> {
  const warnings: string[] = [];
  const format = options.format;
  // MOD/XM/IT/S3M have no note below C-0: a song with notes there is refused, never written an octave off or dropped.
  const refusal = lowOctaveExportRefusal(patterns, format.toUpperCase());
  if (refusal) throw new Error(refusal);
  const numChannels = options.channelLimit || patterns[0]?.channels.length || 4;

  // Bake automation curves into pattern effects before writing to OpenMPT
  {
    const { useAutomationStore } = await import('@stores/useAutomationStore');
    const { bakeLanesForExport } = await import('./AutomationBaker');
    const baked = bakeLanesForExport(patterns, useAutomationStore.getState().curves, format.toUpperCase());
    patterns = baked.patterns;
    warnings.push(...baked.warnings);
  }

  // Map format to CSoundFile type enum
  const formatMap: Record<SaveFormat, number> = { mod: 0, xm: 1, it: 2, s3m: 3 };
  const formatType = formatMap[format];

  // Create new module
  const created = await osl.createNewModule(
    formatType as 0 | 1 | 2 | 3,
    numChannels,
    patterns.length,
  );
  if (!created) throw new Error('Failed to create new OpenMPT module');

  try {
    // Set speed/tempo
    await osl.setInitialSpeed(options.initialSpeed ?? 6);
    await osl.setInitialTempo(Math.round(options.initialBPM ?? 125));

    // Write pattern data. Cells are named by their song's own format.
    const cellFormat = patterns[0]?.importMetadata?.sourceFormat;
    // Tracker scratch Xnn has no MOD/XM/IT/S3M command: dropped, never written as extra fine portamento (SCR-TRACKER P11.4).
    const songFormat = options.songFormat ?? cellFormat;
    const xmPeriods = songFormat ? !songUsesAmigaPeriods(songFormat) : false;
    // Dxx cells are typed by their song's rules; OpenMPT takes the decimal row and re-encodes it for the target
    const dxxBcd = songFormat ? flowRules({ format: songFormat as TrackerFormat }).dxxBcd : format !== 'it';
    // every effect column's X (MOD/XM/IT/S3M write column 1 only; columns 2-8 are dropped too, never silently)
    const droppedScratch: string[] = [];
    const { starts, highest } = instrumentUse(patterns, songPositions, cellFormat);
    const pitches = new Map(instruments.filter((i) => writesAsModuleSample(i) && i.sample)
      .map((i) => [i.id, slotPitch(i, cellFormat, songFormat, format, highest.get(i.id) ?? 0)]));
    let outsideMod = 0;
    for (let p = 0; p < patterns.length; p++) {
      const pat = patterns[p];
      const numRows = pat.length || 64;
      const running = starts.get(p) ?? [];

      // Resize pattern if needed
      if (!(await osl.resizePattern(p, numRows))) {
        warnings.push(`Pattern ${p} has ${numRows} rows, more than ${format.toUpperCase()} can hold; the rows that do not fit are missing.`);
      }

      // Write cells
      for (let r = 0; r < numRows; r++) {
        for (let c = 0; c < Math.min(numChannels, pat.channels.length); c++) {
          const cell = pat.channels[c]?.rows[r];
          if (!cell) continue;

          if (cell.instrument) running[c] = cell.instrument;
          let note = mapNoteToOpenMPT(cell.note, cellFormat);
          const pitch = pitches.get(running[c]);
          if (pitch && note >= 1 && note <= 120) {
            note = Math.max(1, Math.min(120, (pitch.fixedNote ?? note) + pitch.shift));
          }
          if (format === 'mod' && note >= 1 && note <= 120 && (note < MOD_NOTES.lowest || note > MOD_NOTES.highest)) outsideMod++;
          const { volcmd, volval } = mapVolumeToOpenMPT(cell.volume);
          const scratchCols = cellScratchCommands(cell, xmPeriods);
          for (const { column } of scratchCols) droppedScratch.push(`pattern ${p} row ${r} channel ${c + 1} column ${column}`);
          const scratch = scratchCols.some((x) => x.column === 1);
          const fx = scratch ? { cmd: 0, param: 0 } : mapEffectToOpenMPT(cell.effTyp, cell.effTyp === 13 && dxxBcd ? bcdToRow(cell.eff) : cell.eff);

          if (note || cell.instrument || volcmd || fx.cmd) {
            const patCell: PatternCell = {
              note,
              instrument: cell.instrument,
              volcmd,
              vol: volval,
              command: fx.cmd,
              param: fx.param,
            };
            await osl.setPatternCell(p, r, c, patCell);
          }
        }
      }
    }

    warnings.push(...droppedRowsWarnings(patterns, format));
    if (outsideMod > 0) warnings.push(`${outsideMod} note(s) are outside the three octaves of a ProTracker MOD (C-1 to B-3); some players play them at another pitch.`);

    if (droppedScratch.length > 0) {
      warnings.push(`${droppedScratch.length} scratch command(s) (effect X) dropped: ${format.toUpperCase()} cannot hold them (${droppedScratch.join('; ')}).`);
    }

    // Write order list
    for (let i = 0; i < songPositions.length; i++) {
      await osl.setOrderPattern(i, songPositions[i]);
    }

    // Sample data: each Sampler's WAV goes into the slot at its id, the number
    // its cells carry, at the pitch it plays at in the editor.
    const { writeSamplerSlot } = await import('@engine/libopenmpt/OpenMPTEditBridge');
    for (const inst of instruments) {
      if (!writesAsModuleSample(inst)) continue; // named in the left-out notice below
      if (!inst.sample?.audioBuffer || inst.sample.audioBuffer.byteLength === 0) continue;
      if (!(await writeSamplerSlot(osl, inst, format, 1, pitches.get(inst.id)?.rateAt61))) {
        warnings.push(`Failed to write sample data for instrument ${inst.id} "${inst.name}"`);
      }
    }

    // Every instrument is named, a left-out synth too: its cells still carry the number.
    const nameLimit = instrumentNameLimit({ activeFormatId: format });
    for (const inst of instruments) await osl.setInstrumentName(inst.id, capInstrumentName(inst.name ?? '', nameLimit));

    const leftOut = leftOutInstrumentsWarning(instrumentsLeftOutOfModule(instruments), format);
    if (leftOut) warnings.push(leftOut);

    // Save
    const result = await osl.saveModule(format);
    if (!result) throw new Error(`OpenMPT: Failed to save as ${format.toUpperCase()}`);

    const ext = format === 'mod' ? 'mod' : format;
    const filename = `${options.moduleName.replace(/[^\w\s-]/g, '').trim() || 'export'}.${ext}`;

    return {
      data: new Blob([result], { type: 'application/octet-stream' }),
      filename,
      warnings,
    };
  } finally {
    await osl.destroyModule();
  }
}
