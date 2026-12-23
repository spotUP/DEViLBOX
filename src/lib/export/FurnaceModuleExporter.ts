/**
 * Furnace module (.fur) writer for a Neo Geo (YM2610 / OPNB) song composed in the tracker.
 *
 * Writes the old module layout (format version 232, INFO / ADIR / INS2 / PATN blocks,
 * zlib-compressed), the one Furnace 0.6.8.3 reads (it has no INF2 reader and rejects INF2 with
 * "invalid info header!"); later Furnace and ngdevkit furtool read it too. Layout reference:
 * the 0.6.8.3 reader, src/engine/fileOps/fur.cpp at tag v0.6.8.3 (old INFO path). The pattern
 * channel is ONE byte in a PATN header, as fur.cpp writes it (format.md says two).
 *
 * The instrument blocks come from `encodeInstrumentAsINS2` (the importer's own INS2 writer);
 * the note, volume and effect mappings invert `furnaceEditorCells.ts`, so import and export
 * cannot drift apart.
 *
 * Nothing is dropped silently: content the module cannot hold makes `exportFurnaceModule`
 * throw (a refusal), and content that is left out on purpose is listed in `warnings`.
 */
import pako from 'pako';
import type { InstrumentConfig, FurnaceConfig, FurnaceMacro } from '@/types/instrument';
import type { FurnaceUserSample, FurnaceOpMacros } from '@/types/instrument/furnace';
import type { FurnaceModuleSample, Pattern, TrackerCell } from '@/types/tracker';
import { effectNotationOf, type EffectNotation } from '@/lib/tracker/effectNotation';
import { FURNACE_NOTE_COUNT, readNoteMapEntry, type NoteMapEntry } from '@/lib/furnace/noteMap';
import {
  encodeInstrumentAsINS2,
  type FurnaceInstrument,
  type FurnaceMacro as FileMacro,
} from '@/lib/import/formats/furnace/FurnaceInstrumentParser';
import { MACRO_OPEN_KIND, macroValuesToPre245 } from '@/lib/furnace/macroUnits';
import { resolveInsType, DIV_INS_ADPCMA, DIV_INS_ADPCMB, DIV_INS_GB } from './FurnaceInstrumentEncoder';
import { editorEffectToFurnace, xmVolToFurnace, xmNoteToFurnace } from '@/lib/import/furnaceEditorCells';
import { maxVolumeOfChannel } from '@engine/furnace-dispatch/channelVolume';
import { FurnaceDispatchPlatform } from '@engine/furnace-dispatch/platforms';

/**
 * Furnace format version written: DIV_ENGINE_VERSION of Furnace 0.6.8.3 (engine.h at v0.6.8.3, 232),
 * the oldest player the songs must open in (BossGame checks them in the installed 0.6.8.3). 0.6.8.3
 * reads only the INFO layout; INF2 / SNG2 / CFLG / GROV start at 240. Later Furnace (and the vendored
 * 245 engine) reads 232 too and converts ADSR / LFO macro values from the units before 245, so this
 * writer stores them in those units (toModuleMacro). ngdevkit furtool.py reads `version <= 240` with
 * this INFO reader, and takes sequence macros only.
 */
export const FUR_EXPORT_VERSION = 232;
/** Furnace 0.6.8.3 pattern length limit (DIV_MAX_ROWS at v0.6.8.3). */
const FUR_MAX_ROWS = 256;
/**
 * Compat flags of the INFO layout, in the order fur.cpp (v0.6.8.3) reads them, with the values of
 * a new Furnace song. Three runs: version 37-69 (20 bytes), 70-130 (28), 138-200 (8).
 */
const INFO_COMPAT_FLAGS: ReadonlyArray<ReadonlyArray<readonly [string, number]>> = [
  [['limitSlides', 0], ['linearPitch', 2], ['loopModality', 2], ['properNoiseLayout', 1], ['waveDutyIsVol', 0],
    ['resetMacroOnPorta', 0], ['legacyVolumeSlides', 0], ['compatibleArpeggio', 0], ['noteOffResetsSlides', 1],
    ['targetResetsSlides', 1], ['arpNonPorta', 0], ['algMacroBehavior', 0], ['brokenShortcutSlides', 0],
    ['ignoreDuplicateSlides', 0], ['stopPortaOnNoteOff', 0], ['continuousVibrato', 0], ['brokenDACMode', 0],
    ['oneTickCut', 0], ['newInsTriggersInPorta', 1], ['arp0Reset', 1]],
  [['brokenSpeedSel', 0], ['noSlidesOnFirstTick', 0], ['rowResetsArpPos', 0], ['ignoreJumpAtEnd', 0],
    ['buggyPortaAfterSlide', 0], ['gbInsAffectsEnvelope', 1], ['sharedExtStat', 1],
    ['ignoreDACModeOutsideIntendedChannel', 0], ['e1e2AlsoTakePriority', 0], ['newSegaPCM', 1], ['fbPortaPause', 0],
    ['snDutyReset', 0], ['pitchMacroIsLinear', 1], ['pitchSlideSpeed', 4], ['oldOctaveBoundary', 0], ['noOPN2Vol', 0],
    ['newVolumeScaling', 1], ['volMacroLinger', 1], ['brokenOutVol', 0], ['e1e2StopOnSameNote', 0],
    ['brokenPortaArp', 0], ['snNoLowPeriods', 0], ['delayBehavior', 2], ['jumpTreatment', 0], ['autoSystem', 1],
    ['disableSampleMacro', 0], ['brokenOutVol2', 0], ['oldArpStrategy', 0]],
  [['brokenPortaLegato', 0], ['brokenFMOff', 0], ['preNoteNoEffect', 0], ['oldDPCM', 0],
    ['resetArpPhaseOnNewNote', 0], ['ceilVolumeScaling', 0], ['oldAlwaysSetVolume', 0], ['oldSampleOffset', 0]],
];

/**
 * Tick rate the YM2610 Timer B actually runs at for a requested rate: nullsound drives the song from
 * Timer B, and ngdevkit's nsstool.py (0.5, line 1170) picks `tb = round(256 - 4000000 / (1152 * hz))`.
 * Writing this rate (60 Hz -> 59.866 Hz) keeps the Furnace reference in step with the ROM.
 */
export function ym2610TimerBHz(hz: number): number {
  const tb = Math.max(0, Math.min(255, Math.round(256 - 4_000_000 / (1152 * hz)))); // Timer B is 8 bits: under ~13.6 Hz clamps
  return 4_000_000 / (1152 * (256 - tb));
}

/** System id of the YM2610 (Neo Geo): FM 1-4, SSG 1-3, ADPCM-A 1-6, ADPCM-B. */
export const FUR_SYSTEM_YM2610 = 0xa5;
export const FUR_NEO_GEO_CHANNELS = 14;
/**
 * System id of the extended-FM YM2610 (Furnace "Neo Geo MVS Extended Channel 2"): FM 2 split into its
 * four operators. 17 channels: FM 1, FM 2 OP1-OP4, FM 3, FM 4, SSG 1-3, ADPCM-A 1-6, ADPCM-B. ngdevkit
 * furtool/nsstool read both ids (furtool.py: `tracks = {0xa5: 14, 0xa6: 17}`, nsstool merges the four
 * OP channels into one FM2 stream).
 */
