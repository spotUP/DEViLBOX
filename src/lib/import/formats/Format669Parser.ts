/**
 * Format669Parser.ts — Composer 669 / UNIS 669 (.669) format parser
 *
 * A PC DOS tracker format with 8 channels, up to 64 samples, and up to 128 patterns.
 * Two magic signatures: "if" (Composer 669) and "JN" (UNIS 669 extended).
 *
 * Binary layout:
 *   +0    magic[2]         — 'if' (0x69 0x66) or 'JN' (0x4A 0x4E)
 *   +2    songMessage[108] — song message text (3 x 36-char lines)
 *   +110  samples (uint8)  — number of samples (1-64)
 *   +111  patterns (uint8) — number of patterns (1-128)
 *   +112  restartPos (uint8)
 *   +113  orders[128]      — pattern order list (0xFF = end, 0xFE = end+restart)
 *   +241  tempoList[128]   — speed per order entry (0-15 ticks per row)
 *   +369  breaks[128]      — break row per order entry (0-63)
 *   +497  sample headers   — numSamples x 25 bytes each
 *         filename[13] + length(uint32le) + loopStart(uint32le) + loopEnd(uint32le)
 *   after sample headers   — pattern data, numPatterns x 1536 bytes
 *         64 rows x 8 channels x 3 bytes per cell
 *   after patterns         — raw PCM sample data (8-bit unsigned), sequential
 *
 * Cell encoding (3 bytes):
 *   byte0 (noteInstr): bits[7:2] = note 0-based, bits[1:0] = instr high 2 bits
 *   byte1 (instrVol):  bits[7:4] = instr low 4 bits, bits[3:0] = volume (0-15)
 *   byte2 (effParam):  bits[7:4] = effect command, bits[3:0] = param; 0xFF = no new effect
 *   noteInstr < 0xFE  -> note and instrument are valid, sticky effect resets
 *   noteInstr <= 0xFE -> volume is valid
 *   noteInstr >= 0xFF -> no note, no instrument, no volume
 *
 * Effect state is sticky per channel (persists until a new note plays or new effect is set).
 *
 * Reference: OpenMPT soundlib/Load_669.cpp
 */

import { songNameFromFilename } from '../songNameFromFilename';
import type { TrackerSong, TrackerFormat } from '@/engine/TrackerReplayer';
import type { Pattern, ChannelData, TrackerCell, InstrumentConfig } from '@/types';
import { createSamplerInstrument } from './AmigaUtils';
import type { UADEPatternLayout } from '@/engine/uade/UADEPatternEncoder';
import { encode669Cell } from '@/engine/uade/encoders/Composer667Encoder';

// -- Cell codec for write-back ------------------------------------------------

/** The grid cell a stored 3-byte 669 cell decodes to (the parser's own cell decode), with the exact source bytes as carriers. */
export function decode669Bytes(bytes: Uint8Array): TrackerCell {
  const byte0 = bytes[0];
  const byte1 = bytes[1];
  const byte2 = bytes[2];
  let note = 0;
  let instrument = 0;
  let volume = 0;
  if (byte0 < 0xFE) {
    note = Math.max(1, Math.min(96, (byte0 >> 2) + 25));
    instrument = (((byte0 & 0x03) << 4) | (byte1 >> 4)) + 1;
  }
  if (byte0 <= 0xFE) volume = Math.round(((byte1 & 0x0F) * 64 + 8) / 15);
  let effTyp = EFF_NONE;
  let eff = 0;
  if (byte2 !== 0xFF) {
    const mapped = map669Effect(byte2 >> 4, byte2 & 0x0F);
    effTyp = mapped.effTyp;
    eff = mapped.eff;
  }
  return { note, instrument, volume, effTyp, eff, effTyp2: 0, eff2: 0, period: (byte0 << 8) | byte1, pan: byte2 };
}

/**
 * Write an edited grid cell over its stored bytes: only the fields the edit changed are re-encoded (note, 6-bit instrument,
 * 4-bit volume, effect); everything else keeps its stored byte. The grid's injected speed/break effects on channel 0 are not
 * in the cell, so they never overwrite the stored effect byte. `shownEffect` is the effect byte the grid shows at a cell whose
 * stored byte2 is 0xFF (a sticky command 6 from an earlier row): the edit's effect is compared with it, so an unchanged sticky
 * effect stays implicit.
 */
