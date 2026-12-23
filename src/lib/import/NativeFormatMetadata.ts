/**
 * NativeFormatMetadata.ts — Fast header-only metadata extraction for native tracker formats.
 *
 * Does NOT run a full simulation — only reads file headers to display
 * counts in the Import dialog. All fields are -1 when unknown/unsupported.
 */

import { musicLinePlayedChannels } from './formats/MusicLineParser';

export interface NativeFormatMeta {
  channels: number;    // -1 = unknown
  patterns: number;    // -1 = unknown
  orders: number;      // -1 = unknown
  instruments: number; // -1 = unknown
  samples: number;     // -1 = unknown
}

const UNKNOWN: NativeFormatMeta = {
  channels: -1, patterns: -1, orders: -1, instruments: -1, samples: -1,
};

// ── Byte helpers ──────────────────────────────────────────────────────────────

function u16BE(b: Uint8Array, o: number): number {
  return (b[o] << 8) | b[o + 1];
}

function u32BE(b: Uint8Array, o: number): number {
  return ((b[o] << 24) | (b[o + 1] << 16) | (b[o + 2] << 8) | b[o + 3]) >>> 0;
}

function str(b: Uint8Array, o: number, n: number): string {
  let s = '';
  for (let i = 0; i < n && o + i < b.length; i++) s += String.fromCharCode(b[o + i]);
  return s;
}

// ── Format extractors ─────────────────────────────────────────────────────────

/** Future Composer: FC13 / FC14 / SMOD */
function fcMeta(buf: Uint8Array): NativeFormatMeta {
  if (buf.length < 100) return UNKNOWN;
  const magic = str(buf, 0, 4);
  if (magic !== 'FC13' && magic !== 'FC14' && magic !== 'SMOD') return UNKNOWN;
  const seqLen      = u32BE(buf, 4);
  const patLen      = u32BE(buf, 12);
  const volMacroLen = u32BE(buf, 28);
  const orders      = Math.floor(seqLen / 13);
  const patterns    = Math.floor(patLen / 64);
  const instruments = Math.floor(volMacroLen / 64);
  let samples = 0;
  for (let i = 0; i < 10; i++) {
    if (u16BE(buf, 40 + i * 6) > 0) samples++;
  }
  return { channels: 4, patterns, orders, instruments, samples };
}

/** HivelyTracker (HVL) / AHX */
function hvlMeta(buf: Uint8Array): NativeFormatMeta {
  if (buf.length < 14) return UNKNOWN;
  const magic      = str(buf, 0, 3);
  const orders     = ((buf[6] & 0x0f) << 8) | buf[7];
  const patterns   = buf[11];
  const instruments = buf[12];
  if (magic === 'THX') {  // AHX: always 4 channels, no PCM samples
    return { channels: 4, patterns, orders, instruments, samples: -1 };
  }
  if (magic === 'HVL') {  // HVL: channels encoded in byte 8
    const channels = (buf[8] >> 2) + 4;
    return { channels, patterns, orders, instruments, samples: -1 };
  }
  return UNKNOWN;
}

/** Oktalyzer: "OKTASONG", then IFF style chunks. SLEN counts patterns, PLEN positions. */
function oktMeta(buf: Uint8Array): NativeFormatMeta {
  if (buf.length < 16) return UNKNOWN;
  if (str(buf, 0, 8) !== 'OKTASONG') return UNKNOWN;
  let offset = 8;
  let orders = -1, patterns = -1, samples = -1, channels = 8;
  while (offset + 8 <= buf.length) {
    const id     = str(buf, offset, 4);
    const size   = u32BE(buf, offset + 4);
    const data   = offset + 8;
    offset      += 8 + size + (size & 1);  // IFF chunks are word-aligned
    if      (id === 'CMOD') channels = [0, 2, 4, 6].reduce((n, i) => n + (u16BE(buf, data + i) ? 2 : 1), 0);
    else if (id === 'SLEN') patterns = u16BE(buf, data);
    else if (id === 'PLEN') orders   = u16BE(buf, data);
    else if (id === 'SAMP') samples  = Math.floor(size / 32);
    if (orders !== -1 && patterns !== -1 && samples !== -1) break;
  }
  // In Oktalyzer, instruments = samples (one sample slot per instrument)
  return { channels, patterns, orders, instruments: samples, samples };
}

