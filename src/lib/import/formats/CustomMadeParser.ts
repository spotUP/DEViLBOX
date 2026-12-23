/**
 * CustomMadeParser.ts — Custom Made Amiga music format (cm.* / rk.* / rkb.*) native parser
 *
 * Custom Made (also known as Ron Klaren) is a 4-channel Amiga tracker format
 * created by Ivo Zoer and composed primarily by Ron Klaren. The module file
 * is a single-file compiled 68k Amiga executable.
 *
 * Detection (from UADE "CustomMade_v1.asm", DTP_Check2 routine):
 *   1. File size > 3000 bytes
 *   2. First word is one of:
 *        0x4EF9 (JMP absolute)
 *        0x4EB9 (JSR absolute)
 *        0x6000 (BRA.W)
 *      If 0x6000, then word at offset 4 must also be 0x6000; otherwise skip to More.
 *      If 0x4EF9 or 0x4EB9, then word at offset 6 must be 0x4EF9 (JMP).
 *   3. Scan bytes 8..407 (lea 8(A0),A1; lea 400(A1),A2) for the signature sequence:
 *        u32BE(off+0) == 0x42280030  (CLR.B $30(A0) — voice clear sequence)
 *        u32BE(off+4) == 0x42280031  (CLR.B $31(A0))
 *        u32BE(off+8) == 0x42280032  (CLR.B $32(A0))
 *      Scan advances 2 bytes at a time until the signature is found or A1 reaches A2.
 *
 * Prefixes: cm, rk, rkb
 * UADE eagleplayer.conf: CustomMade  prefixes=cm,rk,rkb
 *
 * Grid and instrument list follow CustomMade_v1.asm (the replayer UADE runs), rule by rule; proof is
 * src/engine/__tests__/customMadeTickExactUade.test.ts (per-tick period, retrigger, sample address and length).
 * Track grammar (parse at lbC0002E8, when the voice's duration counter is 0), checked in this order:
 *   80 nn            arpeggio table nn (12 bytes), then on          (lbC000304)
 *   81 note spd dur  portamento to note, no retrigger, ends the step (lbC000338)
 *   82 nn            instrument = SamplesInfo entry nn, then on      (lbC000374)
 *   83               song end                                         (lbC0003BC)
 *   84 nn            envelope speed, then on                          (lbC0003D8)
 *   85               song end                                         (lbC0003E6)
 *   any other byte with bit 7 set: track end (replay while the repeat counter is not 0, else next 12-byte list entry)
 *   note 00          sets the voice's note and period without a step, then parses on (lbC000444); not shown in the grid
 *   note dur         note step of ((dur << 2) - 1 as a byte) + 1 ticks, retrigger (lbC000466)
 * There is no other command byte, so the grid has no unknown bytes to mark.
 *
 * UADE handles actual audio playback. The grid is the module's own track bytes walked from the voice lists
 * (decodeCustomMadeGrid): cell = the HEARD note, track note byte + voice-list transpose baked in, plus the octaves a short
 * looped wave sounds above its period's name (8 bytes 4 octaves, 16 bytes 3, 32 bytes 2; audibleShift.ts) (owner decision 2026-12-17:
 * compiled driver with no editor, so there is no typed note to show; docs/FORMAT_TYPED_NOTE_GRID.md exception).
 * Edits write the heard note minus the cell's own transpose and wave octaves back to the byte; layout storeNote / playedNote map shared tracks.
 *
 * Reference:
 *   third-party/uade-3.05/amigasrc/players/wanted_team/CustomMade/CustomMade_v1.asm
 * Reference parsers: BenDaglishParser.ts, RonKlarenParser.ts
 */

import type { TrackerSong, TrackerFormat } from '@/engine/TrackerReplayer';
import type { InstrumentConfig } from '@/types';
import type { UADEPatternLayout } from '@/engine/uade/UADEPatternEncoder';
import { createSamplerInstrument } from './AmigaUtils';
import { RK_FX } from './commandStreamEffectGlyphs';
import { addCellEffect, effectEditPatches } from './cellEffectSlots';
import type { TrackerCell } from '@/types';
import { noteValueToPitch, pitchToNoteValue } from '@/lib/tracker/noteValue';
import { audibleShift } from '@/lib/amiga/audibleShift';

// ── Constants ───────────────────────────────────────────────────────────────

const MIN_FILE_SIZE = 3001; // file size must be > 3000

// Delitracker Custom magic: dword at offset 0 in all .cus / cust. / custom. files
const DELITRACKER_CUSTOM_MAGIC = 0x000003f3;

