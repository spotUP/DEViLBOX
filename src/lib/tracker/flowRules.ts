/**
 * Per-format song-flow rules: the one source TrackerReplayer, the order walk
 * (orderWalk.ts) and the time-to-position walk (timeToPosition.ts) read, so the
 * three cannot drift. Cells stay as typed (docs/FORMAT_TYPED_NOTE_GRID.md); these
 * rules say how the engine that plays the format reads them.
 */
import type { TrackerSong } from '@/engine/TrackerReplayer';
import { songUsesAmigaPeriods } from '@/lib/amiga/periodNotes';

export interface FlowRules {
  /** F00 stops the song (else it is ignored: no speed change, play on). */
  f00Stops: boolean;
  /** Dxx row argument is BCD (D10 = row 10), else hex (D10 = row 16). */
  dxxBcd: boolean;
  /** EEx pattern delay runs (the row repeats x more times). */
  patternDelay: boolean;
}

export type FlowSong = Pick<TrackerSong, 'format'> & Partial<Pick<TrackerSong, 'uadePatternLayout'>>;

/**
 * F00 is ignored where libopenmpt plays the song (OpenMPT Snd_fx.cpp SetSpeed:
 * `if(param > 0)`; the XM stop is MODPLUG_TRACKER-only, not in libopenmpt):
 * MOD (also NoiseTracker / Startrekker, UADE pt_speednull), XM, S3M A00, IT A00.
 * ProTracker 4.1 MODs play in libpt4 (pt_RpSetSpeedStop) and HVL / AHX in
 * hively (replay.c: F00 -> SongEndReached): they stop. Other formats keep the stop.
 */
const F00_IGNORED: ReadonlySet<string> = new Set(['MOD', 'XM', 'S3M', 'IT']);

/** Note-number formats whose Dxx is BCD in the original player: FT2 ft2_replayer.c patternBreak, OpenMPT Load_s3m.cpp 'C', hively replay.c 0xd. */
const DXX_BCD_NOTE_FORMATS: ReadonlySet<string> = new Set(['XM', 'S3M', 'AHX', 'HVL']);

/** Note-number formats with the EEx (S3M / IT SEx) pattern delay; every Amiga-period format has ProTracker's EEx. */
const PATTERN_DELAY_NOTE_FORMATS: ReadonlySet<string> = new Set(['XM', 'S3M', 'IT']);

export function flowRules(song: FlowSong): FlowRules {
  const amiga = songUsesAmigaPeriods(song.format);
  const pt41 = song.uadePatternLayout?.formatId === 'pt41';
  return {
    f00Stops: pt41 || !F00_IGNORED.has(song.format),
    dxxBcd: amiga || DXX_BCD_NOTE_FORMATS.has(song.format),
    patternDelay: amiga || PATTERN_DELAY_NOTE_FORMATS.has(song.format),
  };
}

/** The Dxx row the rules read from a typed parameter. */
export function breakRow(rules: FlowRules, param: number): number {
  return rules.dxxBcd ? bcdToRow(param) : param;
}

/** A BCD Dxx byte as its row (D10 = 10); bad nibbles decode as OpenMPT does (D1A = 20). */
export function bcdToRow(param: number): number {
  return (param >> 4) * 10 + (param & 0x0f);
}

/** A row as the BCD Dxx byte a BCD format types (row 10 = D10); OpenMPT ModSaveCommand / S3MSaveConvert. */
export function rowToBcd(row: number): number {
  return (Math.floor(row / 10) << 4) | (row % 10);
}