/** OctaMED / MED: MMD0–MMD3 */
function medMeta(buf: Uint8Array): NativeFormatMeta {
  if (buf.length < 16) return UNKNOWN;
  const magic = str(buf, 0, 4);
  if (magic !== 'MMD0' && magic !== 'MMD1' && magic !== 'MMD2' && magic !== 'MMD3') return UNKNOWN;
  const songOffset = u32BE(buf, 0x08);
  // MMD0Song layout: 63 × 8-byte InstrHdr (=504 bytes), then numblocks(2), songlen(2), playseq[256], ...
  const so = songOffset + 63 * 8;  // songOffset + 504
  if (so + 268 > buf.length) return UNKNOWN;
  const patterns   = u16BE(buf, so);      // numblocks
  const orders     = u16BE(buf, so + 2);  // songlen
  const numSamples = buf[so + 267];       // numsamples (at so+4+256+4+1+1+1 = so+267)
  // MMD1+ channels: read numtracks from first block header
  let channels = magic === 'MMD0' ? 4 : -1;
  if (magic !== 'MMD0') {
    const blockOffset = u32BE(buf, 0x10);  // pointer array of MMD0Block*
    if (blockOffset > 0 && blockOffset + 4 <= buf.length) {
      const firstBlockPtr = u32BE(buf, blockOffset);
      if (firstBlockPtr > 0 && firstBlockPtr + 2 <= buf.length) {
        channels = Math.max(1, Math.min(64, u16BE(buf, firstBlockPtr)));
      }
    }
  }
  return { channels, patterns, orders, instruments: numSamples, samples: numSamples };
}

/** DigiBooster Pro: DBM0 / DBMX — IFF-style chunks */
function digiMeta(buf: Uint8Array): NativeFormatMeta {
  if (buf.length < 8) return UNKNOWN;
  const magic = str(buf, 0, 4);
  if (magic !== 'DBM0' && magic !== 'DBMX') return UNKNOWN;
  let offset = magic === 'DBM0' ? 12 : 4;  // DBM0 has 8-byte version header after magic
  let channels = -1, patterns = -1, orders = -1, instruments = -1, samples = -1;
  while (offset + 8 < buf.length) {
    const id   = str(buf, offset, 4);
    const size = u32BE(buf, offset + 4);
    const data = offset + 8;
    offset    += 8 + size;
    if (id === 'INFO') {
      if (magic === 'DBM0') {
        // INFO: instruments(2) + samples(2) + songs(2) + patterns(2) + channels(2)
        instruments = u16BE(buf, data);
        samples     = u16BE(buf, data + 2);
        patterns    = u16BE(buf, data + 6);
        channels    = u16BE(buf, data + 8);
      } else {
        // DBMX INFO: channels(2) + patterns(2) + instruments(2) + samples(2)
        channels    = u16BE(buf, data);
        patterns    = u16BE(buf, data + 2);
        instruments = u16BE(buf, data + 4);
        samples     = u16BE(buf, data + 6);
      }
    } else if (id === 'SONG' && orders === -1) {
      // SONG chunk: each entry is name[44] + length(2) + positions[128×2]
      // First song's length field gives the order count
      if (data + 46 <= buf.length) {
        orders = u16BE(buf, data + 44);
      }
    }
    if (channels !== -1 && patterns !== -1 && orders !== -1 && instruments !== -1 && samples !== -1) break;
  }
  return { channels, patterns, orders, instruments, samples };
}

