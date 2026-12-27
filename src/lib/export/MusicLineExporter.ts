/**
 * MusicLineExporter.ts — Export TrackerSong / instruments as native MusicLine Editor (.ml / .mli) files.
 *
 * Binary format verified 1:1 against Reference Code/musicline-vasm/Mline116.asm:
 *   SaveModule     @ lines 6980–7520
 *   SaveExternInst @ ~8300
 *
 * Module file layout:
 *   "MLEDMODL"(8) + extraHeaderSize(u32BE = 0) + chunks(VERS→TUNE→PART×N→INST×I→SMPL×I)
 *
 * Chunk format: id[4] + u32BE(chunkSize) + chunkData
 *   TUNE: chunkSize = 40 (fixed header only); channel sizes + data written sequentially after
 *   SMPL: chunkSize = 50 + pcmLen; 6-byte extra header written BEFORE chunkData but NOT counted
 *   INST: chunkSize = 206 (exact INST struct size)
 *   PART: chunkSize = 2 + compressedLen (2-byte partNum + RLE data)
 *
 * Standalone instrument file layout:
 *   "MLED"(4) + "INST"(4) + extraHeaderSize(u32BE = 0) + chunks(VERS→INST→SMPL)
 */

import type { TrackerSong } from '@/engine/TrackerReplayer';
import { ownFramesWav } from '@/lib/import/formats/AmigaUtils';
import { parseMusicLineFile } from '@/lib/import/formats/MusicLineParser';
import type { Pattern } from '@/types';
import type { InstrumentConfig } from '@/types/instrument';
import { exportLoopPoints } from './exportLoopPoints';
import { withInstrumentSlots } from './instrumentSlots';

// ── Sequential binary writer ───────────────────────────────────────────────

class ByteWriter {
  private buf: number[] = [];

  writeU8(v: number): void { this.buf.push(v & 0xFF); }

  writeU16BE(v: number): void {
    this.buf.push((v >> 8) & 0xFF, v & 0xFF);
  }

  writeU32BE(v: number): void {
    this.buf.push((v >>> 24) & 0xFF, (v >>> 16) & 0xFF, (v >>> 8) & 0xFF, v & 0xFF);
  }

  /** Write a signed 16-bit big-endian value (handles negative numbers). */
  writeI16BE(v: number): void {
    const u = v < 0 ? v + 65536 : v;
    this.buf.push((u >> 8) & 0xFF, u & 0xFF);
  }

  /** Write exactly `len` bytes from `s` (padded with zeros). */
  writeStr(s: string, len: number): void {
    for (let i = 0; i < len; i++) this.buf.push(i < s.length ? (s.charCodeAt(i) & 0xFF) : 0);
  }

  /** Write a 4-character chunk ID string. */
  writeChunkId(id: string): void {
    for (let i = 0; i < 4; i++) this.buf.push(id.charCodeAt(i) & 0xFF);
  }

  writeZeros(n: number): void { for (let i = 0; i < n; i++) this.buf.push(0); }
  writeBytes(data: Uint8Array): void { for (const b of data) this.buf.push(b); }

  get length(): number { return this.buf.length; }
  build(): Uint8Array { return new Uint8Array(this.buf); }
}

// ── PCM extraction ─────────────────────────────────────────────────────────

/**
 * Extract 8-bit signed PCM from a sampler InstrumentConfig.
 *
 * The parser stores PCM as a 16-bit WAV (pcm8ToWAV: s8 * 256 → s16) in
 * `sample.audioBuffer` or as a base64 data URL in `sample.url`.
 * To recover the original bytes: read S16LE, arithmetic-right-shift 8 → S8.
 *
 * Returns at least 2 silent bytes if no sample data is available.
 */
function extractPcm(inst: InstrumentConfig): Uint8Array {
  const sample = inst.sample;
  if (!sample) return new Uint8Array(2);

  let wavBuf: ArrayBuffer | null = null;

  if (sample.audioBuffer instanceof ArrayBuffer && sample.audioBuffer.byteLength > 44) {
    wavBuf = sample.audioBuffer;
  } else if (typeof sample.url === 'string' && sample.url.startsWith('data:')) {
    const b64 = sample.url.split(',')[1];
    if (b64) {
      try {
        const bin = atob(b64);
        const bytes = new Uint8Array(bin.length);
        for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
        wavBuf = bytes.buffer;
      } catch {
        // atob can throw on malformed base64; fall through to silence
      }
    }
  }

  if (!wavBuf || wavBuf.byteLength <= 44) return new Uint8Array(2);

  wavBuf = ownFramesWav(wavBuf, sample.sampleRate);
  const view = new DataView(wavBuf);
  const numSamples = (wavBuf.byteLength - 44) >> 1; // 16-bit mono → N samples
  const out = new Uint8Array(numSamples);
  for (let i = 0; i < numSamples; i++) {
    // pcm8ToWAV: s16 = s8 * 256  →  s8 = s16 >> 8  (arithmetic shift preserves sign bit pattern)
    const s16 = view.getInt16(44 + i * 2, true);
    out[i] = (s16 >> 8) & 0xFF;
  }
  return out;
}

