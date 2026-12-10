/**
 * DeltaMusic2Parser.ts — Delta Music 2.0 native parser
 *
 * Delta Music 2.0 is a 4-channel Amiga tracker using wavetable-based synthesis
 * and optional PCM sample playback. It stores 4 independent channel tracks, each
 * a sequence of [block_number, transpose] pairs. Blocks are 16-row × 4-byte
 * patterns (note, instrument, effect, param). Instruments carry either a PCM
 * sample reference or a waveform index sequence (synth).
 *
 * Reference: NostalgicPlayer DeltaMusic20Worker.cs (authoritative loader/replayer)
 * Reference: Delta Music 2.0.txt format spec
 * Reference music: /Users/spot/Code/DEViLBOX/Reference Music/Delta Music 2/
 *
 * File layout (all offsets from file start):
 *   0x000 – 0x877  Player code (878 bytes)
 *   0x878 – 0x9A3  Internal channel structures
 *   0x9A4 – 0xAE1  Sound-effect channel structures
 *   0xAE2 – 0xB8B  Period table (85 × uint16 BE)
 *   0xB8C – 0xBC5  Internal global variables
 *   0xBC6 – 0xBC9  ID: ".FNL"
 *   0xBCA – 0xFC9  Arpeggios (64 × 16 bytes = 1024 bytes)
 *   0xFCA – 0xFD9  Track loop positions + track lengths (4 pairs × 2×uint16)
 *   0xFDA –        Track 1..4 data (variable length; each 2-byte pair = [block_num, transpose])
 *   +               Block data length (uint32 BE) + block data (64 bytes/block = 16 rows × 4 bytes)
 *   +               Instrument offset table (128 × uint16 BE; last entry = breakOffset) + instrument data
 *   +               Waveform data length (uint32 BE) + waveform data (256 bytes/waveform)
 *   +               64 unknown bytes
 *   +               8 sample offsets (uint32 BE each) + sample PCM data
 *
 * Note mapping:
 *   The DM2 note byte is a direct index into the period table embedded at 0xAE2.
 *   For synth instruments the note index IS the XM note number (1-based), because
 *   the period table mirrors the standard XM period table layout. The sample is stored
 *   at a base rate of PAL_CLOCK / (2 × periods[REFERENCE_NOTE]) so that note N plays
 *   the waveform at the correct Amiga frequency.
 *
 *   For PCM sample instruments, the same mapping applies: use note index as XM note,
 *   store sample at PAL C-3 rate (8287 Hz) with baseNote='C3' (XM note 37), and
 *   the DM2 note value maps directly to the XM note in the pattern cell.
 *
 *   REFERENCE_NOTE = 37 (period 856 = ProTracker C-1 → XM C3 = note 37)
 *   At XM note 37, baseNote 'C3': plays at natural sample rate.
 *   DM2 note 37 (period 856) at PAL: 3546895/(2×856) = 2072 Hz sample rate.
 *   DM2 note 61 (period 214) at PAL: 3546895/(2×214) = 8287 Hz = C-3 PAL standard.
 */

import { songNameFromFilename } from '../songNameFromFilename';
import type { TrackerSong, TrackerFormat } from '@/engine/TrackerReplayer';
import type { Pattern, TrackerCell, InstrumentConfig } from '@/types';
import type { DeltaMusic2Config, DeltaMusic2VolEntry, DeltaMusic2VibEntry, UADEChipRamInfo } from '@/types/instrument';
import type { UADEPatternLayout } from '@/engine/uade/UADEPatternEncoder';
import { encodeDeltaMusic2Cell } from '@/engine/uade/encoders/DeltaMusic2Encoder';
import { createSamplerInstrument } from './AmigaUtils';

// ── Constants ─────────────────────────────────────────────────────────────

/** PAL Amiga clock frequency (Hz) */
const PAL_CLOCK = 3546895;

/**
 * Reference DM2 note index for base-note tuning.
 * DM2 note 37 → period 856 → sample rate 2072 Hz → base-note 'C3' (XM note 37).
 * All synth waveforms are stored at this rate so note values map 1:1 to XM notes.
 */
const REFERENCE_NOTE = 37;

