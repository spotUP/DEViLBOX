/**
 * TFMXParser.ts — TFMX Professional format parser with full pattern decoding.
 *
 * TFMX (The Final Music eXpander) was created by Jochen Hippel for the Amiga.
 * This parser handles the TFMX Professional (mdat.*) format.
 *
 * File layout (from TFMX Professional 2.0 format documentation and
 * NostalgicPlayer TfmxIdentifier.cs):
 *
 *   0x000  10 bytes  Magic: "TFMX-SONG " (note trailing space)
 *   0x00A   2 bytes  Reserved word (ignored)
 *   0x00C   4 bytes  Reserved long (ignored)
 *   0x010 240 bytes  Text area (40x6 lines, null-padded)
 *   0x100  64 bytes  Song start positions (32 x u16BE)
 *   0x140  64 bytes  Song end positions (32 x u16BE)
 *   0x180  64 bytes  Song tempo values (32 x u16BE)
 *   0x1C0  16 bytes  Padding / reserved
 *   0x1D0  12 bytes  Packed-module offsets (3 x u32BE):
 *                      [0] trackstep ptr  (0 -> use 0x600)
 *                      [1] pattern ptr    (0 -> use 0x200)
 *                      [2] macro ptr      (0 -> use 0x400)
 *   -- followed by pattern data, macro data, trackstep data, sample data --
 *
 * Pattern data:
 *   The pattern pointer table (at patternPtr) contains u32BE absolute offsets
 *   to each pattern's command stream. Each command is a 4-byte big-endian
 *   longword:
 *     byte 0 < 0x80:  note + immediate fetch (byte 3 = detune)
 *     byte 0 0x80-BF: note + wait (byte 3 = wait jiffies)
 *     byte 0 0xC0-EF: portamento
 *     byte 0 0xF0-FF: pattern command (F0=end, F3=wait, F4=stop, F5=keyup, etc.)
 *
 * The trackstep table assigns TFMX patterns to voices per step.
 * Each trackstep entry: 8 voices x 2 bytes (hi=pattern number, lo=transpose).
 *
 * TFMX Pro uses 4 PCM channels on the Amiga (Paula hardware).
 * TFMX 7-Voices uses 7.
 *
 * References:
 *   - Jonathan H. Pickard, "TFMX Professional 2.0 Song File Format" (1993-1998)
 *   - NostalgicPlayer TfmxWorker.cs (DoTrack method, lines 2011-2241)
 *   - libxmp docs/formats/tfmx-format.txt
 */

import type { TrackerSong, TrackerFormat } from '@/engine/TrackerReplayer';
import type { Pattern, TrackerCell, InstrumentConfig } from '@/types';
import type { TFMXConfig, UADEChipRamInfo } from '@/types/instrument';
import { encodeOverLoaded, type UADEPatternLayout } from '@/engine/uade/UADEPatternEncoder';
import type { TFMXNativeData, TFMXTrackstepEntry, TFMXPatternCommand, TFMXCommandType, TFMXVoiceAssignment, TFMXMacro, TFMXMacroCommand } from '@/types/tfmxNative';
import { TFMX_DELAY_EFFTYP, TFMX_STOP_EFFTYP, TFMX_NOTE_EFFTYP, TFMX_MACRO_EFFTYP, TFMX_VOLUME_EFFTYP, TFMX_KEYUP_EFFTYP, tfmxCommandEffTyp } from '@/types/tfmxNative';
import { encodeTFMXCell } from '@/engine/uade/encoders/TFMXEncoder';
import { insertTFMXCommand } from '@/lib/export/tfmxInsertNote';
import { placeTextLanes, rowTopsFromTicks } from '@/lib/tracker/rowHeights';
import { tfmxSevenVoiceRate, walkTfmxSong, type TfmxWalkVisit } from '@/lib/tfmx/tfmxSongWalk';
import { TFMX_ROW_JIFFIES, tfmxJiffiesPerTick, tfmxRulerUnit } from '@/lib/tfmx/tfmxTimeAxis';

// ── Constants ─────────────────────────────────────────────────────────────────

const TFMX_MIN_SIZE = 0x200;
const TFMX_SONG_SLOTS = 32;
// Unpacked module default offsets (file-space, verified against NostalgicPlayer).
// NostalgicPlayer loads file data from offset 0x200 into musicData[],
// using musicData-relative defaults of 0x600/0x200/0x400.
// In file-space these correspond to 0x800/0x400/0x600.
const TFMX_TRACKSTEP_UNPACKED = 0x800;
const TFMX_PATTERN_PTR_UNPACKED = 0x400;
const TFMX_MACRO_PTR_UNPACKED = 0x600;
const TFMX_TRACKSTEP_ENTRY_SIZE = 16;
const TFMX_TRACK_STEPS_MAX = 512; // TFMXDecoder.h TRACK_STEPS_MAX
const TFMX_TRACK_END = 0xFF;
const TFMX_TRACK_HOLD = 0x80;
const NUM_CHANNELS = 8;
const MAX_PATTERN_POINTERS = 128;
const MAX_COMMANDS_PER_PATTERN = 512;

// ── Utilities ─────────────────────────────────────────────────────────────────

function u16BE(buf: Uint8Array, off: number): number {
  if (off + 1 >= buf.length) return 0;
  return (buf[off] << 8) | buf[off + 1];
}

function u32BE(buf: Uint8Array, off: number): number {
  if (off + 3 >= buf.length) return 0;
  return ((buf[off] << 24) | (buf[off + 1] << 16) | (buf[off + 2] << 8) | buf[off + 3]) >>> 0;
}

// ── Magic detection ───────────────────────────────────────────────────────────

export function findTFMXMagic(buf: Uint8Array): number {
  const limit = Math.min(0x200, buf.length - 10);
  for (let i = 0; i < limit; i++) {
    const b0 = buf[i];
    if (b0 !== 0x54 && b0 !== 0x74) continue;

    // "TFMX-SONG " (10 bytes)
    if (
      buf[i] === 0x54 && buf[i + 1] === 0x46 && buf[i + 2] === 0x4D && buf[i + 3] === 0x58 &&
      buf[i + 4] === 0x2D && buf[i + 5] === 0x53 && buf[i + 6] === 0x4F && buf[i + 7] === 0x4E &&
      buf[i + 8] === 0x47 && buf[i + 9] === 0x20
    ) return i;

    // "TFMX_SONG" (9 bytes)
    if (
      buf[i] === 0x54 && buf[i + 1] === 0x46 && buf[i + 2] === 0x4D && buf[i + 3] === 0x58 &&
      buf[i + 4] === 0x5F && buf[i + 5] === 0x53 && buf[i + 6] === 0x4F && buf[i + 7] === 0x4E &&
      buf[i + 8] === 0x47
    ) return i;

    // "tfmxsong" (lower-case, 8 bytes)
    if (
      buf[i] === 0x74 && buf[i + 1] === 0x66 && buf[i + 2] === 0x6D && buf[i + 3] === 0x78 &&
      buf[i + 4] === 0x73 && buf[i + 5] === 0x6F && buf[i + 6] === 0x6E && buf[i + 7] === 0x67
    ) return i;

    // Old TFMX 1.5: "TFMX " then not 'S'/'_'
    if (
      buf[i] === 0x54 && buf[i + 1] === 0x46 && buf[i + 2] === 0x4D && buf[i + 3] === 0x58 &&
      buf[i + 4] === 0x20 && buf[i + 8] !== 0x47 &&
      !(buf[i + 5] === 0x53 && buf[i + 6] === 0x4F && buf[i + 7] === 0x4E)
    ) return i;
  }
  return -1;
}

export function isTFMXFile(buffer: ArrayBuffer): boolean {
  return findTFMXMagic(new Uint8Array(buffer)) >= 0;
}

// ── Note conversion ───────────────────────────────────────────────────────────

/**
 * Convert a TFMX note index (6-bit, 0-63) to XM note number.
 * TFMX period table has 5 octaves starting at C-0 (index 0).
 * Index 0 = C-0, 12 = C-1, 24 = C-2, 36 = C-3, 48 = C-4.
 * XM mapping: add 13 to shift into displayable range.
 */
function tfmxNoteToXM(noteIdx: number): number {
  return Math.max(1, Math.min(96, (noteIdx & 0x3F) + 13));
}

// ── Macro command decoding (Huelsbeck 4-byte command stream) ─────────────────

const MAX_MACRO_COMMANDS = 256;

/**
 * Decode a TFMX macro starting at the given file offset.
 * Reads 4-byte command longwords until a Stop command (0x07) or end-of-data.
 */
function decodeTFMXMacro(buf: Uint8Array, macroOffset: number, macroIndex: number): TFMXMacro {
  const commands: TFMXMacroCommand[] = [];
  let pos = macroOffset;

  for (let step = 0; step < MAX_MACRO_COMMANDS; step++) {
    if (pos + 4 > buf.length) break;

    const b0 = buf[pos];
    const b1 = buf[pos + 1];
    const b2 = buf[pos + 2];
    const b3 = buf[pos + 3];
    const opcode = b0 & 0x3F;
    const flags = b0 & 0xC0;
    const raw = (b0 << 24) | (b1 << 16) | (b2 << 8) | b3;

    commands.push({
      step,
      raw: raw >>> 0,
      fileOffset: pos,
      byte0: b0,
      byte1: b1,
      byte2: b2,
      byte3: b3,
      opcode,
      flags,
    });

    pos += 4;

    // Stop command (0x07) terminates the macro
    if (opcode === 0x07) break;
  }

  return {
    index: macroIndex,
    fileOffset: macroOffset,
    length: commands.length,
    commands,
  };
}

// ── Pattern command decoding ──────────────────────────────────────────────────

interface DecodedTFMXCommand {
  cell: TrackerCell;
  fileOffset: number;
}

/** One command of a stacked grid row: its own cell, the effect columns of the row its two effect pairs show in (-1: none), and whether the row's note is its note. */
interface TFMXStackEntry {
  fileOffset: number;
  cell: TrackerCell;
  slots: [number, number];
  /** Effect columns that show a command the row's note column has no room for: a second note's
   *  [note, macro, volume], or a key-up's one column. Empty for the primary command. */
  shown: number[];
  primary: boolean;
  /** Pattern ticks after the row's own tick this command plays at (0 for most; below 0: before it, placeTFMXRows). */
  delay: number;
  /** Effect column of the delay this command's tick group starts with (-1: none, delay 0 or not the group's first). */
  delaySlot: number;
  /** A delay edit moves the group: the command whose wait ends on the group, and the group's own timed command (-1: none). */
  moveFrom: number;
  moveTo: number;
}

const EFFECT_SLOTS = [['effTyp', 'eff'], ['effTyp2', 'eff2'], ['effTyp3', 'eff3'], ['effTyp4', 'eff4'], ['effTyp5', 'eff5'], ['effTyp6', 'eff6'], ['effTyp7', 'eff7'], ['effTyp8', 'eff8']] as const;
const STACK_FIELDS = ['note', 'instrument', 'volume', 'effTyp', 'eff', 'effTyp2', 'eff2'] as const;
/** Effect columns a cell uses: its last one that holds anything (at least one). */
const usedEffectSlots = (cell: TrackerCell): number => EFFECT_SLOTS.reduce((n, [typ, par], i) => (cell[typ] || cell[par] ? i + 1 : n), 1);
const emptyTFMXCell = (): TrackerCell => ({ note: 0, instrument: 0, volume: 0, effTyp: 0, eff: 0, effTyp2: 0, eff2: 0 });

