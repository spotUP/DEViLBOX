import { AMIGA_PERIODS, noteToPeriod } from '@/lib/amiga/periodNotes';
import type { DavidWhittakerConfig } from '@/types/instrument';

/**
 * The Paula period a MIDI key asks the David Whittaker preview for: the period of the grid note the key names
 * (grid note = key - 11, ProTracker naming through periodNotes.ts, the naming the grid uses). The replayer turns it
 * into the note byte that sounds that period with the key's sample (dw_preview_key in davidwhittaker.c), from the
 * loaded module's own period table, sample fine_tune_period and the channel transpose the preview runs the sample
 * with, so no copy of the song's pitch data is needed here. Keys past the period table (C-0..B-5) clamp to its ends.
 */
export function dwPeriodForKey(midi: number): number {
  return noteToPeriod(Math.max(1, Math.min(AMIGA_PERIODS.length, Math.round(midi) - 11)));
}

/** The values of an instrument of no song, in the units of dw_preview_own_key (davidwhittaker.c). */
export interface DwOwnVoice {
  volume: number;
  /** The replayer's fine_tune_period (3579545 / rate in Hz); 0 keeps the tuning of the sample as loaded. */
  tune: number;
  vibratoSpeed: number;
  vibratoDepth: number;
  /** Volume (0-64) per frame, the last one held. */
  volumes: number[];
  /** Semitone offset per frame, starting over after the last one. */
  offsets: number[];
}

/** The steps of a stored volume or frequency sequence: everything before its -128 end marker. */
export function dwSequenceSteps(sequence: number[] | undefined): number[] {
  const end = sequence?.indexOf(-128) ?? -1;
  return (end < 0 ? sequence : sequence?.slice(0, end)) ?? [];
}

/** `relative` as the replayer's tuning. 8364 is a rate in Hz that older instruments stored for "not set": 0. */
export function dwTuning(relative: number | undefined): number {
  return relative === undefined || relative === 8364 ? 0 : relative;
}

export function dwOwnVoice(config: DavidWhittakerConfig): DwOwnVoice {
  return {
    volume: config.defaultVolume ?? 64,
    tune: dwTuning(config.relative),
    vibratoSpeed: config.vibratoSpeed ?? 0,
    vibratoDepth: config.vibratoDepth ?? 0,
    volumes: dwSequenceSteps(config.volseq),
    offsets: dwSequenceSteps(config.frqseq),
  };
}