/** SoundMon V1 / V2 / V3 by Brian Postma */
function soundMonMeta(buf: Uint8Array): NativeFormatMeta {
  if (buf.length < 32) return UNKNOWN;
  const id  = str(buf, 26, 4);
  const id3 = id.substring(0, 3);
  if (id !== 'BPSM' && id3 !== 'V.2' && id3 !== 'V.3') return UNKNOWN;
  const orders = u16BE(buf, 30);
  // All 15 instrument slots are exactly 32 bytes (synth or PCM, all versions)
  // Layout: instrStart=32, 15×32 bytes → track data at offset 512
  const instrStart = 32;
  const trackStart = instrStart + 15 * 32;  // 512
  if (buf.length < trackStart) return { channels: 4, patterns: -1, orders, instruments: 15, samples: -1 };
  // Count PCM samples: first byte !== 0xFF and u16BE at base+24 > 0 (word-length field)
  let samples = 0;
  for (let i = 0; i < 15; i++) {
    const base = instrStart + i * 32;
    if (buf[base] !== 0xff && u16BE(buf, base + 24) > 0) samples++;
  }
  // Track entries: orders × 4 channels × 4 bytes (u16 patternIdx + s8 + s8)
  const entryCount = orders * 4;
  const trackEnd   = trackStart + entryCount * 4;
  let highest = 0;
  for (let i = 0; i < entryCount && (trackStart + i * 4 + 1) < buf.length && (trackStart + i * 4) < trackEnd; i++) {
    const p = u16BE(buf, trackStart + i * 4);
    if (p > highest) highest = p;
  }
  const patterns = highest > 0 ? highest : -1;
  return { channels: 4, patterns, orders, instruments: 15, samples };
}

/** SidMon II — The MIDI Version */
function sidMon2Meta(buf: Uint8Array): NativeFormatMeta {
  if (buf.length < 90) return UNKNOWN;
  if (str(buf, 58, 28) !== 'SIDMON II - THE MIDI VERSION') return UNKNOWN;
  const orders       = buf[2];                   // track position count at offset 2
  const samples      = u16BE(buf, 4) >> 6;       // raw u16 >> 6 = sample count
  const instruments  = u32BE(buf, 26) >> 5;      // waveDataLen / 32 = instrument count
  // trackDataLen (u32 at offset 14) = number of track steps; pattern numbers at offset 90
  const trackDataLen = u32BE(buf, 14);
  let highest = 0;
  const end = Math.min(90 + trackDataLen, buf.length);
  for (let i = 90; i < end; i++) {
    if (buf[i] > highest) highest = buf[i];
  }
  const patterns = end > 90 ? highest + 1 : -1;
  return { channels: 4, patterns, orders, instruments, samples };
}

/** Fred Editor — locate dataPtr/basePtr via 68k JMP pattern, then count samples/patterns */
function fredMeta(buf: Uint8Array): NativeFormatMeta {
  const base: NativeFormatMeta = { channels: 4, patterns: -1, orders: -1, instruments: -1, samples: -1 };
  if (buf.length < 1024) return base;
  // Verify four JMP (0x4efa) opcodes at bytes 0,4,8,12
  for (let i = 0; i < 16; i += 4) {
    if (((buf[i] << 8) | buf[i + 1]) !== 0x4efa) return base;
  }
  // Scan for 68k patterns to find dataPtr (0x123a/0xb001) and basePtr (0x214a/0x47fa)
  let dataPtr = 0, basePtr = 0;
  let pos = 16;
  while (pos < 1024 && pos + 6 <= buf.length) {
    const v = (buf[pos] << 8) | buf[pos + 1];
    if (v === 0x123a && pos + 5 < buf.length) {
      const offset  = (buf[pos + 2] << 8) | buf[pos + 3];
      const next    = (buf[pos + 4] << 8) | buf[pos + 5];
      if (next === 0xb001) dataPtr = (pos + 2 + offset) - 0x895;
    } else if (v === 0x214a && pos + 7 < buf.length) {
      const next = (buf[pos + 4] << 8) | buf[pos + 5];
      if (next === 0x47fa) {
        const d = (buf[pos + 6] << 8) | buf[pos + 7];
        basePtr = pos + 6 + (d >= 0x8000 ? d - 0x10000 : d);
        break;
      }
    }
    pos += 2;
  }
  if (basePtr === 0) return base;
  // Read sampleDataOffset and patternDataOffset from the two u32s at stOff
  const stOff = dataPtr + 0x8a2;
  if (stOff + 8 > buf.length) return base;
  const sampleDataOffset  = u32BE(buf, stOff);
  const patternDataOffset = u32BE(buf, stOff + 4);
  // Walk 64-byte sample structs until sentinel (pointer = 0 or out of range)
  let readPos = basePtr + sampleDataOffset;
  let sampleCount = 0;
  while (readPos + 64 <= buf.length) {
    const ptr = u32BE(buf, readPos);
    if (ptr === 0 || ptr >= buf.length || ptr < readPos) break;
    sampleCount++;
    readPos += 64;
  }
  // Track table: song 0 channels 0-3, each with a startOff u16 at tracksBase+[0,2,4,6]
  // tracksLen gives the byte extent of the entire track data area (used for ch 3's end)
  const tracksBase   = dataPtr + 0xb0e;
  const patternStart = basePtr + patternDataOffset;
  const tracksLen    = patternStart - tracksBase;
  let orders = -1, patterns = -1;
  if (tracksBase + 8 <= buf.length && tracksLen > 0) {
    const s0 = u16BE(buf, tracksBase);
    const s1 = u16BE(buf, tracksBase + 2);
    const s2 = u16BE(buf, tracksBase + 4);
    const s3 = u16BE(buf, tracksBase + 6);
    const len0 = (s1 - s0) >> 1;
    const len1 = (s2 - s1) >> 1;
    const len2 = (s3 - s2) >> 1;
    const len3 = (tracksLen - s3) >> 1;
    const maxLen = Math.max(len0, len1, len2);  // orders = max length across ch 0-2
    if (maxLen > 0) orders = maxLen;
    // Count unique pattern byte-offsets across all 4 channels of song 0.
    // Entry values with the high bit set (≥ 0x8000) are loop/end markers — skip them.
    const startOffs = [s0, s1, s2, s3];
    const lengths   = [len0, len1, len2, len3];
    const seen = new Set<number>();
    for (let ch = 0; ch < 4; ch++) {
      for (let ptr = 0; ptr < lengths[ch]; ptr++) {
        const entryAddr = tracksBase + startOffs[ch] + ptr * 2;
        if (entryAddr + 2 > buf.length) break;
        const offset = u16BE(buf, entryAddr);
        if ((offset & 0x8000) === 0) seen.add(offset);
      }
    }
    if (seen.size > 0) patterns = seen.size;
  }
  return { channels: 4, patterns, orders, instruments: sampleCount, samples: sampleCount };
}