/**
 * PAL sample rate at the reference note (period 856).
 * Synth waveforms are stored at this rate with baseNote='C3'.
 */
const SYNTH_BASE_RATE = Math.round(PAL_CLOCK / (2 * 856)); // 2072 Hz

/**
 * PAL Amiga C-3 reference sample rate (period 214).
 * PCM samples are stored at this rate with baseNote='C3', matching Amiga standard.
 * At DM2 note 61 (period 214), PCM samples play at natural rate.
 * Since note 61 ≠ 37 (REFERENCE_NOTE), PCM samples use a different rate from synth.
 */
const PCM_BASE_RATE = Math.round(PAL_CLOCK / (2 * 214)); // 8287 Hz

// ── Utility ────────────────────────────────────────────────────────────────

function u16BE(buf: Uint8Array, off: number): number {
  return (buf[off] << 8) | buf[off + 1];
}

function u32BE(buf: Uint8Array, off: number): number {
  return ((buf[off] << 24) | (buf[off + 1] << 16) | (buf[off + 2] << 8) | buf[off + 3]) >>> 0;
}

function s8(v: number): number {
  return v < 128 ? v : v - 256;
}

// ── Format Identification ──────────────────────────────────────────────────

/** The grid's XM view of a DM2 effect (SetVolume lands in the volume column). One place; effectPatches is its inverse. */
function dm2EffectToGrid(effect: number, arg: number, arpeggios: ArrayLike<number>[]): { effTyp: number; eff: number; volume: number } {
  switch (effect) {
    case 0x01: return { effTyp: 0x0F, eff: Math.max(1, arg & 0x0f), volume: 0 }; // SetSpeed
    case 0x03: return { effTyp: 0x01, eff: arg & 0xff, volume: 0 }; // bend up
    case 0x04: return { effTyp: 0x02, eff: arg & 0xff, volume: 0 }; // bend down
    case 0x05: return { effTyp: 0x03, eff: arg, volume: 0 }; // tone portamento
    case 0x06: return { effTyp: 0, eff: 0, volume: 0x10 + Math.min(64, Math.round((arg & 0x3f) / 63 * 64)) }; // SetVolume
    case 0x07: return { effTyp: 0x10, eff: Math.min(64, Math.round((arg & 0x3f) / 63 * 64)), volume: 0 }; // SetGlobalVolume
    case 0x08: { // SetArp: first two semitone offsets of the table
      const t = arpeggios[arg & 0x3f];
      if (!t) return { effTyp: 0, eff: 0, volume: 0 };
      return { effTyp: 0x00, eff: (Math.max(0, Math.min(15, t[1] > 0 ? t[1] : 0)) << 4) | Math.max(0, Math.min(15, t[2] > 0 ? t[2] : 0)), volume: 0 };
    }
    default: return { effTyp: 0, eff: 0, volume: 0 }; // 0x00 none, 0x02 filter has no XM equivalent
  }
}

/** Inverse of dm2EffectToGrid: the DM2 effect byte pair for a grid effect, null when DM2 has none (limit: skipped). */
function gridEffectToDm2(effTyp: number, eff: number, volume: number, arpeggios: ArrayLike<number>[]): [number, number] | null {
  if (volume >= 0x10 && volume <= 0x50) return [0x06, Math.min(63, Math.round((volume - 0x10) / 64 * 63))];
  if (effTyp === 0 && eff === 0) return [0, 0];
  if (effTyp === 0x0F) return [0x01, eff & 0x0f];
  if (effTyp === 0x01) return [0x03, eff];
  if (effTyp === 0x02) return [0x04, eff];
  if (effTyp === 0x03) return [0x05, eff];
  if (effTyp === 0x10) return [0x07, Math.min(63, Math.round(eff / 64 * 63))];
  if (effTyp === 0x00) { const a = arpeggios.findIndex((_, i) => { const g = dm2EffectToGrid(0x08, i, arpeggios); return g.eff === eff; }); return a >= 0 ? [0x08, a] : null; }
  return null;
}

/**
 * Returns true if `bytes` appears to be a Delta Music 2.0 module.
 * Checks the ".FNL" magic at offset 0xBC6 and the minimum file size.
 */
