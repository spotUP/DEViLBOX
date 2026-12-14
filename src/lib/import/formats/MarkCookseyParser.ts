/**
 * MarkCookseyParser.ts — Mark Cooksey Amiga music format native parser
 *
 * Mark Cooksey composed music for many classic Amiga games including Commando,
 * Ghosts 'n Goblins, Forgotten Worlds, and Ghost 'n Goblins. The player was
 * written by Cooksey and Richard Frankish.
 *
 * The format comes in three sub-variants, distinguished by binary signatures:
 *
 *   Old format  (mco prefix / UADE: Mark_Cooksey_Old)
 *     - Starts with 0xD040D040 (ASR/LSR instructions), then 0x4EFB (JMP table)
 *     - Four 0x6000 BRA instructions at offsets 8, 12, 16, 20
 *     - Then either 0x43FA at offset 40, or a fifth BRA at 24 plus 0x43FA at 150
 *
 *   New/Medium format  (mc prefix / UADE: Mark_Cooksey)
 *     - Starts with 0x601A (BRA #26), followed by a u32 displacement D1
 *     - Five zero longwords at offsets 8–27
 *     - Four 0x6000 BRA instructions starting after the zero block
 *     - 0x48E780F0 (MOVEM.L) found at the destination of the first BRA
 *
 *   Rare v1.3 format  (mcr prefix / UADE: Mark_Cooksey with mcr prefix)
 *     - Two 0x6000 BRA instructions at the very start (bytes 0-3)
 *     - Followed by 0x4DFA (LEA d16,PC), skip 2, then 0x4A56 or 0x4A16 (TST)
 *     - Skip 6, then 0x41F9 (LEA abs.l) with 0xDFF000 (Amiga custom registers)
 *
 * UADE handles actual audio playback. This parser extracts metadata only.
 *
 * References:
 *   third-party/uade-3.05/amigasrc/players/wanted_team/Mark_Cooksey_Don_Adan/
 *     Mark Cooksey_v2.asm  (DTP_Check2, EP_SampleInit, DTP_InitPlayer routines)
 *   third-party/uade-3.05/eagleplayer.conf
 *     Mark_Cooksey     prefixes=mc,mcr
 *     Mark_Cooksey_Old prefixes=mco
 */

import type { TrackerSong, TrackerFormat } from '@/engine/TrackerReplayer';
import type { InstrumentConfig } from '@/types';
import type { UADEPatternLayout, UADEVariablePatternLayout } from '@/engine/uade/UADEPatternEncoder';
import { markCookseyEncoder } from '@/engine/uade/encoders/MarkCookseyEncoder';
import { buildMarkCookseyGrid, findMarkCookseyOldTables, findMarkCookseyTables, markCookseySubsongCount, MARK_COOKSEY_ROWS_PER_PATTERN } from './markCookseyGrid';
import { fileSubsongsField, type FileSubsongs } from '../fileSubsongs';
import { encodeMODCell, decodeMODCell } from '@/engine/uade/encoders/MODEncoder';
import { createSamplerInstrument } from './AmigaUtils';
import { noteToPeriod } from '@/lib/amiga/periodNotes';

// ── Binary helpers ─────────────────────────────────────────────────────────

function u16BE(buf: Uint8Array, off: number): number {
  return ((buf[off] << 8) | buf[off + 1]) >>> 0;
}

function u32BE(buf: Uint8Array, off: number): number {
  return (
    ((buf[off] << 24) | (buf[off + 1] << 16) | (buf[off + 2] << 8) | buf[off + 3]) >>> 0
  );
}

// ── Sub-variant detection ──────────────────────────────────────────────────

/**
 * Check for the Old format (mco prefix).
 *
 * Mirrors the DTP_Check2 first branch in Mark Cooksey_v2.asm:
 *   cmp.l #$D040D040,(A0)   ; ASR D0 / ASR D0 pattern
 *   cmp.w #$4EFB,4(A0)      ; JMP (d16,PC)
 *   cmp.w #$6000,8(A0)      ; four BRA instructions
 *   cmp.w #$6000,12(A0)
 *   cmp.w #$6000,16(A0)
 *   cmp.w #$6000,20(A0)
 *   THEN either 0x43FA at 40, or 0x6000 at 24 AND 0x43FA at 150
 */
