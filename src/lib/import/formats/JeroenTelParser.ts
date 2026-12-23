/**
 * JeroenTelParser.ts — Jeroen Tel Amiga music format (jt.* / mon_old.*) native parser
 *
 * Jeroen Tel (of Maniacs of Noise fame) composed music for many classic Amiga games
 * including Cybernoid, Myth, Turrican, and countless others. The module file is a
 * compiled 68k executable combining the player code and music data in a single file.
 *
 * Detection (from UADE "Jeroen Tel_v1.asm", DTP_Check2 routine):
 *   1. File must be > 1700 bytes.
 *   2. Scan the first 40 bytes (step 2) for the 4-byte sequence 0x02, 0x39, 0x00, 0x01
 *      (68k ANDI.B #$01, ($XXXXXXXX).L — the low word of the absolute address).
 *   3. When found at scanPos:
 *      - byte at scanPos+8  must be 0x66 (BNE opcode)
 *      - byte at scanPos+9  is D1 = instrument count (must be 1..127, i.e. >0 and <0x80)
 *      - bytes at scanPos+10..11 must be 0x4E, 0x75 (RTS instruction)
 *   4. Skip D1 bytes forward from scanPos+12:
 *      - If the word there is 0x4A39 (TST.B abs.l), check it appears 4 more times
 *        each 18 bytes apart.
 *      - Otherwise the longword there must be 0x78001839.
 *
 * Instrument count: byte at scanPos+9 (1–127).
 *
 * Single-file format: player code + music data + samples all in one binary blob.
 * UADE handles actual audio playback; this parser extracts pattern data for display.
 *
 * Reference: third-party/uade-3.05/amigasrc/players/wanted_team/JeroenTel/Jeroen Tel_v1.asm
 * Reference parsers: DaveLoweParser.ts, RichardJosephParser.ts
 */

import type { TrackerSong, TrackerFormat } from '@/engine/TrackerReplayer';
import type { Pattern, ChannelData, TrackerCell, InstrumentConfig } from '@/types';
import { createSamplerInstrument } from './AmigaUtils';
import type { UADEPatternLayout } from '@/engine/uade/UADEPatternEncoder';
import { JT_FX } from './commandStreamEffectGlyphs';
import { addCellEffect } from './cellEffectSlots';

// Editing: tracks are variable-length byte streams, so the layout is per cell (getCellFileOffset): the file offset of the
// note byte of the entry that starts on that row. Only a note edit is written (the entry's duration, instrument, volume and
// slide bytes stay); the grid shows the stored note and the voice's transpose is playTranspose, so the byte written is the
// grid note itself (JeroenTelExporter.ts).

// ── Constants ───────────────────────────────────────────────────────────────

/** Minimum file size enforced by the Check2 routine (ble.b Fault if <= 1700). */
const MIN_FILE_SIZE = 1701;

/** Maximum number of instruments to create as placeholders. */
const MAX_INSTRUMENTS = 128;
/** Grid note of the stored note 0: the player's period table starts at C-1 (periodToNote names its first period 13). */
const JT_NOTE_OFFSET = 13;
/** Periods in the player's table (nuade jt_internal.h). */
const JT_PERIOD_COUNT = 36;

// ── Format detection ───────────────────────────────────────────────────────

/**
 * Scan the first 40 bytes of `buf` (stepping by 2) looking for the 4-byte
 * sequence 0x02, 0x39, 0x00, 0x01 (68k ANDI.B #$01, abs.l low-word marker).
 *
 * Returns the scan position where the sequence was found, or -1 if not found.
 * This mirrors the Check / More logic in DTP_Check2.
 */
function findJeroenTelScanPos(buf: Uint8Array): number {
  // lea 40(A0), A1  →  limit is file base + 40
  const limit = 40;

  for (let pos = 0; pos + 3 < limit && pos + 3 < buf.length; pos += 2) {
    if (
      buf[pos] === 0x02 &&
      buf[pos + 1] === 0x39 &&
      buf[pos + 2] === 0x00 &&
      buf[pos + 3] === 0x01
    ) {
      return pos;
    }
  }
  return -1;
}

// ── Data pointer scanning ─────────────────────────────────────────────────

