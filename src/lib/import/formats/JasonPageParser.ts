/**
 * JasonPageParser.ts — Jason Page Amiga music format native parser
 *
 * Jason Page composed music for many classic Amiga games including Gods,
 * Assassin, and Robocop 3. The player was written by Jason Page and adapted
 * by Wanted Team for EaglePlayer / DeliTracker. The module file is a compiled
 * 68k Amiga executable combining player code and music data.
 *
 * The format comes in three sub-variants, distinguished by binary signatures:
 *
 *   Format 1 (Old)
 *     - word[0] == 0x0002
 *     - bit 0 of byte[3] clear
 *     - word at offset 4: D1, must be even and non-zero
 *     - word at offset D1: must be 0x0000
 *     - Loop 23 iterations over words at offsets 2, 4, ..., 46:
 *         each word must be non-zero, bit 0 of low byte must be clear,
 *         and word must be > D0 (word at 0x30)
 *     - word at offset 0x2E: D0; A0 += D0
 *     - (A0) & 0x0F00 == 0x0F00  → old format (1)
 *
 *   Format 2 (New)
 *     - Same structural checks as Format 1
 *     - (A0) & 0x0F00 != 0x0F00  → new format (2)
 *
 *   Format 3 (Raw binary)
 *     - word[0] == 0x0000
 *     - dword at 0x80 == 0x00000000
 *     - dword at 0x84 == 0x00000CBE
 *     - dword at 0xCB6 == 0x000308BE
 *     - dword at 0xCBA == 0x000309BE
 *     - file must be at least 0xCBE bytes
 *
 * UADE eagleplayer.conf: JasonPage  prefixes=jpn,jpnd,jp
 * MI_MaxSamples = 32 (from InfoBuffer in the assembly source)
 *
 * UADE handles actual audio playback. This parser extracts metadata only.
 *
 * Reference:
 *   third-party/uade-3.05/amigasrc/players/wanted_team/JasonPage/src/Jason Page_v5.s
 *   (DTP_Check2 routine, line 198; EP_SampleInit, line 115; InfoBuffer, line 282)
 * Reference parsers: JeroenTelParser.ts, MarkCookseyParser.ts
 */

import type { TrackerSong, TrackerFormat } from '@/engine/TrackerReplayer';
import type { InstrumentConfig } from '@/types';
import type { UADEPatternLayout, UADEVariablePatternLayout } from '@/engine/uade/UADEPatternEncoder';
import { jasonPageEncoder } from '@/engine/uade/encoders/JasonPageEncoder';
import { buildJasonPageGrid, JASON_PAGE_ROWS_PER_PATTERN } from './jasonPageGrid';
import { encodeMODCell, decodeMODCell } from '@/engine/uade/encoders/MODEncoder';
import { createSamplerInstrument } from './AmigaUtils';

// ── Constants ───────────────────────────────────────────────────────────────

/** Minimum file length required for Format 3 detection. */
const FORMAT3_MIN_SIZE = 0xcbe;

/**
 * Maximum sample count as declared in InfoBuffer:
 *   dc.l  MI_MaxSamples, 32
 */
const MAX_SAMPLES = 32;

// ── Binary helpers ──────────────────────────────────────────────────────────

function u16BE(buf: Uint8Array, off: number): number {
  return ((buf[off] << 8) | buf[off + 1]) >>> 0;
}

function u32BE(buf: Uint8Array, off: number): number {
  return (
    ((buf[off] << 24) | (buf[off + 1] << 16) | (buf[off + 2] << 8) | buf[off + 3]) >>> 0
  );
}

// ── Sub-variant detection ───────────────────────────────────────────────────

/**
 * Jason Page format variant.
 *  1 = old (Format 1)
 *  2 = new (Format 2)
 *  3 = raw binary (Format 3)
 *  4 = Steve Turner / JPO (UADE prefix "JPO.", file extension ".jpo")
 *
 * Steve Turner modules (UADE eagleplayer.conf: SteveTurner prefixes=jpo,jpold)
 * are historically distributed alongside Jason Page files and share the same
 * UADE "Jason Page Old" category in many music archives.  We include them here
 * so that ".jpo" files detected by the Steve Turner binary signature are also
 * handled by this parser without throwing.
 */