export const FUR_SYSTEM_YM2610_EXT = 0xa6;
export const FUR_NEO_GEO_EXT_CHANNELS = 17;
/**
 * Chip flags of the exported YM2610: SSG volume 256 (full chip level, fmVol stays at its default
 * 256). This is the only setting where the level the composer hears matches the Neo Geo ROM.
 * ngdevkit's furtool (check_chip_flags, HALF_SSG_VOL) reads ssgVol=128 (Furnace's default,
 * ym2610shared.h) as "Furnace halved the SSG" and lowers every SSG volume macro step by one
 * (-2.7 dB on the ymfm SSG table) instead of -6 dB, and nsstool does not touch volume-column
 * values at all. At 128 the ROM therefore played SSG about 3.3 dB louder against FM than
 * DEViLBOX/Furnace, and macro tails at 1 vanished. At 256 furtool keeps the macros as written and
 * prints no warning (measured on the composer trial song, NG-GAME-3, 2026-11-13).
 * History: 2acbbcf47 set 128 after the owner heard "the arps are very loud compared to the
 * rest"; that listen coincided with the sticky-arp bug fixed in 07c12dd3b, and the owner later
 * reported 128 "sounds the same as before". The song is played here from the same module, so
 * screen and export agree.
 */
export const FUR_NEO_GEO_CHIP_FLAGS = 'ssgVol=256\n';
/** The synth type of a Neo Geo instrument in the tracker. */
export const NEO_GEO_SYNTH_TYPE = 'FurnaceOPNB';

export const FILE_NOTE_OFF = 180;
const MAX_FX_COLUMNS = 8;

export interface FurnaceModuleSong {
  name: string;
  patterns: Pattern[];
  instruments: InstrumentConfig[];
  /** Pattern order: indices into `patterns`. */
  songPositions: number[];
  initialSpeed: number;
  initialBPM: number;
  hz?: number;
  virtualTempoN?: number;
  virtualTempoD?: number;
  /** Second speed of the speed pattern (Furnace alternates speed 1 and speed 2 per row). */
  speed2?: number;
  /** Full speed pattern (1-16 entries, Furnace cycles them per row). Wins over initialSpeed/speed2 when set. */
  speedPattern?: number[];
  /** Arpeggio speed (ticks per arpeggio step, 1-255). */
  arpSpeed?: number;
  /** Song info of the module: author, album (Furnace "category"), system name (empty = Neo Geo MVS), A-4 tuning in Hz. */
  author?: string;
  album?: string;
  systemName?: string;
  tuning?: number;
  /** Compat flags of a loaded module (Furnace key names); absent = Furnace defaults. */
  compatFlags?: Record<string, unknown>;
  /** AY Scramble export only: keep effects, macro codes, release points and macro modes the old player contract
   *  drops (test tunes for the BossGame compiler). */
  keepOutsideContract?: boolean;
  /** Groove patterns of a loaded module, 16 entries each, unused entries 0. */
  grooves?: number[][];
  /** Samples of a loaded module, in module order: its ADPCM voices name them by `amiga.initSample`. */
  furnaceSamples?: FurnaceModuleSample[];
  /** Chip config of a loaded module: sysConf flag string (key=value lines), volume (1 = 1.0), pan and front/rear pan (-1..1). Absent = Neo Geo defaults. */
  chipFlags?: string;
  systemVol?: number;
  systemPan?: number;
  systemPanFR?: number;
  /** Write the extended-FM chip (0xa6, 17 channels): channels 1-4 are FM 2 OP1-OP4. */
  extendedFm?: boolean;
  /** Another chip than the Neo Geo (the NES feature-test song): system id, channel count, instrument synth type, per-channel volume maximum. */
  chip?: { id: number; channels: number; synthType: string; volMax: (ch: number) => number; chipFlags: string; name: string };
  /** Module wavetables (wave macro values index this list), in the shape the parser returns: width = length, height = max value. */
  wavetables?: Array<{ data: number[]; width: number; height: number }>;
}

export interface FurnaceModuleResult {
  bytes: Uint8Array;
  /** Things left out on purpose; the caller shows them to the user. */
  warnings: string[];
}

/** Is this instrument a Neo Geo voice the module can hold? */
export function isNeoGeoInstrument(inst: InstrumentConfig): boolean {
  return inst.synthType === NEO_GEO_SYNTH_TYPE && !!inst.furnace;
}

/** Is a Furnace module export on offer for these instruments (at least one Neo Geo voice, no other kind)? */
export function furnaceModuleExportAvailable(instruments: InstrumentConfig[]): boolean {
  return instruments.length > 0 && instruments.some(isNeoGeoInstrument);
}

// -- Byte writer ----------------------------------------------------------------

class Bytes {
  private chunks: number[] = [];
  private scratch = new DataView(new ArrayBuffer(4));
  get length(): number { return this.chunks.length; }
  u8(v: number): this { this.chunks.push(v & 0xff); return this; }
  u16(v: number): this { return this.u8(v).u8(v >> 8); }
  u32(v: number): this { return this.u16(v).u16(v >>> 16); }
  f32(v: number): this {
    this.scratch.setFloat32(0, v, true);
    for (let i = 0; i < 4; i++) this.u8(this.scratch.getUint8(i));
    return this;
  }
  ascii(s: string): this { for (let i = 0; i < s.length; i++) this.u8(s.charCodeAt(i)); return this; }
  /** Null-terminated UTF-8 string. */
  str(s: string): this {
    for (const b of new TextEncoder().encode(s)) this.u8(b);
    return this.u8(0);
  }
  bytes(b: ArrayLike<number>): this { for (let i = 0; i < b.length; i++) this.u8(b[i]); return this; }
  toUint8Array(): Uint8Array { return Uint8Array.from(this.chunks); }
}

/** A block: 4-char tag, u32 size, body. */
function block(tag: string, body: Bytes): Uint8Array {
  return new Bytes().ascii(tag).u32(body.length).bytes(body.toUint8Array()).toUint8Array();
}

/** The compat flag bytes of INFO: new-song values, overridden by the loaded module's flags (Furnace key names). */
function infoCompatFlags(flags: Record<string, unknown>, warnings: string[]): number[][] {
  const known = new Set(INFO_COMPAT_FLAGS.flat().map(([k]) => k));
  const lost = Object.keys(flags).filter((k) => !known.has(k) && !k.startsWith('_')); // _packed etc.: the sequencer's copy
  if (lost.length > 0) warnings.push(`Compat flags Furnace 0.6.8.3 does not have, left out: ${lost.join(', ')}`);
  return INFO_COMPAT_FLAGS.map((run) => run.map(([k, def]) => {
    const v = flags[k];
    const n = typeof v === 'boolean' ? (v ? 1 : 0) : typeof v === 'number' && Number.isFinite(v) ? Math.round(v) : def;
    // 0.6.8.3 linearPitch: 2 = full linear, 1 = partial; later Furnace has only 0/1 and reads >1 as 1.
    return k === 'linearPitch' ? (n ? 2 : 0) : Math.max(0, Math.min(255, n));
  }));
}