/** Read a big-endian unsigned 32-bit long from buf at offset. */
function readLong(buf: Uint8Array, off: number): number {
  return ((buf[off] << 24) | (buf[off + 1] << 16) | (buf[off + 2] << 8) | buf[off + 3]) >>> 0;
}

/** Read a big-endian unsigned 16-bit word from buf at offset. */
function readWord(buf: Uint8Array, off: number): number {
  return (buf[off] << 8) | buf[off + 1];
}

/** Result of scanning the 68k code for data table pointers. */
export interface JTDataPointers {
  origin: number;
  trackTableOff: number;
  subsongTableOff: number;
  sampleTableOff: number;
  /** Per voice, the track-list position it goes back to at the song's end. */
  restartPositions: number[];
}

/**
 * Replicate the UADE InitPlayer opcode chain to locate data table pointers.
 *
 * The 68k executable contains absolute addresses that reference the original
 * Amiga load address. The "origin" value lets us convert absolute→file offset:
 *   fileOffset = (absoluteAddr - origin) & 0xFFFFFFFF
 *
 * Returns null if any scan step fails (corrupt or unsupported variant).
 */
function scanJTDataPointers(buf: Uint8Array): JTDataPointers | null {
  const len = buf.length;

  // Find1: scan for 0x1400E302 → D7 = long at +6
  let pos = 0;
  while (pos + 9 < len) {
    if (readLong(buf, pos) === 0x1400E302) break;
    pos += 2;
  }
  if (pos + 9 >= len) return null;
  const d7 = readLong(buf, pos + 6);

  // Find2: scan for 0x03580328 → origin = D7 - (scanPos - fileStart)
  // In the ASM: A1 starts at modulePtr (=0 for us), walks forward.
  // After Find2: origin = D7 - A1 (where A1 is the file offset of the match)
  let pos2 = pos; // continue from where Find1 left off
  while (pos2 + 3 < len) {
    if (readLong(buf, pos2) === 0x03580328) break;
    pos2 += 2;
  }
  if (pos2 + 3 >= len) return null;
  // ASM: sub.l A0,A1 (A1 = pos2, A0 = 0 for file offset); sub.l A1,D7
  // origin = D7 - pos2
  const origin = (d7 - pos2) & 0xFFFFFFFF;

  // FindR: scan for 0xB23C00FF or 0x0C0100FF (the end of a track list)
  let posR = 0;
  while (posR + 3 < len) {
    const v = readLong(buf, posR);
    if (v === 0xB23C00FF || v === 0x0C0100FF) break;
    posR += 2;
  }
  if (posR + 3 >= len) return null;
  // Behind the compare with $FF: four move.b #position,abs.l, the track-list positions the voices go back to at the song's end
  // (nuade jt_module.c read_restart_positions); a player without them goes back to the start.
  const restartPositions = [0, 1, 2, 3].map((v) => (readWord(buf, posR + 6) === 0x13FC ? buf[posR + 9 + v * 8] ?? 0 : 0));

  // Find3: scan for 0x267C → track pointer table (next long is absolute addr)
  let pos3 = posR;
  while (pos3 + 5 < len) {
    if (readWord(buf, pos3) === 0x267C) {
      pos3 += 2; // point to the long after the opcode
      break;
    }
    pos3++;
  }
  if (pos3 + 3 >= len) return null;
  const trackTableAbs = readLong(buf, pos3);
  pos3 += 4;
  const trackTableOff = (trackTableAbs - origin) & 0xFFFFFFFF;

  // Find4: scan for 0x49F9 → sample table (next long is absolute addr)
  let pos4 = pos3;
  while (pos4 + 5 < len) {
    if (readWord(buf, pos4) === 0x49F9) {
      pos4 += 2;
      break;
    }
    pos4++;
  }
  if (pos4 + 3 >= len) return null;
  const sampleTableAbs = readLong(buf, pos4);
  pos4 += 4;
  const sampleTableOff = (sampleTableAbs - origin) & 0xFFFFFFFF;

  // Find5: scan for 0x0026267C → subsong voice ptrs base (skip 4, next long)
  let pos5 = pos4;
  while (pos5 + 7 < len) {
    if (readLong(buf, pos5) === 0x0026267C) break;
    pos5 += 2;
  }
  if (pos5 + 7 >= len) return null;
  // skip 4 bytes (the 0x0026267C), then read the long
  pos5 += 4;
  // The long at pos5 is the subsong voice ptrs base — we skip it for now
  pos5 += 4;

  // Find6: scan for 0x23F4 → subsong table (long at -4 relative to match+2)
  // ASM: Find6: cmp.w #$23F4,(A1)+; bne Find6 → after match A1 points past the word
  // Then: move.l -6(A1),D0 → reads the long that ends 6 bytes before current A1
  // Since A1 was incremented by 2 past the match: -6(A1) = matchPos - 4
  let pos6 = pos5;
  while (pos6 + 1 < len) {
    if (readWord(buf, pos6) === 0x23F4) break;
    pos6++;
  }
  if (pos6 < 4 || pos6 + 1 >= len) return null;
  // ASM reads -6(A1) where A1 = pos6+2, so the long is at pos6+2-6 = pos6-4
  const subsongTableAbs = readLong(buf, pos6 - 4);
  const subsongTableOff = (subsongTableAbs - origin) & 0xFFFFFFFF;

  // Sanity: all offsets must be within file
  if (trackTableOff >= len || sampleTableOff >= len || subsongTableOff >= len) {
    return null;
  }

  return { origin, trackTableOff, subsongTableOff, sampleTableOff, restartPositions };
}

