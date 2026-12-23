/**
 * ProTracker MOD Format Parser
 * Native binary parser for .MOD files with full sample extraction
 *
 * Based on ProTracker format specification and Amiga MOD format
 */

import { readPSKcWords, colorsFromPSKcWords } from '@/lib/amiga/pskcColors';
import { songNameFromFilename } from '../songNameFromFilename';
import type {
  ParsedInstrument,
  ParsedSample,
  ImportMetadata,
} from '../../../types/tracker';
import type { TrackerSong, TrackerFormat } from '@/engine/TrackerReplayer';
import type { UADEPatternLayout } from '@/engine/uade/UADEPatternEncoder';
import { convertParsedInstruments } from '../InstrumentConverter';
import { convertMODModule } from '../ModuleConverter';
import { periodToNote as amigaPeriodToNote, AMIGA_PERIODS } from '@/lib/amiga/periodNotes';
import { xmNoteToString } from '@/lib/xmConversions';
import { encodeMODCell } from '@/engine/uade/encoders/MODEncoder';
import { trimAtPatternBreaks } from '@/lib/formats/patternBreakLength';
import { notify } from '@/stores/useNotificationStore';

/**
 * MOD File Header
 */
interface MODHeader {
  title: string; // 20 bytes
  samples: MODSampleHeader[]; // 31 samples
  songLength: number; // 1-128
  restartPosition: number; // Usually 127 (unused in most MODs)
  patternOrderTable: number[]; // 128 bytes
  formatTag: string; // "M.K.", "FLT4", "6CHN", "8CHN", etc.
  channelCount: number; // Derived from format tag
  patternCount: number; // Derived from pattern order table
  patternDataOffset: number; // 1084, or 1088 for Digital Tracker FA04/FA06/FA08 (4 extra header bytes after the tag)
}

/**
 * MOD Sample Header (30 bytes per sample)
 */
interface MODSampleHeader {
  name: string; // 22 bytes
  length: number; // Length in words (multiply by 2 for bytes)
  finetune: number; // -8 to +7 (stored as 0-15)
  volume: number; // 0-64
  loopStart: number; // Loop start in words
  loopLength: number; // Loop length in words
}

/**
 * MOD Pattern Note (4 bytes per note)
 */
export interface MODNote {
  period: number; // Amiga period (0 = no note)
  instrument: number; // 1-31 (0 = no instrument)
  effect: number; // Effect command (0-F)
  effectParam: number; // Effect parameter (0-FF)
}

/**
 * Format tag to channel count mapping
 */
const FORMAT_CHANNELS: { [key: string]: number } = {
  'M.K.': 4, // ProTracker 1.x (most common)
  'M!K!': 4, // ProTracker (>64 patterns)
  'M&K!': 4, // His Master's Noise / NoiseTracker
  'FA04': 4, // Digital Tracker 4-channel
  'FA06': 6, // Digital Tracker 6-channel
  'FA08': 8, // Digital Tracker 8-channel
  'FLT4': 4, // StarTrekker 4-channel
  'FLT8': 8, // StarTrekker 8-channel
  '1CHN': 1, // 1-channel
  '2CHN': 2, // FastTracker 2-channel
  '3CHN': 3, // 3-channel
  '4CHN': 4, // FastTracker 4-channel
  '5CHN': 5, // 5-channel
  '6CHN': 6, // FastTracker 6-channel
  '7CHN': 7, // 7-channel
  '8CHN': 8, // FastTracker/TakeTracker 8-channel
  '9CHN': 9, // 9-channel
  'OCTA': 8, // Octalyser
  'CD81': 8, // Octalyser/Atari
  'CD61': 6, // Octalyser/Atari 6-channel
  '!PM!': 4,
  'EXO4': 4, // StarTrekker
  'TDZ1': 1, // TakeTracker 1-channel
  'TDZ2': 2, // TakeTracker 2-channel
  'TDZ3': 3, // TakeTracker 3-channel
  'TDZ4': 4, // TakeTracker 4-channel
};

/** Channels of a 31-sample module by its tag at byte 1080; undefined for an unknown tag. 9 to 32 channels are "10CH" or "10CN". */
export function modChannelsForTag(tag: string): number | undefined {
  if (Object.hasOwn(FORMAT_CHANNELS, tag)) return FORMAT_CHANNELS[tag];
  const wide = /^\d\dC[HN]$/.test(tag) ? parseInt(tag, 10) : 0;
  return wide >= 9 && wide <= 32 ? wide : undefined;
}