const DEFAULT_INSTRUMENTS = 8;

// ── Binary helpers ──────────────────────────────────────────────────────────

function u16BE(buf: Uint8Array, off: number): number {
  return ((buf[off] << 8) | buf[off + 1]) >>> 0;
}

function u32BE(buf: Uint8Array, off: number): number {
  return (
    ((buf[off] << 24) | (buf[off + 1] << 16) | (buf[off + 2] << 8) | buf[off + 3]) >>> 0
  );
}

// ── Format detection ────────────────────────────────────────────────────────

/**
 * Return true if the buffer is a Custom Made or Delitracker Custom format file.
 *
 * Two sub-formats are detected:
 *
 * 1. Delitracker Custom (.cus / cust. / custom.):
 *    - dword at offset 0 == 0x000003F3
 *    - file size > 3000 bytes
 *
 * 2. CustomMade (cm.* / rk.* / rkb.*) — 68k executable:
 *    - Passes the DTP_Check2 detection algorithm from CustomMade_v1.asm
 *    - First word is 0x4EF9 (JMP), 0x4EB9 (JSR), or 0x6000 (BRA.W)
 *    - Followed by secondary opcode validation
 *    - Voice-clear signature in bytes 8..407
 *
 * When `filename` is supplied and starts with a known prefix (cm., rk., rkb.)
 * only the CustomMade binary scan is attempted. For .cus / cust. extensions
 * only the Delitracker magic is checked. Without a filename both checks run.
 *
 * @param buffer    Raw file bytes
 * @param filename  Original filename (optional; used for prefix/extension check)
 */
export function isCustomMadeFormat(buffer: ArrayBuffer, filename?: string): boolean {
  const buf = new Uint8Array(buffer);

  if (buf.length <= MIN_FILE_SIZE - 1) return false;

  // ── Delitracker Custom check ──────────────────────────────────────────────
  // Files with .cus / .cust / custom. prefix use the Delitracker custom player.
  // They all share the magic value 0x000003F3 at offset 0.
  if (buf.length >= 4 && u32BE(buf, 0) === DELITRACKER_CUSTOM_MAGIC) {
    return true;
  }

  // ── CustomMade (cm./rk./rkb.) binary scan ────────────────────────────────
  if (filename !== undefined) {
    const base = (filename.split('/').pop() ?? filename).toLowerCase();
    const named = ['cm', 'rk', 'rkb'].some((x) => base.startsWith(`${x}.`) || base.endsWith(`.${x}`));
    if (!named) return false;
  }

  // Need at least 8 bytes for the header checks
  if (buf.length < 8) return false;

  const word0 = u16BE(buf, 0);

  // Entry point opcode must be JMP, JSR, or BRA.W
  const scanStart = 8;

  if (word0 === 0x4ef9 || word0 === 0x4eb9) {
    // JMP or JSR: word at offset 6 must be 0x4EF9 (JMP)
    if (u16BE(buf, 6) !== 0x4ef9) return false;
    // scanStart already set to 8
  } else if (word0 === 0x6000) {
    // BRA.W: word at offset 4 must also be 0x6000
    if (buf.length < 6) return false;
    if (u16BE(buf, 4) !== 0x6000) return false;
    // scanStart already set to 8
  } else {
    return false;
  }

  // Scan [scanStart .. scanStart+400) for the voice-clear signature
  // Signature: CLR.B $30(A0), CLR.B $31(A0), CLR.B $32(A0)
  // Encoded as: 0x42280030, 0x42280031, 0x42280032
  const scanEnd = scanStart + 400;
  if (buf.length < scanStart + 12) return false;

  const end = Math.min(scanEnd, buf.length - 12);
  for (let off = scanStart; off <= end; off += 2) {
    if (
      u32BE(buf, off + 0) === 0x42280030 &&
      u32BE(buf, off + 4) === 0x42280031 &&
      u32BE(buf, off + 8) === 0x42280032
    ) {
      return true;
    }
  }

  return false;
}

// ── Main parser ─────────────────────────────────────────────────────────────

/**
 * Parse a Custom Made module file into a TrackerSong.
 *
 * The format is a compiled 68k Amiga executable. This parser creates a
 * metadata-only TrackerSong with placeholder instruments. Actual audio
 * playback is always delegated to UADE.
 *
 * @param buffer   Raw file bytes (ArrayBuffer)
 * @param filename Original filename (used to derive module name)
 * @param subsong  The tune to draw, 0-based (SongsTab entry; the player's and UADE's number is one higher)
 */
