/**
 * The pitch an instrument's slot and cells carry in a module (MOD, XM, IT, S3M): its own note offset, tuning or fixed
 * period, which those files have no field for. Shared by OpenMPTExporter and the ProTracker writer (modExport).
 */
import type { Pattern } from '@/types/tracker';
import type { InstrumentConfig } from '@/types/instrument';
import type { SaveFormat } from '@lib/import/wasm/OpenMPTSoundlib';
import { mapNoteToOpenMPT } from '@lib/import/wasm/OpenMPTConverter';
import { songUsesAmigaPeriods } from '@/lib/amiga/periodNotes';
import { samplePlaybackRate } from '@/engine/samplePlaybackRate';

/** OpenMPT's name for the notes a ProTracker MOD holds: C-1 (period 856) to B-3 (period 113). */
export const MOD_NOTES = { lowest: 49, highest: 84 };
/** The highest OpenMPT note a pattern cell of the format can hold; a higher one is dropped by the writer. */
const HIGHEST_NOTE: Record<SaveFormat, number> = { mod: 120, xm: 108, s3m: 108, it: 120 };

/**
 * How a Sampler reaches the pitch it has in the editor: the playback rate its slot carries on OpenMPT note 61, the
 * semitones its cells move by, and the one note an instrument with a fixed period (an MCMD drum) plays whatever the cell.
 * A MOD file keeps only a sample's finetune, so the whole semitones between its rate and 8287 Hz (period 428) go into the cells.
 * Elsewhere an instrument whose `highest` cell is above the format's notes moves down by octaves and its sample up.
 */
export function slotPitch(inst: InstrumentConfig, cellFormat: string | undefined, songFormat: string | undefined, target: SaveFormat, highest: number): { rateAt61: number; shift: number; fixedNote?: number } {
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
export function instrumentUse(patterns: Pattern[], songPositions: number[], cellFormat: string | undefined): { starts: Map<number, number[]>; highest: Map<number, number> } {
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

export const outsideModWarning = (count: number): string =>
  `${count} note(s) are outside the three octaves of a ProTracker MOD (C-1 to B-3); some players play them at another pitch.`;