/** The tag a module of this many channels gets. */
export function modTagForChannels(channels: number): string {
  if (channels === 4) return 'M.K.';
  return channels < 10 ? `${channels}CHN` : `${channels}CH`;
}

/** `modData.moduleType` of a Soundtracker module: 15 samples and no tag. */
export const SOUNDTRACKER_15 = '15 samples';
/** A 31-sample header has 16 more sample headers, before the song length at 470, and the 4-byte tag after the orders. */
export const SOUNDTRACKER_15_LENGTH_OFFSET = 470;
const SOUNDTRACKER_15_HEADER = 600;

/**
 * Parse MOD file from ArrayBuffer
 */
export async function parseMOD(source: ArrayBuffer, filename: string): Promise<{
  header: MODHeader;
  patterns: MODNote[][][]; // [pattern][row][channel]
  instruments: ParsedInstrument[];
  metadata: ImportMetadata;
}> {
  // Read header
  const header = readMODHeader(new DataView(source));
  let offset = header.patternDataOffset;

  // A cut-off file: the missing end reads as zeros (as libpt4 does), and the user is told.
  const wholeLength = offset + header.patternCount * header.channelCount * 256 + header.samples.reduce((n, s) => n + s.length * 2, 0);
  const missingBytes = Math.max(0, wholeLength - source.byteLength);
  let buffer = source;
  if (missingBytes > 0) {
    const whole = new Uint8Array(wholeLength);
    whole.set(new Uint8Array(source));
    buffer = whole.buffer;
    warnModuleCutOff(filename, missingBytes);
  }
  const view = new DataView(buffer);

  // Read patterns (64 rows × channels × 4 bytes per note)
  const patterns: MODNote[][][] = [];
  for (let i = 0; i < header.patternCount; i++) {
    if (header.formatTag === 'FLT8') {
      // StarTrekker stores 8-channel pattern k as 4-channel patterns 2k (ch 1-4) and 2k+1 (ch 5-8).
      const left = readMODPattern(view, offset, 4);
      const right = readMODPattern(view, offset + 1024, 4);
      patterns.push(left.map((row, r) => [...row, ...right[r]]));
    } else {
      patterns.push(readMODPattern(view, offset, header.channelCount));
    }
    offset += 64 * header.channelCount * 4;
  }

  // Scan patterns for initial speed/tempo (Fxx effect)
  // MOD files typically set speed/tempo in the first rows of the song
  const { initialSpeed, initialBPM } = scanForInitialTempo(patterns, header.patternOrderTable);

  // Read sample data
  const instruments: ParsedInstrument[] = [];
  const emptySlotVolumes = new Map<number, number>();
  for (let i = 0; i < 31; i++) {
    const sampleHeader = header.samples[i];

    // An empty slot is still a slot: pattern cells address it by number and
    // its name is the author's (greetings live in unused sample names).
    if (sampleHeader.length === 0) {
      instruments.push({
        id: i + 1,
        name: sampleHeader.name,
        samples: [],
        fadeout: 0,
        volumeType: 'none',
        panningType: 'none',
      });
      // Kept in the metadata only (no playable sample): the exporter writes the slot's header volume back.
      emptySlotVolumes.set(i + 1, sampleHeader.volume);
      continue;
    }

    const sampleData = readMODSampleData(view, offset, sampleHeader);
    offset += sampleHeader.length * 2; // Length is in words

    // Convert loop points from words to sample units (1 word = 2 bytes for 8-bit samples)
    const loopStartSamples = sampleHeader.loopStart * 2;
    const loopLengthSamples = sampleHeader.loopLength * 2;
    console.log(`[MODParser] Sample ${i+1} "${sampleHeader.name}": loopStart=${loopStartSamples} loopLength=${loopLengthSamples} length=${sampleHeader.length * 2}`);

    // MOD instruments are 1-indexed (1-31) in pattern data
    const instrumentId = i + 1;

    const sample: ParsedSample = {
      id: instrumentId,
      name: sampleHeader.name,
      pcmData: sampleData,
      loopStart: loopStartSamples,
      loopLength: loopLengthSamples,
      loopType: sampleHeader.loopLength > 1 ? 'forward' : 'none',
      volume: sampleHeader.volume,
      finetune: sampleHeader.finetune,
      relativeNote: 0, // MOD doesn't have relative note
      panning: 128, // Center (MOD doesn't have per-sample panning)
      bitDepth: 8,
      sampleRate: 8363, // Amiga C-2 sample rate (8363 Hz)
      length: sampleHeader.length * 2, // Convert words to bytes
    };

    instruments.push({
      id: instrumentId,
      name: sampleHeader.name,
      samples: [sample],
      fadeout: 0,
      volumeType: 'none',
      panningType: 'none',
    });
  }

  // Build metadata
  const metadata: ImportMetadata = {
    sourceFormat: 'MOD',
    sourceFile: filename,
    importedAt: new Date().toISOString(),
    originalChannelCount: header.channelCount,
    originalPatternCount: header.patternCount,
    originalInstrumentCount: instruments.length,
    modData: {
      moduleType: header.formatTag,
      initialSpeed, // Scanned from pattern data (Fxx effect)
      initialBPM,   // Scanned from pattern data (Fxx effect)
      amigaPeriods: true, // MOD always uses Amiga periods
      channelNames: Array.from({ length: header.channelCount }, (_, i) => `Channel ${i + 1}`),
      songLength: header.songLength,
      restartPosition: header.restartPosition,
      patternOrderTable: header.patternOrderTable,
    },
    originalSamples: {},
    envelopes: {},
  };

  // Store samples in metadata
  instruments.forEach((inst) => {
    inst.samples.forEach((sample) => {
      metadata.originalSamples![sample.id] = sample;
    });
  });
  metadata.modData!.emptySlotVolumes = Object.fromEntries(emptySlotVolumes);
  const rawBytes = (off: number, len: number) => String.fromCharCode(...new Uint8Array(buffer, off, len));
  metadata.modData!.rawTitle = rawBytes(0, 20);
  metadata.modData!.rawSampleNames = Array.from({ length: 31 }, (_, i) => rawBytes(20 + i * 30, 22));
  // ProTracker 2.3FC by PSK: per-sample colours in a trailing PSKc chunk, kept as read for a byte-exact save.
  const pskcWords = readPSKcWords(buffer);
  if (pskcWords) metadata.modData!.pskcWords = pskcWords;
  if (missingBytes > 0) metadata.modData!.missingBytes = missingBytes;
  if (header.patternDataOffset > 1084) metadata.modData!.rawTagExtra = rawBytes(1084, header.patternDataOffset - 1084);

  return { header, patterns, instruments, metadata };
}