export async function parseCustomMadeFile(
  buffer: ArrayBuffer,
  filename: string,
  subsong = 0,
): Promise<TrackerSong> {
  return readCustomMade(buffer, filename, subsong);
}

/** The synchronous parser (saved-song migration reads through it). */
export function readCustomMade(buffer: ArrayBuffer, filename: string, subsong: number): TrackerSong {
  if (!isCustomMadeFormat(buffer, filename)) {
    throw new Error('Not a Custom Made module');
  }

  const buf = new Uint8Array(buffer);

  // ── Module name from filename ─────────────────────────────────────────────

  const baseName = filename.split('/').pop() ?? filename;
  // Strip "cm.", "rk.", or "rkb." prefix (case-insensitive)
  const moduleName = baseName.replace(/^(cm|rk|rkb)\.|\.(cm|rk|rkb)$/i, '') || baseName;

  // ── Detect sub-variant ────────────────────────────────────────────────────

  const isDelitracker = buf.length >= 4 && u32BE(buf, 0) === DELITRACKER_CUSTOM_MAGIC;
  const word0 = u16BE(buf, 0);
  const isBRAVariant = word0 === 0x6000;
  const variantLabel = isDelitracker ? 'Delitracker Custom' : 'Custom Made';

  // ── Sample count extraction ───────────────────────────────────────────────
  //
  // Scan the binary for sample table structures. In the CustomMade format,
  // after the voice-clear signature there is typically a sample table with
  // 6 or 8-byte entries (offset + length per sample).
  //
  // For the Delitracker variant, scan for MOVE.W #n,Dn patterns that set
  // sample count, or count recognizable sample headers.

  let sampleCount = DEFAULT_INSTRUMENTS;
  const instruments: InstrumentConfig[] = [];

  try {
    if (isDelitracker) {
      // Delitracker Custom: scan for u16 sample count in the header area.
      // Look for MOVE.W immediate patterns that set sample counts.
      for (let off = 32; off < Math.min(buf.length - 4, 512); off += 2) {
        const op = u16BE(buf, off);
        // MOVE.W #imm,Dn ($303C = MOVE.W #imm,D0, $323C = MOVE.W #imm,D1, etc.)
        if ((op & 0xF1FF) === 0x303C) {
          const val = u16BE(buf, off + 2);
          if (val >= 1 && val <= 64) {
            sampleCount = val;
            break;
          }
        }
      }
    }
  } catch {
    // Binary scan failed — use defaults
  }

  // ── Note grid and instrument list decoded from the module's own replayer data ──

  // A tune past the SongsTab end has no data: the first tune is drawn (the player masks the number, it never checks it).
  const first = isDelitracker ? null : decodeCustomMadeGrid(buf);
  const tune = first && subsong > 0 && subsong < first.subsongs ? subsong : 0;
  const grid = tune > 0 ? decodeCustomMadeGrid(buf, tune) ?? first : first;
  const shown = grid === first ? 0 : tune;
  // One instrument per SamplesInfo entry, in table order, so a cell's `82 nn` number names the entry the player uses.
  // The wave is the entry's own sample (address, length in words); a one-shot entry does not loop (player sets length 1).
  for (const [i, ins] of (grid?.instruments ?? []).entries()) {
    const pcm = buf.slice(Math.max(0, ins.sample), Math.max(0, Math.min(buf.length, ins.sample + ins.words * 2)));
    // shortcut: the keyboard preview rate is the PAL C-2 rate, not measured per instrument; audio comes from UADE.
    const inst = createSamplerInstrument(i + 1, '', pcm, 64, 8287, 0, ins.oneShot ? 0 : pcm.length);
    const play = inst.metadata?.modPlayback;
    const shift = cmWaveShift(buf, ins);
    // A key plays the pitch of the cell with its name: a wave named by what is heard sounds that many semitones lower in the table.
    if (play && shift) play.relativeNote = -shift;
    instruments.push(inst);
  }
  if (instruments.length > 0) sampleCount = instruments.length;

  if (instruments.length === 0) {
    for (let i = 0; i < sampleCount; i++) {
      instruments.push({
        id: i + 1,
        name: '',
        type: 'synth' as const,
        synthType: 'Synth' as const,
        effects: [],
        volume: 0,
        pan: 0,
      } as InstrumentConfig);
    }
  }

  const totalRows = grid ? Math.max(64, ...grid.channels.map((c) => c.rows)) : 64;
  const numPatterns = Math.ceil(totalRows / 64);
  // The last pattern ends where the song pass ends, so the grid loops when the player restarts the song.
  const rowsIn = (p: number) => Math.min(64, totalRows - p * 64);
  const emptyCell = () => ({ note: 0, instrument: 0, volume: 0, effTyp: 0, eff: 0, effTyp2: 0, eff2: 0 });
  const eventAt = (pattern: number, row: number, channel: number) => grid?.channels[channel]?.events.get(pattern * 64 + row);
  // Heard note (byte + voice-list transpose); the instrument the player uses for the note (the voice's last stored $82,
  // on every note, as the replayer has no "keep previous" state to hide); the step's $80/$84 commands and a $81 portamento
  // speed as effects (Ron Klaren ids: same player family, same command bytes).
  const cellOf = (ev: CustomMadeEvent): TrackerCell => {
    const cell: TrackerCell = { ...emptyCell(), note: cmHeardNote(ev.byte, ev), instrument: ev.instrument };
    for (const f of ev.fx) addCellEffect(cell, f.typ, f.val);
    return cell;
  };

  const patterns = Array.from({ length: numPatterns }, (_, p) => ({
    id: `pattern-${p}`,
    name: `Pattern ${p}`,
    length: rowsIn(p),
    channels: Array.from({ length: 4 }, (_, ch) => ({
      id: `channel-${ch}`,
      name: `Channel ${ch + 1}`,
      muted: false,
      solo: false,
      collapsed: false,
      volume: 100,
      pan: ch === 0 || ch === 3 ? -50 : 50,
      instrumentId: null,
      color: null,
      // A step carries up to two commands ($80/$84 or $81): show both effect columns, the default shows one.
      channelMeta: { importedFromMOD: false, effectCols: 2 },
      rows: Array.from({ length: rowsIn(p) }, (_, r) => {
        const ev = eventAt(p, r, ch);
        return ev ? cellOf(ev) : emptyCell();
      }),
    })),
    importMetadata: {
      sourceFormat: 'MOD' as const,
      sourceFile: filename,
      importedAt: new Date().toISOString(),
      originalChannelCount: 4,
      originalPatternCount: numPatterns,
      originalInstrumentCount: sampleCount,
      variant: isDelitracker ? 'delitracker' : isBRAVariant ? 'bra' : 'jmp',
    },
  }));

  return {
    name: `${moduleName} [${variantLabel}]`,
    format: 'MOD' as TrackerFormat,
    patterns,
    instruments,
    songPositions: patterns.map((_, i) => i),
    songLength: numPatterns,
    restartPosition: 0,
    numChannels: 4,
    // The replayer runs 4 ticks per grid row (note duration byte * 4 ticks), at the CIA rate the module sets.
    initialSpeed: grid ? 4 : 6,
    initialBPM: grid?.bpm ?? 125,
    linearPeriods: false,
    // No decoded grid: the song opens in the scope view over the empty pattern (never a UADE scan guess); UADE plays it.
    ...(grid ? {} : { gridUnmatchedReason: isDelitracker
      ? 'a Delitracker Custom module: its pattern data is not decoded'
      : 'the replayer tables (song list, period table) were not found in the module' }),
    uadeEditableFileData: buffer.slice(0) as ArrayBuffer,
    uadeEditableFileName: filename,
    // The decoded grid counts the player's own interrupts (CIA-A Timer A stays 0); without it there is no grid to follow.
    uadePlayerTickGrid: grid ? true : undefined,
    // The player restarts the song one tick after the pass ends (UADE log: hiscore, viking_child).
    uadePassTicks: grid ? grid.passTicks + 1 : undefined,
    // One tune per SongsTab entry; the player plays the one asked for and restarts it at its end (SongEndTest), it never
    // runs on into the next. The grid is this tune's, so a switch reopens the file (rebuild) and UADE is pinned to it;
    // UADE numbers the tunes from 1 (SubSongRange).
    ...(grid && grid.subsongs > 1 ? { uadeEditableSubsongs: { count: grid.subsongs, speeds: Array<number>(grid.subsongs).fill(4), start: shown, first: 1, rebuild: true } as { count: number; speeds: number[]; start: number; first: number } } : {}),
    uadePatternLayout: {
      formatId: 'customMade',
      patternDataFileOffset: 0,
      bytesPerCell: 1,
      rowsPerPattern: 64,
      numChannels: 4,
      numPatterns,
      moduleSize: buffer.byteLength,
      // A cell is its note byte in the track; track repeats and reused tracks share it.
      getCellFileOffset: (pattern: number, row: number, channel: number) => eventAt(pattern, row, channel)?.noteOffset ?? -1,
      // Cells hold the heard note; the stored field is the raw track byte, so a track shared at two transposes maps between them.
      storeNote: (pattern: number, row: number, channel: number, gridNote: number) => {
        const ev = eventAt(pattern, row, channel);
        const byte = ev ? cmTrackByte(gridNote, ev) : null;
        return byte === null ? null : { note: byte };
      },
      playedNote: (pattern: number, row: number, channel: number, stored: Partial<TrackerCell>) => {
        const ev = eventAt(pattern, row, channel);
        const note = ev && stored.note !== undefined ? cmHeardNote(stored.note, ev) : 0;
        return note || null;
      },
      propagateSharedCells: true,
      encodeOverStored: true,
      encodeCell: (_cell: TrackerCell, stored?: Uint8Array) => stored ?? new Uint8Array(1),
      insertNote: (bytes: Uint8Array, pattern: number, row: number, channel: number, cell: TrackerCell) => insertCustomMadeNote(bytes, channel, pattern * 64 + row, cell.note, shown),
      relayout: (module: Uint8Array) => readCustomMade(new Uint8Array(module).buffer, filename, subsong).uadePatternLayout,
      // Note, command argument and $82 instrument bytes are written back; a byte the step does not hold is refused (stream length).
      effectPatches: (pattern: number, row: number, channel: number, cell: TrackerCell) => {
        const ev = eventAt(pattern, row, channel);
        // A changed argument of an existing $80/$84/$81 command writes its byte; adding or removing a command is refused (stream length).
        const fx = ev ? effectEditPatches(cell, cellOf(ev), ev.fx) : null;
        const ins = ev ? customMadeInstrumentPatch(cell, cellOf(ev), ev.instAt) : null;
        const patches = [...(fx && !fx.refusal ? fx.patches : []), ...(ins && !ins.refusal ? ins.patches : [])];
        // The first refusal reason goes back with the patches; the store shows it and keeps the old cell.
        const refusal = fx?.refusal ?? ins?.refusal ?? null;
        if (!grid || !cell.note) return { patches, noteUnchanged: true, refusal };
        if (!ev) return { patches, noteUnchanged: false, refusal }; // a row inside a held note: layoutPatch hands it to insertNote
        const value = cmTrackByte(cell.note, ev);
        if (value === null) return { patches, noteUnchanged: true, refusal };
        return { patches: [...patches, [ev.noteOffset, value]], noteUnchanged: true, refusal };
      },
    } as UADEPatternLayout,
  };
}