export function isDeltaMusic2Format(bytes: Uint8Array): boolean {
  if (bytes.length < 0xfda) return false;
  return (
    bytes[0xbc6] === 0x2e && // '.'
    bytes[0xbc7] === 0x46 && // 'F'
    bytes[0xbc8] === 0x4e && // 'N'
    bytes[0xbc9] === 0x4c    // 'L'
  );
}

// ── Internal data types ────────────────────────────────────────────────────

interface DM2Track {
  loopPosition: number;
  entries: Array<{ blockNumber: number; transpose: number }>;
}

interface DM2BlockLine {
  note: number;       // raw note index (0 = no note); use directly as XM note after transpose
  instrument: number; // 0-based instrument index
  effect: number;     // effect type (0x00–0x08)
  effectArg: number;  // effect argument
}

interface DM2Instrument {
  sampleLength: number;  // in bytes (already doubled from words)
  repeatStart: number;   // in bytes (raw, NOT doubled)
  repeatLength: number;  // in bytes (already doubled from words)
  pitchBend: number;
  isSample: boolean;     // true = PCM sample, false = synth waveform
  sampleNumber: number;  // which PCM sample slot (0-7)
  table: Uint8Array;     // 48-byte waveform sequence table
  sampleData?: Int8Array; // PCM data if isSample
  /** DeltaMusic2Config built from instrument header at parse time */
  dm2Config: DeltaMusic2Config;
  /** Chip RAM address of this instrument's header (= instrumentDataBase + instrumentOffsets[i]) */
  instrBase: number;
}

// ── Main Parser ────────────────────────────────────────────────────────────

/**
 * Parse a Delta Music 2.0 module file and return a TrackerSong.
 * Returns null if the file cannot be parsed (wrong magic, truncated, etc.).
 */