export function warnModuleCutOff(filename: string, missingBytes: number): void {
  notify.warning(`"${filename}" is cut off: the last ${missingBytes} bytes are missing and play as silence.`, 10000);
}

/**
 * Scan pattern data for initial speed/tempo (Fxx effect)
 * MOD files typically set speed in the first few rows of the song.
 * 
 * In ProTracker:
 * - Fxx where xx < 0x20 (32) sets speed (ticks per row)
 * - Fxx where xx >= 0x20 sets BPM directly
 * 
 * This scans the first pattern in song order to find these commands.
 */
function scanForInitialTempo(
  patterns: MODNote[][][],
  patternOrderTable: number[]
): { initialSpeed: number; initialBPM: number } {
  // Defaults (classic ProTracker)
  let speed = 6;
  let bpm = 125;
  let foundSpeed = false;
  let foundBPM = false;
  
  // Collect all Fxx effects for debugging
  const allFxxEffects: Array<{pat: number, row: number, ch: number, param: number}> = [];
  
  // Scan ALL patterns to find Fxx effects for debugging
  for (let patIdx = 0; patIdx < patterns.length; patIdx++) {
    const pattern = patterns[patIdx];
    if (!pattern) continue;
    
    for (let row = 0; row < pattern.length; row++) {
      const rowData = pattern[row];
      if (!rowData) continue;
      
      for (let ch = 0; ch < rowData.length; ch++) {
        const note = rowData[ch];
        if (note.effect === 0x0F && note.effectParam !== 0) {
          allFxxEffects.push({ pat: patIdx, row, ch, param: note.effectParam });
        }
      }
    }
  }
  
  // Log all Fxx effects found
  if (allFxxEffects.length > 0) {
    console.log(`[MODParser] Found ${allFxxEffects.length} Fxx effects:`, 
      allFxxEffects.slice(0, 10).map(f => 
        `Pat${f.pat} Row${f.row} Ch${f.ch}: F${f.param.toString(16).padStart(2, '0').toUpperCase()}`
      )
    );
  } else {
    console.log('[MODParser] No Fxx effects found in any pattern - using defaults');
  }
  
  // Get the first pattern in the song order
  const firstPatternIndex = patternOrderTable[0];
  const firstPattern = patterns[firstPatternIndex];
  
  if (!firstPattern) {
    console.log(`[MODParser] First pattern (${firstPatternIndex}) not found!`);
    return { initialSpeed: speed, initialBPM: bpm };
  }
  
  // Scan the first few rows for Fxx commands
  // Check up to 16 rows as some MODs set tempo later
  const rowsToScan = Math.min(16, firstPattern.length);
  
  for (let row = 0; row < rowsToScan && !(foundSpeed && foundBPM); row++) {
    const rowData = firstPattern[row];
    if (!rowData) continue;
    
    for (const note of rowData) {
      // Effect F = Set Speed/Tempo
      if (note.effect === 0x0F) {
        const param = note.effectParam;
        
        if (param === 0) {
          // F00 = stop song, ignore
          continue;
        } else if (param < 0x20) {
          // Fxx < 32 = set speed (ticks per row)
          if (!foundSpeed) {
            speed = param;
            foundSpeed = true;
            console.log(`[MODParser] Found speed ${speed} at row ${row}`);
          }
        } else {
          // Fxx >= 32 = set BPM
          if (!foundBPM) {
            bpm = param;
            foundBPM = true;
            console.log(`[MODParser] Found BPM ${bpm} at row ${row}`);
          }
        }
      }
    }
  }
  
  console.log(`[MODParser] Initial tempo: speed=${speed}, BPM=${bpm} (foundSpeed=${foundSpeed}, foundBPM=${foundBPM})`);
  
  return { initialSpeed: speed, initialBPM: bpm };
}