export function encode669Edit(cell: TrackerCell, stored?: Uint8Array, channel?: number, shownEffect?: number): Uint8Array {
  if (!stored) return encode669Cell(cell);
  const out = stored.slice(0, 3);
  const was = decode669Bytes(stored);
  if (shownEffect !== undefined && stored[2] === 0xFF) Object.assign(was, map669Effect(shownEffect >> 4, shownEffect & 0x0F));
  const note = cell.note ?? 0;
  const volume = cell.volume ?? 0;
  const nibble = (vol: number): number => Math.min(15, Math.round((vol * 15) / 64));
  if (note !== was.note || (cell.instrument ?? 0) !== was.instrument || volume !== was.volume) {
    // a note typed into an empty cell (0xFF) with no volume plays at full volume; that cell's low nibble is leftover data
    const vol = volume !== was.volume ? nibble(volume) : stored[0] === 0xFF && note > 0 ? 15 : stored[1] & 0x0F;
    if (note > 0) {
      const inst6 = Math.max(0, ((cell.instrument ?? 0) || was.instrument || 1) - 1) & 0x3F;
      out[0] = (Math.max(0, Math.min(63, note - 25)) << 2) | (inst6 >> 4);
      out[1] = ((inst6 & 0x0F) << 4) | vol;
    } else if (volume > 0) {
      out[0] = 0xFE;
      out[1] = vol;
    } else {
      out[0] = 0xFF;
      out[1] = 0;
    }
  }
  const effTyp = cell.effTyp ?? 0;
  const eff = cell.eff ?? 0;
  const injected = channel === 0 && (effTyp === EFF_SPEED || effTyp === EFF_PATTERN_BREAK);
  if (!injected && (effTyp !== was.effTyp || eff !== was.eff)) out[2] = encode669Cell({ ...cell, period: undefined, pan: undefined })[2];
  return out;
}

// -- Binary helpers -----------------------------------------------------------

function u8(v: DataView, off: number): number    { return v.getUint8(off); }
function u32le(v: DataView, off: number): number { return v.getUint32(off, true); }

function readString(v: DataView, off: number, len: number): string {
  const bytes: number[] = [];
  for (let i = 0; i < len; i++) {
    const b = v.getUint8(off + i);
    if (b === 0) break;
    bytes.push(b);
  }
  return String.fromCharCode(...bytes).replace(/[\x00-\x1F]/g, ' ').trim();
}

// -- Constants ----------------------------------------------------------------

const HEADER_SIZE       = 497;
const SAMPLE_HDR_SIZE   = 25;
const NUM_CHANNELS      = 8;
const ROWS_PER_PATTERN  = 64;
const BYTES_PER_CELL    = 3;
const PATTERN_SIZE      = ROWS_PER_PATTERN * NUM_CHANNELS * BYTES_PER_CELL; // 1536 bytes
const SAMPLE_RATE       = 8363;

const OFFSET_SONG_MSG   = 2;
const OFFSET_SAMPLES    = 110;
const OFFSET_PATTERNS   = 111;
const OFFSET_RESTART    = 112;
const OFFSET_ORDERS     = 113;
const OFFSET_TEMPO_LIST = 241;
const OFFSET_BREAKS     = 369;

const ORDER_END         = 0xFF;
const ORDER_RESTART     = 0xFE;

// Alternating L/R panning per channel (mirrors OpenMPT's 0x30/0xD0 pattern)
// OpenMPT: ChnSettings[chn].nPan = (chn & 1) ? 0xD0 : 0x30  →  LRLRLRLR pattern
const CHANNEL_PAN = [-60, 60, -60, 60, -60, 60, -60, 60] as const;

const EFF_PORTA_UP      = 0x01;
const EFF_PORTA_DOWN    = 0x02;
const EFF_TONE_PORTA    = 0x03;
const EFF_VIBRATO       = 0x04;
const EFF_SPEED         = 0x0F;
const EFF_PATTERN_BREAK = 0x0D;
const EFF_NONE          = 0x00;

// -- Format detection ---------------------------------------------------------