// ── Grid decoder (CustomMade_v1.asm InitPlayer scan + per-voice track walk) ─

/** Replayer period-table index = track byte + voice-list transpose; index 24 is 1712 = C-0 (pitch 1). */
const CM_INDEX_C0 = 24;
type CmNaming = Pick<CustomMadeEvent, 'transpose' | 'shift'>;
/** The grid note a track byte sounds under a voice-list transpose and a wave (0 when the grid has no such note). */
const cmHeardNote = (byte: number, { transpose, shift }: CmNaming): number => pitchToNoteValue(byte + transpose + shift - CM_INDEX_C0 + 1);
/** Semitones a looped wave sounds above its period's name; 0 for a one-shot, a recorded sample and a flat (silent) wave. */
function cmWaveShift(buf: Uint8Array, { sample, words, oneShot }: CustomMadeGrid['instruments'][number]): number {
  if (oneShot || sample < 0) return 0;
  const wave = buf.subarray(sample, sample + words * 2);
  return wave.every((v) => v === wave[0]) ? 0 : Math.max(0, audibleShift(wave.length));
}
/** The track byte that sounds a grid note under a voice-list transpose and a wave; null when no byte 0..$7F does. */
function cmTrackByte(note: number, { transpose, shift }: CmNaming): number | null {
  const pitch = noteValueToPitch(note);
  const byte = pitch === null ? -1 : pitch - 1 + CM_INDEX_C0 - transpose - shift;
  return byte >= 0 && byte <= 0x7F ? byte : null;
}