function isOldFormat(buf: Uint8Array): boolean {
  if (buf.length < 160) return false;

  if (u32BE(buf, 0) !== 0xD040D040) return false;
  if (u16BE(buf, 4) !== 0x4EFB) return false;

  const BRA = 0x6000;
  if (u16BE(buf, 8) !== BRA) return false;
  if (u16BE(buf, 12) !== BRA) return false;
  if (u16BE(buf, 16) !== BRA) return false;
  if (u16BE(buf, 20) !== BRA) return false;

  // Either 0x43FA at offset 40 (short form)
  if (u16BE(buf, 40) === 0x43FA) return true;

  // Or fifth BRA at 24 plus 0x43FA at 150 (long form)
  if (u16BE(buf, 24) === BRA && u16BE(buf, 150) === 0x43FA) return true;

  return false;
}

/**
 * Check for the New/Medium format (mc prefix).
 *
 * Mirrors the DTP_Check2 NextCheck branch in Mark Cooksey_v2.asm:
 *   cmp.w #$601A,(A0)       ; BRA #26
 *   move.l 2(A0),D1         ; displacement value (must be even, positive)
 *   tst.w 6(A0)             ; must be zero
 *   Five zero longwords at offsets 8, 12, 16, 20, 24 (dbf D2,ZeroCheck with D2=4)
 *   Four BRA instructions at words following the zero block (dbf D2,BranchCheck D2=3)
 *   cmp.l #$48E780F0,(A2)   ; MOVEM.L at BRA destination
 */
function isNewFormat(buf: Uint8Array): boolean {
  if (buf.length < 60) return false;

  if (u16BE(buf, 0) !== 0x601A) return false;

  // D1 = u32 at offset 2: must be positive and even
  const d1 = u32BE(buf, 2);
  if (d1 === 0 || (d1 & 0x80000000) !== 0) return false; // must be positive
  if ((d1 & 1) !== 0) return false;                        // must be even

  // word at offset 6 must be zero
  if (u16BE(buf, 6) !== 0x0000) return false;

  // Five zero longwords at offsets 8–27 (the ZeroCheck loop runs D2=4 → 5 iterations)
  for (let i = 0; i < 5; i++) {
    if (u32BE(buf, 8 + i * 4) !== 0x00000000) return false;
  }

  // After the zero block: four 0x6000 BRA instructions (BranchCheck, D2=3 → 4 iterations)
  // Each BRA is: opcode (0x6000) + even non-negative displacement
  const braStart = 28; // offset 8 + 5*4 = 28
  for (let i = 0; i < 4; i++) {
    if (buf.length < braStart + i * 4 + 4) return false;
    if (u16BE(buf, braStart + i * 4) !== 0x6000) return false;
    const disp = u16BE(buf, braStart + i * 4 + 2);
    if ((disp & 0x8000) !== 0) return false; // must be non-negative
    if ((disp & 1) !== 0) return false;       // must be even
  }

  // Check 0x48E780F0 at the BRA destination of the first BRA after zero block.
  // In the ASM: "lea 2(A0),A2" then "add.w (A2),A2" — A0 points to braStart,
  // A2 = braStart+2, then A2 += word at braStart+0 (the first BRA opword was at braStart,
  // displacement at braStart+2).
  // Actually in the ASM after BranchCheck loop: "add.w (A2),A2" where A2 was set to
  // "lea 2(A1),A2" (A1 pointing at word after the zero block = braStart).
  // A2 = braStart + 2, then add displacement word at A2 to A2.
  const a2base = braStart + 2;            // points at the displacement word of first BRA
  const firstDisp = u16BE(buf, a2base);   // displacement value
  const dest = a2base + firstDisp;        // destination address
  if (dest + 4 > buf.length) return false;
  if (u32BE(buf, dest) !== 0x48E780F0) return false;

  return true;
}