/** Sound-FX v1.0 ("SONG" at 60) / v2.0 ("SO31" at 124) */
function soundFXMeta(buf: Uint8Array): NativeFormatMeta {
  if (buf.length < 64) return UNKNOWN;
  let sampleTableOffset: number;
  let numSampleSlots: number;
  if (str(buf, 60, 4) === 'SONG') {
    sampleTableOffset = 0;
    numSampleSlots    = 16;
  } else {
    if (buf.length < 128 || str(buf, 124, 4) !== 'SO31') return UNKNOWN;
    sampleTableOffset = 544;
    numSampleSlots    = 32;
  }
  const songInfoOffset = 530 + sampleTableOffset;
  if (songInfoOffset >= buf.length) return UNKNOWN;
  const orders = buf[songInfoOffset];
  // Scan song positions to find highest pattern index → pattern count
  let highest = -1;
  for (let i = 0; i < orders && (songInfoOffset + 2 + i) < buf.length; i++) {
    const val = buf[songInfoOffset + 2 + i];
    if (val > highest) highest = val;
  }
  const patterns = highest >= 0 ? highest + 1 : -1;
  // Count sample slots with non-zero size (sample sizes at offsets 0..numSampleSlots*4-4)
  let samples = 0;
  for (let i = 1; i < numSampleSlots; i++) {
    if (u32BE(buf, i * 4) > 0) samples++;
  }
  return { channels: 4, patterns, orders, instruments: numSampleSlots - 1, samples };
}

/** Digital Mugician V1 / V2 by Rob Hubbard */
function mugicianMeta(buf: Uint8Array): NativeFormatMeta {
  if (buf.length < 80) return UNKNOWN;
  const magic    = str(buf, 0, 24);
  const MAGIC_V1 = ' MUGICIAN/SOFTEYES 1990 ';
  const MAGIC_V2 = ' MUGICIAN2/SOFTEYES 1990';
  if (magic !== MAGIC_V1 && magic !== MAGIC_V2) return UNKNOWN;
  const sampleCount = u32BE(buf, 60);   // offset 60: UInt sample count
  // Song 0 header at offset 76: loop(1)+loopStep(1)+speed(1)+length(1) → orders = buf[79]
  const orders = buf[79];               // song 0 position count
  // Scan song 0's track entries (at offset 204) for max pattern index
  // songTrackCounts[0] = u32BE(buf, 28); total entries = that * 4; each entry 2 bytes
  const totalEntries = u32BE(buf, 28) << 2;
  const trackDataEnd = 204 + totalEntries * 2;
  let highest = -1;
  for (let i = 204; i + 1 < buf.length && i < trackDataEnd; i += 2) {
    if (buf[i] > highest) highest = buf[i];
  }
  const patterns = highest >= 0 ? highest + 1 : -1;
  return { channels: 4, patterns, orders, instruments: sampleCount, samples: sampleCount };
}