/**
 * Number of instruments = highest non-null slot of the sample pointer table + 1.
 * The table's slots run up to the first record it points at (the records follow it
 * directly; the player's own count `Infos` is (firstRecord - (table + 4)) / 4).
 */
function countSampleTableEntries(buf: Uint8Array, ptrs: JTDataPointers): number {
  const t = ptrs.sampleTableOff;
  if (t + 4 > buf.length) return 0;
  const firstAbs = readLong(buf, t);
  const firstOff = (firstAbs - ptrs.origin) >>> 0;
  if (firstOff <= t || firstOff > buf.length) return 0;
  const slots = (firstOff - t - 4) >> 2; // the player's own `Infos`
  let last = 0;
  for (let i = 0; i < slots; i++) {
    if (readLong(buf, t + i * 4) !== 0) last = i + 1;
  }
  return last;
}

/**
 * The sample of instrument `index` (0-based), from the record the player reads for an instrument change
 * (table[index] -> record). Layout, read off the records and checked against the bytes in chip RAM
 * (jeroenTelKeys.test.ts): word volume, word length in words, long sample address, long loop address, word
 * loop length in words (one word = play once, then silence); addresses are in the player's own origin.
 * Null when the record names bytes outside the file.
 */
export function readJTSample(buf: Uint8Array, ptrs: JTDataPointers, index: number): { volume: number; pcm: Uint8Array; loopStart: number; loopEnd: number } | null {
  const slot = ptrs.sampleTableOff + index * 4;
  if (slot + 4 > buf.length) return null;
  const rec = (readLong(buf, slot) - ptrs.origin) >>> 0;
  if (rec + 16 > buf.length) return null;
  const volume = readWord(buf, rec);
  const lenBytes = readWord(buf, rec + 2) * 2;
  const start = (readLong(buf, rec + 4) - ptrs.origin) >>> 0;
  const loopAt = (readLong(buf, rec + 8) - ptrs.origin) >>> 0;
  const loopBytes = readWord(buf, rec + 12) * 2;
  if (lenBytes <= 2 || start + lenBytes > buf.length) return null;
  const attack = buf.slice(start, start + lenBytes);
  if (loopBytes <= 2) return { volume, pcm: attack, loopStart: 0, loopEnd: 0 };
  const rel = loopAt - start;
  if (loopAt >= start && rel + loopBytes <= lenBytes) return { volume, pcm: attack, loopStart: rel, loopEnd: rel + loopBytes };
  if (loopAt + loopBytes > buf.length) return { volume, pcm: attack, loopStart: 0, loopEnd: 0 };
  // the loop lies outside the attack: one buffer, the attack and then the loop
  const pcm = new Uint8Array(lenBytes + loopBytes);
  pcm.set(attack, 0);
  pcm.set(buf.subarray(loopAt, loopAt + loopBytes), lenBytes);
  return { volume, pcm, loopStart: lenBytes, loopEnd: lenBytes + loopBytes };
}

// ── Track data parsing ────────────────────────────────────────────────────