/**
 * The one grid row of the commands a voice runs on one tick. The note, instrument and volume are those of the
 * note that sounds (the last note command; without one, the first command that sets any of the three, a key-up
 * for example); every command's effects take the next free effect columns, in command order.
 */
function stackTFMXCommands(cmds: readonly DecodedTFMXCommand[], delays: readonly number[] = []): { cell: TrackerCell; entries: TFMXStackEntry[]; used: number; overflow: boolean } {
  // A row that spans several ticks (delays): the note column belongs to the row's first tick group, so the
  // delay column in front of a group says when everything of that group plays.
  const first = (i: number): boolean => (delays[i] ?? 0) === (delays[0] ?? 0);
  let primary = -1, overflow = false;
  cmds.forEach((cmd, i) => { if (first(i) && cmd.cell.note >= 1 && cmd.cell.note <= 96) primary = i; });
  if (primary < 0) primary = cmds.findIndex((cmd, i) => first(i) && (cmd.cell.note || cmd.cell.instrument || cmd.cell.volume));
  // No note command in the stack: a note typed on the row replaces the first command.
  if (primary < 0) primary = 0;
  const from = cmds[primary].cell;
  const cell: TrackerCell = { ...emptyTFMXCell(), note: from.note, instrument: from.instrument, volume: from.volume };
  let used = 0;
  const entries = cmds.map((cmd, i): TFMXStackEntry => {
    const slots: [number, number] = [-1, -1];
    // The row has one note column. Every other note or key-up of the stack shows in effect columns, raw from its bytes.
    const shown: number[] = [];
    const delay = delays[i] ?? 0;
    let delaySlot = -1;
    if (delay !== (i ? delays[i - 1] ?? 0 : 0)) {
      if (used < EFFECT_SLOTS.length && delay >= -128 && delay <= 127) {
        Object.assign(cell, { [EFFECT_SLOTS[used][0]]: TFMX_DELAY_EFFTYP, [EFFECT_SLOTS[used][1]]: delay & 0xFF });
        delaySlot = used++;
      } else overflow = true;
    }
    const note = cmd.cell.note;
    const extra: Array<[number, number]> = i === primary ? []
      : note >= 1 && note <= 96 ? [[TFMX_NOTE_EFFTYP, note - 13], [TFMX_MACRO_EFFTYP, Math.max(0, cmd.cell.instrument - 1)], [TFMX_VOLUME_EFFTYP, cmd.cell.volume >> 2]]
      : note === 97 ? [[TFMX_KEYUP_EFFTYP, 0]] : [];
    // All of a command's columns or none: a second note shown as K alone read back as a retyped key-up and its
    // command was written over (mdat.hbtitle step 15 voice 3 row 14, offset 3516).
    if (used + extra.length > EFFECT_SLOTS.length) overflow = true;
    else for (const [typ, par] of extra) {
      Object.assign(cell, { [EFFECT_SLOTS[used][0]]: typ, [EFFECT_SLOTS[used][1]]: par });
      shown.push(used++);
    }
    for (let pair = 0; pair < 2; pair++) {
      const typ = cmd.cell[EFFECT_SLOTS[pair][0]] ?? 0, par = cmd.cell[EFFECT_SLOTS[pair][1]] ?? 0;
      // shortcut: a cell has 8 effect columns; effects past them are not shown (their bytes stay), widen the cell if a module stacks more
      if (typ === 0 && par === 0) continue;
      if (used >= EFFECT_SLOTS.length) { overflow = true; continue; }
      Object.assign(cell, { [EFFECT_SLOTS[used][0]]: typ, [EFFECT_SLOTS[used][1]]: par });
      slots[pair] = used++;
    }
    return { fileOffset: cmd.fileOffset, cell: cmd.cell, slots, shown, primary: i === primary, delay, delaySlot, moveFrom: -1, moveTo: -1 };
  });
  return { cell, entries, used, overflow };
}

/** A command of one grid column on the song's running tick count, and its grid pattern. */
interface TFMXColumnCommand { cmd: DecodedTFMXCommand; at: number; pattern: number }

/** A row that holds commands: its own tick in the step, and the tick it is drawn at (they differ only when a row unit is below one tick). */
interface TFMXPlacedRow { tick: number; top: number; cmds: DecodedTFMXCommand[]; delays: number[] }

type TFMXRowMode = 'exact' | 'late' | 'any';

/**
 * The rows of one grid column (a Paula voice) over the whole song, so that it needs one text column only (owner
 * 2026-12-23): no two texts are closer than one row height (`unit` ticks), also over a step border and the song's
 * wrap. `cmds` is in play order, `starts` the running tick each grid pattern starts on, `total` the song's length.
 * A row sits on the tick of its first command. A command too close to the text before it joins that row, behind a
 * delay column that gives its exact tick (stackTFMXCommands). A row that would come too close to the text after it,
 * or holds more than the effect columns, starts earlier and says so with a delay too.
 * Where the commands of a step do not fit that way, `late` lets as few as needed sit in a row after their tick, with
 * a delay below 0. Returns [first command, running tick] per row, or null when the commands do not fit. `any` always
 * fits: it lets a row hold more than a cell shows (counted as `overflow`).
 */
function placeTFMXRows(cmds: readonly TFMXColumnCommand[], starts: readonly number[], total: number, unit: number, mode: TFMXRowMode): [number, number][] | null {
  const n = cmds.length;
  if (n === 0) return [];
  // Two passes of a short loop are the same bytes: in one cell, an edit of one would be undone by the other.
  const fits = (from: number, to: number, row: number): boolean => mode === 'any' ||
    new Set(cmds.slice(from, to).map((c) => c.cmd.fileOffset)).size === to - from && !stackTFMXCommands(cmds.slice(from, to).map((c) => c.cmd), cmds.slice(from, to).map((c) => c.at - row)).overflow;
  // The latest tick a row that starts with command i can sit on, so that all commands after it still have room.
  const latest: number[] = [];
  const lateAllowed = new Set<number>();
  const solve = (end: number, from: number): number => {
    latest[n] = end;
    for (let i = from; i >= 0; i--) {
      const { at, pattern } = cmds[i];
      const wanted = lateAllowed.has(i) ? at + unit : at;
      latest[i] = -Infinity;
      for (let next = i + 1; next <= n && cmds[next - 1].pattern === pattern && latest[i] < wanted; next++) {
        if (!fits(i, next, at)) break;
        const row = Math.min(wanted, latest[next] - unit);
        if (row >= starts[pattern] && row > latest[i] && fits(i, next, row)) latest[i] = row;
      }
      if (latest[i] === -Infinity) return i;
    }
    return -1;
  };
  let wrap = total + cmds[0].at, from = n - 1;
  for (;;) {
    const stuck = solve(wrap, from);
    from = n - 1;
    if (stuck >= 0) {
      // One more command of the step may come after its tick: the first that shares its tick with the one before it,
      // else the first of the others. None left: no room.
      const step = cmds.map((_, i) => i).filter((i) => i > stuck && cmds[i].pattern === cmds[stuck].pattern && !lateAllowed.has(i));
      const more = step.find((i) => cmds[i].at === cmds[i - 1].at) ?? step[0];
      if (mode !== 'late' || more === undefined) return null;
      lateAllowed.add(more);
      from = more; // the commands after it keep their place
    } else if (total + latest[0] < wrap) wrap = total + latest[0]; // the first row moved up: the last ones keep clear of it
    else break;
  }
  const rows: [number, number][] = [];
  for (let i = 0; i < n;) {
    const row = latest[i];
    rows.push([i, row]);
    // The next row starts as early as it can, so few commands need a delay; a tick is split only when it must be.
    let split = n;
    for (let next = i + 1; next <= n; next++) {
      if (latest[next] - unit >= row && fits(i, next, row)) {
        split = next;
        if (next === n || cmds[next].at !== cmds[next - 1].at || cmds[next].pattern !== cmds[next - 1].pattern) break;
      }
      if (next === n || cmds[next].pattern !== cmds[i].pattern) break;
    }
    i = split;
  }
  return rows;
}

/**
 * Pattern ticks a TFMX pattern command takes, as the decoder runs it (Chris/Pattern.cpp): a
 * Note+wait (0x7F <= aa < 0xC0; 0x7F counts, the decoder tests aa >= 0x7F) sets wait = ee and
 * holds the track ee + 1 ticks; F3 Wait sets wait = bb, bb + 1 ticks. Every other command runs
 * on the tick it is read and the track reads on (0 ticks).
 */
export function tfmxCommandTicks(buf: Uint8Array, offset: number): number {
  if (offset < 0 || offset + 3 >= buf.length) return 0;
  const aa = buf[offset];
  if (aa >= 0x7F && aa < 0xC0) return buf[offset + 3] + 1;
  if (aa === 0xF3) return buf[offset + 1] + 1;
  return 0;
}

/**
 * Runs one trackstep track the way the decoder does (Chris/Pattern.cpp processPattern / processPTTR): a
 * note+wait or F3 wait holds the track, F1 loops (count bb, 0 = forever), F2/F8 goto, F9 returns, F0 ends
 * the step, F4/FE stop the track; at most 16 commands per tick (RECURSE_LIMIT). Returns the tick its F0 ends
 * the step on (-1: never) and the first tick each command offset runs, so time after a loop is decoder time.
 * runs lists every command read as [offset, tick] pairs in read order, loop passes included. endless: the track
 * came to an F1 loop without a count (the decoder's infiniteLoop).
 */
export function tfmxTrackTiming(buf: Uint8Array, patternPointers: number[], start: number, maxTicks = 4096): { endTick: number; firstTick: Map<number, number>; runs: number[]; endless: boolean } {
  const firstTick = new Map<number, number>();
  const runs: number[] = [];
  let offset = start, step = 0, wait = 0, loops = -1, savedOffset = start, savedStep = 0, endless = false;
  for (let tick = 0; tick < maxTicks; tick++) {
    if (wait > 0) { wait--; continue; }
    for (let evals = 0; evals < 16; evals++) {
      const p = offset + step * 4;
      if (p < 0 || p + 4 > buf.length) return { endTick: -1, firstTick, runs, endless };
      if (!firstTick.has(p)) firstTick.set(p, tick);
      runs.push(p, tick);
      const [aa, bb, cd, ee] = [buf[p], buf[p + 1], buf[p + 2], buf[p + 3]];
      if (aa < 0xF0) {
        step++;
        if (aa >= 0x7F && aa < 0xC0) { wait = ee; break; }
        continue;
      }
      const c = aa & 0x0F;
      if (c === 0) return { endTick: tick, firstTick, runs, endless };
      if (c === 4 || c === 14) return { endTick: -1, firstTick, runs, endless };
      if (c === 3) { wait = bb; step++; break; }
      if (c === 1) {
        if (loops === 0) { loops = -1; step++; continue; }
        if (loops === -1 && bb === 0) endless = true;
        loops = loops === -1 ? bb - 1 : loops - 1;
        step = (cd << 8) | ee;
        continue;
      }
      if (c === 2 || c === 8) {
        if (c === 8) { savedOffset = offset; savedStep = step; }
        offset = patternPointers[bb] ?? -1;
        step = (cd << 8) | ee;
        continue;
      }
      if (c === 9) { offset = savedOffset; step = savedStep + 1; continue; }
      step++;
    }
  }
  return { endTick: -1, firstTick, runs, endless };
}