type JasonPageVariant = 1 | 2 | 3 | 4;

/**
 * Check for Format 3 (raw binary).
 *
 * Mirrors the CheckAnother / Found branch in DTP_Check2 (line 241):
 *   tst.w   (A0)            ; must be 0x0000
 *   tst.l   $80(A0)         ; must be 0x00000000
 *   cmpi.l  #$00000CBE, $84(A0)
 *   cmpi.l  #$000308BE, $CB6(A0)
 *   cmpi.l  #$000309BE, $CBA(A0)
 */
function isFormat3(buf: Uint8Array): boolean {
  if (buf.length < FORMAT3_MIN_SIZE) return false;
  if (u16BE(buf, 0) !== 0x0000) return false;
  if (u32BE(buf, 0x80) !== 0x00000000) return false;
  if (u32BE(buf, 0x84) !== 0x00000cbe) return false;
  if (u32BE(buf, 0xcb6) !== 0x000308be) return false;
  if (u32BE(buf, 0xcba) !== 0x000309be) return false;
  return true;
}

/**
 * Check for Format 1 (old) or Format 2 (new).
 *
 * Mirrors the first branch in DTP_Check2 (line 198):
 *   cmpi.w  #2, (A0)            ; word[0] must be 0x0002
 *   btst    #0, 3(A0)           ; bit 0 of byte[3] must be clear
 *   move.w  4(A0), D1           ; D1 = word at offset 4
 *   btst    #0, D1              ; D1 must be even
 *   tst.w   0(A0,D1.W)          ; word at offset D1 must be zero
 *   move.w  $30(A0), D0         ; D0 = word at 0x30 (comparison baseline)
 *   lea     2(A0), A1           ; A1 = fileStart + 2
 *   moveq   #$16, D1            ; D1 = 22 (dbra → 23 iterations)
 *   NextWord loop (23 iterations):
 *     tst.w   (A1)              ; current word must be non-zero
 *     btst    #0, 1(A1)         ; bit 0 of low byte must be clear
 *     cmp.w   (A1)+, D0         ; D0 must be > word (ble → fail); advance A1 by 2
 *
 * After the loop, sub-variant is determined:
 *   move.w  $2E(A0), D0         ; D0 = word at 0x2E
 *   add.l   D0, A0              ; A0 = fileStart + D0
 *   move.w  (A0), D0
 *   and.w   #$0F00, D0
 *   cmp.w   #$0F00, D0          ; == → old (Format 1), != → new (Format 2)
 *
 * Returns 1, 2, or null if the checks do not pass.
 */
function detectFormat12(buf: Uint8Array): 1 | 2 | null {
  // Minimum bytes needed: loop reads words at offsets 2..46 (46+2=48 bytes),
  // plus we need offset 0x30 (48 bytes), offset 0x2E, and then up to
  // fileStart + word[0x2E] + 2.  We gate on specific reads below.
  if (buf.length < 50) return null;

  // word[0] must be 0x0002
  if (u16BE(buf, 0) !== 0x0002) return null;

  // bit 0 of byte[3] must be clear
  if ((buf[3] & 0x01) !== 0) return null;

  // D1 = word at offset 4; must be even and non-zero
  const d1Initial = u16BE(buf, 4);
  if (d1Initial === 0) return null;
  if ((d1Initial & 0x01) !== 0) return null;

  // word at offset d1Initial must be 0x0000
  if (d1Initial + 1 >= buf.length) return null;
  if (u16BE(buf, d1Initial) !== 0x0000) return null;

  // D0 = word at 0x30 (comparison baseline)
  if (0x30 + 1 >= buf.length) return null;
  const d0Baseline = u16BE(buf, 0x30);

  // NextWord loop: 23 iterations over words at offsets 2, 4, 6, ..., 46
  // A1 starts at offset 2; each iteration reads (A1)+ advancing by 2
  for (let i = 0; i < 23; i++) {
    const off = 2 + i * 2;
    if (off + 1 >= buf.length) return null;

    const word = u16BE(buf, off);

    // tst.w (A1) — must be non-zero
    if (word === 0x0000) return null;

    // btst #0, 1(A1) — bit 0 of low byte must be clear
    if ((buf[off + 1] & 0x01) !== 0) return null;

    // cmp.w (A1)+, D0 / ble CheckAnother — D0 must be strictly greater than word
    if (d0Baseline <= word) return null;
  }

  // Determine old vs new sub-variant
  // move.w $2E(A0), D0  →  D0 = word at offset 0x2E
  if (0x2e + 1 >= buf.length) return null;
  const disp = u16BE(buf, 0x2e);

  // add.l D0, A0  →  dest = fileStart + disp
  const dest = disp;
  if (dest + 1 >= buf.length) return null;

  const destWord = u16BE(buf, dest);

  // and.w #$0F00, D0 / cmp.w #$0F00, D0
  if ((destWord & 0x0f00) === 0x0f00) {
    return 1; // old format
  }
  return 2; // new format
}