/** Groove in INFO (fur.cpp v0.6.8.3): length byte, 16 x u8. Length = the leading non-zero entries. */
function grooveBody(val: number[]): Bytes {
  let len = 0;
  while (len < 16 && (val[len] ?? 0) > 0) len++;
  const b = new Bytes().u8(len);
  for (let i = 0; i < 16; i++) b.u8(Math.max(0, Math.min(255, val[i] ?? 0)));
  return b;
}

// -- Cells ------------------------------------------------------------------------

export interface FileCell {
  note: number; // file note, -1 none
  ins: number; // -1 none
  vol: number; // -1 none
  fx: Array<{ type: number; val: number }>; // length 8, -1 = empty
}

function cellEffects(cell: TrackerCell): Array<[number, number]> {
  const c = cell as unknown as Record<string, number | undefined>;
  const out: Array<[number, number]> = [[cell.effTyp ?? 0, cell.eff ?? 0], [cell.effTyp2 ?? 0, cell.eff2 ?? 0]];
  for (let i = 3; i <= MAX_FX_COLUMNS; i++) out.push([c[`effTyp${i}`] ?? 0, c[`eff${i}`] ?? 0]);
  return out;
}

// -- Tracker arpeggio lifetime ----------------------------------------------------
//
// Tracker 0xy (ProTracker pt2_replayer.c arpeggio(), FastTracker 2 ft2_replayer.c arpeggio() and
// getNewNote "arpeggio running, set period back") plays only on the row that carries it: the next
// row without 0xy is back on the base note. Furnace 00xy stays on until 00 00
// (FurnaceSequencer.cpp ch.arp = effectVal; playback.cpp the same). So a tracker-notation row
// without an arp right after a row with one gets Furnace 0000. Both step one arp note per tick:
// PT tick % 3, FT2 arpeggioTab, Furnace arpLen 1 (written in INFO, the sequencer's g_arpLen = 1).

/** The cell carries a tracker arpeggio (effect 0 with a non-zero parameter) in any effect column. */
export function cellHasTrackerArp(cell: TrackerCell | undefined): boolean {
  if (!cell) return false;
  return cellEffects(cell).some(([t, v]) => t === 0 && v !== 0);
}

/** Patterns that play right before / after pattern `pi` in the order list (the song loops to position 0). */
function orderNeighbours(positions: readonly number[], pi: number, dir: -1 | 1): number[] {
  const n = positions.length;
  const out = new Set<number>();
  positions.forEach((p, i) => { if (p === pi) out.add(positions[(i + dir + n) % n]); });
  return [...out];
}

/**
 * Whether row `r` of pattern `pi`, channel `ch` must stop a tracker arpeggio (Furnace 0000): the row
 * is tracker notation, carries no arp, and the row that plays before it does. Row 0 looks at the last
 * row of every pattern that precedes `pi` somewhere in the order list: one predecessor ending on an
 * arp is enough (an extra 0000 after a predecessor without arp changes nothing).
 */
export function trackerArpStopAt(
  patterns: readonly Pattern[], positions: readonly number[], pi: number, ch: number, r: number,
): boolean {
  const chan = patterns[pi]?.channels[ch];
  if (!chan || effectNotationOf(chan.channelMeta) !== 'tracker' || cellHasTrackerArp(chan.rows[r])) return false;
  if (r > 0) return cellHasTrackerArp(chan.rows[r - 1]);
  return orderNeighbours(positions, pi, -1).some((q) => {
    const prev = patterns[q]?.channels[ch];
    return !!prev && effectNotationOf(prev.channelMeta) === 'tracker' && cellHasTrackerArp(prev.rows[patterns[q].length - 1]);
  });
}

/** Cells whose arp stop depends on cell (pi, ch, r): the row after it, or row 0 of every pattern that follows pi. */
export function trackerArpDependents(
  patterns: readonly Pattern[], positions: readonly number[], pi: number, r: number,
): Array<{ pat: number; row: number }> {
  const len = patterns[pi]?.length ?? 0;
  if (r + 1 < len) return [{ pat: pi, row: r + 1 }];
  return orderNeighbours(positions, pi, 1).map((pat) => ({ pat, row: 0 }));
}

/**
 * Tracker-notation Cxx (effect type 0x0C, 0-64) is "set volume". Furnace's own 0Cxx is a different
 * command, so a verbatim copy would change what the song plays. Move it to the volume column
 * (the same 0-64 to 0-127 scale as the volume column). Furnace-notation channels keep their codes.
 */
/** Volume maximum of a Neo Geo channel on the plain or extended-FM chip. */
export function neoGeoChannelVolMax(ch: number, ext: boolean): number {
  return maxVolumeOfChannel(ext ? FurnaceDispatchPlatform.YM2610_FULL_EXT : FurnaceDispatchPlatform.YM2610_FULL, ch);
}

/**
 * XM volume-column command (0x60-0xFF) of a tracker-notation cell as the Furnace effect that plays
 * the same (Furnace has no volume-column commands): 6x/7x slide -> 0A0x/0Ax0 (the code the effect
 * column's Axy exports as, Furnace keeps it running until 0A00), 8x/9x fine slide -> F9/F8 (one step
 * of x/64 of the channel maximum), Cx pan -> 80xx, Fx tone portamento -> 03(x*16), as XM reads it.
 * Null: no Furnace command (0x01-0x0F, 0x51-0x5F do nothing in XM; Ax/Bx vibrato speed and depth
 * need the other half; Dx/Ex pan slides have no matching unit on a hard left/right chip).
 */
export function volumeColumnEffect(vol: number, volMax = 127): { type: number; val: number } | null {
  const x = vol & 0x0f;
  switch (vol & 0xf0) {
    case 0x60: return x ? { type: 0x0a, val: x } : null;
    case 0x70: return x ? { type: 0x0a, val: x << 4 } : null;
    case 0x80: return x ? { type: 0xf9, val: Math.max(1, Math.round(x * volMax / 64)) } : null;
    case 0x90: return x ? { type: 0xf8, val: Math.max(1, Math.round(x * volMax / 64)) } : null;
    case 0xc0: return { type: 0x80, val: x * 17 };
    case 0xf0: return { type: 0x03, val: x << 4 };
    default: return null;
  }
}

/**
 * The speed setup of a song, for writing a tracker Fxx 01-1F (set speed): 'one' speed (0Fxx sets it),
 * 'two' alternating speeds and no grooves (0Fxx sets speed 2, 09xx speed 1), 'many' (grooves, or a
 * speed pattern of 3-16 entries: 0Fxx sets speed 1 only and no command sets the rest).
 * shortcut: from the song's start setup; a 09xx groove change inside a loaded module is not followed.
 */
export type SpeedSetup = 'one' | 'two' | 'many';