interface CustomMadeEvent {
  noteOffset: number; byte: number; transpose: number; instrument: number;
  /** Semitones the instrument's wave sounds above its period's name (cmWaveShift): in the grid note only, never in the player's index. */
  shift: number;
  /** File offset of the argument of this step's own `82 xx` (instrument - 1), or -1 when the step carries none. */
  instAt: number;
  /** Step commands in stream order: $80 arpeggio table, $84 envelope speed, $81 portamento speed; `at` = the argument byte. */
  fx: Array<{ typ: number; at: number; val: number }>;
  durOffset: number; trackStart: number;
}
export interface CustomMadeGrid {
  channels: Array<{ rows: number; events: Map<number, CustomMadeEvent> }>;
  bpm: number;
  /** Player ticks of one song pass: the longest voice's first pass (the song ends once every voice has looped). */
  passTicks: number;
  /** Address the module is loaded at minus its file offset 0 (a file offset + base is a track pointer). */
  base: number;
  /** Every voice-list entry: where its track pointer sits in the file and the track it plays. */
  entries: Array<{ at: number; track: number }>;
  /** SamplesInfo entries in table order (instrument n = entry n-1): sample file offset, length in words, one-shot flag. */
  instruments: Array<{ sample: number; words: number; oneShot: boolean }>;
  /** SongsTab entries (16 bytes each) up to the first long `xxDFF0A0` (CustomMade_v1.asm Find / NoMore). */
  subsongs: number;
}