/** One entry of a JT track: what the player does when the voice's duration has run out. */
interface JTTrackEntry {
  duration: number;    // the voice reads its next entry duration + 1 steps later
  note: number;        // the stored note byte, 0 = C-1; -1 for a pause
  instrument: number;  // instrument table index (-1 = no change)
  arpeggio: number;    // arpeggio list number (-1 = the entry names none)
  slideSpeed: number;  // period units per tick towards slideTarget (0 = no slide)
  slideTarget: number; // note byte the slide ends on
  legato: boolean;     // the instrument is not started again
  noteAt: number;      // file offset of the note byte (-1: a pause has none)
}

/**
 * Decode the track at `trackOff` byte for byte as the player does (third-party/nuade/players/jeroentel/jeroentel.c read_note):
 *   head: bits 0-4 duration, bit 5 legato, bits 6-7 kind.
 *   head >= 0xE0: an arpeggio number follows (and turns legato off), then the kind is read from the byte after it; the duration
 *   stays the head's.
 *   kind 0xC0: pause. 0x80: instrument number, optionally an arpeggio number with bit 7 set. 0x40: slide speed, slide target.
 *   Every kind but a pause ends with the note byte (bit 7: the note vibrates without the instrument's delay).
 *   0xFF after an entry ends the track; the entry itself still lasts its duration.
 */
function parseJTTrack(buf: Uint8Array, trackOff: number): JTTrackEntry[] {
  const entries: JTTrackEntry[] = [];
  const byteAt = (i: number): number => buf[trackOff + i] ?? 0xFF;
  const MAX_ENTRIES = 512; // safety limit
  let pos = 0;

  while (entries.length < MAX_ENTRIES && trackOff + pos < buf.length) {
    let at = pos;
    const head = byteAt(at);
    let kind = head;
    const entry: JTTrackEntry = {
      duration: head & 0x1F, note: -1, instrument: -1, arpeggio: -1, slideSpeed: 0, slideTarget: 0, legato: (head & 0x20) !== 0, noteAt: -1,
    };
    if (head >= 0xE0) {
      entry.arpeggio = byteAt(++at);
      kind = byteAt(++at);
      entry.legato = false;
    }
    if (kind >= 0xC0) {
      entry.legato = false;
      entries.push(entry);
      if (byteAt(at + 1) === 0xFF) break;
      pos++; // the player steps over one byte, also when an arpeggio number came first
      continue;
    }
    if ((kind & 0xC0) === 0x80) {
      entry.instrument = byteAt(++at);
      if (byteAt(at + 1) & 0x80) {
        entry.arpeggio = byteAt(++at) & 0x7F;
        entry.legato = false;
      }
    } else if ((kind & 0xC0) === 0x40) {
      entry.slideSpeed = byteAt(++at);
      entry.slideTarget = byteAt(++at);
    }
    entry.note = byteAt(++at);
    entry.noteAt = trackOff + at;
    entries.push(entry);
    if (byteAt(at + 1) === 0xFF) break;
    pos = at + 1;
  }

  return entries;
}

// ── Format detection ───────────────────────────────────────────────────────

/**
 * Return true if the buffer passes the full DTP_Check2 detection algorithm.
 *
 * When `filename` is supplied the basename is also checked for the expected
 * UADE prefixes (`jt.` or `mon_old.`).  The prefix check alone is not
 * sufficient; the binary scan is always performed.
 */