// ── PART raw data (1536 bytes) builder ────────────────────────────────────

/**
 * Convert a single-voice DEViLBOX Pattern to a 1536-byte raw PART buffer.
 * Reverses buildPattern() + mapMLEffect() from MusicLineParser.ts.
 *
 * Row layout (12 bytes): [note, instr, eff0Num, eff0Par, eff1Num, eff1Par, eff2Num, eff2Par, eff3Num, eff3Par, eff4Num, eff4Par]
 * Note encoding: mlNote = cell.note + 12  (parser stored cell.note = mlNote - 12)
 */
function buildPartRawData(pattern: Pattern): Uint8Array {
  const raw = new Uint8Array(128 * 12); // zero-init
  const ch = pattern.channels[0];
  if (!ch?.rows) return raw;

  const rowCount = Math.min(128, ch.rows.length);
  for (let row = 0; row < rowCount; row++) {
    const cell = ch.rows[row];
    if (!cell) continue;
    const base = row * 12;

    if (cell.note > 0) raw[base] = Math.min(255, cell.note + 12); // XM → ML note
    if (cell.instrument > 0) raw[base + 1] = cell.instrument & 0xFF;

    const fx0 = unmapMLEffect(cell.effTyp ?? 0, cell.eff ?? 0);
    raw[base + 2] = fx0.effectNum;
    raw[base + 3] = fx0.effectPar;

    const fx1 = unmapMLEffect(cell.effTyp2 ?? 0, cell.eff2 ?? 0);
    raw[base + 4] = fx1.effectNum;
    raw[base + 5] = fx1.effectPar;

    const fx2 = unmapMLEffect(cell.effTyp3 ?? 0, cell.eff3 ?? 0);
    raw[base + 6] = fx2.effectNum;
    raw[base + 7] = fx2.effectPar;

    const fx3 = unmapMLEffect(cell.effTyp4 ?? 0, cell.eff4 ?? 0);
    raw[base + 8] = fx3.effectNum;
    raw[base + 9] = fx3.effectPar;

    const fx4 = unmapMLEffect(cell.effTyp5 ?? 0, cell.eff5 ?? 0);
    raw[base + 10] = fx4.effectNum;
    raw[base + 11] = fx4.effectPar;
  }
  return raw;
}

/** Reverse of mapMLEffect() in MusicLineParser.ts. */
export function unmapMLEffect(effTyp: number, eff: number): { effectNum: number; effectPar: number } {
  // The inverse of mapMLEffect (MusicLineParser.ts).
  switch (effTyp) {
    case 0x01: return { effectNum: 0x01, effectPar: eff }; // slide up
    case 0x02: return { effectNum: 0x02, effectPar: eff }; // slide down
    case 0x03: return { effectNum: 0x03, effectPar: eff }; // portamento
    case 0x0C: return { effectNum: 0x10, effectPar: eff }; // volume
    case 0x0A: {
      const hi = (eff >> 4) & 0x0F, lo = eff & 0x0F;
      if (hi > 0) return { effectNum: 0x11, effectPar: hi }; // volume slide up
      return lo > 0 ? { effectNum: 0x12, effectPar: lo } : { effectNum: 0, effectPar: 0 };
    }
    case 0x0F: return { effectNum: 0x42, effectPar: eff }; // speed, all voices
    default:   return { effectNum: 0, effectPar: 0 };
  }
}

// ── PART RLE compressor ────────────────────────────────────────────────────

/**
 * Compress a 1536-byte raw PART buffer to MusicLine RLE format.
 * Reverses decompressPart() from MusicLineParser.ts.
 *
 * Algorithm (from SavePart @ Mline116.asm):
 *   Trim trailing empty rows.
 *   For each non-trailing row:
 *     1 ctrl byte: bit N = column N has non-zero data
 *     For each of 6 columns: if bit N set, write 2 bytes
 *   End marker: 0xFF
 */
function compressPart(raw: Uint8Array): Uint8Array {
  // Find last non-empty row
  let lastRow = -1;
  outer:
  for (let row = 127; row >= 0; row--) {
    const base = row * 12;
    for (let b = 0; b < 12; b++) {
      if (raw[base + b] !== 0) { lastRow = row; break outer; }
    }
  }

  const w = new ByteWriter();
  for (let row = 0; row <= lastRow; row++) {
    const base = row * 12;
    let ctrl = 0;
    for (let col = 0; col < 6; col++) {
      const cb = base + col * 2;
      if (raw[cb] !== 0 || raw[cb + 1] !== 0) ctrl |= (1 << col);
    }
    w.writeU8(ctrl);
    for (let col = 0; col < 6; col++) {
      if (ctrl & (1 << col)) {
        w.writeU8(raw[base + col * 2]);
        w.writeU8(raw[base + col * 2 + 1]);
      }
    }
  }
  w.writeU8(0xFF); // end marker (bit7=1)
  return w.build();
}