/** MusicLine Editor — "MLEDMODL" (8 bytes) + dynamic extra header + IFF-style chunks */
function musicLineMeta(buf: Uint8Array): NativeFormatMeta {
  if (buf.length < 12) return UNKNOWN;
  if (str(buf, 0, 8) !== 'MLEDMODL') return UNKNOWN;

  // Dynamic header: sizeField(u32BE) at offset 8; first chunk at 12 + sizeField
  const headerExtraSize = u32BE(buf, 8);
  let pos = 12 + headerExtraSize;

  let channels = -1, patterns = 0, instruments = 0, samples = 0;

  while (pos + 8 <= buf.length) {
    const id   = str(buf, pos, 4);
    const size = u32BE(buf, pos + 4);
    const data = pos + 8;

    if (id === 'TUNE') {
      // TUNE header: title[32]+tempo[2]+speed[1]+groove[1]+volume[2]+playMode[1]+numChannels[1]
      // numChannels is at byte 39 within the TUNE data
      if (data + 40 <= buf.length) {
        const ch = buf[data + 39];
        channels = ch >= 1 && ch <= 8 ? musicLinePlayedChannels(buf[data + 38], ch) : -1;
      }
      if (size === 0 || data + size > buf.length) break;
      pos = data + size;
    } else if (id === 'PART') {
      patterns++;
      if (size === 0 || data + size > buf.length) break;
      pos = data + size;
    } else if (id === 'ARPG' || id === 'VERS') {
      if (size === 0 || data + size > buf.length) break;
      pos = data + size;
    } else if (id === 'INST') {
      instruments++;
      if (size === 0 || data + size > buf.length) break;
      pos = data + size;
    } else if (id === 'SMPL') {
      samples++;
      if (size === 0 || data + size > buf.length) break;
      pos = data + size;
    } else {
      break; // Unknown chunk — stop
    }
  }

  return {
    channels,
    patterns:    patterns    > 0 ? patterns    : -1,
    orders:      -1,  // requires full TUNE channel-data parse; omit
    instruments: instruments > 0 ? instruments : -1,
    samples:     samples     > 0 ? samples     : -1,
  };
}

/** TFMX by Jochen Hippel — scan for "TFMX\0" header */
function tfmxMeta(buf: Uint8Array): NativeFormatMeta {
  // Scan the first 0xB80 bytes for the 5-byte magic "TFMX\0"
  const limit = Math.min(0xB80, buf.length - 5);
  let h = -1;
  for (let i = 0; i < limit; i++) {
    if (buf[i] === 0x54 && buf[i+1] === 0x46 && buf[i+2] === 0x4D &&
        buf[i+3] === 0x58 && buf[i+4] === 0x00) {
      h = i;
      break;
    }
  }
  if (h < 0 || h + 0x14 + 2 > buf.length) return UNKNOWN;
  const patterns    = u16BE(buf, h + 0x08) + 1;  // patternsMax + 1
  const orders      = u16BE(buf, h + 0x0A) + 1;  // trackStepsMax + 1
  const instruments = u16BE(buf, h + 0x06) + 1;  // volSeqsMax + 1
  const samples     = u16BE(buf, h + 0x12);       // sampleCount
  return { channels: 4, patterns, orders, instruments, samples };
}

// ── Public entry point ────────────────────────────────────────────────────────