const MAX_GRID_ROWS = 64 * 256;

function s16(buf: Uint8Array, off: number): number {
  const v = u16BE(buf, off);
  return v < 0x8000 ? v : v - 0x10000;
}

/**
 * One subsong (0-based; InitSound takes SongsTab + (SndNum-1)*16) of a cm./rk. module as per-voice note events, or null
 * when the replayer tables are not found or the module has no such subsong.
 */
export function decodeCustomMadeGrid(buf: Uint8Array, subsong = 0): CustomMadeGrid | null {
  const len = buf.length;
  let origin: number | null = null;
  let songsTab = -1;
  let ptoff = 0;
  let timer = 0;
  let a3: number | null = null;
  let a4: number | null = null;
  let periodTab = -1;
  let samplesInfo = -1;
  let a0 = 0;
  for (let it = 0; it < 0x800 && a0 + 4 <= len; it++) {
    const l = u32BE(buf, a0);
    if (l === 0x48e7f8fc || l === 0x48e7fffe) {
      if (a3 !== null && origin === null) origin = a3 - a0;
      for (let k = 0; k <= 20 && a0 + 2 <= len; k++) {
        const w = u16BE(buf, a0);
        a0 += 2;
        if (w === 0x41fa) { songsTab = a0 + s16(buf, a0); break; }
      }
    } else if (l === 0xe94847f0) {
      ptoff = s16(buf, a0 + 4);
    } else if (l === 0x00bfd500 && a0 >= 1 && a0 + 34 <= len) {
      timer = (buf[a0 - 1] << 8) | buf[a0 + 7];
      if (u16BE(buf, a0 + 20) !== 0x4e71) {
        if (u16BE(buf, a0 + 28) === 0x21fc) a3 = u32BE(buf, a0 + 30);
        else if (u16BE(buf, a0 + 32) === 0xc000) a3 = u32BE(buf, a0 + 22);
        else a3 = u32BE(buf, a0 + 32);
      }
    } else if (l === 0x42a8001c) {
      samplesInfo = a0 + 6 + s16(buf, a0 + 6); // CustomMade_v1.asm i_6
    } else if ((l === 0xe44843fa || l === 0xe448207b) && a4 !== null) {
      const at = a0 + 4 + s16(buf, a0 + 4);
      if (at >= 0 && at + 4 <= len && origin === null) origin = u32BE(buf, at) - a4;
    } else if (l === 0x48e700f0) {
      a4 = a0 + 6 + s16(buf, a0 + 6);
    }
    a0 += 2;
    // The module's own period table: the scan goes on behind it, as InitPlayer's does (all $800 steps).
    if (periodTab < 0 && a0 + 4 <= len && u32BE(buf, a0) === 0x1AC01940) periodTab = a0;
  }
  if (origin === null || songsTab < 0 || periodTab < 0) return null;
  songsTab += ptoff;
  if (songsTab < 0 || songsTab + 16 > len) return null;
  let subsongs = 0;
  while (songsTab + subsongs * 16 + 4 <= len && (u32BE(buf, songsTab + subsongs * 16) & 0xFFFFFF) !== 0xDFF0A0 && subsongs < 15) subsongs++;
  if (subsong < 0 || subsong >= Math.max(1, subsongs)) return null;
  songsTab += subsong * 16;
  if (songsTab + 16 > len) return null;
  const base = origin;

  const fileOff = (ptr: number) => ptr - base;

  // SamplesInfo: 32-byte entries; entry+0 points at a wave header (sample address long, length word), entry+8 is the
  // one-shot flag, and the list ends at the first entry whose long at +28 is not 0 (CustomMade_v1.asm NextSam).
  const instruments: CustomMadeGrid['instruments'] = [];
  for (let e = samplesInfo; e >= 0 && e + 32 <= len && u32BE(buf, e + 28) === 0 && instruments.length < 128; e += 32) {
    const wave = fileOff(u32BE(buf, e));
    if (wave < 0 || wave + 6 > len) break;
    instruments.push({ sample: fileOff(u32BE(buf, wave)), words: u16BE(buf, wave + 4), oneShot: buf[e + 8] !== 0 });
  }

  const shifts = instruments.map((ins) => cmWaveShift(buf, ins));

  const entries: CustomMadeGrid['entries'] = [];
  // Each voice loops its own list at the -1 marker; the song ends (UADE restarts it) once every voice has looped, i.e.
  // after the longest voice's first pass. Shorter voices are walked on through their loop up to that tick, so the grid
  // holds what plays there instead of empty rows (the_plague voice 2: 704 of 896 rows).
  const walkVoice = (voice: number, stopTick: number) => {
    const events = new Map<number, CustomMadeEvent>();
    const list = fileOff(u32BE(buf, songsTab + voice * 4));
    let tick = 0;
    if (list < 0 || list + 12 > len) return { rows: 0, events, firstPass: 0, stopTick: Infinity };
    let entry = list;
    // A voice starts on SamplesInfo entry 0 (lbC000036), so a note before the first `82 nn` plays instrument 1.
    let instrument = 1;
    let stopped = Infinity;
    let fx: CustomMadeEvent['fx'] = [];
    let instAt = -1;
    const add = (row: number, ev: Omit<CustomMadeEvent, 'fx' | 'transpose' | 'shift' | 'instrument' | 'trackStart' | 'instAt'>, transpose: number, trackStart: number) => {
      events.set(row, { ...ev, transpose, shift: shifts[instrument - 1] ?? 0, instrument, trackStart, fx, instAt });
      fx = [];
      instAt = -1;
    };
    // One pass over the voice list: each entry's track played (repeat) times, up to the -1 loop marker or a song-end command.
    let firstPass = -1;
    walk: for (;;) {
     // The list ends at an entry whose first byte is negative (lbC000408: TST.B (A4) / BPL).
     while (entry + 12 <= len && !(buf[entry] & 0x80)) {
      const track = fileOff(u32BE(buf, entry));
      const transpose = s16(buf, entry + 6);
      if (firstPass < 0) entries.push({ at: entry, track });
      // The voice's counter is the repeat word - 1 as a 16-bit word, replayed while not 0: a word of 0 gives 65536 plays.
      // Only the first entry of a list has $270F patched to $3E (lbC000036, NoIntro).
      let repeat = u16BE(buf, entry + 10);
      if (entry === list && repeat === 0x270F) repeat = 0x3E;
      repeat = ((repeat - 1) & 0xFFFF) + 1;
      if (track < 0 || track >= len) break;
      for (let rep = 0; rep < repeat; rep++) {
        let p = track;
        for (let guard = 0; guard < 0x10000; guard++) {
          if (tick / 4 >= MAX_GRID_ROWS || tick >= stopTick || p >= len) break walk;
          let b = buf[p];
          // A track may end on the file's last byte (the_plague voice 2); only a one-byte command fits there.
          if (p + 1 >= len && b !== 0x83 && b < 0x85) break walk;
          if (b === 0x80) { fx.push({ typ: RK_FX.arpeggio, at: p + 1, val: buf[p + 1] }); p += 2; b = buf[p]; }
          if (b === 0x81) {
            fx.push({ typ: 3, at: p + 2, val: buf[p + 2] }); // portamento speed as tone portamento
            add(tick / 4, { noteOffset: p + 1, byte: buf[p + 1], durOffset: p + 3 }, transpose, track);
            tick += ((buf[p + 3] * 4 - 1) & 0xFF) + 1;
            p += 4;
            continue;
          }
          if (b === 0x82) { instrument = buf[p + 1] + 1; instAt = p + 1; p += 2; b = buf[p]; }
          // $83 and $85 end the whole song (Back: SongEnd), not only this voice.
          if (b === 0x83) { stopped = tick; break walk; }
          if (b === 0x84) { fx.push({ typ: RK_FX.adsrSpeed, at: p + 1, val: buf[p + 1] }); p += 2; b = buf[p]; }
          if (b === 0x85) { stopped = tick; break walk; }
          if (b & 0x80) break; // track end
          const dur = buf[p + 1];
          if (dur !== 0) {
            add(tick / 4, { noteOffset: p, byte: b, durOffset: p + 1 }, transpose, track);
            tick += ((dur * 4 - 1) & 0xFF) + 1;
          }
          p += 2;
        }
      }
      entry += 12;
     }
      if (firstPass < 0) firstPass = tick;
      // Not at the -1 loop marker (list overrun), or a pass without a step: no loop to walk on.
      if (entry + 12 > len || tick === 0 || tick >= stopTick || stopTick === Infinity) break;
      entry = list;
    }
    return { rows: Math.ceil(Math.min(tick, stopTick) / 4), events, firstPass: firstPass < 0 ? tick : firstPass, stopTick: stopped };
  };
  const firstWalks = [0, 1, 2, 3].map((voice) => walkVoice(voice, Infinity));
  // One pass ends when every voice has looped, or earlier at the first $83/$85 any voice reaches.
  const passTicks = Math.min(Math.max(...firstWalks.map((w) => w.firstPass)), ...firstWalks.map((w) => w.stopTick));
  entries.length = 0;
  const channels = [0, 1, 2, 3].map((voice) => walkVoice(voice, passTicks));

  return {
    channels,
    bpm: timer > 0 ? Math.round(1773447 / timer) : 125,
    passTicks,
    base,
    entries,
    instruments,
    subsongs,
  };
}