/**
 * Check for the Rare v1.3 format (mcr prefix).
 *
 * Mirrors the DTP_Check2 Third branch in Mark Cooksey_v2.asm:
 *   Two 0x6000 BRA instructions at the start (BranchCheck2, D2=1 → 2 iterations)
 *   cmp.w #$4DFA,(A0)       ; LEA d16(PC)
 *   addq.l #2,A0            ; skip 2 bytes
 *   cmp.w #$4A56,(A0) OR cmp.w #$4A16,(A0)  ; TST.W or TST.B
 *   addq.l #6,A0            ; skip 6 bytes
 *   cmp.w #$41F9,(A0)       ; LEA abs.l
 *   cmp.l #$DFF000,(A0)     ; Amiga custom chip registers base address
 */
function isRareFormat(buf: Uint8Array): boolean {
  if (buf.length < 24) return false;

  // Two BRA instructions at offsets 0 and 4 (each 4 bytes: opcode + displacement)
  if (u16BE(buf, 0) !== 0x6000) return false;
  const disp0 = u16BE(buf, 2);
  if ((disp0 & 0x8000) !== 0) return false; // non-negative
  if ((disp0 & 1) !== 0) return false;       // even

  if (u16BE(buf, 4) !== 0x6000) return false;
  const disp1 = u16BE(buf, 6);
  if ((disp1 & 0x8000) !== 0) return false;
  if ((disp1 & 1) !== 0) return false;

  // After two BRAs (8 bytes consumed), look for 0x4DFA
  let pos = 8;
  if (u16BE(buf, pos) !== 0x4DFA) return false;
  pos += 2; // skip 4DFA opcode
  pos += 2; // skip the displacement operand (addq.l #2,A0 in the check)

  // At pos: 0x4A56 (TST.W d16(A6)) or 0x4A16 (TST.B d8(A6))
  if (pos + 2 > buf.length) return false;
  const tst = u16BE(buf, pos);
  if (tst !== 0x4A56 && tst !== 0x4A16) return false;
  pos += 6; // skip the TST instruction + operand (addq.l #6,A0 in the check)

  // At pos: 0x41F9 (LEA abs.l) followed by 0x00DFF000
  if (pos + 6 > buf.length) return false;
  if (u16BE(buf, pos) !== 0x41F9) return false;
  pos += 2;
  if (u32BE(buf, pos) !== 0x00DFF000) return false;

  return true;
}

/**
 * Check for the MarkCookseyOld player format (mco.* prefix / UADE: Mark_Cooksey_Old).
 *
 * This is a SEPARATE UADE player from the main MarkCooksey variants above.
 * Detection mirrors UADE's MarkCookseyOld_mod.asm DTP_Check2 routine:
 *   cmp.b  #$60,(A0)              ; BRA opcode at byte 0
 *   move.l 2(A0),D0               ; u32 at offset 2
 *   and.l  #$FFFFFF00,D0
 *   and.l  #$FFFFFF00,D1          ; D1 = file size
 *   cmp.l  D1,D0                  ; (u32_at_2 & 0xFFFFFF00) == (fileSize & 0xFFFFFF00)
 *   tst.b  32(A0)                 ; byte at offset 32 must be 0
 */
function isMarkCookseyOldPlayerFormat(buf: Uint8Array): boolean {
  if (buf.length < 36) return false;

  // byte[0] must be 0x60 (BRA opcode)
  if (buf[0] !== 0x60) return false;

  // (u32 at offset 2) & 0xFFFFFF00 must equal (fileSize) & 0xFFFFFF00
  const u32at2 = ((buf[2] << 24) | (buf[3] << 16) | (buf[4] << 8) | buf[5]) >>> 0;
  if ((u32at2 & 0xFFFFFF00) !== (buf.length & 0xFFFFFF00)) return false;

  // byte at offset 32 must be 0
  if (buf[32] !== 0) return false;

  return true;
}