/** Sonic Arranger: SOARV1.0 or 4EFA player binary */
function sonicArrangerMeta(buf: Uint8Array): NativeFormatMeta {
  if (buf.length < 32) return UNKNOWN;
  const magic = str(buf, 0, 8);

  if (magic === 'SOARV1.0') {
    // Chunk-based: STBL count at offset 12, OVTB after STBL, INST, SD8B
    let pos = 8;
    if (str(buf, pos, 4) !== 'STBL') return UNKNOWN;
    pos += 4;
    const numSubSongs = u32BE(buf, pos); pos += 4;
    pos += numSubSongs * 12;
    if (str(buf, pos, 4) !== 'OVTB') return { channels: 4, patterns: -1, orders: -1, instruments: -1, samples: -1 };
    pos += 4;
    const numPositions = u32BE(buf, pos); pos += 4;
    pos += numPositions * 16;
    if (str(buf, pos, 4) !== 'NTBL') return { channels: 4, patterns: numPositions, orders: numPositions, instruments: -1, samples: -1 };
    pos += 4;
    const numTrackRows = u32BE(buf, pos); pos += 4;
    pos += numTrackRows * 4;
    if (str(buf, pos, 4) !== 'INST') return { channels: 4, patterns: numPositions, orders: numPositions, instruments: -1, samples: -1 };
    pos += 4;
    const numInstruments = u32BE(buf, pos); pos += 4;
    // Count samples vs synths
    let samples = 0;
    for (let i = 0; i < numInstruments; i++) {
      if (u16BE(buf, pos) === 0) samples++;
      pos += 152;
    }
    return { channels: 4, patterns: numPositions, orders: numPositions, instruments: numInstruments, samples };
  }

  // 4EFA player binary: offset table format
  if (u16BE(buf, 0) === 0x4EFA) {
    const d1 = u16BE(buf, 2);
    if (d1 === 0 || (d1 & 0x8000) || (d1 & 1)) return UNKNOWN;
    const leaOff = d1 + 8;
    if (leaOff + 2 > buf.length) return UNKNOWN;
    const d2 = u16BE(buf, leaOff);
    const songBase = leaOff + d2;
    if (songBase + 32 > buf.length) return UNKNOWN;

    const offOVTB = u32BE(buf, songBase + 4);
    const offNTBL = u32BE(buf, songBase + 8);
    const offINST = u32BE(buf, songBase + 12);
    const offSYWT = u32BE(buf, songBase + 16);  // SYWT follows INST

    const numPositions = Math.floor((offNTBL - offOVTB) / 16);
    const numInstruments = Math.floor((offSYWT - offINST) / 152);
    // Count samples vs synths
    let samples = 0;
    const instStart = songBase + offINST;
    for (let i = 0; i < numInstruments; i++) {
      const iOff = instStart + i * 152;
      if (iOff + 2 <= buf.length && u16BE(buf, iOff) === 0) samples++;
    }
    return { channels: 4, patterns: numPositions, orders: numPositions, instruments: numInstruments, samples };
  }

  return UNKNOWN;
}

/** C64 SID (PSID/RSID) header metadata */
function c64SidMeta(buf: Uint8Array): NativeFormatMeta {
  if (buf.length < 0x76) return UNKNOWN;
  const magic = String.fromCharCode(buf[0], buf[1], buf[2], buf[3]);
  if (magic !== 'PSID' && magic !== 'RSID') return UNKNOWN;
  const songs = (buf[0x0E] << 8) | buf[0x0F];
  const version = (buf[0x04] << 8) | buf[0x05];
  // SID has 3 voices per chip; PSIDv3+ flags at 0x77 bit 6 indicates 2nd SID
  const channels = version >= 3 && buf.length > 0x77 && (buf[0x77] & 0x40) ? 6 : 3;
  return { channels, patterns: -1, orders: songs, instruments: -1, samples: -1 };
}

/**
 * Extract header metadata for a native tracker format.
 *
 * @param key  The format key from FormatRegistry
 * @param buffer  Raw file bytes
 * @returns  NativeFormatMeta with -1 for any fields that could not be determined
 */