// ── Channel track table serializer ────────────────────────────────────────

/**
 * Serialize a channel's track table (pattern indices and commands) to chnl_Data bytes.
 *
 * Play-part entry (2 bytes):
 *   byte0 = partNum & 0xFF
 *   byte1 = ((partNum >> 8) & 0x03) << 6 | (transpose + 0x10)   (high bits + position transpose, 0x10 = none)
 * End command (2 bytes): [0x00, 0x60]   (CHNL_CMD_FLAG|CHNL_CMD_END = 0x20|0x40)
 */
function buildChnlData(entries: readonly number[], patterns: Pattern[], transposes: readonly number[] = []): Uint8Array {
  const w = new ByteWriter();
  // Track-table values are pattern indices or ML_TRACK_CMD_* commands; a command keeps its own bytes (no transpose)
  entries.forEach((v, j) => w.writeBytes(new Uint8Array(encodeChnlEntry(v, patterns, transposes[j] ?? 0))));
  if (!entries.length || !(entries[entries.length - 1] & 0x8000)) {
    w.writeU8(0x00); // END: byte0 = 0
    w.writeU8(0x60); // END: byte1 = 0x60 = CHNL_CMD_FLAG(0x20) | CHNL_CMD_END(0x40)
  }
  return w.build();
}

// ── Volume helper ─────────────────────────────────────────────────────────

/** Get ML-compatible volume (0-64) from an InstrumentConfig. */
function getInstVolumeML(inst: InstrumentConfig): number {
  const dv = inst.metadata?.modPlayback?.defaultVolume;
  if (typeof dv === 'number' && dv >= 0) return Math.min(64, Math.round(dv));
  const linear = Math.round(Math.pow(10, inst.volume / 20) * 64);
  return Math.max(0, Math.min(64, linear));
}

// ── INST chunk data builder (206 bytes) ───────────────────────────────────

/**
 * Build the 206-byte INST chunk data for one instrument.
 *
 * Layout (from inst_SIZE=206 struct in Mline116.asm):
 *   title[32] + smplNumber[1] + smplType[1] + smplPointer[4] + smplLength[2] +
 *   smplRepPointer[4] + smplRepLength[2] + fineTune[2] + semiTone[2] +
 *   smplStart[2] + smplEnd[2] + smplRepStart[2] + smplRepLen[2] + volume[2] +
 *   transpose[1] + slideSpeed[1] + effects1[1] + effects2[1]   (= 64 bytes)
 *   + ADSR/Vibrato/Tremolo/Arpeggio/Transform/Phase/Mix/Resonance/Filter/Loop (= 142 bytes)
 *   Total = 206 bytes.
 *
 * All Amiga runtime pointers (smplPointer, smplRepPointer) are written as 0.
 *
 * @param smplNumber  1-based SMPL chunk this instrument plays, 0 = none (Mline116.asm:5500 counts from 1; real files: drax.ml)
 * @param pcmLen   byte length of the PCM data (for smplLength in words)
 */
function buildInstData(inst: InstrumentConfig, smplNumber: number, pcmLen: number): Uint8Array {
  const vol = getInstVolumeML(inst);
  const smplLenWords = Math.floor(pcmLen / 2);
  const { loopStart, loopEnd } = exportLoopPoints(inst.sample, pcmLen);
  const loopStartWords = Math.floor(loopStart / 2);
  const loopLenWords = (loopEnd > loopStart) ? Math.floor((loopEnd - loopStart) / 2) : 0;
  const smplType = inst.metadata?.mlSynthConfig?.waveformType ?? 0;

  const w = new ByteWriter();
  w.writeStr(inst.name ?? '', 32);  // title[32]
  w.writeU8(smplNumber);            // smplNumber[1] (1-based)
  w.writeU8(smplType);              // smplType[1]   (0=PCM; 1-5=waveform loop size)
  w.writeU32BE(0);                  // smplPointer[4]    (Amiga RAM — write 0)
  w.writeU16BE(smplLenWords);       // smplLength[2]     (total sample length in words)
  w.writeU32BE(0);                  // smplRepPointer[4] (Amiga RAM — write 0)
  w.writeU16BE(loopLenWords);       // smplRepLength[2]  (loop length in words)
  w.writeI16BE(0);                  // fineTune[2]       (signed)
  w.writeI16BE(0);                  // semiTone[2]       (signed)
  w.writeU16BE(0);                  // smplStart[2]      (sample start in words)
  w.writeU16BE(smplLenWords);       // smplEnd[2]        (sample end in words)
  w.writeU16BE(loopStartWords);     // smplRepStart[2]   (loop start in words)
  w.writeU16BE(loopLenWords);       // smplRepLen[2]     (loop length in words)
  w.writeU16BE(vol);                // volume[2]         (0-64)
  w.writeU8(0);                     // transpose[1]
  w.writeU8(0);                     // slideSpeed[1]
  w.writeU8(0);                     // effects1[1]
  w.writeU8(0);                     // effects2[1]
  // +64: ADSR(24)+Vibrato(12)+Tremolo(12)+Arpeggio(4)+Transform(18)+Phase(14)+
  //      Mix(14)+Resonance(14)+Filter(14)+Loop(16) = 142 bytes (all zeros)
  w.writeZeros(142);
  return w.build(); // exactly 206 bytes
}