export function is669Format(buffer: ArrayBuffer): boolean {
  if (buffer.byteLength < HEADER_SIZE) return false;
  const v = new DataView(buffer);

  const m0 = u8(v, 0);
  const m1 = u8(v, 1);
  const isComposer = (m0 === 0x69 && m1 === 0x66);
  const isUNIS     = (m0 === 0x4A && m1 === 0x4E);
  if (!isComposer && !isUNIS) return false;

  const numSamples  = u8(v, OFFSET_SAMPLES);
  const numPatterns = u8(v, OFFSET_PATTERNS);
  const restartPos  = u8(v, OFFSET_RESTART);

  if (numSamples > 64)   return false;
  if (numPatterns > 128) return false;
  if (restartPos >= 128) return false;

  let invalidCount = 0;
  for (let i = 0; i < 108; i++) {
    const c = u8(v, OFFSET_SONG_MSG + i);
    if (c > 0 && c <= 31 && ++invalidCount > 40) return false;
  }

  for (let i = 0; i < 128; i++) {
    const order = u8(v, OFFSET_ORDERS + i);
    const tempo  = u8(v, OFFSET_TEMPO_LIST + i);
    const brk    = u8(v, OFFSET_BREAKS + i);

    if (order >= 128 && order < 0xFE) return false;
    if (order < 128 && tempo === 0)   return false;
    if (tempo > 15)                   return false;
    if (brk >= 64)                    return false;
  }

  const minSize = HEADER_SIZE + numSamples * SAMPLE_HDR_SIZE + numPatterns * PATTERN_SIZE;
  if (buffer.byteLength < minSize) return false;

  return true;
}

// -- Effect mapping -----------------------------------------------------------

function map669Effect(command: number, param: number): { effTyp: number; eff: number } {
  switch (command) {
    case 0: return { effTyp: EFF_PORTA_UP,      eff: param };
    case 1: return { effTyp: EFF_PORTA_DOWN,    eff: param };
    case 2: return { effTyp: EFF_TONE_PORTA,    eff: param };
    case 3: return { effTyp: EFF_PORTA_UP,      eff: 0xF0 | param };
    case 4: return { effTyp: EFF_VIBRATO,       eff: (param << 4) | param };
    case 5: return { effTyp: EFF_SPEED,         eff: param };
    case 6:
      switch (param) {
        case 0:  return { effTyp: 0x0E, eff: 0x04 };
        case 1:  return { effTyp: 0x0E, eff: 0x14 };
        default: return { effTyp: EFF_NONE, eff: 0 };
      }
    case 7: return { effTyp: 0x0E, eff: 0x90 | param };
    default: return { effTyp: EFF_NONE, eff: 0 };
  }
}

// -- Parser -------------------------------------------------------------------