export function isJeroenTelFormat(buffer: ArrayBuffer, filename?: string): boolean {
  const buf = new Uint8Array(buffer);

  // ── Prefix / extension check (optional fast-reject) ─────────────────────
  // UADE canonical names use prefix: jt.songname or mon_old.songname
  // Common rip naming uses extension: songname.jt
  if (filename !== undefined) {
    const baseName = (filename.split('/').pop() ?? filename).toLowerCase();
    const hasPrefix = baseName.startsWith('jt.') || baseName.startsWith('mon_old.');
    const hasExtension = baseName.endsWith('.jt');
    if (!hasPrefix && !hasExtension) {
      return false;
    }
  }

  // ── Minimum size ─────────────────────────────────────────────────────────
  if (buf.length < MIN_FILE_SIZE) return false;

  // ── Scan for marker ───────────────────────────────────────────────────────
  const scanPos = findJeroenTelScanPos(buf);
  if (scanPos === -1) return false;

  // ── Structural checks after marker ───────────────────────────────────────
  // After the 4-byte match the assembly does: addq.l #8, A0
  // So the fields of interest are:
  //   scanPos + 8  → must be 0x66
  //   scanPos + 9  → D1 (instrument count; must be 1..127)
  //   scanPos + 10 → must be 0x4E
  //   scanPos + 11 → must be 0x75
  if (scanPos + 11 >= buf.length) return false;

  if (buf[scanPos + 8] !== 0x66) return false;

  const d1 = buf[scanPos + 9];
  if (d1 === 0 || d1 >= 0x80) return false;   // bmi / beq → Fault

  if (buf[scanPos + 10] !== 0x4e || buf[scanPos + 11] !== 0x75) return false;

  // ── Post-RTS structural check ─────────────────────────────────────────────
  // The ASM reads: ext.w D1; add.w D1, A0 — but A0 here is the pointer *past*
  // the RTS (at scanPos+12), and D1 is the sign-extended byte from scanPos+9.
  // For real files D1 is 0x02, making the "skip" 2 bytes — landing at offset 14.
  // However, the reference files have 0x78001839 at scanPos+12 (offset 12), NOT
  // at scanPos+14.  Tracing the actual ASM more carefully: the ANDI.B sequence
  // is 8 bytes (02 39 00 01 xx xx xx xx), then BNE+D1+RTS at +8..+11.  The label
  // "Good" / "NoOne" check happens at (A0) where A0 = scanPos+12 before the
  // ext.w/add.w step.  D1 is a byte used as an offset INTO the data, not an
  // additional skip past the RTS.  Empirically, 0x78001839 sits at scanPos+12
  // in every real Jeroen Tel file tested.
  const checkOff = scanPos + 12;
  if (checkOff + 3 >= buf.length) return false;

  const word0 = (buf[checkOff] << 8) | buf[checkOff + 1];

  if (word0 === 0x4a39) {
    // NextOne loop: 4 more checks of 0x4A39, each 18 bytes apart
    // dbf D1,NextOne with D1=3 means we check at offsets 0, 18, 36, 54, 72
    for (let i = 1; i <= 4; i++) {
      const off = checkOff + i * 18;
      if (off + 1 >= buf.length) return false;
      const w = (buf[off] << 8) | buf[off + 1];
      if (w !== 0x4a39) return false;
    }
  } else {
    // NoOne path: cmp.l #$78001839, (A0)
    const long0 =
      ((buf[checkOff] << 24) |
        (buf[checkOff + 1] << 16) |
        (buf[checkOff + 2] << 8) |
        buf[checkOff + 3]) >>>
      0;
    if (long0 !== 0x78001839) return false;
  }

  return true;
}

// ── Main parser ────────────────────────────────────────────────────────────

/**
 * Parse a Jeroen Tel module file into a TrackerSong.
 *
 * The format is a compiled 68k executable; there is no public specification
 * of the internal layout beyond what the UADE EaglePlayer uses for detection.
 * This parser creates a metadata-only TrackerSong with placeholder instruments.
 * Actual audio playback is always delegated to UADE.
 *
 * @param buffer   Raw file bytes (ArrayBuffer)
 * @param filename Original filename (used to derive module name and detect variant)
 */