/**
 * Read MOD header (first 1084 bytes)
 */
function readMODHeader(view: DataView): MODHeader {
  let offset = 0;

  // Read title (20 bytes)
  const title = readString(view, offset, 20).trim();
  offset += 20;

  // Read 31 sample headers (30 bytes each)
  const samples: MODSampleHeader[] = [];
  for (let i = 0; i < 31; i++) {
    const name = readString(view, offset, 22).trim();
    const length = view.getUint16(offset + 22, false); // Big-endian!
    const finetune = view.getUint8(offset + 24) & 0x0F;
    const volume = Math.min(view.getUint8(offset + 25), 64);
    const loopStart = view.getUint16(offset + 26, false);
    const loopLength = view.getUint16(offset + 28, false);

    samples.push({
      name,
      length,
      finetune: finetune > 7 ? finetune - 16 : finetune, // Convert to signed
      volume,
      loopStart,
      loopLength,
    });

    offset += 30;
  }

  // Read song length
  const songLength = view.getUint8(offset);
  offset += 1;

  // Read restart position (historically unused, usually 127)
  const restartPosition = view.getUint8(offset);
  offset += 1;

  // Read pattern order table (128 bytes)
  const patternOrderTable: number[] = [];
  let maxPattern = 0;
  for (let i = 0; i < 128; i++) {
    const pattern = view.getUint8(offset + i);
    patternOrderTable.push(pattern);
    if (i < songLength && pattern > maxPattern) {
      maxPattern = pattern;
    }
  }
  offset += 128;

  // Read format tag (4 bytes) — include null bytes for exact matching
  let formatTag = '';
  for (let i = 0; i < 4; i++) formatTag += String.fromCharCode(view.getUint8(offset + i));

  const channelCount = modChannelsForTag(formatTag) ?? 4; // Default to 4 if unknown
  // Strip null bytes from formatTag for display
  formatTag = formatTag.replace(/\0/g, '');
  if (formatTag === 'FLT8') {
    // FLT8 orders count 4-channel patterns (always even); the 8-channel pattern is order/2. StarTrekker stores
    // every pattern the whole 128-entry table names, not only those inside the song length.
    for (let i = 0; i < 128; i++) patternOrderTable[i] >>= 1;
    maxPattern = Math.max(...patternOrderTable);
  }
  // Trackers store every pattern the 128-entry table names, also one past the song length; the samples come after it.
  // Entries past the song length can be junk, so the file must be long enough to hold those patterns.
  const patternDataOffset = /^FA0[468]$/.test(formatTag) ? 1088 : 1084;
  const storedPatterns = Math.max(...patternOrderTable) + 1;
  const sampleBytes = samples.reduce((n, s) => n + s.length * 2, 0);
  if (view.byteLength >= patternDataOffset + storedPatterns * channelCount * 256 + sampleBytes) maxPattern = storedPatterns - 1;

  return {
    title,
    samples,
    songLength,
    restartPosition,
    patternOrderTable,
    formatTag,
    channelCount,
    patternCount: maxPattern + 1,
    patternDataOffset,
  };
}