export async function parse669File(
  buffer: ArrayBuffer,
  filename: string
): Promise<TrackerSong> {
  const v   = new DataView(buffer);
  const raw = new Uint8Array(buffer);

  const numSamples  = u8(v, OFFSET_SAMPLES);
  const numPatterns = u8(v, OFFSET_PATTERNS);
  const restartPos  = u8(v, OFFSET_RESTART);
  const songName    = readString(v, OFFSET_SONG_MSG, 36);

  // Sample headers
  interface Raw669Sample {
    filename:  string;
    length:    number;
    loopStart: number;
    loopEnd:   number;
  }

  const sampleHeaders: Raw669Sample[] = [];
  let sampleHdrBase = HEADER_SIZE;
  for (let i = 0; i < numSamples; i++) {
    sampleHeaders.push({
      filename:  readString(v, sampleHdrBase,      13),
      length:    u32le(v, sampleHdrBase + 13),
      loopStart: u32le(v, sampleHdrBase + 17),
      loopEnd:   u32le(v, sampleHdrBase + 21),
    });
    sampleHdrBase += SAMPLE_HDR_SIZE;
  }

  // Song order list
  const rawOrders: number[] = [];
  for (let i = 0; i < 128; i++) {
    const ord = u8(v, OFFSET_ORDERS + i);
    if (ord === ORDER_END || ord === ORDER_RESTART) break;
    rawOrders.push(ord);
  }
  if (rawOrders.length === 0) rawOrders.push(0);

  const tempoList: number[] = [];
  const breakList: number[] = [];
  for (let i = 0; i < rawOrders.length; i++) {
    tempoList.push(u8(v, OFFSET_TEMPO_LIST + i));
    breakList.push(u8(v, OFFSET_BREAKS + i));
  }

  const patternDataBase = HEADER_SIZE + numSamples * SAMPLE_HDR_SIZE;
  // File offset -> the sticky effect byte the grid shows at a cell whose stored byte2 is 0xFF. Sticky state resets per file
  // pattern, so the offset is a valid key. shortcut: built at load, not rebuilt after an edit moves a command 6; rebuild from the
  // live module if editing command 6 rows becomes common.
  const stickyShown = new Map<number, number>();

  function buildPattern(
    patIdx:   number,
    orderPos: number,
    speed:    number,
    breakRow: number
  ): Pattern {
    const patBase = patternDataBase + patIdx * PATTERN_SIZE;
    const channelEffect = new Uint8Array(NUM_CHANNELS).fill(0xFF);
    const channelRows: TrackerCell[][] = Array.from({ length: NUM_CHANNELS }, () => []);

    for (let row = 0; row < ROWS_PER_PATTERN; row++) {
      for (let ch = 0; ch < NUM_CHANNELS; ch++) {
        const cellBase  = patBase + (row * NUM_CHANNELS + ch) * BYTES_PER_CELL;
        const noteInstr = (cellBase     < buffer.byteLength) ? u8(v, cellBase)     : 0xFF;
        const instrVol  = (cellBase + 1 < buffer.byteLength) ? u8(v, cellBase + 1) : 0x00;
        const effParam  = (cellBase + 2 < buffer.byteLength) ? u8(v, cellBase + 2) : 0xFF;

        let note       = 0;
        let instrument = 0;
        let volume     = 0;

        if (noteInstr < 0xFE) {
          const rawNote = noteInstr >> 2;
          instrument    = ((noteInstr & 0x03) << 4) | (instrVol >> 4);
          // OpenMPT: m->note = rawNote + 36 + NOTE_MIN (NOTE_MIN=1), giving C-3 at rawNote=0
          note = rawNote + 25;
          if (note < 1)  note = 1;
          if (note > 96) note = 96;
          channelEffect[ch] = 0xFF;
        }

        if (noteInstr <= 0xFE) {
          const rawVol = instrVol & 0x0F;
          volume = Math.round((rawVol * 64 + 8) / 15);
        }

        if (effParam !== 0xFF) {
          channelEffect[ch] = effParam;
        }

        let effTyp = EFF_NONE;
        let eff    = 0;

        if (channelEffect[ch] !== 0xFF) {
          if (effParam === 0xFF) stickyShown.set(cellBase, channelEffect[ch]);
          const command = channelEffect[ch] >> 4;
          const param   = channelEffect[ch] & 0x0F;
          const mapped  = map669Effect(command, param);
          effTyp = mapped.effTyp;
          eff    = mapped.eff;
          if (command !== 6) {
            channelEffect[ch] = 0xFF;
          }
        }

        // Inject SET SPEED on row 0, channel 0
        if (row === 0 && ch === 0 && speed > 0 && effTyp !== EFF_SPEED) {
          effTyp = EFF_SPEED;
          eff    = speed;
        }

        // Inject PATTERN BREAK on the designated break row
        if (breakRow < 63 && row === breakRow && ch === 0 && effTyp === EFF_NONE) {
          effTyp = EFF_PATTERN_BREAK;
          eff    = 0;
        }

        channelRows[ch].push({
          note,
          instrument: noteInstr < 0xFE ? instrument + 1 : 0,
          volume,
          effTyp,
          eff,
          effTyp2: 0,
          eff2:    0,
        });
      }
    }

    const channels: ChannelData[] = channelRows.map((rows, ch) => ({
      id:           `c${orderPos}-p${patIdx}-ch${ch}`,
      name:         `Channel ${ch + 1}`,
      muted:        false,
      solo:         false,
      collapsed:    false,
      volume:       100,
      pan:          CHANNEL_PAN[ch],
      instrumentId: null,
      color:        null,
      rows,
    }));

    return {
      id:     `pattern-${orderPos}-${patIdx}`,
      name:   `Pattern ${patIdx}`,
      length: ROWS_PER_PATTERN,
      channels,
      importMetadata: {
        sourceFormat:            '669',
        sourceFile:              filename,
        importedAt:              new Date().toISOString(),
        originalChannelCount:    NUM_CHANNELS,
        originalPatternCount:    numPatterns,
        originalInstrumentCount: numSamples,
      },
    };
  }

  const patterns: Pattern[]     = [];
  const songPositions: number[] = [];

  for (let i = 0; i < rawOrders.length; i++) {
    const patIdx   = rawOrders[i];
    const speed    = tempoList[i] > 0 ? tempoList[i] : 4;
    const breakRow = breakList[i];
    patterns.push(buildPattern(patIdx, i, speed, breakRow));
    songPositions.push(i);
  }

  // Sample data
  const sampleDataBase = patternDataBase + numPatterns * PATTERN_SIZE;

  const instruments: InstrumentConfig[] = sampleHeaders.map((hdr, i) => {
    const id   = i + 1;
    const name = hdr.filename || '';

    if (hdr.length === 0 || hdr.length >= 0x4000000) {
      return {
        id, name,
        type:      'sample' as const,
        synthType: 'Sampler' as const,
        effects:   [],
        volume:    -60,
        pan:       0,
      } as InstrumentConfig;
    }

    let startOff = sampleDataBase;
    for (let j = 0; j < i; j++) startOff += sampleHeaders[j].length;

    const endOff = startOff + hdr.length;
    if (endOff > buffer.byteLength) {
      return {
        id, name,
        type:      'sample' as const,
        synthType: 'Sampler' as const,
        effects:   [],
        volume:    -60,
        pan:       0,
      } as InstrumentConfig;
    }

    // Loop geometry (matches OpenMPT ConvertToMPT):
    //   if loopEnd > length && loopStart == 0 -> no loop
    //   if loopEnd != 0 -> loop active, clamp to length
    let loopStart = 0;
    let loopEnd   = 0;
    if (!(hdr.loopEnd > hdr.length && hdr.loopStart === 0) && hdr.loopEnd !== 0) {
      loopStart = hdr.loopStart;
      loopEnd   = Math.min(hdr.loopEnd, hdr.length);
    }

    // 669 stores unsigned 8-bit PCM (center = 0x80). Convert to signed for createSamplerInstrument.
    const unsigned = raw.subarray(startOff, endOff);
    const pcm = new Uint8Array(unsigned.length);
    for (let j = 0; j < unsigned.length; j++) pcm[j] = unsigned[j] ^ 0x80;

    return createSamplerInstrument(id, name, pcm, 64, SAMPLE_RATE, loopStart, loopEnd, true);
  });

  const effectiveRestart = restartPos < rawOrders.length ? restartPos : 0;

  const cellFileOffset = (pattern: number, row: number, channel: number): number => {
    const filePattern = rawOrders[pattern];
    return filePattern === undefined ? -1 : patternDataBase + filePattern * PATTERN_SIZE + (row * NUM_CHANNELS + channel) * BYTES_PER_CELL;
  };

  const uadePatternLayout: UADEPatternLayout = {
    formatId: 'format669',
    patternDataFileOffset: patternDataBase,
    bytesPerCell: BYTES_PER_CELL,
    rowsPerPattern: ROWS_PER_PATTERN,
    numChannels: NUM_CHANNELS,
    numPatterns,
    moduleSize: buffer.byteLength,
    encodeCell: (cell, stored, channel, pattern, row) => encode669Edit(cell, stored, channel,
      pattern === undefined || row === undefined || channel === undefined ? undefined : stickyShown.get(cellFileOffset(pattern, row, channel))),
    decodeCell: decode669Bytes,
    encodeOverStored: true,
    // One file pattern plays at several song positions; speed and pattern break are injected per position on channel 0.
    propagateSharedCells: true,
    positionBoundFields: (_row, channel) => (channel === 0 ? ['effTyp', 'eff'] : []),
    getCellFileOffset: cellFileOffset,
  };

  return {
    name:            songName || songNameFromFilename(filename),
    format:          'XM' as TrackerFormat,
    patterns,
    instruments,
    songPositions,
    songLength:      songPositions.length,
    restartPosition: effectiveRestart,
    numChannels:     NUM_CHANNELS,
    initialSpeed:    4,
    initialBPM:      78,  // OpenMPT Load_669.cpp: Order().SetDefaultTempoInt(78)
    linearPeriods:   false,
    uadePatternLayout,
    libopenmptFileData: buffer.slice(0),
    uadeEditableFileName: filename,
  };
}