export function getNativeFormatMetadata(key: string, buffer: ArrayBuffer): NativeFormatMeta {
  const buf = new Uint8Array(buffer);
  switch (key) {
    case 'fc':       return fcMeta(buf);
    case 'hvl':      return hvlMeta(buf);
    case 'okt':      return oktMeta(buf);
    case 'med':      return medMeta(buf);
    case 'digi':     return digiMeta(buf);
    case 'soundmon': return soundMonMeta(buf);
    case 'sidmon2':  return sidMon2Meta(buf);
    case 'fred':     return fredMeta(buf);
    case 'soundfx':  return soundFXMeta(buf);
    case 'mugician': return mugicianMeta(buf);
    case 'musicLine': return musicLineMeta(buf);
    case 'tfmx':     return tfmxMeta(buf);
    case 'sonicArranger': return sonicArrangerMeta(buf);
    case 'c64sid':       return c64SidMeta(buf);
    case 'sndh':         return sndhMeta(buf);
    default:         return { ...UNKNOWN };
  }
}

// ── Extended metadata (title, composer, etc.) ────────────────────────────────

export interface NativeFormatExtendedMeta extends NativeFormatMeta {
  title?: string;
  composer?: string;
  year?: string;
  subsongCount?: number;
}

/** SNDH / SC68 metadata — extract title, composer, year from SNDH tags or SC68 chunks */
function sndhMeta(_buf: Uint8Array): NativeFormatMeta {
  // YM2149 always has 3 channels
  return { channels: 3, patterns: -1, orders: -1, instruments: -1, samples: -1 };
}

/** Extract extended metadata from SNDH tags (title, composer, year, subsongs). */
function parseSNDHExtended(buf: Uint8Array): NativeFormatExtendedMeta {
  const base: NativeFormatExtendedMeta = { channels: 3, patterns: -1, orders: -1, instruments: -1, samples: -1 };

  // SC68 container: "SC68" at offset 0
  if (buf.length >= 4 && str(buf, 0, 4) === 'SC68') {
    // Walk chunks for NM (title) and AN (author)
    let off = 4;
    while (off < buf.length && buf[off] !== 0x0A) off++;
    off++;
    while (off + 6 <= buf.length) {
      const id = str(buf, off, 2);
      const size = u32BE(buf, off + 2);
      const dataOff = off + 6;
      if (dataOff + size > buf.length) break;
      if (id === 'NM') base.title = readNullTerm(buf, dataOff, size);
      else if (id === 'AN') base.composer = readNullTerm(buf, dataOff, size);
      off = dataOff + size;
    }
    return base;
  }

  // SNDH: "SNDH" at offset 12
  if (buf.length >= 16 && str(buf, 12, 4) === 'SNDH') {
    const scanLimit = Math.min(buf.length, 2060);
    let off = 16; // past "SNDH"
    while (off < scanLimit - 3) {
      if (str(buf, off, 4) === 'HDNS') break;
      if (str(buf, off, 4) === 'TITL') { const r = readStrAdv(buf, off + 4); base.title = r.text; off = r.next; continue; }
      if (str(buf, off, 4) === 'COMM') { const r = readStrAdv(buf, off + 4); base.composer = r.text; off = r.next; continue; }
      if (str(buf, off, 4) === 'YEAR') { const r = readStrAdv(buf, off + 4); base.year = r.text; off = r.next; continue; }
      if (buf[off] === 0x23 && buf[off + 1] === 0x23) {
        const tens = buf[off + 2] - 0x30;
        const ones = buf[off + 3] - 0x30;
        if (tens >= 0 && tens <= 9 && ones >= 0 && ones <= 9) base.subsongCount = tens * 10 + ones;
        off += 4; continue;
      }
      off++;
    }
    return base;
  }

  return base;
}

function readNullTerm(buf: Uint8Array, off: number, maxLen: number): string {
  let s = '';
  const end = Math.min(off + maxLen, buf.length);
  for (let i = off; i < end && buf[i] !== 0; i++) s += String.fromCharCode(buf[i]);
  return s;
}

function readStrAdv(buf: Uint8Array, off: number): { text: string; next: number } {
  let s = '';
  let i = off;
  const end = Math.min(off + 256, buf.length);
  while (i < end && buf[i] !== 0) s += String.fromCharCode(buf[i++]);
  return { text: s, next: i + 1 };
}

/**
 * Extract extended metadata for formats that support it.
 * Returns title, composer, year, subsong count when available.
 */
export function getNativeFormatExtendedMetadata(key: string, buffer: ArrayBuffer): NativeFormatExtendedMeta | null {
  const buf = new Uint8Array(buffer);
  if (key === 'sndh') return parseSNDHExtended(buf);
  return null;
}
