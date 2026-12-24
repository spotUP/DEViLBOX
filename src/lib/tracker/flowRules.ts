/**
 * Per-format song-flow rules: the one source TrackerReplayer, the order walk
 * (orderWalk.ts) and the time-to-position walk (timeToPosition.ts) read, so the
 * three cannot drift. Cells stay as typed (docs/FORMAT_TYPED_NOTE_GRID.md); these
 * rules say how the engine that plays the format reads them.
 */
import type { TrackerSong } from '@/engine/TrackerReplayer';
import { songUsesAmigaPeriods } from '@/lib/amiga/periodNotes';
import { PSA_FX } from '@/lib/import/formats/commandStreamEffectGlyphs';

export interface FlowRules {
  /** F00 stops the song (else it is ignored: no speed change, play on). */
  f00Stops: boolean;
  /** Dxx row argument is BCD (D10 = row 10), else hex (D10 = row 16). */
  dxxBcd: boolean;
  /** EEx pattern delay runs (the row repeats x more times). */
  patternDelay: boolean;
  /** Bxx counts positions from 1, and B00 and BFF go to the next one. Absent: Bxx counts from 0. */
  jumpFrom1?: boolean;
  /** An E6x loop with no E60 before it in its channel and position does nothing, and a finished loop clears its E60. Absent: it goes back to row 0, and the E60 stays. */
  loopNeedsStart?: boolean;
  /** Cells that keep the format's own effect numbers: a cell effect as the flow command the walks know. Absent: cells hold those already. */
  native?: (typ: number, param: number) => FlowEffect;
}

export type FlowEffect = readonly [typ: number, param: number];

/**
 * EMS 1.24 (third-party/nuade/players/ems/ems.c play_effect): 8 breaks to the plain row `param` of the next position,
 * 9 makes a row last param + 1 ticks (0 does nothing). No other effect moves the song: B slides up, E is the volume,
 * F restarts the sample.
 */
function emsFlowEffect(typ: number, param: number): FlowEffect {
  if (typ === 8) return [0xd, param];
  if (typ === 9 && param > 0) return [PSA_FX.speed, param + 1];
  return [0, 0];
}

/**
 * No cell effect moves the song: the speed is fixed, a position ends with its pattern.
 * David Hanney (davidhanney.c play_cell): 1 slide to note, 2 envelope speed, 3 chord, 4 retrigger, the rest nothing.
 * Fashion Tracker (fashiontracker.c run_arpeggio): 1 arpeggio, the rest nothing; TICKS_PER_ROW is a constant.
 */
const noFlowEffect = (): FlowEffect => [0, 0];

/**
 * Psycle (cpsycle sequencer.c execute_global_commands): F3 jumps to an order, F2 breaks to a line of the next order.
 * Song time (tempo, loops, row delay) is walked in psycleWalk.ts.
 * shortcut: this mapping sees no second column, so a tweak row whose value starts with F2 or F3 reads as a jump; pass the
 * whole cell when a reader outside the walks needs it exact.
 */
function psycleFlowEffect(typ: number, param: number): FlowEffect {
  if (typ === 0xf3) return [0xb, param];
  if (typ === 0xf2) return [0xd, param];
  return [0, 0];
}

/**
 * SynTracker (third-party/nuade/players/syntracker/syntracker.c apply_effect); effTyp is 0x600 + the command letter.
 * S sets the ticks per row (any value, 0 does nothing), B jumps to a position, B00 to the next one. No other letter
 * moves the song.
 * shortcut: the player ignores a B past the last position, this rule does not know the song length; pass it when a song has one.
 */
function synTrackerFlowEffect(typ: number, param: number): FlowEffect {
  if (typ === 0x653) return [PSA_FX.speed, param];
  if (typ === 0x642) return param === 0 ? [0xd, 0] : [0xb, param];
  return [0, 0];
}

const NATIVE_FLOW: Readonly<Record<string, FlowRules['native']>> = {
  ems: emsFlowEffect, davidHanney: noFlowEffect, fashionTracker: noFlowEffect,
  synTracker: synTrackerFlowEffect,
};

/** The own-number rule of a layout's cells, for readers that know only the format id (the grid worker). */
export function nativeFlowOf(formatId: string | undefined): FlowRules['native'] {
  return formatId === undefined ? undefined : NATIVE_FLOW[formatId];
}

export type FlowSong = Pick<TrackerSong, 'format'> & Partial<Pick<TrackerSong, 'uadePatternLayout' | 'psycleFileData'>>;

/**
 * F00 is ignored where libopenmpt plays the song (OpenMPT Snd_fx.cpp SetSpeed:
 * `if(param > 0)`; the XM stop is MODPLUG_TRACKER-only, not in libopenmpt):
 * MOD (also NoiseTracker / Startrekker and The Player 4, UADE pt_speednull), XM, S3M A00, IT A00,
 * DigiBooster 1 (Load_digi.cpp reads ProTracker's numbers). Digital Sound Studio ignores it too (dss.c dss_eff_set_speed).
 * ProTracker 4.1 MODs play in libpt4 (pt_RpSetSpeedStop) and HVL / AHX in
 * hively (replay.c: F00 -> SongEndReached): they stop. Other formats keep the stop.
 */
const F00_IGNORED: ReadonlySet<string> = new Set(['MOD', 'XM', 'S3M', 'IT', 'DIGI', 'DSS']);

/** Note-number formats whose Dxx is BCD in the original player: FT2 ft2_replayer.c patternBreak, OpenMPT Load_s3m.cpp 'C', hively replay.c 0xd. */
const DXX_BCD_NOTE_FORMATS: ReadonlySet<string> = new Set(['XM', 'S3M', 'AHX', 'HVL']);

/** Note-number formats with the EEx (S3M / IT SEx) pattern delay; every Amiga-period format has ProTracker's EEx. */
const PATTERN_DELAY_NOTE_FORMATS: ReadonlySet<string> = new Set(['XM', 'S3M', 'IT']);

export function flowRules(song: FlowSong): FlowRules {
  const amiga = songUsesAmigaPeriods(song.format);
  const pt41 = song.uadePatternLayout?.formatId === 'pt41';
  const native = song.psycleFileData ? psycleFlowEffect : nativeFlowOf(song.uadePatternLayout?.formatId);
  return {
    f00Stops: pt41 || !F00_IGNORED.has(song.format),
    dxxBcd: (amiga && !native) || DXX_BCD_NOTE_FORMATS.has(song.format),
    patternDelay: amiga || PATTERN_DELAY_NOTE_FORMATS.has(song.format),
    ...(song.format === 'DSS' ? { jumpFrom1: true, loopNeedsStart: true } : {}), // dss.c dss_eff_position_jump, dss_eff_jump_to_loop; the importer keeps the argument as typed
    ...(native ? { native } : {}),
  };
}

/** A cell's effect as the walks and the replayer read it. */
export function flowEffect(rules: FlowRules, typ: number, param: number): FlowEffect {
  if (rules.native) return rules.native(typ, param);
  if (rules.jumpFrom1 && typ === 0xb) return param === 0 || param === 0xff ? [0xd, 0] : [0xb, param - 1];
  return [typ, param];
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