/**
 * Check for Steve Turner / JPO format (Variant 4).
 *
 * Mirrors the DTP_Check2 in Steve Turner_v4.asm:
 *   1. u16BE(0x00) == 0x2B7C   (MOVE.L #...,D(An) — channel 0 init)
 *   2. u16BE(0x08) == 0x2B7C   (channel 1 init)
 *   3. u16BE(0x10) == 0x2B7C   (channel 2 init)
 *   4. u16BE(0x18) == 0x2B7C   (channel 3 init)
 *   5. u32BE(0x20) == 0x303C00FF  (MOVE.W #$00FF,D0)
 *   6. u32BE(0x24) == 0x32004EB9  (MOVE.W D0,D1; JSR abs.l)
 *   7. u16BE(0x2C) == 0x4E75   (RTS)
 *
 * UADE eagleplayer.conf: SteveTurner  prefixes=jpo,jpold
 * File extension: .jpo, .jpold
 */
function isFormat4SteveTurner(buf: Uint8Array): boolean {
  if (buf.length < 0x2e) return false;
  if (u16BE(buf, 0x00) !== 0x2b7c) return false;
  if (u16BE(buf, 0x08) !== 0x2b7c) return false;
  if (u16BE(buf, 0x10) !== 0x2b7c) return false;
  if (u16BE(buf, 0x18) !== 0x2b7c) return false;
  if (u32BE(buf, 0x20) !== 0x303c00ff) return false;
  if (u32BE(buf, 0x24) !== 0x32004eb9) return false;
  if (u16BE(buf, 0x2c) !== 0x4e75) return false;
  return true;
}

/**
 * Detect the Jason Page sub-variant of the given buffer.
 *
 * Format 3 is tried first because its signature constants are highly specific
 * and unambiguous. Steve Turner (Variant 4) is tried next because it uses a
 * very different 68k instruction pattern.  Formats 1/2 are tried last.
 */
function detectVariant(buf: Uint8Array): JasonPageVariant | null {
  if (isFormat3(buf)) return 3;
  if (isFormat4SteveTurner(buf)) return 4;
  const f12 = detectFormat12(buf);
  if (f12 !== null) return f12;
  return null;
}

// ── Prefix helpers ──────────────────────────────────────────────────────────

/**
 * Return the basename of the path (last component after / or \).
 */
function basename(path: string): string {
  return path.split(/[/\\]/).pop() ?? path;
}

/**
 * Return true if `name` has a known Jason Page / Steve Turner UADE prefix or
 * extension (case-insensitive):
 *
 *   Prefixes (UADE JasonPage): jpn.  jpnd.  jp.
 *   Prefixes (UADE SteveTurner): jpo.  jpold.
 *   Extensions (common in archives): .jpo  .jpold
 */