/**
 * The Paula voice a pattern command plays on, as the decoder routes it (Chris/TFMXDecoder.cpp
 * noteCmd: channelToVoiceMap[cd & 7]), or -1 for a command that names no voice. Notes,
 * portamento, key-up (F5), vibrato (F6), envelope (F7) and lock (FC) name one in the low nibble
 * of their third byte. Four-voice TFMX maps it AND 3; 7V maps 0-2 to 0-2, 3 to 7 and 4-7 to 3-6.
 */
export function tfmxCommandVoice(buf: Uint8Array, offset: number, sevenVoice: boolean): number {
  if (offset < 0 || offset + 3 >= buf.length) return -1;
  const aa = buf[offset];
  if (aa >= 0xF0 && aa !== 0xF5 && aa !== 0xF6 && aa !== 0xF7 && aa !== 0xFC) return -1;
  const c = buf[offset + 2] & 7;
  if (!sevenVoice) return c & 3;
  return c < 3 ? c : c === 3 ? 7 : c - 1;
}

/**
 * Point a voiced pattern command at the Paula voice of the grid column it sits in: the inverse of
 * tfmxCommandVoice. Four-voice: cd & 3 = voice. 7V: voice 0-2 -> cd 0-2, voice 7 -> cd 3, voice 3-6 -> cd 4-7.
 * A command that names no voice is returned as it is. Returns `bytes` itself, edited in place.
 */
export function tfmxSetCommandVoice(bytes: Uint8Array, voice: number, sevenVoice: boolean): Uint8Array {
  if (bytes.length < 3 || tfmxCommandVoice(bytes, 0, sevenVoice) < 0 || voice < 0 || voice > 7) return bytes;
  const c = !sevenVoice ? voice & 3 : voice < 3 ? voice : voice === 7 ? 3 : voice + 1;
  bytes[2] = (bytes[2] & ~7) | c;
  return bytes;
}

/**
 * Decode a TFMX pattern's command stream starting at the given file offset.
 * Reads 4-byte longwords until an F0 (end) or F4 (stop) command is found.
 */
function decodeTFMXPattern(buf: Uint8Array, patDataOffset: number): DecodedTFMXCommand[] {
  const commands: DecodedTFMXCommand[] = [];
  let pos = patDataOffset;

  for (let i = 0; i < MAX_COMMANDS_PER_PATTERN; i++) {
    if (pos + 4 > buf.length) break;

    const b0 = buf[pos];
    const b1 = buf[pos + 1];
    const b2 = buf[pos + 2];
    const b3 = buf[pos + 3];
    const fileOffset = pos;
    pos += 4;

    if (b0 >= 0xF0) {
      // Pattern command (F0-FF)
      const cmdType = b0 & 0x0F;

      if (cmdType === 0) {
        // F0 = End pattern — display only (no Dxx effect, WASM engine handles flow)
        commands.push({
          cell: { note: 0, instrument: 0, volume: 0, effTyp: 0, eff: 0, effTyp2: 0, eff2: 0 },
          fileOffset,
        });
        break;
      }

      if (cmdType === 4) {
        // F4 = Stop — its own code (never 0x04, the F6 vibrato code); the WASM engine handles flow
        commands.push({
          cell: { note: 0, instrument: 0, volume: 0, effTyp: TFMX_STOP_EFFTYP, eff: 0, effTyp2: 0, eff2: 0 },
          fileOffset,
        });
        break;
      }

      if (cmdType === 3) {
        // F3 = Wait (b1+1 jiffies) — show as speed effect
        commands.push({
          // A wait of exactly one jiffy is the length of every row: it is the empty cell (TFMXEncoder writes an empty cell as F3 00).
          cell: { note: 0, instrument: 0, volume: 0, effTyp: b1 === 0 ? 0 : 0x0F, eff: b1 === 0 ? 0 : (b1 + 1) & 0xFF, effTyp2: 0, eff2: 0 },
          fileOffset,
        });
        continue;
      }

      if (cmdType === 5) {
        // F5 = Key-up — show as note-off (XM note 97)
        commands.push({
          cell: { note: 97, instrument: 0, volume: 0, effTyp: 0, eff: 0, effTyp2: 0, eff2: 0 },
          fileOffset,
        });
        continue;
      }

      if (cmdType === 6) {
        // F6 = Vibrato (b1=rate, b3=depth) — show as vibrato effect
        commands.push({
          cell: { note: 0, instrument: 0, volume: 0, effTyp: 0x04, eff: ((b1 & 0x0F) << 4) | (b3 & 0x0F), effTyp2: 0, eff2: 0 },
          fileOffset,
        });
        continue;
      }

      if (cmdType === 7) {
        // F7 = Envelope (b1=rate, b3=target volume) — show as volume slide
        commands.push({
          cell: { note: 0, instrument: 0, volume: 0, effTyp: 0x0A, eff: b3, effTyp2: 0, eff2: 0 },
          fileOffset,
        });
        continue;
      }

      // Other commands (F1=loop, F2=jump, F8=gosub, F9=return, FA=fade, FB=pPat, FC=port, FD=lock, FE=stopCu, FF=nop)
      // Show the raw command type and param as effect; FA, FD and FF get their own codes (tfmxCommandEffTyp).
      commands.push({
        cell: { note: 0, instrument: 0, volume: 0, effTyp: tfmxCommandEffTyp(b0), eff: b1, effTyp2: 0, eff2: 0 },
        fileOffset,
      });

      // F1 (loop) and F2 (jump) don't end the pattern data stream in the file.
      // The replayer handles control flow. We continue reading until F0/F4.
      continue;
    }

    if (b0 < 0xC0) {
      // Note event (< 0x80 = immediate fetch, 0x80-0xBF = with wait)
      const noteIdx = b0 & 0x3F;
      const xmNote = tfmxNoteToXM(noteIdx);
      const macro = b1;
      const relVol = (b2 >> 4) & 0x0F;
      const hasWait = (b0 & 0x80) !== 0;
      const waitOrDetune = b3;

      commands.push({
        cell: {
          note: xmNote,
          instrument: macro + 1, // 1-based
          volume: relVol * 4,    // 0-15 -> 0-60 (approx mapping to 0-64 range)
          effTyp: hasWait ? 0x0F : 0,   // speed effect for wait value
          eff: hasWait ? waitOrDetune : 0,
          effTyp2: !hasWait && waitOrDetune !== 0 ? 0x0E : 0, // detune as fine effect
          eff2: !hasWait ? waitOrDetune : 0,
        },
        fileOffset,
      });
      continue;
    }

    // 0xC0-0xEF = Portamento
    const noteIdx = b0 & 0x3F;
    const xmNote = tfmxNoteToXM(noteIdx);
    commands.push({
      cell: {
        note: xmNote,
        instrument: b1 > 0 ? b1 + 1 : 0,
        volume: ((b2 >> 4) & 0x0F) * 4,
        effTyp: 0x03, // portamento
        eff: b3,
        effTyp2: 0,
        eff2: 0,
      },
      fileOffset,
    });
  }

  return commands;
}

// ── Native pattern decoder (preserves full TFMX semantics) ───────────────────

function decodeTFMXPatternNative(buf: Uint8Array, patDataOffset: number): TFMXPatternCommand[] {
  const commands: TFMXPatternCommand[] = [];
  let pos = patDataOffset;

  for (let i = 0; i < MAX_COMMANDS_PER_PATTERN; i++) {
    if (pos + 4 > buf.length) break;

    const b0 = buf[pos];
    const b1 = buf[pos + 1];
    const b2 = buf[pos + 2];
    const b3 = buf[pos + 3];
    const fileOffset = pos;
    const raw = ((b0 << 24) | (b1 << 16) | (b2 << 8) | b3) >>> 0;
    pos += 4;

    const base = { raw, fileOffset, byte0: b0, byte1: b1, byte2: b2, byte3: b3 };

    if (b0 >= 0xF0) {
      const cmdNibble = b0 & 0x0F;
      const typeMap: Record<number, TFMXCommandType> = {
        0: 'end', 1: 'loop', 2: 'cont', 3: 'wait', 4: 'stop',
        5: 'keyup', 6: 'vibrato', 7: 'envelope',
      };
      const type: TFMXCommandType = typeMap[cmdNibble] ?? 'command';

      const cmd: TFMXPatternCommand = {
        ...base, type, commandCode: cmdNibble, commandParam: b1,
      };

      if (type === 'wait') cmd.wait = b1 + 1;
      if (type === 'vibrato') { cmd.commandParam = (b1 << 8) | b3; }
      if (type === 'envelope') { cmd.commandParam = (b1 << 8) | b3; }

      commands.push(cmd);
      if (type === 'end' || type === 'stop') break;
      continue;
    }

    if (b0 < 0xC0) {
      // Note event
      const hasWait = (b0 & 0x80) !== 0;
      const noteIdx = b0 & 0x3F;
      const macro = b1;
      const relVol = (b2 >> 4) & 0x0F;

      commands.push({
        ...base,
        type: hasWait ? 'noteWait' : 'note',
        note: noteIdx,
        macro,
        relVol,
        wait: hasWait ? b3 + 1 : undefined,
        detune: hasWait ? undefined : b3,
      });
      continue;
    }

    // 0xC0-0xEF: Portamento
    const noteIdx = b0 & 0x3F;
    commands.push({
      ...base,
      type: 'portamento',
      note: noteIdx,
      macro: b1 > 0 ? b1 : undefined,
      relVol: (b2 >> 4) & 0x0F,
      commandParam: b3,
    });
  }

  return commands;
}

// ── Main parser ───────────────────────────────────────────────────────────────