// ── Format variant labels ──────────────────────────────────────────────────

type MarkCookseyVariant = 'old' | 'new' | 'rare' | 'old-player';

function detectVariant(buf: Uint8Array): MarkCookseyVariant | null {
  if (isOldFormat(buf)) return 'old';
  if (isNewFormat(buf)) return 'new';
  if (isRareFormat(buf)) return 'rare';
  if (isMarkCookseyOldPlayerFormat(buf)) return 'old-player';
  return null;
}

// ── Public format detection ────────────────────────────────────────────────

/**
 * Return true if the buffer is a Mark Cooksey format module.
 *
 * Two checks are performed:
 *   1. Filename prefix: mc., mcr., or mco. (case-insensitive) at start of basename.
 *   2. Binary signature: one of the three sub-variant patterns.
 *
 * The prefix check is intentionally lenient (accepts any capitalisation) to
 * match how UADE eagleplayer.conf defines prefixes=mc,mcr for Mark_Cooksey
 * and prefixes=mco for Mark_Cooksey_Old.
 *
 * @param buffer    Raw file bytes
 * @param filename  Original filename (used for prefix check)
 */
export function isMarkCookseyFormat(buffer: ArrayBuffer, filename?: string): boolean {
  const buf = new Uint8Array(buffer);
  if (buf.length < 24) return false;

  // Prefix/extension check (optional but strongly recommended guard against false positives)
  // Accept both UADE-style prefixes (mc., mcr., mco.) and extension-style (.mc, .mcr, .mco)
  if (filename !== undefined) {
    const baseName = filename.split('/').pop()?.split('\\').pop() ?? filename;
    const hasPrefix = /^mc[ro]?\./i.test(baseName) || /^mco\./i.test(baseName);
    const hasExt   = /\.(mc|mcr|mco)$/i.test(baseName);
    if (!hasPrefix && !hasExt) {
      return false;
    }
  }

  return detectVariant(buf) !== null;
}

// ── Main parser ────────────────────────────────────────────────────────────

/**
 * Parse a Mark Cooksey module file into a TrackerSong.
 *
 * Mark Cooksey modules are compiled 68k Amiga executables combining the player
 * code with music and sample data. There is no public specification of the
 * internal layout beyond what the EaglePlayer detection code reveals.
 *
 * This parser therefore creates a metadata-only TrackerSong with up to 64
 * placeholder instruments (the format's documented maximum sample count).
 * Actual audio playback is always delegated to UADE.
 *
 * @param buffer   Raw file bytes (ArrayBuffer)
 * @param filename Original filename (used to derive module name and variant)
 */