// ── SMPL extra header + metadata builder (56 bytes) ───────────────────────

/**
 * Build the SMPL chunk's 6-byte extra header + 50-byte metadata block.
 *
 * CRITICAL: The 6 extra bytes are NOT counted in the declared SMPL chunkSize.
 * On disk the layout is:
 *   "SMPL" + u32BE(chunkSize = 50 + pcmLen)        ← standard chunk header
 *   rawDataSize(u32BE) + deltaCmd(u8) + pad(u8)    ← 6 bytes extra (NOT in chunkSize)
 *   title(32)+padByte(1)+type(1)+ptr(4)+len(2)+    ← 50 bytes meta (IN chunkSize)
 *   repPtr(4)+repLen(2)+fineTune(2)+semiTone(2)
 *   PCM data (pcmLen bytes, IN chunkSize)
 *
 * This function returns the 56 combined bytes (6 extra + 50 meta).
 * The caller appends them AFTER writing "SMPL" + u32BE(50+pcmLen).
 */
function buildSmplExtraAndMeta(inst: InstrumentConfig, pcmLen: number): Uint8Array {
  const smplLenWords = Math.floor(pcmLen / 2);
  const { loopStart, loopEnd } = exportLoopPoints(inst.sample, pcmLen);
  const loopLenWords = (loopEnd > loopStart) ? Math.floor((loopEnd - loopStart) / 2) : 0;
  const smplType = inst.metadata?.mlSynthConfig?.waveformType ?? 0;

  const w = new ByteWriter();

  // 6-byte extra header (NOT in chunkSize)
  w.writeU32BE(pcmLen); // rawDataSize = pcmLen (writing uncompressed, so raw == stored)
  w.writeU8(0);         // deltaCommand = 0 (unused for raw PCM)
  w.writeU8(0);         // pad

  // 50-byte smpl metadata (IN chunkSize)
  w.writeStr(inst.name ?? '', 32); // title[32]
  w.writeU8(0);                    // padByte[1]
  w.writeU8(smplType);             // type[1] (smplType, matches INST)
  w.writeU32BE(0);                 // smplPointer[4] (Amiga RAM)
  w.writeU16BE(smplLenWords);      // smplLength[2]
  w.writeU32BE(0);                 // repPointer[4]  (Amiga RAM)
  w.writeU16BE(loopLenWords);      // repLength[2]
  w.writeI16BE(0);                 // fineTune[2]
  w.writeI16BE(0);                 // semiTone[2]

  return w.build(); // exactly 56 bytes
}

// ── VERS chunk builder ─────────────────────────────────────────────────────

/** Build a VERS chunk (6 bytes data: version(u16BE) + versionString[4]). */
function buildVersChunk(): Uint8Array {
  const w = new ByteWriter();
  w.writeChunkId('VERS');
  w.writeU32BE(6);       // chunkSize = 6
  w.writeU16BE(1116);    // version number (= MusicLine 1.16)
  w.writeStr('116 ', 4); // version string (4 bytes)
  return w.build();
}

// ── Part number extraction ─────────────────────────────────────────────────

/** Extract original MusicLine part number from pattern ID "part-N" → N. */
function getPartNum(pattern: Pattern): number {
  const m = pattern.id.match(/^part-(\d+)$/);
  return m ? parseInt(m[1], 10) : 0;
}


/** Inverse of the parser's decompressPart: the source PART's 1536 raw bytes. */
function decompressSourcePart(data: Uint8Array, start: number, end: number): Uint8Array {
  const out = new Uint8Array(128 * 12);
  let src = start, dst = 0;
  while (src < end && dst < out.length) {
    const ctrl = data[src++];
    if (ctrl & 0x80) break;
    for (let col = 0; col < 6; col++, dst += 2) {
      if ((ctrl >> col) & 1 && src + 1 < end) { out[dst] = data[src++]; out[dst + 1] = data[src++]; }
    }
  }
  return out;
}

