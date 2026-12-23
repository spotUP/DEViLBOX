/**
 * The typing octave a song opens at. Amiga formats open at C-3; every other format at the octave its own sampled notes sound in, so the lower key row plays the
 * samples near their speed in the song. One measured rule for every format (the median sounded grid note), in place
 * of one fixed octave per format family; thoughts/shared/research/keyboard-octave-2026-12-19.md has the table.
 */
import type { Pattern } from '@/types';
import type { InstrumentConfig } from '@/types/instrument';
import type { UADEPatternLayout, UADEVariablePatternLayout } from '@/engine/uade/UADEPatternEncoder';
import { soundedGridNote } from '@/engine/uade/soundedGridNote';
import { PROTRACKER_TYPING_OCTAVE, periodToNote, songUsesAmigaPeriods, typingOctaveFor } from '@/lib/amiga/periodNotes';
import { isAmigaFile } from '@/lib/import/amigaFormats';
import { isEmptySound } from '@/lib/instruments/soundlessSlots';
import { isPitchedNote, noteValueToPitch } from '@/lib/tracker/noteValue';

/** B-3, period 113: the highest note ProTracker and Paula's DMA can play. */
const HIGHEST_PAULA_NOTE = periodToNote(113);

/** Formats of other machines whose files share a name with an Amiga one (.snd). */
const OTHER_MACHINES = new Set(['SID', 'SNDH', 'KT']);

export function songTypingOctave(
  format: string,
  patterns: readonly Pattern[],
  instruments: readonly InstrumentConfig[],
  layout?: UADEPatternLayout | UADEVariablePatternLayout | null,
  /** The name the song was opened under: many parsers do not stamp it on their patterns. */
  openedAs?: string | null,
): number {
  const imported = patterns[0]?.importMetadata;
  // The opened name first: some parsers stamp the song's title, without its extension, as sourceFile.
  const file = openedAs || imported?.sourceFile;
  const mod = imported?.modData as { rawTitle?: unknown } | undefined;
  // Every Amiga format: Z = C-3, whatever octave its samples play in (owner, 2026-12-23).
  if (format === 'AHX' || format === 'HVL' || (format === 'MOD' && mod?.rawTitle !== undefined)
    || (file && !OTHER_MACHINES.has(format) && isAmigaFile(file))) return PROTRACKER_TYPING_OCTAVE;
  // A period format of another machine keeps the octave below when its notes do not say.
  const standard = file && songUsesAmigaPeriods(format) ? 2 : typingOctaveFor(format);

  // A format's empty sound only silences a voice (Mark II): its notes say nothing about where samples play.
  const sampled = new Map(instruments.filter((i) => i.synthType === 'Sampler' && i.sample && !isEmptySound(i)).map((i) => [i.id, i]));
  const all: number[] = [];
  const heard: number[] = [];
  let byPeriod = false;
  patterns.forEach((pattern, p) => pattern.channels.forEach((channel, c) => {
    let last = channel.instrumentId ?? 0;
    channel.rows.forEach((cell, r) => {
      if (cell.instrument > 0) last = cell.instrument;
      if (!isPitchedNote(cell.note)) return;
      const pitch = noteValueToPitch(soundedGridNote(layout ?? undefined, cell.note, p, r, c, cell));
      if (pitch === null) return;
      all.push(pitch);
      const inst = sampled.get(last);
      if (!inst) return;
      heard.push(pitch);
      byPeriod ||= !!inst.metadata?.modPlayback?.usePeriodPlayback;
    });
  }));

  const amiga = songUsesAmigaPeriods(format);
  // Without sampled cells only a period song's notes say where its keyboard belongs; chip dumps keep the default.
  const notes = heard.length > 0 ? heard : amiga ? all : [];
  if (notes.length === 0) return standard;
  const median = notes.sort((a, b) => a - b)[notes.length >> 1];
  // Period samplers above Paula's range: the parser's note names are off, and following them would play chipmunks.
  if (amiga && byPeriod && median > HIGHEST_PAULA_NOTE) return standard;
  return Math.max(0, Math.floor((median - 1) / 12));
}