/**
 * The byte patch for an instrument cell edit: the step's own `82 xx` argument takes instrument - 1. A step without one
 * (the instrument is carried over from an earlier step) cannot gain the command without changing the stream length.
 */
function customMadeInstrumentPatch(cell: TrackerCell, was: TrackerCell, instAt: number): { patches: Array<[number, number]>; refusal: string | null } {
  if (cell.instrument === was.instrument) return { patches: [], refusal: null };
  if (instAt < 0) return { patches: [], refusal: 'an instrument command cannot be added without changing the stream length' };
  if (!(cell.instrument >= 1 && cell.instrument <= 0x80)) return { patches: [], refusal: 'an instrument command cannot be removed without changing the stream length' };
  return { patches: [[instAt, cell.instrument - 1]], refusal: null };
}

/** File offset just past a track's terminator (the same walk as decodeCustomMadeGrid). */
function customMadeTrackEnd(buf: Uint8Array, start: number): number {
  let p = start;
  for (let guard = 0; guard < 0x10000 && p + 1 < buf.length; guard++) {
    let b = buf[p];
    if (b === 0x80) { p += 2; b = buf[p]; }
    if (b === 0x81) { p += 4; continue; }
    if (b === 0x82) { p += 2; b = buf[p]; }
    if (b === 0x83) return Math.min(buf.length, p + 1);
    if (b === 0x84) { p += 2; b = buf[p]; }
    if (b === 0x85 || (b & 0x80)) return Math.min(buf.length, p + 2);
    p += 2;
  }
  return buf.length;
}