/** A source byte range [addr, addr+size) replaced by bytes; uncounted = leading bytes not in the chunk size (SMPL: 6). */
interface SourceEdit { addr: number; size: number; bytes: Uint8Array; uncounted?: number }

/** One chnl_Data entry for a track-table value (pattern index or ML_TRACK_CMD_*). */
function encodeChnlEntry(v: number, patterns: Pattern[], transpose = 0): [number, number] {
  if (v & 0x8000) {
    const cmd = v & 0xFF00;
    // END 0x60, JUMP 0xA0, WAIT 0xE0: command type bits 7:6 + CHNL_CMD_FLAG 0x20
    return [v & 0xFF, cmd === 0x8000 ? 0x60 : cmd === 0x8100 ? 0xA0 : 0xE0];
  }
  const pn = v < patterns.length ? getPartNum(patterns[v]) : 0;
  return [pn & 0xFF, (((pn >> 8) & 0x03) << 6) | ((transpose + 0x10) & 0x1F)];
}

/** TUNE edits: tempo, speed, and per-channel track tables (unchanged entries keep their bytes, transpose included). */
function tuneEdits(song: TrackerSong, pristine: TrackerSong, src: Uint8Array): SourceEdit[] {
  const ch = pristine.musiclineChunks;
  if (!ch || !ch.tuneEnd) return [];
  const start = ch.tuneStart;
  const head = src.slice(start, start + 40);
  const hv = new DataView(head.buffer);
  let changed = false;
  if (Math.round(song.initialBPM) !== pristine.initialBPM) { hv.setUint16(32, Math.max(32, Math.min(255, Math.round(song.initialBPM)))); changed = true; }
  if (song.initialSpeed !== pristine.initialSpeed) { head[34] = Math.max(1, Math.min(255, song.initialSpeed)); changed = true; }
  const n = head[39];
  const chData: Uint8Array[] = [];
  const source = sourceChnlData(src, start);
  for (let c = 0; c < n; c++) {
    const old = source[c];
    const len = old.length;
    const was = pristine.channelTrackTables?.[c] ?? [];
    let now = song.channelTrackTables?.[c] ?? was;
    // channel 0 order may only have been edited through the global order list
    if (c === 0 && sameSeq(now, was) && !sameSeq(song.songPositions, pristine.songPositions)) now = song.songPositions;
    // A position's transpose is its own field: it follows its entry through inserts and deletes (the store keeps the
    // two tables aligned). A song without the table keeps each position's loaded transpose.
    const wasTr = pristine.channelTrackTransposes?.[c] ?? [];
    const tr = song.channelTrackTransposes?.[c] ?? wasTr;
    if ((sameSeq(now, was) && sameSeq(tr, wasTr)) || len === 0) { chData.push(old); continue; }
    const out: number[] = [];
    now.forEach((v, j) => {
      if (j < was.length && was[j] === v && (tr[j] ?? 0) === (wasTr[j] ?? 0) && 2 * j + 1 < old.length) out.push(old[2 * j], old[2 * j + 1]);
      else out.push(...encodeChnlEntry(v, song.patterns, tr[j] ?? 0));
    });
    if (!(now[now.length - 1] & 0x8000)) out.push(0x00, 0x60);
    chData.push(new Uint8Array(out));
    changed = true;
  }
  if (!changed) return [];
  const size = ch.tuneEnd - start;
  const bytes = new Uint8Array(40 + n * 4 + chData.reduce((a, d) => a + d.length, 0));
  bytes.set(head);
  const bv = new DataView(bytes.buffer);
  let q = 40 + n * 4;
  chData.forEach((d, c) => { bv.setUint32(40 + c * 4, d.length); bytes.set(d, q); q += d.length; });
  return [{ addr: start, size, bytes }];
}

/** Raw chnl_Data bytes of every channel the TUNE header declares, shown or not. */
function sourceChnlData(src: Uint8Array, tuneStart: number): Uint8Array[] {
  const n = src[tuneStart + 39];
  const sv = new DataView(src.buffer, src.byteOffset);
  const out: Uint8Array[] = [];
  let p = tuneStart + 40 + n * 4;
  for (let c = 0; c < n; c++) {
    const len = sv.getUint32(tuneStart + 40 + c * 4);
    out.push(src.subarray(p, p + len));
    p += len;
  }
  return out;
}

function sameSeq(a: readonly number[], b: readonly number[]): boolean {
  return a.length === b.length && a.every((v, i) => v === b[i]);
}