export async function parseMarkCookseyFile(
  buffer: ArrayBuffer,
  filename: string,
  tunes?: FileSubsongs,
): Promise<TrackerSong> {
  const buf = new Uint8Array(buffer);
  const variant = detectVariant(buf);

  if (variant === null) {
    throw new Error('Not a Mark Cooksey module');
  }

  // ── Module name from filename ─────────────────────────────────────────────

  const baseName = filename.split('/').pop()?.split('\\').pop() ?? filename;
  // Strip mc., mcr., mco. prefix (case-insensitive)
  const moduleName = baseName.replace(/^mc[or]?\./i, '') || baseName;

  // ── Variant label ─────────────────────────────────────────────────────────

  const variantLabel =
    variant === 'old'        ? 'Old (mco)'        :
    variant === 'rare'       ? 'Rare (mcr)'       :
    variant === 'old-player' ? 'Old Player (mco)' :
                               'New (mc)';

  // ── Sample extraction via LEA opcode scanning ─────────────────────────────
  //
  // Scan for $41FA (LEA d16(PC),A0) and $43FA (LEA d16(PC),A1) opcodes to
  // locate sample/song tables. The sample table contains entries with an
  // offset pointer (u32BE) and length (u32BE) for each sample.
  //
  // Reference: Mark Cooksey_v2.asm EP_SampleInit

  interface MCKSample {
    offset: number;
    length: number;
  }

  const extractedSamples: MCKSample[] = [];
  let subsongCount = 1;

  try {
    // Scan for LEA opcodes to find sample and song tables
    let sampleTableAddr = 0;
    let songTableAddr = 0;

    for (let off = 0; off < buf.length - 4; off += 2) {
      const opcode = u16BE(buf, off);

      if (opcode === 0x41FA && off + 4 <= buf.length) {
        // LEA d16(PC),A0 — often points to sample table
        const disp = u16BE(buf, off + 2);
        const signedDisp = disp < 0x8000 ? disp : disp - 0x10000;
        const target = off + 2 + signedDisp;
        if (target > 0 && target < buf.length && !sampleTableAddr) {
          sampleTableAddr = target;
        }
      }

      if (opcode === 0x43FA && off + 4 <= buf.length) {
        // LEA d16(PC),A1 — often points to song table
        const disp = u16BE(buf, off + 2);
        const signedDisp = disp < 0x8000 ? disp : disp - 0x10000;
        const target = off + 2 + signedDisp;
        if (target > 0 && target < buf.length && !songTableAddr) {
          songTableAddr = target;
        }
      }
    }

    // Extract samples from sample table (entries: u32 offset + u32 length)
    if (sampleTableAddr > 0 && sampleTableAddr + 8 <= buf.length) {
      let soff = sampleTableAddr;
      for (let i = 0; i < 64 && soff + 8 <= buf.length; i++) {
        const sampleOff = u32BE(buf, soff);
        const sampleLen = u32BE(buf, soff + 4);
        if (sampleLen === 0 || sampleLen > 0x100000) break;
        if (sampleOff > buf.length) break;
        extractedSamples.push({ offset: sampleOff, length: sampleLen });
        soff += 8;
      }
    }

    // Extract subsong count from song table (16 bytes per entry)
    if (songTableAddr > 0 && songTableAddr + 16 <= buf.length) {
      let count = 0;
      let soff = songTableAddr;
      for (let i = 0; i < 64 && soff + 16 <= buf.length; i++) {
        // A song entry is valid if it has non-zero data in first 4 bytes
        const marker = u32BE(buf, soff);
        if (marker === 0) break;
        count++;
        soff += 16;
      }
      if (count > 0) subsongCount = count;
    }
  } catch {
    // Binary scan failed — fall back to defaults
  }
  // An old-player data file has no code for the scan: its subsong records are counted from the data (markCookseyGrid).
  subsongCount = markCookseySubsongCount(buf) || subsongCount;

  // ── Instruments ──────────────────────────────────────────────────────────

  const sampleCount = extractedSamples.length > 0 ? extractedSamples.length : 8;
  const instruments: InstrumentConfig[] = [];

  for (let i = 0; i < sampleCount; i++) {
    const smp = extractedSamples[i];
    if (smp && smp.offset > 0 && smp.offset + smp.length <= buf.length && smp.length > 0) {
      const pcm = buf.slice(smp.offset, smp.offset + smp.length);
      instruments.push(createSamplerInstrument(
        i + 1, '', pcm, 64, 8287, 0, 0,
      ));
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
  }

  // ── Song positions ──────────────────────────────────────────────────────

  const songPositions = Array.from({ length: subsongCount }, (_, i) => i % 1);

  // ── Tick grid ─────────────────────────────────────────────────────────────
  // One row per 50 Hz frame, read from the chosen subsong's own command streams (markCookseyGrid.ts). The streams ride along
  // byte-exact as carrier blocks; note edits are written in place by MarkCookseyExporter. UADE plays the module.
  const grid = buildMarkCookseyGrid(buf, filename, tunes?.current ?? 0);
  if (grid) {
    const R = MARK_COOKSEY_ROWS_PER_PATTERN;
    // The grid names an instrument by its record index + 1 (the replayer's own table), so the samples come from those
    // records: sample long, loop long, then attack and loop lengths in words at +16 / +18 (checked against the Paula writes).
    const tables = findMarkCookseyTables(buf), oldTables = tables ? null : findMarkCookseyOldTables(buf);
    const w16 = (o: number) => (buf[o] << 8) | buf[o + 1];
    const w32 = (o: number) => ((w16(o) << 16) | w16(o + 2)) >>> 0;
    const top = grid.placements.reduce((m, pl) => Math.max(m, pl.instrument), 0);
    if (oldTables) {
      // Old player: the sample table holds longs, each a sample's distance from the table; a sample is a word count, then
      // the 8-bit data, played once (markcooksey_old.c sample_data). The voice scale is the Paula volume itself.
      // The table ends where its first sample starts (markcooksey_old.c mco_sample_count), so the file's instruments are
      // exactly those entries: the LEA-scan guess above (8 placeholders when it finds no table) is not this file's.
      let end = 64 * 4, count = 0;
      while (count * 4 < end && oldTables.samples + (count + 1) * 4 <= buf.length) { end = Math.min(end, w32(oldTables.samples + count * 4)); count++; }
      instruments.length = 0;
      for (let id = 1; id <= Math.max(top, count); id++) {
        const entry = oldTables.samples + 4 * (id - 1);
        if (entry + 4 > buf.length) continue;
        const at = oldTables.samples + w32(entry), words = at + 2 <= buf.length ? w16(at) : 0;
        if (w32(entry) === 0 || words === 0) continue;
        const pcm = buf.slice(at + 2, Math.min(buf.length, at + 2 + words * 2));
        const scale = grid.placements.find(pl => pl.instrument === id)?.scale ?? 64;
        instruments[id - 1] = createSamplerInstrument(id, '', pcm, Math.min(64, scale), 8287, 0, 0);
      }
      // an entry past the grid's last instrument that holds no sample is not an instrument: no hole, no placeholder
      for (let i = top; i < instruments.length; i++) if (!instruments[i]) instruments.splice(i--, 1);
    }
    if (tables) {
      for (let id = 1; id <= top; id++) {
        const rec = tables.instrument + 2 * (id - 1) + ((w16(tables.instrument + 2 * (id - 1)) << 16) >> 16);
        if (rec < 0 || rec + 24 > buf.length) continue;
        // a zero loop long still reloads sampleBase + 0 (the Paula writes: the loop pair is sampleBase, 32 words of silence)
        const at = w32(rec) === 0 ? 0 : tables.sampleBase + w32(rec), loopAt = tables.sampleBase + w32(rec + 4), attack = w16(rec + 16) * 2, loopLen = (w32(rec + 4) === 0 ? 32 : w16(rec + 18)) * 2; // no loop long: 32 words of sampleBase, measured on all four such records
        if (at === 0 || attack === 0 || at + attack > buf.length) continue;
        let pcm = buf.slice(at, at + attack), loopStart = 0, loopEnd = attack;
        if (loopAt >= at && loopLen > 0 && loopAt + loopLen <= at + attack) { loopStart = loopAt - at; loopEnd = loopStart + loopLen; }
        else if (loopAt > 0 && loopLen > 0 && loopAt + loopLen <= buf.length) {
          // an attack with its loop elsewhere is one buffer: the attack, then the loop bytes
          pcm = new Uint8Array([...pcm, ...buf.subarray(loopAt, loopAt + loopLen)]);
          loopStart = attack; loopEnd = attack + loopLen;
        }
        // The Paula volume the replayer writes: gain * voice scale >> 8, or the sustain level of the volume envelope (the level it holds longest before it decays;
        // (level + 1) * scale, then * gain >> 16), halved, at most 64. The scale is the one in force at the first note.
        const scale = grid.placements.find(pl => pl.instrument === id)?.scale ?? 0;
        let level = -1;
        if (w32(rec + 8) !== 0) { const env = rec + 8 + w32(rec + 8); const held = new Map<number, number>(); for (let e = env; e < Math.min(env + 256, buf.length) && buf[e] !== 0; e++) held.set(buf[e], (held.get(buf[e]) ?? 0) + 1); for (const [l, n] of held) if (level < 0 || n > held.get(level)!) level = l; }
        const gain = w16(rec + 26);
        const paula = Math.min(64, (level < 0 ? (gain * scale) >> 8 : ((((level + 1) * scale) & 0xffff) * gain) >> 16) >> 1);
        const inst = createSamplerInstrument(id, '', pcm, scale > 0 ? paula : 64, 8287, loopStart, loopEnd);
        // The period is the table word times this record's base period (>> 16), so a base off ProTracker's leaves every note
        // the same few cents off its grid note (31537 on all of bombjack's: period 348 on E-2's 339, 45 cents flat). A key
        // plays the grid note's table period (keyboardPeriod), so the residual goes in the detune: the mean over its notes.
        const cents = grid.placements.filter(pl => pl.instrument === id && pl.period && noteToPeriod(pl.note)).map(pl => 1200 * Math.log2(noteToPeriod(pl.note) / pl.period!));
        if (cents.length && inst.sample) inst.sample.detune = Math.round(10 * cents.reduce((a, c) => a + c, 0) / cents.length) / 10;
        instruments[id - 1] = inst;
      }
    }
    for (let id = 1; id <= top; id++) instruments[id - 1] ??= { id, name: '', type: 'synth' as const, synthType: 'Synth' as const, effects: [], volume: 0, pan: 0 } as InstrumentConfig;
    return {
      name: `${moduleName} [Mark Cooksey ${variantLabel}]${subsongCount > 1 ? ` (${subsongCount} subsongs)` : ''}`,
      format: 'MOD' as TrackerFormat,
      patterns: grid.patterns, instruments, songPositions: grid.patterns.map((_, i) => i),
      songLength: grid.patterns.length, restartPosition: 0, numChannels: 4,
      initialSpeed: 1, initialBPM: 125, linearPeriods: false,
      uadeEditableFileData: buffer.slice(0) as ArrayBuffer,
      uadeEditableFileName: filename,
      uadePlayerTickGrid: true,
      ...(tunes ? fileSubsongsField(tunes) : {}),
      uadeVariableLayout: {
        formatId: 'markCooksey',
        numChannels: grid.voices,
        numFilePatterns: grid.blockRows.length,
        rowsPerPattern: R,
        moduleSize: buffer.byteLength,
        encoder: markCookseyEncoder,
        filePatternAddrs: grid.filePatternAddrs,
        filePatternSizes: grid.filePatternSizes,
        trackMap: grid.trackMap,
        blockRows: grid.blockRows,
        propagateSharedCells: true,
        noteBytes: grid.placements.map(pl => ({
          pattern: Math.floor(pl.tick / R), channel: pl.voice, row: pl.tick % R,
          offset: pl.offset, note: pl.note, base: pl.delta,
        })),
      } as UADEVariablePatternLayout,
    };
  }

  // ── Empty pattern (placeholder — other variants; UADE handles actual audio) ──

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
      originalInstrumentCount: sampleCount,
    },
  };

  // ── Annotate name with extracted info ────────────────────────────────────

  let displayName = `${moduleName} [Mark Cooksey ${variantLabel}]`;
  if (subsongCount > 1) {
    displayName += ` (${subsongCount} subsongs)`;
  }

  return {
    name: displayName,
    format: 'MOD' as TrackerFormat,
    patterns: [pattern],
    instruments,
    songPositions: songPositions.length > 0 ? songPositions : [0],
    songLength: songPositions.length || 1,
    restartPosition: 0,
    numChannels: 4,
    initialSpeed: 6,
    initialBPM: 125,
    linearPeriods: false,
    uadeEditableFileData: buffer.slice(0) as ArrayBuffer,
    uadeEditableFileName: filename,
    uadePatternLayout: {
      formatId: 'markCooksey',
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