export function parseTFMXFile(
  buffer: ArrayBuffer,
  filename: string,
  subsong = 0,
): TrackerSong {
  const buf = new Uint8Array(buffer);

  // 1. Locate TFMX header
  const h = findTFMXMagic(buf);
  if (h < 0) throw new Error('[TFMXParser] Not a TFMX file (no magic found)');
  if (buf.length < TFMX_MIN_SIZE) {
    throw new Error('[TFMXParser] File too small to be a valid TFMX module');
  }

  // 2. Read song table at h+0x100 (32 starts, 32 ends, 32 tempos)
  const songStarts: number[] = [];
  const songEnds:   number[] = [];
  const songTempos: number[] = [];
  for (let i = 0; i < TFMX_SONG_SLOTS; i++) {
    songStarts.push(u16BE(buf, h + 0x100 + i * 2));
    songEnds.push(  u16BE(buf, h + 0x140 + i * 2));
    songTempos.push(u16BE(buf, h + 0x180 + i * 2));
  }

  // 3. Read section offsets at h+0x1D0 (three u32BE pointers)
  let trackstepOff = u32BE(buf, h + 0x1D0);
  let patPtrTable  = u32BE(buf, h + 0x1D4);
  let macroPtrTable = u32BE(buf, h + 0x1D8);
  if (trackstepOff === 0)  trackstepOff  = h + TFMX_TRACKSTEP_UNPACKED;
  if (patPtrTable === 0)   patPtrTable   = h + TFMX_PATTERN_PTR_UNPACKED;
  if (macroPtrTable === 0) macroPtrTable = h + TFMX_MACRO_PTR_UNPACKED;

  // 4. Read pattern pointer table (up to 128 u32BE entries)
  // Pointer values are file-absolute (verified against NostalgicPlayer, which
  // subtracts 0x200 to convert from file-space to its musicData buffer space).
  // Number of patterns = (macroStart - patternStart) / 4, capped at 128
  const numPatternSlots = Math.min(
    Math.floor((macroPtrTable - patPtrTable) / 4),
    MAX_PATTERN_POINTERS,
  );
  const patternPointers: number[] = [];
  for (let i = 0; i < numPatternSlots; i++) {
    const raw = u32BE(buf, patPtrTable + i * 4);
    patternPointers.push(raw);
  }

  // 5. Decode all TFMX patterns (both flat for backward compat and native for editor)
  const decodedPatterns: DecodedTFMXCommand[][] = [];
  const nativePatterns: TFMXPatternCommand[][] = [];
  for (let i = 0; i < patternPointers.length; i++) {
    const ptr = patternPointers[i];
    if (ptr === 0 || ptr >= buf.length) {
      decodedPatterns.push([]);
      nativePatterns.push([]);
      continue;
    }
    decodedPatterns.push(decodeTFMXPattern(buf, ptr));
    nativePatterns.push(decodeTFMXPatternNative(buf, ptr));
  }

  // 5b. Read text area at h+0x10 (240 bytes = 6 lines × 40 chars)
  const textLines: string[] = [];
  for (let line = 0; line < 6; line++) {
    const lineOff = h + 0x10 + line * 40;
    let text = '';
    for (let c = 0; c < 40 && lineOff + c < buf.length; c++) {
      const ch = buf[lineOff + c];
      text += ch >= 0x20 && ch < 0x7F ? String.fromCharCode(ch) : ' ';
    }
    textLines.push(text.trimEnd());
  }

  // 6. Select subsong
  const clampedSong = Math.max(0, Math.min(TFMX_SONG_SLOTS - 1, subsong));
  let firstStep = songStarts[clampedSong];
  let lastStep  = songEnds[clampedSong];
  const tempo   = songTempos[clampedSong];

  if (firstStep > lastStep || firstStep > 0x3FFF || lastStep > 0x3FFF) {
    firstStep = 0;
    lastStep  = 0;
  }

  // 6b. Build native trackstep entries for the TFMX editor
  const readTrackstep = (stepIdx: number): TFMXTrackstepEntry | null => {
    const stepOff = trackstepOff + stepIdx * TFMX_TRACKSTEP_ENTRY_SIZE;
    if (stepOff + TFMX_TRACKSTEP_ENTRY_SIZE > buf.length) return null;

    const firstWord = (buf[stepOff] << 8) | buf[stepOff + 1];
    if (firstWord === 0xEFFE) {
      const cmd = (buf[stepOff + 2] << 8) | buf[stepOff + 3];
      const param = (buf[stepOff + 4] << 8) | buf[stepOff + 5];
      const param2 = (buf[stepOff + 6] << 8) | buf[stepOff + 7];
      return {
        stepIndex: stepIdx,
        voices: [],
        isEFFE: true,
        effeCommand: cmd,
        effeParam: param,
        effeParam2: param2,
      };
    }

    const voices: TFMXVoiceAssignment[] = [];
    for (let ch = 0; ch < NUM_CHANNELS; ch++) {
      const hi = buf[stepOff + ch * 2];
      const lo = buf[stepOff + ch * 2 + 1];
      voices.push({
        patternNum: (hi === TFMX_TRACK_END || hi >= 0xFE || hi === TFMX_TRACK_HOLD) ? -1 : hi,
        transpose: lo > 127 ? lo - 256 : lo,  // signed byte
        isHold: hi === TFMX_TRACK_HOLD,
        isStop: hi === TFMX_TRACK_END || hi >= 0xFE,
        patternByte: hi,
      });
    }

    return {
      stepIndex: stepIdx,
      voices,
      isEFFE: false,
    };
  };
  const nativeTracksteps: TFMXTrackstepEntry[] = [];
  for (let stepIdx = firstStep; stepIdx <= lastStep; stepIdx++) {
    const line = readTrackstep(stepIdx);
    if (!line) break;
    nativeTracksteps.push(line);
    if (line.isEFFE && line.effeCommand === 0x0000) break; // stop
  }
  // EFFE 0001 can lead to a step outside firstStep..lastStep (mdat.turrican 2 level 1-desert, song 31: step 68 goes to
  // step 8). The decoder plays any step, so the walk gets them all; a step it reads outside the slot's own lines
  // stands after the step that led to it.
  const allTracksteps = Array.from({ length: TFMX_TRACK_STEPS_MAX }, (_, stepIdx) => readTrackstep(stepIdx)).filter((line) => line !== null);
  const walk = walkTfmxSong(buf, { tracksteps: allTracksteps, patternPointers, firstStep, lastStep, songTempos, activeSubsong: clampedSong });
  walk.steps.forEach((stepIdx, i) => {
    const line = nativeTracksteps.some((s) => s.stepIndex === stepIdx) ? null : readTrackstep(stepIdx);
    if (line) nativeTracksteps.splice(nativeTracksteps.findIndex((s) => s.stepIndex === walk.steps[i - 1]) + 1, 0, line);
  });

  // 7. Build tracker patterns from trackstep entries
  // Each trackstep entry assigns a TFMX pattern to each of the 4 channels.
  // We decode each channel's assigned pattern and merge them into one tracker pattern.
  //
  // For getCellFileOffset, we store:
  //   channelOffsetMaps[trackerPatIdx][channel][row] = file offset of that command
  const trackerPatterns: Pattern[] = [];
  const channelOffsetMaps: (number | -1)[][][] = [];
  // gridSteps[trackerPatIdx] = the trackstep that grid pattern shows (-1: none)
  const gridSteps: number[] = [];
  // gridRowTicks[trackerPatIdx][row] = the pattern tick (from the step's start) that row plays at
  const gridRowTicks: number[][] = [];
  // gridChannelRowTicks[trackerPatIdx][ch][row] = the pattern tick that column's own row plays at (its own rows only, no padding)
  const gridChannelRowTicks: number[][][] = [];
  // rowDecoderTicks[trackerPatIdx][row] = decoder tick the row plays at; stepTicks = ticks the step lasts
  const rowDecoderTicks: number[][] = [];
  const stepTicks: number[] = [];
  // Track command 7VOICE (EFFE0003) switches the decoder to 8 voices (TFMXDecoder::adjustTraitsPost).
  const sevenVoice = nativeTracksteps.some((s) => s.isEFFE && s.effeCommand === 0x0003);

  // Decoder timing (TFMXDecoder::restart / trackCmd_Speed): a pattern tick passes once every
  // (speed + 1) player calls; the player runs at rateHz. CIA tempo words (>= 0x10) set the rate to
  // bpm*2/5 Hz with speed 0, otherwise the rate is 50 Hz and the word is the speed. One tick is
  // therefore (speed + 1) * 50 / rateHz vertical-blank jiffies. EFFE0002 changes speed (and the
  // rate, in Hz*256 like Decoder::setRate) and EFFE0003 the rate as the step walk passes it.
  // Not modelled: variant.bpmSpeed5 (selected by module checksum in the decoder).
  let walkSpeed = tempo;
  let walkRateHz = 50;
  if (tempo >= 0x10) {
    walkRateHz = (tempo * 2) / 5;
    walkSpeed = 0;
  }
  // stepJiffiesPerTick[trackerPatIdx] = jiffies one pattern tick lasts for that grid pattern
  const stepJiffiesPerTick: number[] = [];
  // Per track: the pattern it runs and the pattern tick it is at when the step starts (0 unless held, PT 0x80).
  const carried: ({ patNum: number; from: number } | null)[] = Array.from({ length: NUM_CHANNELS }, () => null);
  // gridStacks[trackerPatIdx]: the commands of each stacked row, keyed row * NUM_CHANNELS + column
  const gridStacks: Map<number, TFMXStackEntry[]>[] = [];
  // gridStackOffsets[trackerPatIdx] = flat [fileOffset, column, row, ...] of the stacked commands after a row's first
  const gridStackOffsets: number[][] = [];
  const gridRepeats: number[][] = []; // TFMXNativeData.gridRepeats
  // What a step plays, by voice and pattern tick, kept so the grid can be laid out at the song's row step.
  interface StepLayout {
    voiceTicks: Map<number, DecodedTFMXCommand[]>[];
    lastTick: number;
    timings: ({ firstTick: ReadonlyMap<number, number>; runs: readonly number[]; voice: number; held?: readonly [number, number]; endless: boolean } | null)[];
    stepLen: number;
    /** command offset -> the command whose wait ends on it (the last timed command before it on its track) */
    waitBefore: Map<number, number>;
    /** The tick and track of the F0 that ends the step (Infinity / -1: none does). */
    endTick: number;
    endTrack: number;
    /** The column each track starts the step in. */
    columns: number[];
  }
  // TFMXNativeData.gridDelays of one grid pattern: flat [fileOffset, delay, column, ...] of the commands off their row's tick.
  const stackDelays = (stacks: ReadonlyMap<number, TFMXStackEntry[]>): number[] =>
    [...stacks].flatMap(([key, entries]) => entries.filter((e) => e.delay !== 0).flatMap((e) => [e.fileOffset, e.delay, key % NUM_CHANNELS]));
  // TFMXNativeData.gridDelayRows: the row of each stackDelays entry, in the same order.
  const stackDelayRows = (stacks: ReadonlyMap<number, TFMXStackEntry[]>): number[] =>
    [...stacks].flatMap(([key, entries]) => entries.filter((e) => e.delay !== 0).map(() => Math.floor(key / NUM_CHANNELS)));
  const stepLayouts: StepLayout[] = []; // by grid pattern; empty steps have none
  const loopCopies = new WeakSet<DecodedTFMXCommand>(); // commands laid out again by a later loop pass
  const commandAt = new Map<number, DecodedTFMXCommand>(); // file offset -> its decoded command
  for (const cmds of decodedPatterns) for (const cmd of cmds) commandAt.set(cmd.fileOffset, cmd);
  // One ruler row in pattern ticks, the same in every column of every step (owner 2026-12-20, one time axis): the
  // most used wait of the commands the song plays (tfmxTimeAxis.ts). Read from the song's bytes alone.
  let ticksPerRow = tfmxRulerUnit(walk);
  // Where each track is in its pattern when the song first comes to a step. An EFFE 1 line plays steps again and a
  // held track plays on through every pass, so the steps' own lengths added up in file order fall short of it.
  const visitsOf = new Map<number, TfmxWalkVisit[]>();
  for (const visit of walk.visits) visitsOf.set(visit.step, [...(visitsOf.get(visit.step) ?? []), visit]);
  const passPattern = new Map<TfmxWalkVisit, number>(); // the grid pattern that shows each pass of a step
  const extraPasses = new Set<number>(); // grid patterns of later passes
  const passOffsets = (layout: StepLayout): Set<number> =>
    new Set(layout.voiceTicks.flatMap((byTick) => [...byTick.values()].flatMap((cmds) => cmds.map((cmd) => cmd.fileOffset))));
  // The rows of one step, column by column, on one time axis (owner 2026-12-20). Every column has a row on each
  // ruler line (every `unit` ticks from the step's start), and the rows of its commands (`placed`, placeTFMXRows). A
  // row's text is drawn at its tick, at full height (rowHeights.ts), so a tick is the same height in every column.
  // An empty ruler row is left out where its text would lie on other text: within one row of a command row of the
  // column, or less than one row before the step's end (the next step's first row), and on the tick of a command that
  // shows in the row above; the row on tick 0 always stays, the column's time starts there. Columns differ in row
  // count: the pattern is as long as its longest column, the others are padded with empty cells past their own end
  // (channelTicks holds a column's own rows only).
  const layoutRows = ({ stepLen, waitBefore }: StepLayout, placed: readonly TFMXPlacedRow[][], unit: number) => {
    const channelRows: TrackerCell[][] = Array.from({ length: NUM_CHANNELS }, () => []);
    const offsetMap: (number | -1)[][] = Array.from({ length: NUM_CHANNELS }, () => []);
    const channelTicks: number[][] = [];
    const channelTops: number[][] = [];
    const channelUsed: number[][] = Array.from({ length: NUM_CHANNELS }, () => []); // effect columns each own row uses
    const stacks = new Map<number, TFMXStackEntry[]>();
    const stackOffsets: number[] = [];
    const repeats: number[] = []; // flat [row, column, ...]: cells that hold only later loop passes of their commands
    let overflow = 0;
    for (let ch = 0; ch < NUM_CHANNELS; ch++) {
      // Rows run to the step's end, not only to the column's last command: a track that loops, or waits on its
      // last command, plays on past it (owner 2026-12-18, mdat.hbtitle step 4: the grid stopped, then jumped).
      const rows = [...placed[ch]];
      const busy = new Set(placed[ch].flatMap(({ tick, delays }) => delays.map((delay) => tick + delay)));
      for (let tick = 0; tick < stepLen || tick === 0; tick += Math.max(1, unit)) {
        if (tick === 0 ? !placed[ch].some((row) => row.top === 0)
          : tick + unit <= stepLen && !busy.has(tick) && !placed[ch].some((row) => Math.abs(row.top - tick) < unit)) rows.push({ tick, top: tick, cmds: [], delays: [] });
      }
      rows.sort((a, b) => a.top - b.top);
      rows.forEach(({ cmds, delays }, row) => {
        offsetMap[ch].push(cmds.length ? cmds[0].fileOffset : -1);
        if (cmds.length && cmds.every((cmd) => loopCopies.has(cmd))) repeats.push(row, ch);
        if (cmds.length < 2 && !delays[0]) {
          channelRows[ch].push(cmds.length ? cmds[0].cell : emptyTFMXCell());
          channelUsed[ch].push(usedEffectSlots(channelRows[ch][row]));
          return;
        }
        const stacked = stackTFMXCommands(cmds, delays);
        stacked.entries.forEach((entry, i) => {
          if (entry.delaySlot < 0) return;
          entry.moveFrom = waitBefore.get(entry.fileOffset) ?? -1;
          entry.moveTo = cmds.find((cmd, j) => j >= i && delays[j] === delays[i] && tfmxCommandTicks(buf, cmd.fileOffset) > 0)?.fileOffset ?? -1;
        });
        channelRows[ch].push(stacked.cell);
        channelUsed[ch].push(Math.max(stacked.used, usedEffectSlots(stacked.cell)));
        stacks.set(row * NUM_CHANNELS + ch, stacked.entries);
        for (const cmd of cmds.slice(1)) stackOffsets.push(cmd.fileOffset, ch, row);
        if (stacked.overflow) overflow++;
      });
      channelTicks.push(rows.map((row) => row.tick));
      channelTops.push(rows.map((row) => row.top));
    }
    const length = Math.max(1, ...channelTicks.map((ticks) => ticks.length));
    for (let ch = 0; ch < NUM_CHANNELS; ch++) while (channelRows[ch].length < length) {
      channelRows[ch].push(emptyTFMXCell());
      offsetMap[ch].push(-1);
    }
    // The pattern's own rows (gutter, cursor, timing table) are those of its longest column.
    const rowTicks = channelTicks.find((ticks) => ticks.length === length) ?? [0];
    // Decoder time of each row: commands sit on the tick the decoder reads them (loop passes unrolled), so a row's
    // tick is its decoder tick; the step ends on the first F0 any track reaches.
    const decoderTicks = rowTicks.map((tick) => Math.min(stepLen, tick));
    return { channelRows, offsetMap, rowTicks, channelTicks, channelTops, channelUsed, stacks, stackOffsets, decoderTicks, repeats, overflow };
  };

  const pushGridPattern = (channelRows: TrackerCell[][]): void => {
    trackerPatterns.push({
      id:     `pattern-${trackerPatterns.length}`,
      name:   `Pattern ${trackerPatterns.length + 1}`,
      length: channelRows[0].length,
      channels: channelRows.map((rows, ch) => ({
        id:           `channel-${ch}`,
        name:         `Voice ${ch + 1}`, // a column is a Paula voice; "Track N" is a track of the arrangement (trackstep)
        muted:        false,
        solo:         false,
        collapsed:    false,
        ownRows:      rows.length,
        volume:       100,
        pan:          [-50, 50, 50, -50, -50, 50, 50, -50][ch] ?? 0,
        instrumentId: null,
        color:        null,
        rows,
      })),
      importMetadata: {
        sourceFormat: 'TFMX',
        sourceFile:   filename,
        importedAt:   new Date().toISOString(),
        originalChannelCount:    NUM_CHANNELS,
        originalPatternCount:    patternPointers.length,
        originalInstrumentCount: 0,
      },
    });
  };
  /** A one-row empty grid pattern for a trackstep line that plays no pattern; it lasts `ticks` pattern ticks. */
  const pushEmptyStep = (stepIdx: number, ticks: number): void => {
    channelOffsetMaps.push(Array.from({ length: NUM_CHANNELS }, () => [-1]));
    gridSteps.push(stepIdx);
    stepJiffiesPerTick.push(((walkSpeed + 1) * 50) / walkRateHz);
    gridRowTicks.push([0]);
    gridChannelRowTicks.push(Array.from({ length: NUM_CHANNELS }, () => [0]));
    rowDecoderTicks.push([0]);
    stepTicks.push(ticks);
    gridStacks.push(new Map());
    gridStackOffsets.push([]);
    gridRepeats.push([]);
    pushGridPattern(Array.from({ length: NUM_CHANNELS }, () => [emptyTFMXCell()]));
  };

  for (const { stepIndex: stepIdx } of nativeTracksteps) {
    const stepOff = trackstepOff + stepIdx * TFMX_TRACKSTEP_ENTRY_SIZE;

    // Check for $EFFE command line (no track data — the entire line is a command)
    const firstWord = (buf[stepOff] << 8) | buf[stepOff + 1];
    if (firstWord === 0xEFFE) {
      const cmd = (buf[stepOff + 2] << 8) | buf[stepOff + 3];
      if (cmd === 0x0000) continue; // EFFE0000 = stop player
      if (cmd === 0x0002) {
        walkSpeed = (buf[stepOff + 4] << 8) | buf[stepOff + 5];
        let arg2 = 0x81ff & ((buf[stepOff + 6] << 8) | buf[stepOff + 7]);
        if (arg2 !== 0 && arg2 < 0x200) {
          if (arg2 < 32) arg2 = 125;
          walkRateHz = arg2 / 256;
        }
      }
      if (cmd === 0x0003) walkRateHz = tfmxSevenVoiceRate((buf[stepOff + 6] << 8) | buf[stepOff + 7], walkRateHz);
      // EFFE0001 = loop section, EFFE0002 = set tempo, EFFE0003/0004 = volume fade
      // A command line takes no time and has no pattern rows. It still gets an (empty) grid pattern, so
      // the grid position is the trackstep line: the position the track step matrix and the decoder count.
      pushEmptyStep(stepIdx, 0);
      continue;
    }

    // Read voice assignments for this step
    const voicePatNums: number[] = [];

    for (let ch = 0; ch < NUM_CHANNELS; ch++) {
      const hi = buf[stepOff + ch * 2];
      if (hi === TFMX_TRACK_END || hi >= 0xFE) {
        // 0xFF = stop voice, 0xFE = stop voice indicated in low byte — no pattern
        voicePatNums.push(-1);
        carried[ch] = null;
      } else if (hi === TFMX_TRACK_HOLD) {
        // Hold: the track plays its pattern on from where the last step left it
        const c = carried[ch];
        if (c) c.from = visitsOf.get(stepIdx)?.[0].played[ch] ?? c.from;
        voicePatNums.push(c?.patNum ?? -1);
      } else {
        voicePatNums.push(hi);
        carried[ch] = { patNum: hi, from: 0 };
      }
    }

    // A step that stops every voice plays nothing: an empty pattern, so its position still counts.
    if (voicePatNums.every(v => v === -1)) { pushEmptyStep(stepIdx, 0); continue; }

    // Every column has its own rows (layoutRows): a row at each tick the column runs commands, on that tick, the way
    // the decoder runs it (tfmxCommandTicks), and a row on every ruler line. Columns of one step so differ in row
    // count, but a tick is the same height in every column: they all scroll at one speed and reach the step's
    // end together. Commands a voice runs on the same tick
    // (zero-time commands before a timed one) stack in that one row: the note comes from the note command,
    // the effects fill the row's effect columns in command order (stackTFMXCommands); more commands than a row
    // holds take further rows on the same tick. Every command keeps
    // its file offset (gridStacks), so an edit writes back the bytes of the commands it touched. Rows a voice
    // spends waiting are empty and not editable (offset -1). Loops and gotos are shown once, as written.
    //
    // A column is a Paula voice, not a trackstep track: the decoder sends a note to the voice its
    // command names (tfmxCommandVoice), so a track's pattern can play on any voice (Turrican's drum
    // patterns run on tracks 0-2 and play on voice 3). A command that names no voice (wait, loop,
    // end, ...) sits in the column of the voice its track last played, or will first play.
    //
    // The step ends on the first F0 any track reaches (TFMXDecoder::run: the track loop breaks there and
    // restarts on the new step in the same tick), so the grid holds only the commands that play in this
    // step: a track before the ending one still runs that tick, a track after it does not. A held track
    // shows its pattern from the tick it had reached.
    // `froms`: the tick each track has reached in its pattern when the pass starts (0 for a pattern the step starts).
    const layoutPass = (patNums: readonly number[], froms: readonly number[]): StepLayout => {
      const timings = patNums.map((patNum, t) => {
        if (patNum < 0 || !(patternPointers[patNum] > 0 && patternPointers[patNum] < buf.length)) return null;
        const from = froms[t];
        const timing = tfmxTrackTiming(buf, patternPointers, patternPointers[patNum], from + 4096);
        if (from === 0) return { ...timing, voice: -1 };
        // The voice a held track last named before this step.
        let voice = -1;
        for (let i = 0; i + 1 < timing.runs.length && timing.runs[i + 1] < from; i += 2) {
          const named = tfmxCommandVoice(buf, timing.runs[i], sevenVoice);
          if (named >= 0) voice = named;
        }
        const firstTick = new Map<number, number>();
        for (const [offset, tick] of timing.firstTick) if (tick >= from) firstTick.set(offset, tick - from);
        const runs: number[] = [];
        let held: readonly [number, number] | undefined; // the command whose wait reaches into this step: [offset, tick]
        for (let i = 0; i + 1 < timing.runs.length; i += 2) {
          if (timing.runs[i + 1] >= from) runs.push(timing.runs[i], timing.runs[i + 1] - from);
          else if (tfmxCommandTicks(buf, timing.runs[i]) > 0) held = [timing.runs[i], timing.runs[i + 1] - from];
        }
        return { endTick: timing.endTick >= from ? timing.endTick - from : -1, firstTick, runs, voice, held, endless: timing.endless };
      });
      const ends = timings.map((t) => t?.endTick ?? -1).filter((t) => t >= 0);
      const endTick = ends.length > 0 ? Math.min(...ends) : Infinity;
      const endTrack = timings.findIndex((t) => t?.endTick === endTick);
      const voiceTicks: Map<number, DecodedTFMXCommand[]>[] = Array.from({ length: NUM_CHANNELS }, () => new Map());
      const waitBefore = new Map<number, number>();
      let lastTick = 0;
      // Each track's commands on the ticks the decoder reads them (tfmxTrackTiming.runs): a loop (F1) or jump
      // (F2/F8) plays its commands again, so they are laid out again, pass by pass, to the step's end. A later pass
      // is a copy of the same stored command (loopCopies): shown like the first, an edit of any copy writes that one command.
      // A step no track ends is laid out to the last tick a command first runs. There every track has stopped, and
      // the song is over, or loops for ever: the decoder sees that on the tick after and starts the song again
      // (TFMXDecoder::run, countInfinite), so such a step has that one tick more (mdat.gemz-gemz4, mdat.turrican aliens).
      const columns = patNums.map((_, track) => track);
      const endless = timings.some((t) => t?.endless);
      const lastFirst = Math.max(0, ...timings.flatMap((t) => (t ? [...t.firstTick.values()] : []))) + (endless ? 1 : 0);
      for (let track = 0; track < NUM_CHANNELS; track++) {
        const patNum = patNums[track] ?? -1;
        const timing = timings[track];
        if (!timing || patNum < 0 || patNum >= decodedPatterns.length) continue;
        let column = timing.voice;
        if (column < 0) {
          column = track;
          for (const cmd of decodedPatterns[patNum]) {
            const first = tfmxCommandVoice(buf, cmd.fileOffset, sevenVoice);
            if (first >= 0) { column = first; break; }
          }
        }
        columns[track] = column;
        const seen = new Set<number>();
        let timed = -1;
        for (let i = 0; i + 1 < timing.runs.length; i += 2) {
          const offset = timing.runs[i], tick = timing.runs[i + 1];
          if (tick > endTick || (tick === endTick && track > endTrack) || (endTrack < 0 && tick > lastFirst)) break;
          const voice = tfmxCommandVoice(buf, offset, sevenVoice);
          if (voice >= 0) column = voice;
          // A jump to bytes no pattern holds has no decoded command: nothing is shown for it.
          const stored = commandAt.get(offset);
          if (stored) {
            const cmd = seen.has(offset) ? { ...stored } : stored;
            if (cmd !== stored) loopCopies.add(cmd);
            seen.add(offset);
            const byTick = voiceTicks[column];
            const at = byTick.get(tick);
            if (at) at.push(cmd); else byTick.set(tick, [cmd]);
            lastTick = Math.max(lastTick, tick);
            if (!waitBefore.has(offset)) waitBefore.set(offset, timed);
          }
          if (tfmxCommandTicks(buf, offset) > 0) timed = offset;
        }
      }
      const stepLen = endTrack >= 0 ? endTick : (endless ? lastFirst : lastTick) + 1;
      return { voiceTicks, lastTick, timings, stepLen, waitBefore, endTick, endTrack, columns };
    };
    // Its rows are laid out below, when the whole song is known.
    const pushPass = (layout: StepLayout): { pattern: number; offsets: Set<number> } => {
      const pattern = trackerPatterns.length;
      stepLayouts[pattern] = layout;
      pushEmptyStep(stepIdx, layout.stepLen);
      return { pattern, offsets: passOffsets(layout) };
    };
    const ownFroms = voicePatNums.map((_, t) => carried[t]?.from ?? 0);
    const own = layoutPass(voicePatNums, ownFroms);
    const { endTick, endTrack } = own;
    for (let track = 0; track < NUM_CHANNELS; track++) {
      const c = carried[track];
      if (c && endTrack >= 0) c.from += endTick + (track < endTrack ? 1 : 0);
    }

    // A step EFFE 0001 plays again shows a later pass in a grid pattern of its own when a held track plays commands
    // there that no pattern of the step holds (owner 2026-12-24). It comes straight after the step's first pattern.
    const shown = [pushPass(own)];
    const patternOfPass = new Map([[`${voicePatNums}|${ownFroms}`, shown[0].pattern]]);
    for (const [i, visit] of (visitsOf.get(stepIdx) ?? []).entries()) {
      if (i === 0) { passPattern.set(visit, shown[0].pattern); continue; }
      const holds = voicePatNums.map((_, t) => buf[stepOff + t * 2] === TFMX_TRACK_HOLD);
      const patNums = voicePatNums.map((patNum, t) => (holds[t] ? visit.patterns[t] : patNum));
      const froms = patNums.map((patNum, t) => (holds[t] && patNum >= 0 ? visit.played[t] : 0));
      const key = `${patNums}|${froms}`;
      let pattern = patternOfPass.get(key);
      if (pattern === undefined) {
        const layout = layoutPass(patNums, froms), offsets = passOffsets(layout);
        let at = shown.find((pass) => [...offsets].every((offset) => pass.offsets.has(offset)));
        if (!at) { at = pushPass(layout); shown.push(at); extraPasses.add(at.pattern); }
        patternOfPass.set(key, pattern = at.pattern);
      }
      passPattern.set(visit, pattern);
    }
  }

  // Ensure at least one pattern. A slot that is only a stop command plays nothing and takes no time.
  if (trackerPatterns.length === 0) pushEmptyStep(nativeTracksteps[0]?.stepIndex ?? -1, 0);

  // The rows of every column over the whole song (placeTFMXRows). A step that takes no time is drawn one row high.
  const placeRows = (unit: number, mode: TFMXRowMode) => {
    const starts: number[] = [];
    let total = 0;
    trackerPatterns.forEach((_, p) => { starts.push(total); total += stepLayouts[p] && stepTicks[p] || unit; });
    const placed: TFMXPlacedRow[][][] = trackerPatterns.map(() => Array.from({ length: NUM_CHANNELS }, () => []));
    for (let ch = 0; ch < NUM_CHANNELS; ch++) {
      const cmds: TFMXColumnCommand[] = [];
      stepLayouts.forEach((layout, pattern) => {
        for (const [tick, onTick] of [...layout.voiceTicks[ch]].sort((a, b) => a[0] - b[0])) {
          // A command is in a cell once: a loop of no length reads it again, and two tracks can play one pattern on
          // one voice (mdat.oxxonians step 47, tracks 0 and 4). Both are the same bytes of the file.
          onTick.forEach((cmd, i) => {
            if (onTick.findIndex((c) => c.fileOffset === cmd.fileOffset) === i) cmds.push({ cmd, at: starts[pattern] + tick, pattern });
          });
        }
      });
      const rows = placeTFMXRows(cmds, starts, total, unit, mode);
      if (!rows) return null;
      rows.forEach(([from, row], r) => {
        const own = cmds.slice(from, rows[r + 1]?.[0]);
        const start = starts[own[0].pattern], top = row - start, tick = Math.floor(top);
        placed[own[0].pattern][ch].push({ tick, top, cmds: own.map((c) => c.cmd), delays: own.map((c) => c.at - start - tick) });
      });
    }
    return placed;
  };
  // Commands denser than a cell holds per row, or a step shorter than a row, need rows further apart: a shorter unit,
  // first one that scrolls no faster than a module at speed 3 (tfmxRulerUnit), and faster only when nothing else fits.
  // A unit below one tick draws the commands of one tick in rows below each other (mdat.masterblazer race, song 4).
  const units = Array.from({ length: ticksPerRow }, (_, i) => ticksPerRow - i).filter((unit) => ticksPerRow % unit === 0);
  const calm = units.filter((unit) => unit === ticksPerRow || unit * tfmxJiffiesPerTick(walk) >= TFMX_ROW_JIFFIES / 2);
  let placed: ReturnType<typeof placeRows> = null;
  for (const [unit, mode] of [
    ...calm.map((u) => [u, 'exact'] as const), ...calm.map((u) => [u, 'late'] as const),
    ...[...units, 1 / 2, 1 / 4, 1 / 8].flatMap((u) => [[u, 'exact'], [u, 'late']] as const),
  ]) {
    placed = placeRows(unit, mode);
    if (placed) { ticksPerRow = unit; break; }
  }
  if (!placed) placed = placeRows(ticksPerRow = 1, 'any')!;
  const placedRows = placed;

  let hiddenStacks = 0;
  const gridChannelUsed: number[][][] = [];
  const gridChannelTops: number[][][] = [];
  stepLayouts.forEach((layout, p) => {
    const rows = layoutRows(layout, placedRows[p], ticksPerRow);
    gridChannelUsed[p] = rows.channelUsed;
    gridChannelTops[p] = rows.channelTops;
    trackerPatterns[p].channels.forEach((ch, c) => {
      ch.rows = rows.channelRows[c];
      ch.ownRows = rows.channelTicks[c].length;
      // Every row at its exact tick, so every column scrolls at the same speed (rowHeights.ts).
      ch.rowTops = rowTopsFromTicks(rows.channelTops[c], layout.stepLen || ticksPerRow, ticksPerRow);
    });
    trackerPatterns[p].length = rows.rowTicks.length;
    channelOffsetMaps[p] = rows.offsetMap;
    gridRowTicks[p] = rows.rowTicks;
    gridChannelRowTicks[p] = rows.channelTicks;
    rowDecoderTicks[p] = rows.decoderTicks;
    gridStacks[p] = rows.stacks;
    gridStackOffsets[p] = rows.stackOffsets;
    gridRepeats[p] = rows.repeats;
    hiddenStacks += rows.overflow;
  });

  // One text column per channel (owner 2026-12-23): placeTFMXRows keeps the command rows a row height apart, and only
  // an empty first row can lie on the text that runs on over the step's start. That row is not drawn (lane -1), and a
  // click there finds the text (rowAtUnits). A channel is as wide as its fullest row in the whole song, in every
  // pattern, so it never changes width while the song plays.
  for (let c = 0; c < NUM_CHANNELS; c++) {
    // In ticks, as drawn: a pattern without rowTops (even rows, an empty step) is drawn one row unit per row.
    const { lanes } = placeTextLanes(trackerPatterns.map((pattern, p) => {
      const ticks = gridChannelTops[p]?.[c] ?? [0], emptyFirst = !(channelOffsetMaps[p]?.[c]?.[0] >= 0);
      return pattern.channels[c].rowTops
        ? { ticks, end: Math.max(stepTicks[p] || ticksPerRow, ticks[ticks.length - 1]), emptyFirst }
        : { ticks: ticks.map((_, row) => row * ticksPerRow), end: ticks.length * ticksPerRow, emptyFirst };
    }), ticksPerRow);
    const channelCols = Math.max(1, ...gridChannelUsed.flatMap((used) => used[c]));
    const hidesRows = lanes.some((rows) => rows[0] < 0);
    trackerPatterns.forEach((pattern, p) => {
      const ch = pattern.channels[c];
      ch.rowLanes = hidesRows ? lanes[p] : undefined;
      if (channelCols > 1) ch.channelMeta = { importedFromMOD: false, ...ch.channelMeta, effectCols: channelCols };
    });
  }

  // Build TFMX timing table: cumulative 50 Hz jiffies -> (patternIndex, row), in playing order: every pass of a step
  // the song walk makes (EFFE 0001 plays steps again) stands at its own time, so a step's first entry is its first pass.
  // A row's time is its pass's start plus its decoder tick (rowDecoderTicks). A command line takes no time: no entry.
  const tfmxTimingTable: { patternIndex: number; row: number; cumulativeJiffies: number }[] = [];
  const exact = (jiffies: number) => Math.round(jiffies * 1e6) / 1e6; // drops the float residue, so times never step back
  let cumulativeJiffies = 0;
  for (const visit of walk.visits) {
    const patIdx = passPattern.get(visit);
    if (patIdx !== undefined && visit.ticks > 0) {
      const perTick = (visit.seconds * 50) / visit.ticks;
      rowDecoderTicks[patIdx].forEach((tick, row) => {
        tfmxTimingTable.push({ patternIndex: patIdx, row, cumulativeJiffies: exact(cumulativeJiffies + Math.min(tick, visit.ticks) * perTick) });
      });
    }
    cumulativeJiffies = exact(cumulativeJiffies + visit.seconds * 50);
  }
  // Steps behind the last one the song plays stand after its end.
  const lastPlayed = tfmxTimingTable.reduce((last, entry) => Math.max(last, entry.patternIndex), -1);
  for (let patIdx = lastPlayed + 1; patIdx < trackerPatterns.length; patIdx++) {
    if (stepTicks[patIdx] === 0) continue;
    const perTick = stepJiffiesPerTick[patIdx] ?? 1;
    rowDecoderTicks[patIdx].forEach((tick, row) => {
      tfmxTimingTable.push({ patternIndex: patIdx, row, cumulativeJiffies: cumulativeJiffies + tick * perTick });
    });
    cumulativeJiffies += stepTicks[patIdx] * perTick;
  }

  // 8. Determine initial BPM/speed from tempo value
  // TFMX timing doesn't map directly to tracker BPM (commands have per-note waits).
  // Use 125 BPM / speed 6 as defaults for reasonable pattern scrolling.
  // CIA mode (tempo >= 16) uses tempo as BPM-like value × 2.5/24.
  let initialBPM   = 125;
  let initialSpeed = 6;
  if (tempo > 15) {
    initialBPM = Math.round(tempo * 2.5 / 24) || 125;
  } else if (tempo > 0) {
    // VBlank mode: keep standard 125 BPM, adjust speed for approximate pace
    initialBPM = 125;
    initialSpeed = Math.max(3, Math.min(8, tempo + 1));
  }

  // 9. Extract instrument data from the macro table
  const instruments: InstrumentConfig[] = [];
  const macros: TFMXMacro[] = [];
  const MAX_INSTRUMENTS = 128;
  const MACRO_ENTRY_SIZE = 4; // macro pointer table has u32BE entries

  // Count macros by iterating the pointer table and stopping at invalid entries
  // (matches NostalgicPlayer approach — packed modules can have trackstep before macros)
  for (let i = 0; i < MAX_INSTRUMENTS; i++) {
    const ptrOff = macroPtrTable + i * MACRO_ENTRY_SIZE;
    if (ptrOff + MACRO_ENTRY_SIZE > buf.length) break;
    const macroAddr = u32BE(buf, ptrOff);
    if (macroAddr === 0 || macroAddr >= buf.length) continue;
    if (macroAddr >= 0xFF000000) break; // end of table marker
    if ((macroAddr & 3) !== 0) break; // misaligned = end of valid entries

    // Read up to 64 bytes of macro data for display
    const macroDataSize = 64;
    const volModSeqData = new Uint8Array(macroDataSize);
    const sndModSeqData = new Uint8Array(macroDataSize);
    const maxRead = Math.min(macroDataSize, buf.length - macroAddr);
    for (let b = 0; b < maxRead; b++) volModSeqData[b] = buf[macroAddr + b];

    // Check if macro data is all zeros (empty slot)
    let nonZero = false;
    for (let b = 0; b < maxRead; b++) {
      if (volModSeqData[b] !== 0) { nonZero = true; break; }
    }
    if (!nonZero) continue;

    // Decode the full 4-byte command stream for the macro editor
    macros.push(decodeTFMXMacro(buf, macroAddr, i));

    const tfmxConfig: TFMXConfig = {
      sndSeqsCount: 1,
      sndModSeqData,
      volModSeqData,
      sampleCount: 0,
      sampleHeaders: new Uint8Array(0),
      sampleData: new Uint8Array(0),
    };

    const uadeChipRam: UADEChipRamInfo = {
      moduleBase: 0,
      moduleSize: buf.length,
      instrBase: macroAddr,
      instrSize: macroDataSize,
      sections: {
        macroPtrTable,
        patPtrTable,
      },
    };

    instruments.push({
      id: i + 1,
      name: '',
      type: 'synth' as const,
      synthType: 'TFMXSynth' as const,
      tfmx: tfmxConfig,
      uadeChipRam,
      effects: [],
      volume: 64,
      pan: 0,
      // Index into tfmxNative.macros for the macro editor
      metadata: { tfmxMacroIndex: i },
    } as InstrumentConfig);
  }

  /** One command word from a cell, over the word stored there: what the edit does not change (detune, flags) stays. */
  const encodeSingle = (cell: TrackerCell, stored: Uint8Array | undefined, channel?: number): Uint8Array => encodeOverLoaded({
    ...uadePatternLayout, encodeOverStored: undefined,
    encodeCell: (c) => channel === undefined ? encodeTFMXCell(c) : tfmxSetCommandVoice(encodeTFMXCell(c), channel, sevenVoice),
  }, cell, stored);

  // The 4 bytes of one command of a stacked row, from the row's cell. A command the edit did not touch keeps its
  // stored bytes; the cell view does not invert them.
  const stackEntryBytes = (entry: TFMXStackEntry, cell: TrackerCell, channel: number): { bytes: Uint8Array; same: boolean } => {
    const view: TrackerCell = { ...entry.cell };
    const at = (slot: number, typ: number): number | null => (cell[EFFECT_SLOTS[slot][0]] ?? 0) === typ ? cell[EFFECT_SLOTS[slot][1]] ?? 0 : null;
    if (entry.primary) { view.note = cell.note; view.instrument = cell.instrument; view.volume = cell.volume; }
    else if (entry.shown.length === 3) {
      // A second note: its columns cleared or retyped as another command take the note away.
      const note = at(entry.shown[0], TFMX_NOTE_EFFTYP), macro = at(entry.shown[1], TFMX_MACRO_EFFTYP), volume = at(entry.shown[2], TFMX_VOLUME_EFFTYP);
      view.note = note === null ? 0 : tfmxNoteToXM(note);
      view.instrument = note === null ? 0 : (macro ?? 0) + 1;
      view.volume = note === null ? 0 : Math.min(15, volume ?? 0) * 4;
    } else if (entry.shown.length === 1 && at(entry.shown[0], TFMX_KEYUP_EFFTYP) === null) {
      // A key-up retyped: the command the column now holds.
      view.note = 0;
      view.effTyp = cell[EFFECT_SLOTS[entry.shown[0]][0]] ?? 0; view.eff = cell[EFFECT_SLOTS[entry.shown[0]][1]] ?? 0;
    }
    entry.slots.forEach((slot, pair) => {
      if (slot >= 0) Object.assign(view, { [EFFECT_SLOTS[pair][0]]: cell[EFFECT_SLOTS[slot][0]] ?? 0, [EFFECT_SLOTS[pair][1]]: cell[EFFECT_SLOTS[slot][1]] ?? 0 });
    });
    const same = STACK_FIELDS.every((k) => (view[k] ?? 0) === (entry.cell[k] ?? 0));
    const stored = buf.subarray(entry.fileOffset, entry.fileOffset + 4);
    return { bytes: same ? stored : encodeSingle(view, stored, channel), same };
  };
  // The bytes of every command word of a stacked row, by file offset. A word the row runs twice (a loop within the tick,
  // mdat.rocknroll) has two entries: the edited one wins.
  const stackWrites = (stack: readonly TFMXStackEntry[], cell: TrackerCell, channel: number): { writes: Map<number, Uint8Array>; refusal: string | null } => {
    let refusal: string | null = null;
    const writes = new Map<number, Uint8Array>();
    for (const entry of stack) {
      const { bytes, same } = stackEntryBytes(entry, cell, channel);
      if (!same || !writes.has(entry.fileOffset)) writes.set(entry.fileOffset, bytes);
    }
    // An edited delay moves its tick group: the wait that ends on the group takes the difference, the group's
    // own wait gives it back, so every later command keeps its tick. A move no wait byte can hold is not written, and `refusal` says so.
    for (const entry of stack) {
      if (entry.delaySlot < 0) continue;
      const [typ, par] = EFFECT_SLOTS[entry.delaySlot];
      const delta = (cell[typ] === TFMX_DELAY_EFFTYP ? (cell[par] ?? 0) << 24 >> 24 : 0) - entry.delay;
      if (!delta) continue;
      // One command that waits before itself (a loop of one) cannot move alone: its next passes would move too.
      if (entry.moveFrom < 0 || entry.moveTo < 0 || entry.moveFrom === entry.moveTo) {
        refusal ??= 'no wait of its own comes before this command, so its delay cannot change';
        continue;
      }
      const waitAt = (cmd: number): number => cmd + (buf[cmd] === 0xF3 ? 1 : 3);
      // From the words written so far: two delays of one row can share a wait.
      const waitOf = (cmd: number): number => writes.get(cmd)?.[waitAt(cmd) - cmd] ?? buf[waitAt(cmd)];
      const before = waitOf(entry.moveFrom) + delta, own = waitOf(entry.moveTo) - delta;
      if (before < 0 || before > 255 || own < 0 || own > 255) {
        refusal ??= 'the waits around this command cannot take that delay';
        continue;
      }
      for (const [cmd, value] of [[entry.moveFrom, before], [entry.moveTo, own]]) {
        const word = Uint8Array.from(writes.get(cmd) ?? buf.subarray(cmd, cmd + 4));
        word[waitAt(cmd) - cmd] = value;
        writes.set(cmd, word);
      }
    }
    return { writes, refusal };
  };

  // The command that holds a track over a tick of a grid pattern, or ends the step on it: of the track that plays the
  // column at that moment, else of the column's own track, else of any track still running.
  const commandCovering: UADEPatternLayout['commandCovering'] = (pattern, tick, channel) => {
    const layout = stepLayouts[pattern];
    if (!layout) return undefined;
    const { timings, endTick, endTrack, columns } = layout;
    let best: { offset: number; tick: number; ticks: number; commandsOnTick: number } | undefined, bestRank = 3;
    timings.forEach((timing, track) => {
      if (!timing || tick > endTick || (tick === endTick && track > endTrack)) return;
      let column = columns[track], commandsOnTick = 0;
      let at: readonly [number, number] | undefined = timing.held;
      for (let i = 0; i + 1 < timing.runs.length && timing.runs[i + 1] <= tick; i += 2) {
        const offset = timing.runs[i];
        const voice = tfmxCommandVoice(buf, offset, sevenVoice);
        if (voice >= 0) column = voice;
        if (timing.runs[i + 1] === tick) commandsOnTick++;
        if (tfmxCommandTicks(buf, offset) > 0 || (track === endTrack && buf[offset] === 0xF0)) at = [offset, timing.runs[i + 1]];
      }
      if (!at) return;
      const ticks = tfmxCommandTicks(buf, at[0]);
      if (at[1] + Math.max(1, ticks) <= tick) return;
      const rank = column === channel ? 0 : track === channel ? 1 : 2;
      if (rank < bestRank) { bestRank = rank; best = { offset: at[0], tick: at[1], ticks, commandsOnTick }; }
    });
    return best;
  };

  // 10. Build uadePatternLayout for chip RAM editing
  const uadePatternLayout: UADEPatternLayout = {
    formatId: 'tfmx',
    patternDataFileOffset: patPtrTable, // not used directly (getCellFileOffset overrides)
    bytesPerCell: 4,
    rowsPerPattern: 1, // variable per pattern
    numChannels: NUM_CHANNELS,
    numPatterns: trackerPatterns.length,
    moduleSize: buf.length,
    // The column a cell sits in is the voice the decoder plays it on (grid columns = decoder voices).
    encodeOverStored: true, // a row of several commands keeps its own bytes (stackWrites); a single command is written over the stored one
    encodeCell: (cell, stored, channel, pattern, row) => {
      const stack = channel !== undefined && pattern !== undefined && row !== undefined
        ? gridStacks[pattern]?.get(row * NUM_CHANNELS + channel) : undefined;
      if (!stack || channel === undefined) {
        return encodeSingle(cell, stored, channel);
      }
      // A stacked row (several commands of one voice on one tick): each command gets back its own part of the
      // row. This writes the commands stored back to back from the row's first one; extraCellRuns writes the rest.
      const { writes } = stackWrites(stack, cell, channel);
      const out: number[] = [];
      for (let at = stack[0].fileOffset; writes.has(at); at += 4) out.push(...writes.get(at)!);
      return Uint8Array.from(out);
    },
    extraCellRuns: (pattern, row, channel, cell) => {
      const stack = gridStacks[pattern]?.get(row * NUM_CHANNELS + channel) ?? [];
      if (!stack.length) return [];
      const { writes } = stackWrites(stack, cell, channel);
      for (let at = stack[0].fileOffset; writes.delete(at); at += 4);
      return [...writes].map(([offset, bytes]) => ({ offset, bytes }));
    },
    // Writes nothing itself: says why a delay edit has no byte to change. Clearing the whole cell takes its commands away and leaves the timing.
    effectPatches: (pattern, row, channel, cell) => {
      const stack = gridStacks[pattern]?.get(row * NUM_CHANNELS + channel) ?? [];
      const empty = !cell.note && !cell.instrument && !cell.volume && EFFECT_SLOTS.every(([typ, par]) => !cell[typ] && !cell[par]);
      const added = EFFECT_SLOTS.some(([typ], slot) => cell[typ] === TFMX_DELAY_EFFTYP && !stack.some((e) => e.delaySlot === slot));
      const refusal = empty ? null : added ? 'a delay cannot be added to this row' : stackWrites(stack, cell, channel).refusal;
      return { patches: [], noteUnchanged: false, refusal };
    },
    commandCovering,
    // A row a track waits through: the wait is split there (insertTFMXCommand). The tick is this layout's; `module` may
    // have grown since, so the command that covers it is looked up in the module as it is now.
    growCell: (module, pattern, row, channel, cell) => {
      if (h !== 0) return 'the module is packed in one file with its samples';
      const tick = gridChannelRowTicks[pattern]?.[channel]?.[row];
      if (tick === undefined) return 'the row is past the end of the step';
      const word = tfmxSetCommandVoice(encodeTFMXCell({ ...cell, period: undefined, pan: undefined, cutoff: undefined }), channel, sevenVoice);
      if (tfmxCommandVoice(word, 0, sevenVoice) !== channel) return 'only a note, a key-up, a vibrato or an envelope can start on a row of its own';
      const { uadePatternLayout: now, tfmxNative: native } = parseTFMXFile(module.slice().buffer as ArrayBuffer, filename, subsong);
      const covering = now?.commandCovering?.(pattern, tick, channel);
      if (!covering || !native) return 'no track of this step still runs there';
      return insertTFMXCommand(module, { trackstepOffset: trackstepOff, patternPointerTable: patPtrTable, patternPointers: native.patternPointers, songStarts, songEnds }, covering, tick, word);
    },
    decodeCell: (raw: Uint8Array): TrackerCell => {
      const b0 = raw[0], b1 = raw[1], b2 = raw[2], b3 = raw[3];

      // Byte-exact carriers: the note is a clamped table lookup, the relative volume nibble
      // is scaled (b2>>4)*4 (lossy), and pattern/wait/detune bytes collapse into the narrow
      // XM effect view, so none of the 4 bytes invert. Stash all 4 in the invisible
      // period/pan/cutoff carriers; encodeTFMXCell reproduces them verbatim. Private to the
      // round-trip path — the grid loop pushes cmds[row].cell (built separately, no carriers),
      // so edited cells fall back to the canonical derivation.
      const carriers = { period: (b0 << 8) | b1, pan: b2, cutoff: b3 };

      if (b0 >= 0xF0) {
        // Pattern commands (F0=end, F1=loop, F3=wait, F5=key-up, etc.)
        if (b0 === 0xF5) return { note: 97, instrument: 0, volume: 0, effTyp: 0, eff: 0, effTyp2: 0, eff2: 0, ...carriers };
        if (b0 === 0xF0) return { note: 0, instrument: 0, volume: 0, effTyp: 0x0D, eff: 0, effTyp2: 0, eff2: 0, ...carriers };
        if (b0 === 0xF3) return { note: 0, instrument: 0, volume: 0, effTyp: b1 === 0 ? 0 : 0x0F, eff: b1 === 0 ? 0 : (b1 + 1), effTyp2: 0, eff2: 0, ...carriers };
        return { note: 0, instrument: 0, volume: 0, effTyp: tfmxCommandEffTyp(b0), eff: b1, effTyp2: 0, eff2: 0, ...carriers };
      }
      if (b0 >= 0xC0) {
        // Portamento
        const noteIdx = b0 & 0x3F;
        const xmNote = tfmxNoteToXM(noteIdx);
        return { note: xmNote, instrument: b1 > 0 ? b1 + 1 : 0, volume: ((b2 >> 4) & 0x0F) * 4, effTyp: 0x03, eff: b3, effTyp2: 0, eff2: 0, ...carriers };
      }
      // Note event (< 0xC0): < 0x80 = immediate, 0x80-0xBF = with wait
      const noteIdx = b0 & 0x3F;
      const xmNote = tfmxNoteToXM(noteIdx);
      const hasWait = (b0 & 0x80) !== 0;
      return {
        note: xmNote, instrument: b1 + 1, volume: ((b2 >> 4) & 0x0F) * 4,
        effTyp: hasWait ? 0x0F : 0, eff: hasWait ? b3 : 0,
        effTyp2: !hasWait && b3 !== 0 ? 0x0E : 0, eff2: !hasWait ? b3 : 0,
        ...carriers,
      };
    },
    getCellFileOffset: (pattern: number, row: number, channel: number): number => {
      if (pattern < 0 || pattern >= channelOffsetMaps.length) return -1;
      const map = channelOffsetMaps[pattern];
      if (channel < 0 || channel >= map.length) return -1;
      const offsets = map[channel];
      if (row < 0 || row >= offsets.length) return -1;
      return offsets[row];
    },
  };

  // 11. Build TFMXNativeData for the native editor
  const songName = (() => {
    const base = filename.split('/').pop() ?? filename;
    const lower = base.toLowerCase();
    for (const prefix of ['mdat.', 'tfmx.', 'tfx.']) {
      if (lower.startsWith(prefix)) return base.slice(prefix.length);
    }
    return base.replace(/\.[^/.]+$/, '');
  })();

  const tfmxNative: TFMXNativeData = {
    songName,
    textLines,
    songStarts,
    songEnds,
    songTempos,
    tracksteps: nativeTracksteps,
    patterns: nativePatterns,
    patternPointers,
    numVoices: NUM_CHANNELS,
    activeSubsong: clampedSong,
    firstStep,
    lastStep,
    macros,
    macroPointerTableOffset: macroPtrTable,
    trackstepOffset: trackstepOff,
    gridSteps,
    gridPasses: extraPasses.size === 0 ? undefined : walk.visits.map((visit, i) => {
      const start = walk.visits.slice(0, i).reduce((sum, v) => sum + v.seconds, 0);
      return { step: visit.step, pattern: passPattern.get(visit) ?? gridSteps.indexOf(visit.step), start, end: start + visit.seconds };
    }),
    gridRowTicks,
    gridTicksPerRow: ticksPerRow,
    gridDelays: gridStacks.map(stackDelays),
    gridDelayRows: gridStacks.map(stackDelayRows),
    gridChannelRowTicks,
    gridStepTicks: stepTicks,
    gridHiddenStacks: hiddenStacks,
    gridJiffiesPerTick: stepJiffiesPerTick,
    gridStackOffsets,
    gridRepeats,
    gridSharedOffsets: (() => {
      const count = new Map<number, number>();
      const add = (offset: number) => { if (offset >= 0) count.set(offset, (count.get(offset) ?? 0) + 1); };
      channelOffsetMaps.forEach((columns) => columns.forEach((rows) => rows.forEach(add)));
      gridStackOffsets.forEach((flat) => { for (let i = 0; i < flat.length; i += 3) add(flat[i]); });
      return [...count].filter(([, n]) => n > 1).map(([offset]) => offset);
    })(),
  };

  return {
    name:            songName,
    format:          'MOD' as TrackerFormat,
    patterns:        trackerPatterns,
    instruments,
    songPositions:   trackerPatterns.map((_, i) => i),
    songLength:      trackerPatterns.length,
    restartPosition: 0,
    numChannels:     NUM_CHANNELS,
    initialSpeed,
    initialBPM,
    linearPeriods:   false,
    uadePatternLayout,
    tfmxTimingTable,
    tfmxNative,
  };
}

/**
 * The TFMX layout of a song that holds no module (the New Song wizard's system
 * preset path): it names the format (formatId) so the native export router
 * reaches the TFMX serializer, which builds the module from the grid. The one
 * id literal and cell encoder the parser's own layout (parseTFMXFile) uses.
 */
export function emptyTFMXLayout(numChannels: number = NUM_CHANNELS): UADEPatternLayout {
  return {
    formatId: 'tfmx',
    patternDataFileOffset: 0,
    bytesPerCell: 4,
    rowsPerPattern: 1,
    numChannels,
    numPatterns: 0,
    moduleSize: 0,
    encodeCell: encodeTFMXCell,
  };
}