export function parseDeltaMusic2File(bytes: Uint8Array, filename: string): TrackerSong | null {
  if (!isDeltaMusic2Format(bytes)) return null;

  // ── Period table (85 × uint16 BE at 0xAE2) ────────────────────────────
  // periods[0] = 0 (no note), periods[1..84] = valid Amiga periods.
  // Note: the table is identical across all DM2 files (embedded player code).
  const periods: number[] = [];
  for (let i = 0; i < 85; i++) {
    periods.push(u16BE(bytes, 0xAE2 + i * 2));
  }

  // Verify the REFERENCE_NOTE period matches expected value for correct tuning
  // periods[37] should be 856 (PAL ProTracker C-1). If not, log a warning.
  if (periods[REFERENCE_NOTE] !== 856) {
    console.warn(`[DeltaMusic2Parser] Unexpected reference period: ${periods[REFERENCE_NOTE]} (expected 856)`);
  }

  // ── Start speed (int8 at 0xBBB) ───────────────────────────────────────
  const startSpeed = s8(bytes[0xBBB]);
  const speed = Math.max(1, Math.min(15, startSpeed > 0 ? startSpeed : 3));

  // ── Arpeggios (64 × 16 signed bytes at 0xBCA) ─────────────────────────
  const arpeggios: Int8Array[] = [];
  for (let i = 0; i < 64; i++) {
    const arr = new Int8Array(16);
    for (let j = 0; j < 16; j++) {
      arr[j] = s8(bytes[0xBCA + i * 16 + j]);
    }
    arpeggios.push(arr);
  }

  // ── Track header (4 × [loopPos uint16, length uint16]) at 0xFCA ───────
  const trackByteLens: number[] = [];
  const trackLoops: number[] = [];
  for (let i = 0; i < 4; i++) {
    trackLoops.push(u16BE(bytes, 0xFCA + i * 4));
    trackByteLens.push(u16BE(bytes, 0xFCA + i * 4 + 2));
  }

  // ── Track entries at 0xFDA ─────────────────────────────────────────────
  const tracks: DM2Track[] = [];
  let off = 0xFDA;
  for (let i = 0; i < 4; i++) {
    const entryCount = trackByteLens[i] / 2; // 2 bytes per entry
    const entries: Array<{ blockNumber: number; transpose: number }> = [];
    for (let j = 0; j < entryCount; j++) {
      entries.push({
        blockNumber: bytes[off],
        transpose: s8(bytes[off + 1]),
      });
      off += 2;
    }
    // The file stores the loop as a byte offset into the track (2 bytes per entry;
    // the replayer adds 2 per entry and resets track_pos to it), not an entry index.
    tracks.push({ loopPosition: trackLoops[i] >> 1, entries });
  }

  // ── Block data ────────────────────────────────────────────────────────
  if (off + 4 > bytes.length) return null;
  const blockDataLen = u32BE(bytes, off);
  off += 4;
  const blockDataOffset = off; // file offset of block data section (for uadePatternLayout)
  const numBlocks = Math.floor(blockDataLen / 64);
  const blocks: DM2BlockLine[][] = [];

  for (let b = 0; b < numBlocks; b++) {
    const blockLines: DM2BlockLine[] = [];
    for (let row = 0; row < 16; row++) {
      blockLines.push({
        note: bytes[off],
        instrument: bytes[off + 1],
        effect: bytes[off + 2],
        effectArg: bytes[off + 3],
      });
      off += 4;
    }
    blocks.push(blockLines);
  }

  // ── Instrument offsets (256 bytes: 127 × uint16 for indices 1–127, then breakOffset) ──
  // Per C# loader: ReadArray_B_UINT16s(instrumentOffsets, 1, 127) reads 127 values into
  // indices 1..127. Index 0 is implicitly 0 (instrument 0 is at byte offset 0 from base).
  if (off + 256 > bytes.length) return null;
  const instrumentOffsets: number[] = new Array(128).fill(0);
  for (let i = 1; i <= 127; i++) {
    instrumentOffsets[i] = u16BE(bytes, off + (i - 1) * 2);
  }
  const breakOffset = u16BE(bytes, off + 254); // 127 × 2 = 254 bytes into the section
  off += 256; // advance past the full 256-byte offset table (127 offsets + breakOffset + pad word)

  // ── Instrument data ───────────────────────────────────────────────────
  const instrumentDataBase = off;
  const rawInstruments: (DM2Instrument | null)[] = [];

  for (let i = 0; i < 128; i++) {
    if (instrumentOffsets[i] === breakOffset) {
      break; // no more instruments
    }
    const base = instrumentDataBase + instrumentOffsets[i];
    if (base + 88 > bytes.length) break;

    let iOff = base;

    // Per C# loader (DeltaMusic20Worker.cs lines 233-244):
    //   SampleLength = (ushort)(Read_B_UINT16() * 2)   -- words → bytes
    //   RepeatStart  = Read_B_UINT16()                  -- raw value (already in bytes per spec offset 2)
    //   RepeatLength = (ushort)(Read_B_UINT16() * 2)   -- words → bytes
    const sLen  = u16BE(bytes, iOff) * 2;  iOff += 2;
    const rStart = u16BE(bytes, iOff);     iOff += 2;
    let   rLen   = u16BE(bytes, iOff) * 2; iOff += 2;

    // Guard: loop cannot extend beyond sample
    if (rStart + rLen >= sLen && sLen > 0) {
      rLen = sLen > rStart ? sLen - rStart : 0;
    }

    // Volume table: 5 × 3 bytes (speed, level, sustain) at base+6
    const volTable: DeltaMusic2VolEntry[] = [];
    for (let v = 0; v < 5; v++) {
      volTable.push({
        speed:   bytes[base + 6 + v * 3],
        level:   bytes[base + 7 + v * 3],
        sustain: bytes[base + 8 + v * 3],
      });
    }
    iOff += 15;

    // Vibrato table: 5 × 3 bytes (speed, delay, sustain) at base+21
    const vibTable: DeltaMusic2VibEntry[] = [];
    for (let v = 0; v < 5; v++) {
      vibTable.push({
        speed:   bytes[base + 21 + v * 3],
        delay:   bytes[base + 22 + v * 3],
        sustain: bytes[base + 23 + v * 3],
      });
    }
    iOff += 15;

    const pitchBend   = u16BE(bytes, iOff); iOff += 2;
    const isSampleByte = bytes[iOff];        iOff++;
    const sampleNum   = bytes[iOff] & 0x7;  iOff++;
    const table       = new Uint8Array(bytes.buffer, bytes.byteOffset + iOff, 48);

    rawInstruments.push({
      sampleLength:  sLen,
      repeatStart:   rStart,
      repeatLength:  rLen,
      pitchBend,
      isSample:      isSampleByte === 0xff,
      sampleNumber:  sampleNum,
      table,
      dm2Config: {
        volTable,
        vibTable,
        pitchBend,
        table: new Uint8Array(table),
        isSample: isSampleByte === 0xff,
      },
      instrBase: base,
    });
  }

  // Advance offset past all instrument data (to breakOffset from instrumentDataBase)
  off = instrumentDataBase + breakOffset;

  // ── Waveform data ─────────────────────────────────────────────────────
  if (off + 4 > bytes.length) return null;
  const waveformDataLen = u32BE(bytes, off); off += 4;
  const numWaveforms = Math.floor(waveformDataLen / 256);
  const waveforms: Int8Array[] = [];

  for (let w = 0; w < numWaveforms; w++) {
    if (off + 256 > bytes.length) break;
    const wave = new Int8Array(256);
    for (let j = 0; j < 256; j++) {
      wave[j] = s8(bytes[off + j]);
    }
    waveforms.push(wave);
    off += 256;
  }

  // Backfill waveformPCM into dm2Config for XM export
  for (const inst of rawInstruments) {
    if (!inst || inst.isSample) continue;
    const waveIdx = (inst.table[0] !== undefined && inst.table[0] !== 0xff)
      ? inst.table[0] : 0;
    const clamped = Math.max(0, Math.min(waveIdx, waveforms.length - 1));
    if (clamped < waveforms.length) {
      inst.dm2Config.waveformPCM = Array.from(waveforms[clamped]);
    }
  }

  // ── Skip 64 unknown bytes ─────────────────────────────────────────────
  off += 64;

  // ── 8 sample start offsets (uint32 BE each) ───────────────────────────
  if (off + 32 > bytes.length) {
    // No sample data section — OK, all instruments must be synth
  } else {
    const sampleOffsets: number[] = [];
    for (let i = 0; i < 8; i++) {
      sampleOffsets.push(u32BE(bytes, off + i * 4));
    }
    off += 32;
    const sampleDataBase = off;

    // Attach PCM data to sample instruments
    for (const inst of rawInstruments) {
      if (!inst || !inst.isSample) continue;
      const sn = inst.sampleNumber;
      if (sn >= 8) continue;
      const sampleOff = sampleDataBase + sampleOffsets[sn];
      if (sampleOff + inst.sampleLength > bytes.length) continue;
      inst.sampleData = new Int8Array(
        bytes.buffer,
        bytes.byteOffset + sampleOff,
        inst.sampleLength
      );
    }
  }

  // ── Build InstrumentConfig[] ──────────────────────────────────────────
  // Instruments are 0-indexed in DM2 pattern cells; DEViLBOX uses 1-based IDs.
  // rawInstruments may contain nulls (holes) only from a break during loading.
  const dm2Instruments = rawInstruments.filter((x): x is DM2Instrument => x !== null);
  const instruments: InstrumentConfig[] = [];

  for (let i = 0; i < dm2Instruments.length; i++) {
    const inst = dm2Instruments[i];
    const id = i + 1; // 1-based

    // Build UADEChipRamInfo — common to all three instrument branches.
    // DeltaMusic2 loads at chip RAM address 0x000000 (moduleBase=0),
    // so file offsets equal chip RAM addresses directly.
    const chipRam: UADEChipRamInfo = {
      moduleBase: 0,
      moduleSize: bytes.length,
      instrBase: inst.instrBase,
      instrSize: 88,
      sections: { instrumentTable: instrumentDataBase },
    };

    let builtInstrument: InstrumentConfig;

    if (inst.isSample && inst.sampleData && inst.sampleLength > 0) {
      // ── PCM sample instrument ──────────────────────────────────────────
      // Amiga PCM samples are 8-bit signed at PAL C-3 rate (8287 Hz).
      // DM2 stores repeatStart in raw bytes (NOT doubled like lengths).
      // NostalgicPlayer: RepeatLength > 2 → loop; else no loop.
      const pcmUint8 = new Uint8Array(inst.sampleLength);
      for (let j = 0; j < inst.sampleLength; j++) {
        pcmUint8[j] = inst.sampleData[j] & 0xff;
      }
      const hasLoop = inst.repeatLength > 2;
      const loopStart = hasLoop ? inst.repeatStart : 0;
      const loopEnd   = hasLoop ? inst.repeatStart + inst.repeatLength : 0;

      builtInstrument = createSamplerInstrument(id, '', pcmUint8, 64, PCM_BASE_RATE, loopStart, loopEnd);
    } else if (!inst.isSample && inst.sampleLength > 0 && waveforms.length > 0) {
      // ── Synth (waveform) instrument ───────────────────────────────────
      // The first entry in inst.table gives the initial waveform index.
      // 0xff = loop-back marker; any waveform index below that is valid.
      const waveIdx = (inst.table[0] !== undefined && inst.table[0] !== 0xff)
        ? inst.table[0]
        : 0;
      const clampedWave = Math.max(0, Math.min(waveIdx, waveforms.length - 1));
      const waveform = waveforms[clampedWave];

      // The DM2 player loops the waveform over [0, sampleLength) bytes.
      // sampleLength is in bytes (already converted from words above).
      const playLen = Math.min(inst.sampleLength, 256);
      const pcmUint8 = new Uint8Array(playLen);
      for (let j = 0; j < playLen; j++) {
        pcmUint8[j] = waveform[j % 256] & 0xff;
      }

      // Store at SYNTH_BASE_RATE (2072 Hz) with baseNote='C3' (XM note 37).
      // This ensures that DM2 note N (used directly as XM note N in patterns)
      // plays the waveform at the correct Amiga period frequency:
      //   playbackRate = SYNTH_BASE_RATE × 2^((N − 37)/12)
      //   = (PAL_CLOCK/2/856) × 2^((N−37)/12)
      //   = PAL_CLOCK / (2 × periods[N])   [because periods[N] = 856 / 2^((N−37)/12)]
      builtInstrument = {
        ...createSamplerInstrument(id, '', pcmUint8, 64, SYNTH_BASE_RATE, 0, playLen),
        type: 'synth' as const,
        synthType: 'DeltaMusic2Synth' as const,
      } as InstrumentConfig;
    } else {
      // Placeholder (no sample data / no waveforms)
      builtInstrument = {
        id,
        name: '',
        type: 'synth' as const,
        synthType: 'DeltaMusic2Synth' as const,
        effects: [],
        volume: -6,
        pan: 0,
      } as InstrumentConfig;
    }

    // Attach DeltaMusic2Config and chip RAM metadata to every instrument
    builtInstrument.deltaMusic2 = inst.dm2Config;
    builtInstrument.uadeChipRam = chipRam;

    instruments.push(builtInstrument);
  }

  // ── Build patterns ─────────────────────────────────────────────────────
  // Delta Music 2 plays all 4 channels independently. Each channel has its own
  // position pointer stepping through its track entry list. We flatten the 4
  // independent tracks into TrackerSong "patterns" by zipping track positions:
  // song position P uses tracks[ch].entries[P] for channel ch.
  //
  // Shorter tracks use loop wrapping from trackLoopPosition.

  const maxTrackLen = Math.max(...tracks.map(t => t.entries.length), 1);
  const trackerPatterns: Pattern[] = [];

  for (let pos = 0; pos < maxTrackLen; pos++) {
    const channelRows: TrackerCell[][] = [[], [], [], []];

    for (let ch = 0; ch < 4; ch++) {
      const trackEntries = tracks[ch].entries;
      const tLen = trackEntries.length;

      let trackPos = pos;
      if (tLen === 0) {
        // Empty channel — fill with silent rows
        for (let row = 0; row < 16; row++) {
          channelRows[ch].push({ note: 0, instrument: 0, volume: 0, effTyp: 0, eff: 0, effTyp2: 0, eff2: 0 });
        }
        continue;
      }

      if (trackPos >= tLen) {
        // Loop: wrap from loopPosition
        const loopStart = tracks[ch].loopPosition < tLen ? tracks[ch].loopPosition : 0;
        const loopSpan = tLen - loopStart;
        if (loopSpan > 0) {
          trackPos = loopStart + ((pos - loopStart) % loopSpan);
        } else {
          trackPos = tLen - 1;
        }
      }

      const entry = trackEntries[trackPos];
      const blockIdx = entry.blockNumber;
      const block = blockIdx < blocks.length ? blocks[blockIdx] : null;

      for (let row = 0; row < 16; row++) {
        if (!block) {
          channelRows[ch].push({ note: 0, instrument: 0, volume: 0, effTyp: 0, eff: 0, effTyp2: 0, eff2: 0 });
          continue;
        }

        const line = block[row];

        // The grid shows the typed DM2 note byte (the period table index is the XM note number directly);
        // the track entry's transpose is a play-time offset reported by the layout's playTranspose.
        let xmNote = 0;
        if (line.note > 0) {
          xmNote = Math.min(96, line.note);
        }

        // DEViLBOX instruments are 1-based
        // The replayer reads a row's instrument only when the row has a note (dm2_process_channel):
        // on a note-less row the byte is unused and must not show as an instrument number.
        const instrId = line.note > 0 && line.instrument < dm2Instruments.length ? line.instrument + 1 : 0;

        // Effect mapping: DM2 effects -> XM effects (dm2EffectToGrid, inverted by effectPatches)
        const g = dm2EffectToGrid(line.effect, line.effectArg, arpeggios);
        channelRows[ch].push({
          note: xmNote,
          instrument: instrId,
          volume: g.volume,
          effTyp: g.effTyp,
          eff: g.eff,
          effTyp2: 0,
          eff2: 0,
        });
      }
    }

    trackerPatterns.push({
      id: `pattern-${pos}`,
      name: `Position ${pos}`,
      length: 16,
      channels: channelRows.map((rows, ch) => ({
        id: `channel-${ch}`,
        name: `Channel ${ch + 1}`,
        muted: false,
        solo: false,
        collapsed: false,
        volume: 100,
        // Amiga hard stereo LRRL panning
        pan: (ch === 0 || ch === 3) ? -50 : 50,
        instrumentId: null,
        color: null,
        rows,
      })),
      importMetadata: {
        sourceFormat: 'DM2',
        sourceFile: filename,
        importedAt: new Date().toISOString(),
        originalChannelCount: 4,
        originalPatternCount: numBlocks,
        originalInstrumentCount: dm2Instruments.length,
      },
    });
  }

  // Fallback: ensure at least one pattern
  if (trackerPatterns.length === 0) {
    trackerPatterns.push({
      id: 'pattern-0',
      name: 'Pattern 0',
      length: 16,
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
        rows: Array.from({ length: 16 }, () => ({
          note: 0, instrument: 0, volume: 0, effTyp: 0, eff: 0, effTyp2: 0, eff2: 0,
        })),
      })),
      importMetadata: {
        sourceFormat: 'DM2',
        sourceFile: filename,
        importedAt: new Date().toISOString(),
        originalChannelCount: 4,
        originalPatternCount: 0,
        originalInstrumentCount: 0,
      },
    });
  }

  const moduleName = songNameFromFilename(filename);

  // Build uadePatternLayout with getCellFileOffset for block indirection
  const uadePatternLayout: UADEPatternLayout = {
    formatId: 'deltaMusic2',
    patternDataFileOffset: blockDataOffset,
    bytesPerCell: 4,
    rowsPerPattern: 16,
    numChannels: 4,
    numPatterns: trackerPatterns.length,
    moduleSize: bytes.length,
    encodeCell: encodeDeltaMusic2Cell,
    decodeCell: (raw: Uint8Array): TrackerCell => {
      // byte[0] = note (0=none, 1-96), byte[1] = instrument (0-based), byte[2] = effect, byte[3] = effectArg
      const noteRaw = raw[0];
      const instrRaw = raw[1];
      const dm2Eff = raw[2];
      const dm2Arg = raw[3];

      const note = (noteRaw > 0 && noteRaw <= 96) ? noteRaw : 0;
      const instrument = instrRaw > 0 ? instrRaw + 1 : 0;

      // Store the DM2 effect command + argument VERBATIM (native raw codes), exactly as
      // encodeDeltaMusic2Cell writes them back (out[2]=effTyp, out[3]=eff). DM2's effect set
      // is format-specific and does not map cleanly onto XM: the previous lossy DM2→XM remap
      // dropped arpeggio-table-0 selection (`08 00`, a real command in the deltamusic2-wasm
      // replayer) and double-rounded the volume args, so those cells could not be inverted by
      // the encoder and were mangled on chip-RAM write-back. This codec is played by the
      // dedicated DeltaMusic2 WASM replayer (raw file bytes), not DEViLBOX's XM effect engine,
      // so raw native codes are the correct representation — this makes decode↔encode a
      // byte-exact inverse (DeltaMusic1 / Tomy Tracker model). The XM-mapped view used for the
      // tracker display is built separately in the pattern loop above.
      return { note, instrument, volume: 0, effTyp: dm2Eff, eff: dm2Arg, effTyp2: 0, eff2: 0 };
    },
    // Instrument and effect edits over a stored line: the instrument byte (note rows only) and the effect pair, like a note edit.
    effectPatches: (pattern, row, channel, cell) => {
      const entry = trackEntryAt(pattern, channel);
      const line = entry && entry.blockNumber < blocks.length ? blocks[entry.blockNumber][row] : undefined;
      const patches: Array<[number, number]> = [];
      if (!entry || !line) return { patches, noteUnchanged: false };
      const at = blockDataOffset + entry.blockNumber * 64 + row * 4;
      const want = cell.instrument ?? 0;
      const cur = line.note > 0 && line.instrument < dm2Instruments.length ? line.instrument + 1 : 0;
      if (line.note > 0 && want > 0 && want !== cur) patches.push([at + 1, want - 1]);
      const g = dm2EffectToGrid(line.effect, line.effectArg, arpeggios);
      if ((cell.effTyp ?? 0) !== g.effTyp || (cell.eff ?? 0) !== g.eff || (cell.volume ?? 0) !== g.volume) {
        const native = gridEffectToDm2(cell.effTyp ?? 0, cell.eff ?? 0, cell.volume ?? 0, arpeggios);
        if (native) patches.push([at + 2, native[0]], [at + 3, native[1]]);
      }
      return { patches, noteUnchanged: false };
    },
    encodeOverStored: true,
    // A grid pattern is a song position; each channel plays a shared block. The cell shows the typed note, so every
    // position that plays the block shows the same cell.
    propagateSharedCells: true,
    // Effects show XM-mapped and are not written back over a module cell (encoder), so they stay with the position.
    positionBoundFields: () => ['volume', 'effTyp', 'eff', 'effTyp2', 'eff2'],
    // The track entry's transpose the player adds to the typed note (semitones); never applied to the grid.
    playTranspose: (pattern: number, _row: number, channel: number): number => trackEntryAt(pattern, channel)?.transpose ?? 0,
    getCellFileOffset: (pattern: number, row: number, channel: number): number => {
      const entry = trackEntryAt(pattern, channel);
      if (!entry || entry.blockNumber >= numBlocks) return -1;
      // Each block = 64 bytes (16 rows × 4 bytes); blocks are single-channel
      return blockDataOffset + entry.blockNumber * 64 + row * 4;
    },
  };

  // The track entry a channel plays at a song position (loop wrapping as in the pattern build).
  function trackEntryAt(pattern: number, channel: number): { blockNumber: number; transpose: number } | undefined {
    const trackEntries = tracks[channel]?.entries;
    if (!trackEntries || trackEntries.length === 0) return undefined;
    let trackPos = pattern;
    const tLen = trackEntries.length;
    if (trackPos >= tLen) {
      const loopStart = tracks[channel].loopPosition < tLen ? tracks[channel].loopPosition : 0;
      const loopSpan = tLen - loopStart;
      trackPos = loopSpan > 0
        ? loopStart + ((pattern - loopStart) % loopSpan)
        : tLen - 1;
    }
    return trackEntries[trackPos];
  }

  return {
    name: moduleName,
    format: 'DM2' as TrackerFormat,
    patterns: trackerPatterns,
    instruments,
    songPositions: trackerPatterns.map((_, i) => i),
    songLength: trackerPatterns.length,
    restartPosition: 0,
    numChannels: 4,
    initialSpeed: speed,
    initialBPM: 125,
    linearPeriods: false,
    deltaMusic2FileData: bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer,
    uadePatternLayout,
  };
}