/** INST edits (name, volume, loop) patched in place; an edited sample PCM rewrites its SMPL chunk raw (undelta-packed). */
function instrumentEdits(song: TrackerSong, pristine: TrackerSong, src: Uint8Array): SourceEdit[] {
  const ch = pristine.musiclineChunks;
  if (!ch) return [];
  const edits: SourceEdit[] = [];
  song.instruments.forEach((inst, i) => {
    const was = pristine.instruments[i];
    const base = was?.uadeChipRam?.instrBase;
    if (!was || !base) return;
    const raw = src.slice(base, base + 206);
    const dv = new DataView(raw.buffer);
    let changed = false;
    if (inst.name !== was.name) {
      raw.fill(0, 0, 32);
      for (let k = 0; k < Math.min(31, inst.name.length); k++) raw[k] = inst.name.charCodeAt(k) & 0xFF;
      changed = true;
    }
    const vol = getInstVolumeML(inst);
    if (vol !== getInstVolumeML(was)) { dv.setUint16(58, vol); changed = true; }
    const isWave = !!was.metadata?.mlSynthConfig;
    const loopWords = (c: InstrumentConfig) => {
      const { loopStart: st, loopEnd: en } = exportLoopPoints(c.sample, extractPcm(c).length);
      return [Math.floor(st / 2), en > st ? Math.floor((en - st) / 2) : 0];
    };
    const [ls, ll] = loopWords(inst), [ols, oll] = loopWords(was);
    if (!isWave && (ls !== ols || ll !== oll)) { dv.setUint16(54, ls); dv.setUint16(56, ll); changed = true; }
    const smpl = ch.smpl[ch.instSmpl[i] - 1];
    if (!isWave && smpl) {
      const pcm = extractPcm(inst);
      const oldPcm = extractPcm(was);
      if (pcm.length !== oldPcm.length || pcm.some((b, k) => b !== oldPcm[k])) {
        const words = pcm.length >> 1;
        if (dv.getUint16(52) === dv.getUint16(38)) dv.setUint16(52, words); // smplEnd followed the full length
        dv.setUint16(38, words);
        // a loop past the new end would play memory after the sample: clamp it
        const rs = dv.getUint16(54), rl = dv.getUint16(56);
        if (rs >= words) { dv.setUint16(54, 0); dv.setUint16(56, 0); }
        else if (rs + rl > words) dv.setUint16(56, words - rs);
        changed = true;
        const bytes = new Uint8Array(6 + 50 + pcm.length);
        bytes.set(src.subarray(smpl.start, smpl.start + 56));
        const sd = new DataView(bytes.buffer);
        sd.setUint32(0, pcm.length); // rawDataSize == stored size: raw PCM, no delta packing
        sd.setUint16(6 + 38, words);
        bytes.set(pcm, 56);
        edits.push({ addr: smpl.start, size: smpl.end - smpl.start, bytes, uncounted: 6 });
      }
    }
    if (changed) edits.push({ addr: base, size: 206, bytes: raw });
  });
  return edits;
}

/**
 * A song loaded from a .ml keeps its source bytes. Every chunk is copied verbatim except
 * PARTs holding an edited cell: those are decompressed, the changed fields patched, and
 * recompressed in place (chunk size updated). Returns null for songs without source bytes.
 */
function patchLoadedSource(song: TrackerSong): Uint8Array | null {
  const src = song.musiclineFileData;
  const lay = song.uadeVariableLayout;
  if (!src || !lay) return null;
  const pristine = parseMusicLineFile(src.slice(0));
  if (!pristine) return null;
  // An instrument added or removed (merge/remove unused wavesamples) renumbers the INST/SMPL chunks: only the rebuild writes that.
  if (pristine.instruments.length !== song.instruments.length
    || pristine.instruments.some((inst, i) => inst.id !== song.instruments[i].id)) return null;
  const edits: SourceEdit[] = [...tuneEdits(song, pristine, src), ...instrumentEdits(song, pristine, src)];
  for (let i = 0; i < Math.min(song.patterns.length, lay.filePatternAddrs.length); i++) {
    const addr = lay.filePatternAddrs[i];
    const rows = song.patterns[i].channels[0]?.rows ?? [];
    const was = pristine.patterns[i]?.channels[0]?.rows ?? [];
    if (!addr) continue;
    const size = lay.filePatternSizes[i];
    let raw: Uint8Array | null = null;
    for (let r = 0; r < Math.min(rows.length, was.length); r++) {
      const c = rows[r] as unknown as Record<string, number | undefined>;
      const o = was[r] as unknown as Record<string, number | undefined>;
      const same = (k: string) => (c[k] ?? 0) === (o[k] ?? 0);
      const fx = ['', '2', '3', '4', '5'].map((n) => !(same('effTyp' + n) && same('eff' + n)));
      if (same('note') && same('instrument') && !fx.some(Boolean)) continue;
      raw ??= decompressSourcePart(src, addr + 2, addr + size);
      const base = r * 12;
      if (!same('note')) raw[base] = c.note! > 0 ? Math.min(255, c.note! + 12) : 0;
      if (!same('instrument')) raw[base + 1] = (c.instrument ?? 0) & 0xFF;
      fx.forEach((changed, n) => {
        if (!changed) return;
        const e = unmapMLEffect(c['effTyp' + (n ? n + 1 : '')] ?? 0, c['eff' + (n ? n + 1 : '')] ?? 0);
        raw![base + 2 + n * 2] = e.effectNum;
        raw![base + 3 + n * 2] = e.effectPar;
      });
    }
    if (!raw) continue;
    const rle = compressPart(raw);
    const bytes = new Uint8Array(2 + rle.length);
    bytes.set(src.subarray(addr, addr + 2));
    bytes.set(rle, 2);
    edits.push({ addr, size, bytes });
  }
  edits.sort((a, b) => a.addr - b.addr);
  const parts: Uint8Array[] = [];
  let pos = 0;
  for (const e of edits) {
    const head = src.slice(pos, e.addr);
    const dv = new DataView(head.buffer);
    // chunk size field sits 4 bytes before the data; update only when it was correct
    const extra = e.uncounted ?? 0;
    if (dv.getUint32(head.length - 4) === e.size - extra) dv.setUint32(head.length - 4, e.bytes.length - extra);
    parts.push(head, e.bytes);
    pos = e.addr + e.size;
  }
  parts.push(src.slice(pos));
  return new Uint8Array(parts.flatMap((x) => Array.from(x)));
}