/**
 * Read MOD pattern (64 rows)
 */
function readMODPattern(
  view: DataView,
  offset: number,
  channelCount: number
): MODNote[][] {
  const pattern: MODNote[][] = [];

  for (let row = 0; row < 64; row++) {
    const rowNotes: MODNote[] = [];

    for (let ch = 0; ch < channelCount; ch++) {
      // Each note is 4 bytes
      const byte0 = view.getUint8(offset++);
      const byte1 = view.getUint8(offset++);
      const byte2 = view.getUint8(offset++);
      const byte3 = view.getUint8(offset++);

      // Decode note data
      // Byte 0: aaaaBBBB - aaaa = upper 4 bits of period, BBBB = upper 4 bits of instrument
      // Byte 1: CCCCCCCC - lower 8 bits of period
      // Byte 2: DDDDeeee - DDDD = lower 4 bits of instrument, eeee = effect
      // Byte 3: ffffffff - effect parameter

      const period = ((byte0 & 0x0F) << 8) | byte1;
      // Instrument: upper 4 bits from byte0[4-7], lower 4 bits from byte2[4-7]
      const instrument = (byte0 & 0xF0) | ((byte2 & 0xF0) >> 4);
      const effect = byte2 & 0x0F;
      const effectParam = byte3;

      rowNotes.push({
        period,
        instrument, // Already in 1-31 range (0 = no instrument)
        effect,
        effectParam,
      });
    }

    pattern.push(rowNotes);
  }

  return pattern;
}

/**
 * Read MOD sample data (8-bit signed PCM)
 */
function readMODSampleData(
  view: DataView,
  offset: number,
  header: MODSampleHeader
): ArrayBuffer {
  const length = header.length * 2; // Convert words to bytes
  const samples = new Int8Array(length);

  for (let i = 0; i < length; i++) {
    samples[i] = view.getInt8(offset + i);
  }

  return samples.buffer;
}

/**
 * Read string from DataView
 */
function readString(view: DataView, offset: number, maxLength: number): string {
  const bytes: number[] = [];
  for (let i = 0; i < maxLength; i++) {
    const byte = view.getUint8(offset + i);
    if (byte === 0) break;
    bytes.push(byte);
  }
  return String.fromCharCode(...bytes);
}

/**
 * Convert Amiga period to note name
 * Amiga period table (C-1 to B-3)
 */
export function periodToNote(period: number): string | null {
  if (!(period > 0)) return null;
  const note = amigaPeriodToNote(period);
  // Reject wildly invalid periods (more than 100 off the nearest table entry).
  if (note === 0 || Math.abs(AMIGA_PERIODS[note - 1] - period) > 100) return null;
  return xmNoteToString(note);
}

/**
 * Convert MOD effect to FT2 effect command string
 */
export function convertMODEffect(effect: number, param: number): string {
  // MOD effects are compatible with FT2 (0-F format)
  const effectChar = effect.toString(16).toUpperCase();
  const paramHex = param.toString(16).padStart(2, '0').toUpperCase();
  return `${effectChar}${paramHex}`;
}

// ── TrackerSong wrapper ───────────────────────────────────────────────────────

/** Detect MOD by format tag at byte offset 1080 (4 bytes). */
export function isMODFormat(buffer: ArrayBuffer): boolean {
  if (buffer.byteLength < 1084) return false;
  const bytes = new Uint8Array(buffer, 1080, 4);
  const tag = String.fromCharCode(bytes[0], bytes[1], bytes[2], bytes[3]);
  return modChannelsForTag(tag) !== undefined;
}

/** A Soundtracker module: 15 samples and no tag, so the header itself must hold up. The test is libpt4's (load.c, plausible_15). */
export function isSoundtracker15Format(buffer: ArrayBuffer): boolean {
  const b = new Uint8Array(buffer);
  if (b.length < SOUNDTRACKER_15_HEADER || isMODFormat(buffer)) return false;
  if (b.subarray(0, 20).some((c) => c !== 0 && (c < 32 || c > 126))) return false;
  if (b[470] < 1 || b[470] > 128) return false;
  const orders = b.subarray(472, 600);
  if (orders.some((p) => p > 63)) return false;
  let sampleBytes = 0;
  for (let h = 20; h < 470; h += 30) {
    if (b[h + 25] > 64 || (b[h + 24] & 0x70) !== 0) return false;
    sampleBytes += ((b[h + 22] << 8) | b[h + 23]) * 2;
  }
  return b.length + 2048 >= SOUNDTRACKER_15_HEADER + (Math.max(...orders) + 1) * 1024 + sampleBytes;
}