export function speedSetupOf(speeds: number[], grooves: number[][] | undefined): SpeedSetup {
  if (speeds.length > 2 || (grooves?.length ?? 0) > 0 && speeds.length > 1) return 'many';
  return speeds.length === 2 ? 'two' : 'one';
}

export function cellToFile(
  cell: TrackerCell,
  insIndexById: Map<number, number>,
  where: string,
  problems: string[],
  notation: EffectNotation = 'tracker',
  warnings: string[] = [],
  /** trackerArpStopAt for this cell: write Furnace 0000 to end the arp of the row before. */
  arpStop = false,
  /** The channel's own volume maximum (FM 127, SSG 15, ADPCM-A 31, ADPCM-B 255). */
  volMax = 127,
  /** The song's speed setup (speedSetupOf): how a tracker Fxx 01-1F must be written to set every speed. */
  speeds: SpeedSetup = 'one',
): FileCell {
  let note = -1;
  if (cell.note > 0) {
    const n = xmNoteToFurnace(cell.note);
    note = n >= 253 ? FILE_NOTE_OFF + (n - 253) : n + 60; // native C-0 = 0, file C-0 = 60; off/release/macro release 180-182
  }
  let ins = -1;
  if (cell.instrument > 0) {
    const idx = insIndexById.get(cell.instrument);
    if (idx === undefined) problems.push(`${where}: instrument ${cell.instrument} is not a Neo Geo instrument`);
    else ins = idx;
  }
  let vol = cell.volume ? xmVolToFurnace(cell.volume, volMax) : -1;
  const volFx = cell.volume && vol < 0 && notation === 'tracker' ? volumeColumnEffect(cell.volume, volMax) : null;
  if (cell.volume && vol < 0 && !volFx) warnings.push(`${where}: volume column 0x${cell.volume.toString(16)} dropped, it is not a set-volume value (0x10-0x50) or a volume command Furnace has`);
  let speedOneToo = 0;
  const fx = cellEffects(cell).map(([t, v]) => {
    if (notation === 'tracker' && t === 0x0c) {
      if (vol < 0) vol = xmVolToFurnace(0x10 + Math.min(64, v), volMax);
      else warnings.push(`${where}: Cxx dropped because the volume column is already set`);
      return { type: -1, val: -1 };
    }
    if (notation === 'tracker' && t === 0x0f) {
      // Store meaning: 01-1F speed, 20-FF BPM, 00 stops. Furnace 0Fxx sets speed 1 while the song has
      // one speed (playback.cpp case 0x0f), FF00 stops the song.
      // F0xx sets the base rate and Furnace still scales it by the virtual tempo (playback.cpp
      // tempoAccum). The writer sets vD = hz * 5 / 2 (see the header below). FDxx swaps the
      // numerator, so the rate is hz * xx / vD = xx * 2 / 5 Hz, the store's BPM rule.
      // shortcut: exact only while vD = hz * 5 / 2 (the default); a song with its own virtualTempoD plays off-tempo.
      if (v >= 0x20) return { type: 0xfd, val: v };
      if (v === 0) return { type: 0xff, val: 0 };
    }
    if (notation === 'tracker' && t === 0x0f && v > 0 && v < 0x20) {
      if (speeds === 'two') speedOneToo = v;
      else if (speeds === 'many') warnings.push(`${where}: F${v.toString(16).padStart(2, '0').toUpperCase()} sets the first speed only, the song has grooves or a speed pattern of more than two speeds`);
    }
    const e = editorEffectToFurnace(t, v);
    return { type: e.cmd, val: e.val };
  });
  if (speedOneToo > 0) {
    // Furnace 0Fxx sets speed 2 while the song alternates two speeds and has no grooves; 09xx sets
    // speed 1 then (playback.cpp case 0x09 / 0x0f). Both together make every row xx ticks, the store's Fxx.
    const free = fx.find((f) => f.type < 0 && f.val < 0);
    if (free) { free.type = 0x09; free.val = speedOneToo; }
    else warnings.push(`${where}: F${speedOneToo.toString(16).padStart(2, '0').toUpperCase()} sets speed 2 only, no free effect column for the 09xx that sets speed 1`);
  }
  if (volFx) {
    const free = fx.find((f) => f.type < 0 && f.val < 0);
    if (free) { free.type = volFx.type; free.val = volFx.val; }
    else warnings.push(`${where}: volume column 0x${cell.volume.toString(16)} dropped, no free effect column for its Furnace command`);
  }
  if (arpStop && notation === 'tracker') {
    const free = fx.find((f) => f.type < 0 && f.val < 0);
    if (free) { free.type = 0; free.val = 0; }
    else warnings.push(`${where}: no free effect column for the 0000 that ends the arpeggio of the row before`);
  }
  return { note, ins, vol, fx };
}

function isEmptyCell(c: FileCell): boolean {
  return c.note < 0 && c.ins < 0 && c.vol < 0 && c.fx.every((f) => f.type < 0 && f.val < 0);
}

/** Row data of one pattern, fur.cpp's PATN row coding. */
function encodeRows(rows: FileCell[]): Bytes {
  const out = new Bytes();
  let i = 0;
  while (i < rows.length) {
    const c = rows[i];
    if (isEmptyCell(c)) {
      let n = 1;
      while (i + n < rows.length && n < 129 && isEmptyCell(rows[i + n])) n++;
      out.u8(n >= 2 ? 128 | (n - 2) : 0);
      i += n;
      continue;
    }
    let mask = 0;
    let effectMask = 0;
    if (c.note >= 0) mask |= 1;
    if (c.ins >= 0) mask |= 2;
    if (c.vol >= 0) mask |= 4;
    if (c.fx[0].type >= 0) mask |= 8;
    if (c.fx[0].val >= 0) mask |= 16;
    for (let k = 1; k < MAX_FX_COLUMNS; k++) {
      if (c.fx[k].type >= 0) effectMask |= 1 << (2 * k);
      if (c.fx[k].val >= 0) effectMask |= 1 << (2 * k + 1);
    }
    if (effectMask & 0x00ff) mask |= 32;
    if (effectMask & 0xff00) mask |= 64;
    out.u8(mask);
    if (mask & 32) out.u8(effectMask & 0xff);
    if (mask & 64) out.u8(effectMask >> 8);
    if (c.note >= 0) out.u8(c.note);
    if (c.ins >= 0) out.u8(c.ins);
    if (c.vol >= 0) out.u8(c.vol);
    if (c.fx[0].type >= 0) out.u8(c.fx[0].type);
    if (c.fx[0].val >= 0) out.u8(c.fx[0].val);
    for (let k = 1; k < MAX_FX_COLUMNS; k++) {
      if (c.fx[k].type >= 0) out.u8(c.fx[k].type);
      if (c.fx[k].val >= 0) out.u8(c.fx[k].val);
    }
    i++;
  }
  return out.u8(0xff);
}

// -- Instruments ------------------------------------------------------------------