/**
 * A note typed on a row inside a held note: the covering event is cut at that row and a new event for the rest of its length is written
 * behind it. The track grows by two bytes, so it is copied to the end of the module (pointers are absolute, nothing behind it moves) and
 * every voice-list entry that played the old track points at the copy. Returns null when the row has no covering event to cut.
 */
export function insertCustomMadeNote(bytes: Uint8Array, channel: number, row: number, note: number, subsong = 0): Uint8Array | null {
  const grid = decodeCustomMadeGrid(bytes, subsong);
  const ch = grid?.channels[channel];
  if (!grid || !ch || row >= ch.rows) return null;
  let r0 = row;
  while (r0 >= 0 && !ch.events.has(r0)) r0--;
  const ev = ch.events.get(r0);
  if (!ev || r0 === row) return null;
  const dur = bytes[ev.durOffset];
  const value = cmTrackByte(note, ev);
  if (value === null || dur > 63 || r0 + dur <= row) return null;
  const evEnd = ev.durOffset + 1;
  const trackEnd = customMadeTrackEnd(bytes, ev.trackStart);
  const copy = new Uint8Array(trackEnd - ev.trackStart + 2);
  copy.set(bytes.subarray(ev.trackStart, evEnd));
  copy[ev.durOffset - ev.trackStart] = row - r0;
  copy.set([value, dur - (row - r0)], evEnd - ev.trackStart);
  copy.set(bytes.subarray(evEnd, trackEnd), evEnd - ev.trackStart + 2);
  const at = (bytes.length + 1) & ~1;
  const out = new Uint8Array(at + copy.length);
  out.set(bytes);
  out.set(copy, at);
  const dv = new DataView(out.buffer);
  for (const e of grid.entries) if (e.track === ev.trackStart) dv.setUint32(e.at, at + grid.base);
  return out;
}