// ── Public export functions ────────────────────────────────────────────────

/**
 * Export a TrackerSong as a native MusicLine Editor module file (.ml).
 *
 * Best results with songs originally imported from .ml files (patterns have
 * "part-N" IDs, song.channelTrackTables populated).  Non-ML songs are written
 * best-effort: channel 0's songPositions become its track table; other channels
 * get empty track tables.
 *
 * @returns Uint8Array of the complete binary .ml file
 */
export function exportMusicLineFile(song: TrackerSong): Uint8Array {
  const patched = patchLoadedSource(song);
  if (patched) return patched;
  song = withInstrumentSlots(song);
  const w = new ByteWriter();
  let numChannels = Math.max(1, Math.min(8, song.numChannels));

  // ── File magic: "MLEDMODL" + extraHeaderSize(0) ──
  w.writeChunkId('MLED');
  w.writeChunkId('MODL');
  w.writeU32BE(0); // extra header size = 0 (no extra header bytes follow)

  // ── VERS chunk ──
  w.writeBytes(buildVersChunk());

  // ── Determine per-channel part sequences ──
  // Track-table values: pattern indices (become part numbers) and commands, encoded by encodeChnlEntry.
  const patterns = song.patterns;

  let channelPartSeqs: number[][];
  if (song.channelTrackTables && song.channelTrackTables.length > 0) {
    channelPartSeqs = song.channelTrackTables.map(table => [...table]);
    // Pad to numChannels if needed
    while (channelPartSeqs.length < numChannels) channelPartSeqs.push([]);
  } else {
    // Non-ML song: channel 0 uses global songPositions, rest empty
    channelPartSeqs = [
      [...song.songPositions],
      ...Array.from({ length: numChannels - 1 }, () => [] as number[]),
    ];
  }

  // Build chnl_Data bytes for each channel
  const channelData = channelPartSeqs.map((seq, c) => buildChnlData(seq, patterns, song.channelTrackTransposes?.[c]));

  // A loaded song hides header channels its play mode never plays (MusicLineParser):
  // keep the source play mode, header count and those channels' bytes.
  const srcFile = song.musiclineFileData;
  const tuneStart = song.musiclineChunks?.tuneEnd ? song.musiclineChunks.tuneStart : -1;
  let playMode = numChannels > 4 ? 1 : 0; // 0=4ch, 1=8ch
  let masterVolume = 64; // new song: max
  if (srcFile && tuneStart >= 0) {
    playMode = srcFile[tuneStart + 38];
    masterVolume = (srcFile[tuneStart + 36] << 8) | srcFile[tuneStart + 37];
    const hidden = sourceChnlData(srcFile, tuneStart);
    hidden.forEach((bytes, ch) => { if (ch >= numChannels) channelData[ch] = bytes; });
    numChannels = Math.max(numChannels, hidden.length);
  }

  // ── TUNE chunk ──
  // chunkSize = 40 (fixed header only, as per tune_LOADSIZE).
  // Channel size table + chnl_Data are written sequentially AFTER but OUTSIDE chunkSize.
  // The loader reads TUNE sequentially and ignores the declared chunkSize.
  const bpm = Math.max(32, Math.min(255, Math.round(song.initialBPM)));
  const speed = Math.max(1, Math.min(255, song.initialSpeed));
  const groove = song.channelGrooves?.[0] ?? 0;

  w.writeChunkId('TUNE');
  w.writeU32BE(40); // chunkSize = tune_LOADSIZE = 40 (fixed header only)
  // Fixed header (40 bytes):
  w.writeStr(song.name ?? '', 32); // title[32]
  w.writeU16BE(bpm);               // tempo[2]
  w.writeU8(speed);                // speed[1]
  w.writeU8(groove);               // groove[1] (0 = no groove)
  w.writeU16BE(masterVolume);      // masterVolume[2] (0-64)
  w.writeU8(playMode);             // playMode[1]
  w.writeU8(numChannels);          // numChannels[1]
  // Channel size table (numChannels × u32BE), outside chunkSize:
  for (let ch = 0; ch < numChannels; ch++) {
    w.writeU32BE(channelData[ch].length);
  }
  // Per-channel chnl_Data, outside chunkSize:
  for (let ch = 0; ch < numChannels; ch++) {
    w.writeBytes(channelData[ch]);
  }

  // ── PART chunks ──
  for (const pattern of patterns) {
    const partNum = getPartNum(pattern);
    const raw = buildPartRawData(pattern);
    const compressed = compressPart(raw);
    w.writeChunkId('PART');
    w.writeU32BE(2 + compressed.length); // chunkSize = 2-byte partNum + compressed data
    w.writeU16BE(partNum);
    w.writeBytes(compressed);
  }

  // ── INST + SMPL chunk pairs, one per instrument ──
  for (let i = 0; i < song.instruments.length; i++) {
    const inst = song.instruments[i];
    const pcm = extractPcm(inst);
    // Ensure even byte count (MusicLine addresses samples in words)
    const evenPcm = pcm.length % 2 === 0 ? pcm : pcm.subarray(0, pcm.length - 1);
    const pcmLen = evenPcm.length;

    // INST chunk (206 bytes)
    const instData = buildInstData(inst, i + 1, pcmLen);
    w.writeChunkId('INST');
    w.writeU32BE(instData.length);
    w.writeBytes(instData);

    // SMPL chunk: chunkSize = 50 (meta) + pcmLen; 6-byte extra header NOT in chunkSize
    const smplExtraMeta = buildSmplExtraAndMeta(inst, pcmLen); // 56 bytes
    w.writeChunkId('SMPL');
    w.writeU32BE(50 + pcmLen); // chunkSize (50 meta + PCM, does NOT include 6-byte extra)
    w.writeBytes(smplExtraMeta); // 6 extra bytes + 50 meta bytes
    w.writeBytes(evenPcm);       // PCM data
  }

  return w.build();
}