/** A store macro in the field shape encodeInstrumentAsINS2 reads (length, 255 = no loop/release), values in current units. */
export function toFileMacro(m: FurnaceMacro): FileMacro {
  return {
    code: m.code ?? 0,
    length: Math.min(255, m.data.length),
    loop: m.loop < 0 ? 255 : m.loop,
    release: m.release < 0 ? 255 : m.release,
    mode: m.mode,
    type: (m.open ?? 0) & 15,
    delay: m.delay ?? 0,
    speed: m.speed ?? 1,
    data: m.data.slice(0, 255),
  };
}

/** toFileMacro for a file of FUR_EXPORT_VERSION, which readers convert from the units before version 245. */
function toModuleMacro(m: FurnaceMacro): FileMacro {
  const f = toFileMacro(m);
  return { ...f, data: macroValuesToPre245(f.data, f.type) };
}

/** True for an ADPCM-A / ADPCM-B voice that carries its own sample (the rule the live synth uses). */
function hasUserSample(cfg: FurnaceConfig): cfg is FurnaceConfig & { userSample: FurnaceUserSample } {
  const type = resolveInsType(cfg);
  return (type === DIV_INS_ADPCMA || type === DIV_INS_ADPCMB || type === 0 /* NES DPCM: plain instrument + sample */) && !!cfg.userSample;
}

/** One module sample: the PCM data and the ADPCM voice type that plays it. */
interface ModuleSample {
  sample: FurnaceUserSample;
  insType: number;
}

/** The samples of a note-map drum kit (furnaceDrumKit.ts); its note map indexes this list. Empty for any other voice. */
export function kitSamples(cfg: FurnaceConfig): FurnaceUserSample[] {
  return !cfg.userSample && cfg.userSamples?.length ? cfg.userSamples : [];
}

/** Every sample a voice carries itself: its one user sample, or its kit's samples. */
function ownSamples(cfg: FurnaceConfig): FurnaceUserSample[] {
  return hasUserSample(cfg) ? [cfg.userSample] : kitSamples(cfg);
}

/** Index in the user sample list of one of a voice's own samples, -1 when not placed. */
function userSampleIndex(cfg: FurnaceConfig, sample: FurnaceUserSample, samples: ModuleSample[]): number {
  const insType = resolveInsType(cfg);
  return samples.findIndex((s) => s.sample.data === sample.data && s.insType === insType);
}

/** Index of the module sample an ADPCM voice plays, -1 for a voice without a sample of its own. */
function moduleSampleIndex(cfg: FurnaceConfig, samples: ModuleSample[]): number {
  if (!hasUserSample(cfg)) return -1;
  return userSampleIndex(cfg, cfg.userSample, samples);
}

/**
 * The module sample list: every user sample of an ADPCM voice, in instrument order, once per
 * sample buffer and voice type. Two instruments of one type that share a sample buffer share one
 * module sample (same rule as `placeUserSample` in the live synth, which compares the `data`
 * buffer). An ADPCM-A and an ADPCM-B instrument on one buffer get a module sample each: ngdevkit
 * furtool converts a PCM module sample to the codec of the first instrument that names it, so a
 * sample shared across the two types would reach one of them in the wrong codec.
 */
function collectUserSamples(configs: FurnaceConfig[]): ModuleSample[] {
  const list: ModuleSample[] = [];
  for (const cfg of configs) {
    for (const sample of ownSamples(cfg)) {
      if (userSampleIndex(cfg, sample, list) < 0) list.push({ sample, insType: resolveInsType(cfg) });
    }
  }
  return list;
}

/**
 * One SMP2 block, in the layout of Furnace `DivSample::putSampleData` (sample.cpp): 16-bit PCM,
 * no loop, rendered on every chip. Furnace converts it to ADPCM-A / ADPCM-B itself.
 */
function encodeSmp2(sample: FurnaceUserSample): Uint8Array {
  const rate = Math.round(sample.rate);
  const b = new Bytes()
    .str(sample.name)
    .u32(sample.data.length)
    .u32(rate).u32(rate)          // centerRate, and the legacy copy of it
    .u8(16)                       // depth: 16-bit
    .u8(0)                        // loop mode
    .u8(0)                        // BRR emphasis
    .u8(0)                        // flags (dither, BRR no filter)
    .u32(0xffffffff).u32(0xffffffff); // loop start / end: -1 = no loop
  for (let i = 0; i < 4; i++) b.u32(0xffffffff); // render on every chip, for each sample memory type
  for (let i = 0; i < sample.data.length; i++) b.u16(sample.data[i] & 0xffff);
  return block('SMP2', b);
}

/**
 * One SMP2 block for a sample of a loaded module, as `DivSample::putSampleData` (sample.cpp) writes
 * it: its own depth (ADPCM-A 5, ADPCM-B 6, 8, 16), length, loop and data bytes, unconverted.
 */
function encodeModuleSmp2(sample: FurnaceModuleSample): Uint8Array {
  const rate = Math.round(sample.rate);
  const loops = sample.loopStart >= 0 && sample.loopEnd >= 0;
  const b = new Bytes()
    .str(sample.name)
    .u32(sample.samples ?? sample.data.length)
    .u32(rate).u32(rate)
    .u8(sample.depth).u8(sample.loopMode).u8(0).u8(0)
    // putSampleData writes loop ? loopStart/loopEnd : -1 (loop = both >= 0); a loaded unlooped sample holds loopEnd = its length.
    .u32(loops ? sample.loopStart : 0xffffffff).u32(loops ? sample.loopEnd : 0xffffffff);
  for (let i = 0; i < 4; i++) b.u32(0xffffffff);
  if (sample.depth === 16) for (let i = 0; i < sample.data.length; i++) b.u16(sample.data[i] & 0xffff);
  else for (let i = 0; i < sample.data.length; i++) b.u8(sample.data[i] & 0xff);
  return block('SMP2', b);
}

/**
 * Operator macro codes inside a Furnace O1-O4 feature block: the order of DivInstrumentSTD::OpMacro
 * (instrument.h, DIV_MACRO_OP_AM .. DIV_MACRO_OP_KSR, minus the DIV_MACRO_OP_AM base of 32).
 */
const OP_MACRO_CODE: Readonly<Record<string, number>> = {
  am: 0, ar: 1, dr: 2, mult: 3, rr: 4, sl: 5, tl: 6, dt2: 7, rs: 8, dt: 9,
  d2r: 10, ssg: 11, dam: 12, dvb: 13, egt: 14, ksl: 15, sus: 16, vib: 17, ws: 18, ksr: 19,
};

/**
 * The per-operator macros in the raw form the file holds ([operator][macro], code 0-19).
 * The raw arrays win when they carry data (the .fur importer and the instrument editor write them);
 * otherwise the named form (`opMacros[op].tl` ...) is converted. A named key without a Furnace
 * operator macro (kvs) is not written.
 */