export async function parseJeroenTelFile(
  buffer: ArrayBuffer,
  filename: string,
): Promise<TrackerSong> {
  const buf = new Uint8Array(buffer);

  if (!isJeroenTelFormat(buffer, filename)) {
    throw new Error('Not a Jeroen Tel module');
  }

  // ── Module name from filename ─────────────────────────────────────────────

  const baseName = (filename.split('/').pop() ?? filename);
  // Strip "jt." or "mon_old." prefix (case-insensitive)
  const moduleName =
    baseName.replace(/^jt\./i, '').replace(/^mon_old\./i, '') || baseName;

  // ── Instrument count from scan ─────────────────────────────────────────────

  // The byte at scanPos+9 is the BNE displacement of the detection check, NOT an
  // instrument count. The replayer picks table[byte] for an instrument change
  // (lbC000162: ASL.W #2,D1 / move.l 0(A4,D1.W),A4), so the instruments are the
  // pointer slots of the sample table the player loads with `lea x,a4` (0x49F9).
  const ptrs = scanJTDataPointers(buf);
  const numInstruments = Math.min(ptrs ? countSampleTableEntries(buf, ptrs) : 0, MAX_INSTRUMENTS);

  // ── Instrument placeholders ──────────────────────────────────────────────

  const instruments: InstrumentConfig[] = [];

  for (let i = 0; i < numInstruments; i++) {
    // The record names the sample: the instrument is a Sampler (a key plays it; the song plays through UADE).
    const smp = ptrs ? readJTSample(buf, ptrs, i) : null;
    if (smp) {
      instruments.push(createSamplerInstrument(i + 1, '', smp.pcm, Math.min(64, smp.volume), 8287, smp.loopStart, smp.loopEnd));
      continue;
    }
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

  if (instruments.length === 0) {
    instruments.push({
      id: 1,
      name: '',
      type: 'synth' as const,
      synthType: 'Synth' as const,
      effects: [],
      volume: 0,
      pan: 0,
    } as InstrumentConfig);
  }

  // ── Scan for data pointers ──────────────────────────────────────────────

  // ── Build patterns ──────────────────────────────────────────────────────

  const patterns: Pattern[] = [];
  const songPositions: number[] = [];

  if (ptrs) {
    // Read subsong 0: 4 voice sequence pointers at subsongTableOff
    // Each subsong entry is 18 bytes: 4 longs (voice ptrs) + 2 bytes (speed)
    const subsongOff = ptrs.subsongTableOff;

    // Read 4 voice sequence pointers (absolute, convert to file offsets)
    const voiceSeqOffs: number[] = [];
    for (let v = 0; v < 4; v++) {
      if (subsongOff + v * 4 + 3 >= buf.length) {
        voiceSeqOffs.push(0);
        continue;
      }
      const abs = readLong(buf, subsongOff + v * 4);
      voiceSeqOffs.push((abs - ptrs.origin) & 0xFFFFFFFF);
    }

    // Read speed values from subsong entry
    // +16 is the voice slot (always 12), +17 the speed: a step every speed + 2 ticks at 50 Hz (nuade jeroentel.c jt_tick:
    // the counter runs $FF (notes read), $FE -> speed, ..., 0 (durations count down)).
    let speed1 = 6;
    if (subsongOff + 17 < buf.length) speed1 = buf[subsongOff + 17] + 2;

    // Parse each voice's sequence to determine steps
    // Voice sequence format: bytes where < 0x80 = track index, >= 0x80 = transpose delta,
    // 0xFF = end, 0xFE = stop
    interface VoiceStep {
      trackIndex: number;
      transpose: number;
    }
    const voiceSteps: VoiceStep[][] = [[], [], [], []];
    /** Per voice: the step its restart position names (steps are counted without the transpose entries). */
    const restartSteps = [0, 0, 0, 0];
    /** Per pattern, channel, row: file offset of the note byte of the entry starting there (-1: none). */
    const cellOffsetMap: number[][][] = [];
    /** Per pattern, channel, row: the track-list transpose the player adds to the note there. */
    const transposeMap: number[][][] = [];

    for (let v = 0; v < 4; v++) {
      let seqOff = voiceSeqOffs[v];
      if (seqOff >= buf.length) continue;
      const restartOff = seqOff + ptrs.restartPositions[v];
      let transpose = 0;
      const MAX_STEPS = 256;
      let stepCount = 0;

      while (seqOff < buf.length && stepCount < MAX_STEPS) {
        const b = buf[seqOff];
        if (b === 0xFF || b === 0xFE) break;
        if (seqOff === restartOff) restartSteps[v] = stepCount;

        if (b >= 0x80) {
          // Transpose: value - 0xC0 (signed)
          transpose = (b - 0xC0) | 0; // sign-extend via |0
          seqOff++;
          continue;
        }

        // Track index
        voiceSteps[v].push({ trackIndex: b, transpose });
        seqOff++;
        stepCount++;
      }
    }

    // Each voice walks its own sequence: a track ends on that voice alone, so the voices are not in step at
    // sequence boundaries (nuade jeroentel.c step_voice). The grid is therefore one timeline per voice, laid
    // end to end and cut into fixed-size patterns, with a per-row transpose for the note edit.
    const voiceRows: TrackerCell[][] = [[], [], [], []];
    const voiceOffs: number[][] = [[], [], [], []];
    const voiceTransposes: number[][] = [[], [], [], []];
    const restartRows = [0, 0, 0, 0];
    for (let ch = 0; ch < 4; ch++) {
      for (const [stepIndex, vstep] of voiceSteps[ch].entries()) {
        if (stepIndex === restartSteps[ch]) restartRows[ch] = voiceRows[ch].length;
        // Look up track pointer: trackTableOff + trackIndex * 4 -> absolute pointer
        const tpOff = ptrs.trackTableOff + vstep.trackIndex * 4;
        if (tpOff + 3 >= buf.length) continue;
        const trackAbs = readLong(buf, tpOff);
        const trackFileOff = (trackAbs - ptrs.origin) & 0xFFFFFFFF;
        if (trackFileOff >= buf.length) continue;

        for (const entry of parseJTTrack(buf, trackFileOff)) {
          // The stored note, not the heard one: the track list's transpose is the layout's playTranspose.
          const cell: TrackerCell = {
            note: entry.note >= 0 ? Math.min(96, (entry.note & 0x7F) + JT_NOTE_OFFSET) : 0,
            instrument: entry.instrument >= 0 ? entry.instrument + 1 : 0,
            volume: 0, effTyp: 0, eff: 0, effTyp2: 0, eff2: 0,
          };
          if (entry.arpeggio >= 0) addCellEffect(cell, JT_FX.arpeggio, entry.arpeggio);
          if (entry.slideSpeed > 0) {
            addCellEffect(cell, JT_FX.slideSpeed, entry.slideSpeed);
            addCellEffect(cell, JT_FX.slideTarget, entry.slideTarget);
          }
          if (entry.legato) addCellEffect(cell, JT_FX.legato, 1);
          if (entry.note >= 0x80) addCellEffect(cell, JT_FX.vibrato, 1);
          voiceRows[ch].push(cell);
          voiceOffs[ch].push(entry.noteAt);
          voiceTransposes[ch].push(vstep.transpose);
          // An entry of duration d holds its voice d + 1 steps (read at $FF with duration d; counted down at 0 until $FF).
          for (let d = 1; d <= entry.duration; d++) {
            voiceRows[ch].push({ note: 0, instrument: 0, volume: 0, effTyp: 0, eff: 0, effTyp2: 0, eff2: 0 });
            voiceOffs[ch].push(-1);
            voiceTransposes[ch].push(vstep.transpose);
          }
        }
      }
    }

    // The first voice to reach its sequence end ($FF) sends all four back to their restart position (nuade end_song), so the
    // song is as long as its shortest voice; the rest of a longer voice is never heard.
    const voiceLengths = voiceRows.map((r) => r.length).filter((n) => n > 0);
    const totalRows = Math.max(1, voiceLengths.length > 0 ? Math.min(...voiceLengths) : 1);
    const JT_ROWS_PER_PATTERN = 64;
    // A pattern starts on the row the song goes back to, so that the restart is a song position.
    // shortcut: voices that go back to different rows have no common loop row and restart at 0, unroll the loop if a song does it
    const loopRow = restartRows.every((r) => r === restartRows[0]) && restartRows[0] < totalRows ? restartRows[0] : 0;
    const patternStarts: number[] = [];
    for (let r = 0; r < loopRow; r += JT_ROWS_PER_PATTERN) patternStarts.push(r);
    const restartPosition = patternStarts.length;
    for (let r = loopRow; r < totalRows; r += JT_ROWS_PER_PATTERN) patternStarts.push(r);
    const numSteps = patternStarts.length;

    for (let step = 0; step < numSteps; step++) {
      const start = patternStarts[step];
      const patLen = (patternStarts[step + 1] ?? totalRows) - start;

      const channels: ChannelData[] = Array.from({ length: 4 }, (_, ch) => ({
        id: `channel-${ch}`,
        name: `Channel ${ch + 1}`,
        muted: false,
        solo: false,
        collapsed: false,
        volume: 100,
        pan: ch === 0 || ch === 3 ? -50 : 50,
        instrumentId: null,
        color: null,
        rows: Array.from({ length: patLen }, (_, r) => voiceRows[ch][start + r]
          ?? { note: 0, instrument: 0, volume: 0, effTyp: 0, eff: 0, effTyp2: 0, eff2: 0 }),
      }));

      cellOffsetMap.push([0, 1, 2, 3].map((ch) =>
        Array.from({ length: patLen }, (_, r) => voiceOffs[ch][start + r] ?? -1)));
      transposeMap.push([0, 1, 2, 3].map((ch) =>
        Array.from({ length: patLen }, (_, r) => voiceTransposes[ch][start + r] ?? 0)));

      const pattern: Pattern = {
        id: `pattern-${step}`,
        name: `Pattern ${step}`,
        length: patLen,
        channels,
        importMetadata: {
          sourceFormat: 'MOD' as const,
          sourceFile: filename,
          importedAt: new Date().toISOString(),
          originalChannelCount: 4,
          originalPatternCount: numSteps,
          originalInstrumentCount: numInstruments,
        },
      };

      patterns.push(pattern);
      songPositions.push(step);
    }

    // If we got patterns, return with parsed data
    if (patterns.length > 0) {
      // The notes as parsed: an edit is told from the file by comparing against these, not the live grid.
      const parsedNotes = patterns.map((pt) => pt.channels.map((c) => c.rows.map((r) => r.note)));
      return {
        name: `${moduleName} [Jeroen Tel] (${numInstruments} smp)`,
        format: 'MOD' as TrackerFormat,
        patterns,
        instruments,
        songPositions,
        songLength: songPositions.length,
        restartPosition,
        numChannels: 4,
        initialSpeed: speed1,
        initialBPM: 125,
        linearPeriods: false,
        // The counter starts one whole step before the first notes are read (nuade jt_start, jt_tick).
        uadePlayerTickGrid: true,
        uadePlayerFirstTick: speed1,
        uadeEditableFileData: buffer.slice(0) as ArrayBuffer,
        uadeEditableFileName: filename,
        uadePatternLayout: {
          formatId: 'jeroenTel',
          patternDataFileOffset: 0, // not used (getCellFileOffset overrides)
          bytesPerCell: 1,
          rowsPerPattern: 64,
          numChannels: 4,
          numPatterns: patterns.length,
          moduleSize: buffer.byteLength,
          encodeCell: () => new Uint8Array(1),
          decodeCell: () => ({ note: 0, instrument: 0, volume: 0, effTyp: 0, eff: 0, effTyp2: 0, eff2: 0 }),
          effectPatches: (pattern, row, channel, cell) => {
            const wasNote = parsedNotes[pattern]?.[channel]?.[row];
            const at = cellOffsetMap[pattern]?.[channel]?.[row] ?? -1;
            if (wasNote === undefined || cell.note === wasNote) return { patches: [], noteUnchanged: true };
            if (at < 0) return { patches: [], noteUnchanged: false };
            // Every entry with a note byte plays a note, and the period table has 36: anything else has no byte to store.
            const raw = cell.note - JT_NOTE_OFFSET;
            if (raw < 0 || raw >= JT_PERIOD_COUNT) return { patches: [], noteUnchanged: true, refusal: 'a Jeroen Tel note is one of C-1 to B-3 and cannot be removed' };
            return { patches: [[at, (buf[at] & 0x80) | raw]], noteUnchanged: true };
          },
          playTranspose: (pattern: number, row: number, channel: number): number =>
            transposeMap[pattern]?.[channel]?.[row] ?? 0,
          getCellFileOffset: (pattern: number, row: number, channel: number): number =>
            cellOffsetMap[pattern]?.[channel]?.[row] ?? -1,
        } as UADEPatternLayout,
      };
    }
  }

  // ── Fallback: empty pattern if scanning failed ──────────────────────────

  const emptyRows: TrackerCell[] = Array.from({ length: 64 }, () => ({
    note: 0,
    instrument: 0,
    volume: 0,
    effTyp: 0,
    eff: 0,
    effTyp2: 0,
    eff2: 0,
  }));

  const fallbackPattern: Pattern = {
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
      pan: ch === 0 || ch === 3 ? -50 : 50,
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
      originalInstrumentCount: numInstruments,
    },
  };

  return {
    name: `${moduleName} [Jeroen Tel] (${numInstruments} smp)`,
    format: 'MOD' as TrackerFormat,
    patterns: [fallbackPattern],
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
  };
}