/** The same module with 16 empty samples and the ProTracker tag added, for the one MOD parser. */
function soundtracker15AsMOD(buffer: ArrayBuffer): ArrayBuffer {
  const b = new Uint8Array(buffer);
  const mod = new Uint8Array(b.length + 1084 - SOUNDTRACKER_15_HEADER);
  mod.set(b.subarray(0, SOUNDTRACKER_15_LENGTH_OFFSET));
  mod.set(b.subarray(SOUNDTRACKER_15_LENGTH_OFFSET, SOUNDTRACKER_15_HEADER), 950);
  for (let i = 0; i < 4; i++) mod[1080 + i] = 'M.K.'.charCodeAt(i);
  mod.set(b.subarray(SOUNDTRACKER_15_HEADER), 1084);
  return mod.buffer;
}

/**
 * Parse a MOD file into a TrackerSong: `parseMOD`, then the one MOD
 * converter (`convertMODModule`: ProTracker note naming, each cell's period
 * kept, channel metadata, the original bytes) and `convertParsedInstruments`
 * (ids = sample slots, finetune, default volume). Every path that opens a MOD
 * with the native parser - the tracker's import, the DJ decks, the corpus -
 * gets this same song.
 */
export async function parseMODFile(buffer: ArrayBuffer, filename: string): Promise<TrackerSong> {
  const soundtracker15 = isSoundtracker15Format(buffer);
  const { header, patterns: modPatterns, instruments: parsedInstruments, metadata } = await parseMOD(soundtracker15 ? soundtracker15AsMOD(buffer) : buffer, filename);
  if (soundtracker15) metadata.modData!.moduleType = SOUNDTRACKER_15;
  const converted = convertMODModule(
    modPatterns, header.channelCount, metadata, parsedInstruments.map((i) => i.name), buffer,
  );
  trimAtPatternBreaks(converted.patterns);
  const instruments = convertParsedInstruments(parsedInstruments, 'MOD');
  // ProTracker 2.3FC by PSK sample colours, empty slots included (PT2.3FC paints fades with note-less empty samples).
  const pskc = metadata.modData?.pskcWords && colorsFromPSKcWords(metadata.modData.pskcWords);
  if (pskc) for (const inst of instruments) { const c = pskc.get(inst.id); if (c) inst.color = c; }
  const initialSpeed  = metadata.modData?.initialSpeed ?? 6;
  const initialBPM    = metadata.modData?.initialBPM ?? 125;

  // Build uadePatternLayout for file-level cell patching.
  // MOD pattern data starts at byte 1084 (31-sample MODs), 1088 for Digital Tracker FA0x.
  // Fixed 4-byte cells, row-major: 4 channels x 4 bytes/row = 16 bytes/row, 64 rows = 1024 bytes/pattern.
  const uadePatternLayout: UADEPatternLayout = {
    formatId: 'mod',
    patternDataFileOffset: soundtracker15 ? SOUNDTRACKER_15_HEADER : header.patternDataOffset,
    bytesPerCell: 4,
    rowsPerPattern: 64,
    numChannels: header.channelCount,
    numPatterns: header.patternCount,
    moduleSize: buffer.byteLength,
    encodeCell: encodeMODCell,
    // FLT8: 8-channel pattern p is 4-channel patterns 2p (ch 0-3) and 2p+1 (ch 4-7), 16-byte rows each.
    ...(header.formatTag === 'FLT8' ? {
      getCellFileOffset: (p: number, row: number, ch: number) => header.patternDataOffset + (2 * p + (ch >> 2)) * 1024 + row * 16 + (ch & 3) * 4,
    } : {}),
  };

  return {
    name:            header.title.replace(/\0/g, '').trim() || songNameFromFilename(filename),
    format:          'MOD' as TrackerFormat,
    patterns:        converted.patterns,
    instruments,
    songPositions:   converted.order,
    songLength:      header.songLength,
    restartPosition: header.restartPosition,
    numChannels:     header.channelCount,
    initialSpeed,
    initialBPM,
    linearPeriods:   false, // MOD always uses Amiga periods
    uadePatternLayout,
    originalModuleData: converted.originalModuleData,
  };
}