/** One WAVE block as DivWavetable::putWaveData writes it: empty name, len, min (always 0), max, len x int32. */
function encodeWave(w: { data: number[]; width: number; height: number }, i: number): Uint8Array {
  // DivWavetable::readWaveData rejects len > 256 and clamps max to 255.
  if (w.width < 1 || w.width > 256 || w.data.length !== w.width) throw new Error(`Cannot export a Furnace module: wavetable ${i} has ${w.data.length} values for width ${w.width} (1-256)`);
  if (w.height < 1 || w.height > 255) throw new Error(`Cannot export a Furnace module: wavetable ${i} height ${w.height} is outside 1-255`);
  const b = new Bytes().u8(0).u32(w.width).u32(0).u32(w.height);
  for (const v of w.data) b.u32(v);
  return block('WAVE', b);
}

function operatorMacrosOf(cfg: FurnaceConfig): FurnaceMacro[][] | undefined {
  const raw = cfg.opMacroArrays;
  if (raw?.some((a) => a.some((m) => m.data.length > 0))) return raw.map((a) => a.filter((m) => m.data.length > 0));
  const named = cfg.opMacros ?? [];
  if (!named.some((o) => o && Object.values(o).some((m) => m && m.data.length > 0))) return raw;
  return named.slice(0, 4).map((o: FurnaceOpMacros) => Object.entries(o ?? {})
    .filter((e): e is [string, FurnaceMacro] => !!e[1] && e[1].data.length > 0 && OP_MACRO_CODE[e[0]] !== undefined)
    .map(([key, m]) => ({ ...m, code: OP_MACRO_CODE[key] }))
    .sort((a, b) => (a.code ?? 0) - (b.code ?? 0)));
}

/**
 * Module index of the sample a voice plays: its own user sample (written after the loaded module's
 * samples), else for an ADPCM voice of a loaded module its `amiga.initSample` into those samples; -1 = none.
 */
function fileSampleIndex(cfg: FurnaceConfig, samples: ModuleSample[], moduleSampleCount: number): number {
  const own = moduleSampleIndex(cfg, samples);
  if (own >= 0) return moduleSampleCount + own;
  const kit = kitSamples(cfg);
  if (kit.length > 0) return kitFileIndex(cfg, kit, cfg.amiga?.initSample ?? -1, samples, moduleSampleCount);
  const type = resolveInsType(cfg);
  const init = cfg.amiga?.initSample ?? -1;
  return (type === DIV_INS_ADPCMA || type === DIV_INS_ADPCMB) && init >= 0 && init < moduleSampleCount ? init : -1;
}

/** File sample index of a kit-local sample index (amiga.initSample / noteMap map); -1 stays -1. */
function kitFileIndex(cfg: FurnaceConfig, kit: FurnaceUserSample[], local: number, samples: ModuleSample[], moduleSampleCount: number): number {
  if (local < 0 || local >= kit.length) return -1;
  const i = userSampleIndex(cfg, kit[local], samples);
  return i >= 0 ? moduleSampleCount + i : -1;
}

/** A kit's note map with every `map` pointing at the file's samples. */
function kitFileNoteMap(cfg: FurnaceConfig, kit: FurnaceUserSample[], samples: ModuleSample[], moduleSampleCount: number): NoteMapEntry[] {
  return Array.from({ length: FURNACE_NOTE_COUNT }, (_, n) => {
    const e = readNoteMapEntry(cfg.amiga?.noteMap?.[n], n);
    return { freq: e.freq, map: kitFileIndex(cfg, kit, e.map, samples, moduleSampleCount) };
  });
}

function toFileInstrument(name: string, cfg: FurnaceConfig, samples: ModuleSample[], moduleSampleCount: number): FurnaceInstrument {
  const type = resolveInsType(cfg);
  const sampleIndex = fileSampleIndex(cfg, samples, moduleSampleCount);
  const kit = kitSamples(cfg);
  return {
    name,
    type,
    fm: type === 1 ? cfg : undefined,
    // The GB feature block: envelope, sound length, hardware sequence. Absent, Furnace plays its own default.
    gb: type === DIV_INS_GB && cfg.gb ? {
      envVol: cfg.gb.envVol, envDir: cfg.gb.envDir, envLen: cfg.gb.envLen, soundLen: cfg.gb.soundLen,
      softEnv: !!cfg.gb.softEnv, alwaysInit: !!cfg.gb.alwaysInit, doubleWave: !!cfg.gb.doubleWave,
      hwSeqLen: cfg.gb.hwSeq?.length ?? 0, hwSeq: cfg.gb.hwSeq ?? [],
    } : undefined,
    macros: cfg.macros.filter((m) => m.data.length > 0).map(toModuleMacro),
    samples: [],
    wavetables: [],
    opMacroArrays: operatorMacrosOf(cfg)?.map((a) => a.map(toModuleMacro)),
    // The instrument points at its sample by module index, as the live synth does.
    // One sample for every note: a note map would name samples the module does not hold.
    // A drum kit keeps its note map, each key's sample moved to its file index.
    ...(kit.length > 0
      ? { amiga: { initSample: sampleIndex, useNoteMap: true, useSample: true, useWave: false, waveLen: cfg.amiga?.waveLen ?? 32, noteMap: kitFileNoteMap(cfg, kit, samples, moduleSampleCount) } }
      : sampleIndex >= 0
      ? { amiga: { initSample: sampleIndex, useNoteMap: false, useSample: true, useWave: false, waveLen: cfg.amiga?.waveLen ?? 32 } }
      : {}),
  };
}

function checkInstrument(inst: InstrumentConfig, cfg: FurnaceConfig, neoGeo: boolean, problems: string[], warnings: string[]): void {
  const label = `Instrument ${inst.id} "${inst.name}"`;
  const own = ownSamples(cfg);
  own.forEach((sample, i) => {
    const which = own.length > 1 ? `kit sample ${i} "${sample.name}"` : 'the sample';
    if (!(sample.data instanceof Int16Array) || sample.data.length === 0) problems.push(`${label}: ${which} has no 16-bit data`);
    if (!(sample.rate > 0)) problems.push(`${label}: ${which} has no rate`);
  });
  const rawOpMacros = (cfg.opMacroArrays ?? []).some((a) => a.some((m) => m.data.length > 0));
  if (!rawOpMacros && (cfg.opMacros ?? []).some((o) => o?.kvs && o.kvs.data.length > 0)) {
    warnings.push(`${label}: KVS operator macro left out, Furnace has no KVS macro`);
  }
  if (neoGeo && [cfg.macros, ...(operatorMacrosOf(cfg) ?? [])].some((a) => a.some((m) => m.data.length > 0 && ((m.open ?? 0) & MACRO_OPEN_KIND)))) {
    warnings.push(`${label}: has an ADSR or LFO macro, which Furnace plays but the Neo Geo ROM tool (furtool) does not read`);
  }
}

// -- Module -----------------------------------------------------------------------