/**
 * The bytes the .ml exporter writes for one instrument, without the SMPL
 * number: the INST parameters followed by the PCM. Two instruments with equal
 * bytes are one wavesample written twice; MusicLine's "Rm Equal WS" compares
 * wavesample data the same way (ledger F35).
 */
export function musicLineInstrumentBytes(inst: InstrumentConfig): Uint8Array {
  const pcm = extractPcm(inst);
  const evenPcm = pcm.length % 2 === 0 ? pcm : pcm.subarray(0, pcm.length - 1);
  const instData = buildInstData(inst, 0, evenPcm.length);
  const out = new Uint8Array(instData.length + evenPcm.length);
  out.set(instData, 0);
  out.set(evenPcm, instData.length);
  return out;
}

/**
 * Export a single InstrumentConfig as a standalone MusicLine instrument file (.mli).
 *
 * Instrument file layout (from SaveExternInst @ Mline116.asm):
 *   "MLED"(4) + "INST"(4) + extraHeaderSize(u32BE=0) + VERS + INST + SMPL
 *
 * @returns Uint8Array of the complete binary .mli file
 */
export function exportMusicLineInstrument(inst: InstrumentConfig): Uint8Array {
  const w = new ByteWriter();
  const pcm = extractPcm(inst);
  const evenPcm = pcm.length % 2 === 0 ? pcm : pcm.subarray(0, pcm.length - 1);
  const pcmLen = evenPcm.length;

  // Magic: "MLED" + "INST" + extraHeaderSize(0)
  w.writeChunkId('MLED');
  w.writeChunkId('INST');
  w.writeU32BE(0); // extra header size = 0

  // VERS chunk
  w.writeBytes(buildVersChunk());

  // INST chunk
  const instData = buildInstData(inst, 1, pcmLen); // the one SMPL that follows
  w.writeChunkId('INST');
  w.writeU32BE(instData.length);
  w.writeBytes(instData);

  // SMPL chunk
  const smplExtraMeta = buildSmplExtraAndMeta(inst, pcmLen);
  w.writeChunkId('SMPL');
  w.writeU32BE(50 + pcmLen);
  w.writeBytes(smplExtraMeta);
  w.writeBytes(evenPcm);

  return w.build();
}