function hasJasonPagePrefix(name: string): boolean {
  const lower = name.toLowerCase();
  return (
    lower.startsWith('jpn.')  ||
    lower.startsWith('jpnd.') ||
    lower.startsWith('jp.')   ||
    lower.startsWith('jpo.')  ||
    lower.startsWith('jpold.') ||
    lower.endsWith('.jpo')    ||
    lower.endsWith('.jpold')
  );
}

/**
 * Strip the Jason Page prefix from a basename to derive the module title.
 */
function stripPrefix(name: string): string {
  return (
    name
      .replace(/^jpnd\./i, '')
      .replace(/^jpn\./i, '')
      .replace(/^jp\./i, '') || name
  );
}

// ── Public API ──────────────────────────────────────────────────────────────

/**
 * Return true if the buffer is a Jason Page format module.
 *
 * When `filename` is provided the basename is checked against the UADE prefixes
 * (jpn., jpnd., jp.). If a prefix does not match, detection returns false
 * immediately to avoid false positives from unrelated formats.
 *
 * The binary detection is always performed regardless of filename.
 *
 * @param buffer    Raw file bytes
 * @param filename  Original filename (optional; used for prefix check)
 */
export function isJasonPageFormat(buffer: ArrayBuffer, filename?: string): boolean {
  const buf = new Uint8Array(buffer);

  if (filename !== undefined) {
    if (!hasJasonPagePrefix(basename(filename))) return false;
  }

  return detectVariant(buf) !== null;
}


// ── Script walk: every sample a Jason Page instrument script starts ──────────

const s16 = (v: number): number => (v << 16) >> 16;

/**
 * Run an instrument script of the new (Graftgold) format as jp_voice.c execute()/jp_voice_output() do, for a bounded
 * number of commands, and return each distinct (start, words) that reaches the Paula registers (address = sample start +
 * 2 * words - loop bytes, length = words), as offsets into the sample file. The first entry is the note's attack.
 * shortcut: sample-rewriting commands (copy, morph) are not modelled, only the registers they leave; fine for the
 * address/length the keys need, upgrade if a song's keys need the rewritten bytes.
 */
function scriptSampleWrites(buf: Uint8Array, script: number, sampleOffsets: number[], mem: Uint8Array): Array<{ off: number; words: number; pcm: Uint8Array; volume: number }> {
  const out: Array<{ off: number; words: number; pcm: Uint8Array; volume: number }> = [];
  const emit = (start: number, words: number, loopBytes: number): void => {
    if (loopBytes === 0 || words === 0) return;
    const off = (start + 2 * words - loopBytes) & ~1;
    if (!out.some(o => o.off === off && o.words === words)) out.push({ off, words, pcm: mem.slice(off, off + 2 * words), volume: Math.min(64, volume >> 10) });
  };
  let start = 0, base = 0, words = 0, loopBytes = 0;
  let volume = 0; // the voice's 16-bit volume (jp_voice.c): the Paula register is volume >> 10
  const stack: Array<{ count: number; back: number }> = [];
  let pc = script;
  for (let n = 0; n < 400 && out.length < 16 && pc + 1 < buf.length; n++) {
    const cmd = buf[pc + 1];
    const arg = u16BE(buf, pc + 2);
    const arg32 = u32BE(buf, pc + 2);
    pc += 2;
    switch (cmd) {
      case 2: { const o = sampleOffsets[arg]; if (o !== undefined) start = base = o; pc += 2; break; }
      case 3: loopBytes = arg; words = arg >> 1; pc += 2; break;
      case 4: loopBytes = arg32; if (arg32 !== 0) words = (arg32 & 0xffff) >> 1; pc += 4; break;
      case 5: emit(start, words, loopBytes); pc += 2; break;
      case 6: stack.push({ count: arg, back: pc + 2 }); pc += 2; break;
      case 7: {
        const top = stack[stack.length - 1];
        if (!top) return out;
        if (top.count !== 0 && --top.count === 0) stack.pop(); else pc = top.back;
        break;
      }
      case 8: start = (start + arg32) >>> 0; pc += 4; break;
      case 9: words = (words + (s16(arg) >> 1)) & 0xffff; pc += 2; break;
      case 10: loopBytes = (loopBytes + arg32) >>> 0; pc += 4; break;
      case 12: volume = (volume + arg) & 0xffff; pc += 2; break;
      case 15: volume = arg; pc += 2; break;
      case 19: { // envelope: the level the attack and decay ramps leave, where the hold and release phases start from
        const ramp = (word: number, level: number, sign: number): number => {
          for (let t = word & 0xff, rate = (word >> 8) << 8; t !== 0xff; t = (t - 1) & 0xff) {
            const next = level + sign * rate;
            if (sign > 0 ? next > 0xffff : rate > level) { level = sign > 0 ? 0xff00 : Math.max(0, next); break; }
            level = next;
            if (t === 0) break;
          }
          return level;
        };
        volume = ramp(u16BE(buf, pc + 2), ramp(arg, 0, 1), -1);
        pc += 8; break;
      }
      case 11: case 13: case 14: case 20: case 21: pc += 2; break;
      case 23: { // the voice's sample steps one unit per byte towards another sample's (jp_voice.c morph_sample)
        const goal = sampleOffsets[arg];
        if (goal !== undefined) for (let i = 0; i < 128; i++) { const g = mem[goal + i], n = mem[base + i]; mem[base + i] = n > g ? n - 1 : n < g ? n + 1 : n; }
        pc += 2; break;
      }
      case 16: emit(start, words, loopBytes); break;
      case 22: { // 128 bytes of one sample over the start of another (jp_voice.c copy_sample)
        const from = sampleOffsets[buf[pc]], to = sampleOffsets[((buf[pc] * 4) & ~0xff) | buf[pc + 1]]; // source byte, target byte
        if (from !== undefined && to !== undefined) mem.copyWithin(to, from, from + 128);
        pc += 2; break;
      }
      case 18: emit(start, words, loopBytes); break;
      default: emit(start, words, loopBytes); return out; // 0, 1 and 17 end the voice's script
    }
  }
  return out;
}