export function exportFurnaceModule(song: FurnaceModuleSong): FurnaceModuleResult {
  const problems: string[] = [];
  const warnings: string[] = [];
  const system = song.chip?.id ?? (song.extendedFm ? FUR_SYSTEM_YM2610_EXT : FUR_SYSTEM_YM2610);
  const chans = song.chip?.channels ?? (song.extendedFm ? FUR_NEO_GEO_EXT_CHANNELS : FUR_NEO_GEO_CHANNELS);
  const voiceOf = (i: InstrumentConfig): boolean => (song.chip ? i.synthType === song.chip.synthType && !!i.furnace : isNeoGeoInstrument(i));

  // Instruments: Neo Geo voices in song order; the cells' ids map to file indices.
  const neo = song.instruments.filter(voiceOf);
  const insIndexById = new Map<number, number>();
  neo.forEach((inst, i) => insIndexById.set(inst.id, i));
  const skipped = song.instruments.filter((i) => !voiceOf(i));
  if (skipped.length > 0) {
    warnings.push(`Left out ${skipped.length} instrument(s) that are not Neo Geo voices: ${skipped.map((i) => `${i.id} "${i.name}"`).join(', ')}`);
  }
  for (const inst of neo) checkInstrument(inst, inst.furnace as FurnaceConfig, !song.chip, problems, warnings);

  // Patterns
  if (song.patterns.length === 0) problems.push('The song has no patterns');
  if (song.patterns.length > 256) problems.push('A Furnace order table holds at most 256 patterns');
  const patLen = Math.max(1, ...song.patterns.map((p) => p.length));
  if (patLen > FUR_MAX_ROWS) problems.push(`Pattern length ${patLen} is over the ${FUR_MAX_ROWS} rows Furnace 0.6.8.3 allows`);
  for (const [pi, p] of song.patterns.entries()) {
    p.channels.slice(chans).forEach((ch, k) => {
      if (ch.rows.some((c) => !isEmptyCell(cellToFile(c, insIndexById, '', [], effectNotationOf(ch.channelMeta))))) {
        problems.push(`Pattern ${pi} channel ${chans + k + 1} has notes but this Neo Geo chip has ${chans} channels`);
      }
    });
  }
  for (const pos of song.songPositions) {
    if (!song.patterns[pos]) problems.push(`The order list points at pattern ${pos}, which does not exist`);
  }
  if (song.songPositions.length === 0) problems.push('The order list is empty');
  if (song.songPositions.length > 256) problems.push('A Furnace order table holds at most 256 entries');

  // Song speeds: INFO writes them below; a tracker Fxx 01-1F in the cells is written to set them all.
  const speeds = song.speedPattern && song.speedPattern.length > 0
    ? song.speedPattern.slice(0, 16).map((v) => Math.max(1, Math.round(v)))
    : [Math.max(1, song.initialSpeed), ...(song.speed2 && song.speed2 > 0 && song.speed2 !== Math.max(1, song.initialSpeed) ? [song.speed2] : [])];
  const speedSetup = speedSetupOf(speeds, song.grooves);

  // Cells per channel and pattern
  // The user's chosen effect-column count is the floor; used columns raise it (never above 8).
  const fxColumns = Array.from({ length: chans }, (_, ch) =>
    Math.min(MAX_FX_COLUMNS, Math.max(1, song.patterns[0]?.channels[ch]?.channelMeta?.effectCols ?? 1)));
  // Furnace writes every pattern the order list names, an empty one too (fur.cpp, patsToWrite).
  // ngdevkit nsstool looks each ordered pattern up in the file and stops on a missing one.
  const orderedPatterns = new Set(song.songPositions);
  const patnBlocks: Uint8Array[] = [];
  // A Furnace song has one pattern length: a shorter pattern is padded to the longest and ends with
  // 0D00 (next pattern) on its last row, in the first channel with a free effect column there.
  const breakWritten = new Set<number>();
  for (let ch = 0; ch < chans; ch++) {
    for (const [pi, p] of song.patterns.entries()) {
      const src = p.channels[ch];
      if (!src && !orderedPatterns.has(pi)) continue;
      const rows: FileCell[] = [];
      for (let r = 0; r < patLen; r++) {
        const cell = r < p.length ? src?.rows[r] : undefined;
        rows.push(cell && src
          ? cellToFile(cell, insIndexById, `Pattern ${pi} channel ${ch + 1} row ${r}`, problems, effectNotationOf(src.channelMeta), warnings,
            trackerArpStopAt(song.patterns, song.songPositions, pi, ch, r), song.chip ? song.chip.volMax(ch) : neoGeoChannelVolMax(ch, !!song.extendedFm), speedSetup)
          : { note: -1, ins: -1, vol: -1, fx: Array.from({ length: MAX_FX_COLUMNS }, () => ({ type: -1, val: -1 })) });
      }
      if (p.length < patLen && !breakWritten.has(pi)) {
        const last = rows[p.length - 1].fx;
        const free = last.findIndex((f) => f.type < 0 && f.val < 0);
        if (last.some((f) => f.type === 0x0b || f.type === 0x0d)) breakWritten.add(pi);
        else if (free >= 0) { last[free] = { type: 0x0d, val: 0 }; breakWritten.add(pi); }
      }
      if (rows.every(isEmptyCell) && !orderedPatterns.has(pi)) continue;
      for (const row of rows) {
        row.fx.forEach((f, k) => { if (f.type >= 0 || f.val >= 0) fxColumns[ch] = Math.max(fxColumns[ch], k + 1); });
      }
      const body = new Bytes().u8(0).u8(ch).u16(pi).str(song.chip ? p.name : '').bytes(encodeRows(rows).toUint8Array());
      patnBlocks.push(block('PATN', body));
    }
  }

  for (const [pi, p] of song.patterns.entries()) {
    if (p.length < patLen && !breakWritten.has(pi) && orderedPatterns.has(pi)) {
      problems.push(`Pattern ${pi} has ${p.length} rows, shorter than the ${patLen} of the longest, and no free effect column on its last row for the 0D00 that ends it`);
    }
  }
  if (problems.length > 0) {
    const shown = problems.slice(0, 8).join('; ');
    throw new Error(`Cannot export a Furnace module: ${shown}${problems.length > 8 ? `; and ${problems.length - 8} more` : ''}`);
  }

  // Song timing and grooves. INFO stores speeds and groove entries as bytes (fur.cpp v0.6.8.3).
  // Owner 2026-11-27: instrument macros follow the song tick, as in Furnace. Furnace steps macros
  // once per engine tick (hz) and the row tick by the virtual tempo, so the engine tick is the song
  // tick (BPM * 2 / 5) and vN / vD = 1 by default. vD = the requested rate * 5 / 2 keeps FDxx
  // (vN = xx) at xx * 2 / 5 Hz rows; an explicit hz of 60 still writes vD 150 as before.
  // shortcut: a mid-song FDxx moves the rows only; macros keep the initial tick rate (Furnace's own FDxx).
  const bpm = Math.max(1, Math.min(65535, Math.round(song.initialBPM)));
  const requestedHz = song.hz ?? bpm * 2 / 5;
  const hz = song.chip ? requestedHz : ym2610TimerBHz(requestedHz);
  const vN = song.virtualTempoN ?? bpm;
  const vD = song.virtualTempoD ?? Math.max(1, Math.min(65535, Math.round(requestedHz * 5 / 2)));
  const speed1 = speeds[0], speed2 = speeds[1] ?? 0;
  if (speeds.some((v) => v > 255)) throw new Error(`Cannot export a Furnace module: speed ${Math.max(...speeds)} is over the 255 Furnace 0.6.8.3 stores`);
  const arpSpeed = Math.max(1, Math.min(255, Math.round(song.arpSpeed ?? 1)));
  const grooves = (song.grooves ?? []).slice(0, 255);
  if (grooves.some((g) => g.some((v) => v > 255))) throw new Error('Cannot export a Furnace module: a groove entry is over the 255 Furnace 0.6.8.3 stores');
  const sysVol = song.systemVol ?? 1, sysPan = song.systemPan ?? 0, sysPanFR = song.systemPanFR ?? 0;
  const compat = infoCompatFlags(song.compatFlags ?? {}, warnings);

  const userSamples = collectUserSamples(neo.map((inst) => inst.furnace as FurnaceConfig));
  // The loaded module's samples keep their indices (its voices' initSample); user samples follow.
  const moduleSamples = song.furnaceSamples ?? [];
  const ins2 = neo.map((inst) => encodeInstrumentAsINS2(toFileInstrument(inst.name, inst.furnace as FurnaceConfig, userSamples, moduleSamples.length), FUR_EXPORT_VERSION));
  const smp2 = [...moduleSamples.map(encodeModuleSmp2), ...userSamples.map((s) => encodeSmp2(s.sample))];
  const waves = (song.wavetables ?? []).map(encodeWave);

  // Chip flags of the YM2610 (fur.cpp, "CHIP FLAGS": key=value lines, zero-terminated). Furnace
  // loads a module without this block at SSG volume 128, half the level of the chip, which
  // furtool then compensates in the wrong amount (see FUR_NEO_GEO_CHIP_FLAGS).
  const flag = block('FLAG', new Bytes().str(song.chipFlags ?? song.chip?.chipFlags ?? FUR_NEO_GEO_CHIP_FLAGS));
  // Asset directories (instruments, waves, samples): one empty directory each.
  const adir = block('ADIR', new Bytes().u32(0));

  // Layout: header, INFO, FLAG, ADIR x3, INS2..., WAVE..., SMP2..., PATN... (fur.cpp v0.6.8.3, old INFO reader).
  const buildInfo = (flagPtr: number, adirPtrs: number[], insPtrs: number[], wavePtrs: number[], smpPtrs: number[], patPtrs: number[]): Uint8Array => {
    const b = new Bytes()
      .u8(0).u8(speed1).u8(speed2 || speed1).u8(arpSpeed) // time base, speeds, arpeggio speed
      .f32(hz).u16(patLen).u16(song.songPositions.length).u8(4).u8(16)
      .u16(ins2.length).u16(waves.length).u16(smp2.length).u32(patnBlocks.length);
    for (let i = 0; i < 32; i++) b.u8(i === 0 ? system : 0);
    for (let i = 0; i < 32; i++) b.u8(i === 0 ? Math.round(sysVol * 64) : 0); // chip volume, 64 = 1.0
    for (let i = 0; i < 32; i++) b.u8(i === 0 ? Math.round(sysPan * 127) : 0); // chip panning
    for (let i = 0; i < 32; i++) b.u32(i === 0 ? flagPtr : 0);
    b.str(song.name).str(song.author ?? '').f32(song.tuning ?? 440);
    compat[0].forEach((v) => b.u8(v));
    insPtrs.forEach((p) => b.u32(p));
    wavePtrs.forEach((p) => b.u32(p));
    smpPtrs.forEach((p) => b.u32(p));
    patPtrs.forEach((p) => b.u32(p));
    for (let ch = 0; ch < chans; ch++) for (const pos of song.songPositions) b.u8(pos);
    for (let ch = 0; ch < chans; ch++) b.u8(fxColumns[ch]);
    // Bit 0 = channel shown in the pattern view, bit 1 = shown in the channel oscilloscope.
    // 0 opens the module with every channel hidden.
    for (let ch = 0; ch < chans; ch++) b.u8(3);
    for (let ch = 0; ch < chans; ch++) b.u8(0); // collapsed
    for (let ch = 0; ch < chans; ch++) b.str('');
    for (let ch = 0; ch < chans; ch++) b.str('');
    b.str('').f32(1); // song notes, master volume
    compat[1].forEach((v) => b.u8(v));
    b.u16(vN).u16(vD);
    b.str('').str('').u8(0).u8(0).u8(0).u8(0); // first subsong name and notes, no more subsongs, reserved
    b.str(song.systemName || song.chip?.name || 'Neo Geo MVS').str(song.album ?? '').str('').str('').str('').str('');
    b.f32(sysVol).f32(sysPan).f32(sysPanFR); // chip volume, panning, front/rear panning
    b.u32(0).u8(1); // patchbay: no connections, automatic
    compat[2].forEach((v) => b.u8(v));
    // Speed pattern: length byte, 16 x u8. Two entries = Furnace alternates them per row.
    b.u8(speeds.length);
    for (let i = 0; i < 16; i++) b.u8(speeds[i] ?? 0);
    b.u8(grooves.length);
    for (const g of grooves) b.bytes(grooveBody(g).toUint8Array());
    adirPtrs.forEach((p) => b.u32(p));
    return block('INFO', b);
  };
  const infoLen = buildInfo(0, [0, 0, 0], ins2.map(() => 0), waves.map(() => 0), smp2.map(() => 0), patnBlocks.map(() => 0)).length;
  let cursor = 32 + infoLen;
  const flagPtr = cursor;
  cursor += flag.length;
  const adirPtrs = [0, 1, 2].map(() => { const p = cursor; cursor += adir.length; return p; });
  const insPtrs = ins2.map((b) => { const p = cursor; cursor += b.length; return p; });
  const wavePtrs = waves.map((b) => { const p = cursor; cursor += b.length; return p; });
  const smpPtrs = smp2.map((b) => { const p = cursor; cursor += b.length; return p; });
  const patPtrs = patnBlocks.map((b) => { const p = cursor; cursor += b.length; return p; });
  const info = buildInfo(flagPtr, adirPtrs, insPtrs, wavePtrs, smpPtrs, patPtrs);

  const file = new Bytes().ascii('-Furnace module-').u16(FUR_EXPORT_VERSION).u16(0).u32(32);
  for (let i = 0; i < 8; i++) file.u8(0);
  for (const part of [info, flag, adir, adir, adir, ...ins2, ...waves, ...smp2, ...patnBlocks]) file.bytes(part);

  // An ADPCM voice that names no sample in the module.
  const bare = neo.filter((i) => {
    const cfg = i.furnace as FurnaceConfig;
    const t = resolveInsType(cfg);
    return (t === DIV_INS_ADPCMA || t === DIV_INS_ADPCMB) && fileSampleIndex(cfg, userSamples, moduleSamples.length) < 0;
  });
  if (bare.length > 0) {
    warnings.push(`ADPCM instruments without a sample of their own are written without a sample: ${bare.map((i) => `${i.id} "${i.name}"`).join(', ')}`);
  }
  return { bytes: pako.deflate(file.toUint8Array()), warnings };
}