// ── Main parser ─────────────────────────────────────────────────────────────

/**
 * Parse a Jason Page module file into a TrackerSong.
 *
 * Jason Page modules are compiled 68k Amiga executables; there is no public
 * specification of the internal layout beyond what the EaglePlayer detection
 * code reveals. This parser creates a metadata-only TrackerSong with up to 32
 * placeholder instruments (MI_MaxSamples from the assembly InfoBuffer).
 * Actual audio playback is always delegated to UADE.
 *
 * @param buffer   Raw file bytes (ArrayBuffer)
 * @param filename Original filename (used to derive module name)
 */
export async function parseJasonPageFile(
  buffer: ArrayBuffer,
  filename: string,
  companionFiles?: Map<string, ArrayBuffer>,
): Promise<TrackerSong> {
  const buf = new Uint8Array(buffer);
  const variant = detectVariant(buf);

  if (variant === null) {
    throw new Error('Not a Jason Page module');
  }

  // ── Module name from filename ─────────────────────────────────────────────

  const base = basename(filename);
  const moduleName = stripPrefix(base) || base;

  // ── Variant label ─────────────────────────────────────────────────────────

  const variantLabel =
    variant === 1 ? 'Old (Format 1)' :
    variant === 2 ? 'New (Format 2)' :
    variant === 3 ? 'Raw (Format 3)' :
                    'Steve Turner (JPO)';

  // ── Find companion SMP file ──────────────────────────────────────────────

  let smpBuf: Uint8Array | null = null;
  if (companionFiles) {
    const songBase = base
      .replace(/^jpn\./i, '').replace(/^jpnd\./i, '').replace(/^jp\./i, '')
      .replace(/^jpo\./i, '').replace(/^jpold\./i, '')
      .replace(/\.(jpo|jpold)$/i, '');
    const candidates = [
      `SMP.${songBase}`, `smp.${songBase}`,
      `${songBase}.ins`, `${songBase}.INS`,
    ];
    for (const cand of candidates) {
      for (const [key, val] of companionFiles) {
        const keyBase = key.split('/').pop() ?? key;
        if (keyBase.toLowerCase() === cand.toLowerCase()) {
          smpBuf = new Uint8Array(val);
          break;
        }
      }
      if (smpBuf) break;
    }
  }

  // ── Sample extraction (Formats 1/2: sample length table in header) ───────

  const instruments: InstrumentConfig[] = [];
  const grid = buildJasonPageGrid(buf, filename);

  // Grid instrument n is the script instrument_table[n - 1] runs: each sample that script starts (address, length) is an
  // instrument, the first one under the grid id (instrument & 0x7F + 1), the rest after it.
  if (grid && (variant === 1 || variant === 2) && smpBuf) {
    const smpTable = u16BE(buf, 2), instTable = u16BE(buf, 4), scriptBase = u16BE(buf, 6);
    const offsets: number[] = [];
    for (let at = smpTable, sum = 0; at + 4 <= u16BE(buf, 0x30); at += 4) { offsets.push(sum); sum += u32BE(buf, at); }
    let extra = 128;
    const mem = smpBuf.slice(); // the player rewrites sample bytes as it runs (copy and morph commands)
    const make = (id: number, w: { off: number; words: number; pcm: Uint8Array; volume: number }): void => {
      const pcm = w.pcm;
      if (pcm.length < 2 * w.words || pcm.length <= 2) return;
      instruments.push(createSamplerInstrument(id, '', pcm, w.volume, 8287, 0, pcm.length)); // the player loops the whole slice
    };
    for (const id of new Set(grid.placements.map(p => p.instrument)).values()) {
      if (id <= 0) continue;
      const scriptAt = scriptBase + ((u16BE(buf, instTable + (id - 1) * 2) << 16) >> 16);
      const writes = scriptSampleWrites(buf, scriptAt, offsets, mem);
      writes.forEach((w, k) => make(k === 0 ? id : ++extra, w));
    }
  }

  if (instruments.length === 0 && (variant === 1 || variant === 2) && buf.length >= 0x32) {
    // Sample table: starts at base + word[2], extends to base + word[0x30]
    const smpTableOff = u16BE(buf, 2);
    const songSize = u16BE(buf, 0x30);
    const smpTableEnd = songSize;
    const numSmpEntries = Math.min((smpTableEnd - smpTableOff) >>> 2, MAX_SAMPLES);

    let smpFileOff = 0; // running offset into companion SMP file

    for (let i = 0; i < numSmpEntries; i++) {
      const entryOff = smpTableOff + i * 4;
      if (entryOff + 4 > buf.length) break;
      const smpLen = u32BE(buf, entryOff);
      // A zero length is an unused slot, not the end of the table: fire and ice-1 has zero entries at 1, 4..22
      // followed by real samples (the non-zero lengths add up to its companion file's size, 17948 bytes).
      if (smpLen === 0) {
        instruments.push({
          id: i + 1,
          name: '',
          type: 'synth' as const,
          synthType: 'Synth' as const,
          effects: [],
          volume: 0,
          pan: 0,
        } as InstrumentConfig);
        continue;
      }

      // Round odd lengths up
      const alignedLen = smpLen + (smpLen & 1);

      if (smpBuf && smpFileOff + alignedLen <= smpBuf.length && alignedLen > 2) {
        const pcm = smpBuf.slice(smpFileOff, smpFileOff + alignedLen);
        instruments.push(
          createSamplerInstrument(
            i + 1,
            '',
            pcm,
            64,
            8287,
            0,     // no loop info in the sample table (player handles loops internally)
            0,
          ),
        );
      } else {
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

      smpFileOff += alignedLen;
    }
  }

  // ── Fallback: placeholder instruments ────────────────────────────────────

  if (instruments.length === 0) {
    for (let i = 0; i < MAX_SAMPLES; i++) {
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

  // ── Sequencer-step grid ───────────────────────────────────────────────────
  // One row per sequencer step (every speed + 1 frames), read from subsong 0's own track lists and pattern bytes
  // (jasonPageGrid.ts, new format only). The patterns ride along byte-exact as carrier blocks; note edits are written
  // in place by JasonPageExporter. UADE plays the module.
  if (grid) {
    const R = JASON_PAGE_ROWS_PER_PATTERN;
    const played = new Map(grid.placements.map(pl => [pl.tick * 4 + pl.voice, pl.playTranspose]));
    return {
      name: `${moduleName} [Jason Page ${variantLabel}]`,
      format: 'MOD' as TrackerFormat,
      patterns: grid.patterns, instruments, songPositions: grid.patterns.map((_, i) => i),
      songLength: grid.patterns.length, restartPosition: 0, numChannels: 4,
      initialSpeed: grid.speed + 1, initialBPM: 125, linearPeriods: false,
      uadeEditableFileData: buffer.slice(0) as ArrayBuffer,
      uadeEditableFileName: filename,
      uadePlayerTickGrid: true,
      uadeVariableLayout: {
        formatId: 'jasonPage',
        numChannels: grid.voices,
        numFilePatterns: grid.blockRows.length,
        rowsPerPattern: R,
        moduleSize: buffer.byteLength,
        encoder: jasonPageEncoder,
        filePatternAddrs: grid.filePatternAddrs,
        filePatternSizes: grid.filePatternSizes,
        trackMap: grid.trackMap,
        blockRows: grid.blockRows,
        propagateSharedCells: true,
        noteBytes: grid.placements.map(pl => ({
          pattern: Math.floor(pl.tick / R), channel: pl.voice, row: pl.tick % R,
          offset: pl.offset, note: pl.note, base: pl.delta,
        })),
        // A rest byte takes a typed note: it shows at every play of that byte with the same transpose and instrument.
        holds: grid.rests.filter(h => !h.unset && !h.porta).map(h => ({
          pattern: Math.floor(h.tick / R), channel: h.voice, row: h.tick % R, span: 0, at: h.offset, standalone: true,
          transpose: h.transpose, soundTranspose: h.instrument, instrument: h.instrument,
        })),
        playTranspose: (p: number, r: number, ch: number) => played.get((p * R + r) * 4 + ch) ?? 0,
      } as UADEVariablePatternLayout,
    };
  }

  // ── Empty pattern (placeholder — old formats; UADE handles actual audio) ──

  const emptyRows = Array.from({ length: 64 }, () => ({
    note: 0,
    instrument: 0,
    volume: 0,
    effTyp: 0,
    eff: 0,
    effTyp2: 0,
    eff2: 0,
  }));

  const pattern = {
    id: 'pattern-0',
    name: 'Pattern 0',
    length: 64,
    channels: Array.from({ length: 4 }, (_, ch) => ({
      id: `channel-${ch}`,
      name: `Channel ${ch + 1}`,
      muted: false,
      solo: false,
      collapsed: false,
      volume: 100,
      pan: (ch === 0 || ch === 3) ? -50 : 50,
      instrumentId: null,
      color: null,
      rows: emptyRows,
    })),
    importMetadata: {
      sourceFormat: 'MOD' as const,
      sourceFile: filename,
      importedAt: new Date().toISOString(),
      originalChannelCount: 4,
      originalPatternCount: 1,
      originalInstrumentCount: MAX_SAMPLES,
    },
  };

  return {
    name: `${moduleName} [Jason Page ${variantLabel}]`,
    format: 'MOD' as TrackerFormat,
    patterns: [pattern],
    instruments,
    songPositions: [0],
    songLength: 1,
    restartPosition: 0,
    numChannels: 4,
    initialSpeed: 6,
    initialBPM: 125,
    linearPeriods: false,
    uadeEditableFileData: buffer.slice(0) as ArrayBuffer,
    uadeEditableFileName: filename,
    uadePatternLayout: {
      formatId: 'jasonPage',
      patternDataFileOffset: 0,
      bytesPerCell: 4,
      rowsPerPattern: 64,
      numChannels: 4,
      numPatterns: 1,
      moduleSize: buffer.byteLength,
      encodeCell: encodeMODCell,
      decodeCell: decodeMODCell,
    } as UADEPatternLayout,
  };
}
