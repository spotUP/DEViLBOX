/**
 * ZxtuneParser.ts -- ZXTune format parser for ZX Spectrum chiptune formats
 *
 * Supports ~35 ZX Spectrum tracker formats including PT3, PT2, STC, VTX, PSG,
 * AY, and many others. Since playback is handled entirely by the ZXTune WASM
 * engine (suppressNotes = true), the TrackerSong returned here is a minimal
 * shell with one empty pattern. The WASM engine handles all actual audio rendering.
 */

import { songNameFromFilename } from '../songNameFromFilename';
import type { TrackerSong, TrackerFormat } from '@/engine/TrackerReplayer';
import type { InstrumentConfig, Pattern, ImportMetadata } from '@/types';
import { isPt3, pt3Grid, type CreatePt3Edit, type Pt3Grid } from '@/engine/pt3/pt3EditWasm';

// ── Format detection ──────────────────────────────────────────────────────────

/**
 * Check if a buffer looks like a known ZXTune-supported format by examining
 * magic bytes. For formats without clear magic, we rely on extension routing
 * in AmigaFormatParsers.ts and return true as a fallback.
 */
export function isZxtuneFormat(data: ArrayBuffer): boolean {
  if (data.byteLength < 2) return false;

  const bytes = new Uint8Array(data, 0, Math.min(data.byteLength, 16));

  // AY: "ZXAYEMUL" at offset 0
  if (data.byteLength >= 8) {
    const sig = String.fromCharCode(bytes[0], bytes[1], bytes[2], bytes[3], bytes[4], bytes[5], bytes[6], bytes[7]);
    if (sig === 'ZXAYEMUL') return true;
  }

  // VTX: "ay" or "ym" at offset 0 (lowercase)
  if (bytes[0] === 0x61 && bytes[1] === 0x79) return true; // "ay"
  if (bytes[0] === 0x79 && bytes[1] === 0x6D) return true; // "ym"

  // PSG: "PSG" 0x1A at offset 0 (Bulba AY dump)
  if (bytes[0] === 0x50 && bytes[1] === 0x53 && bytes[2] === 0x47 && bytes[3] === 0x1A) return true;
  // legacy loose check: 0x1A first byte
  if (bytes[0] === 0x1A) return true;

  // PT3: "ProTracker 3" or "Vortex Tracker" at offset 0
  if (data.byteLength >= 14) {
    const header = String.fromCharCode(...bytes.slice(0, 14));
    if (header.startsWith('ProTracker 3')) return true;
    if (header.startsWith('Vortex Tracker')) return true;
  }

  // STC: Check for typical STC structure - byte at offset 0 is tempo (1-31),
  // followed by position count and pattern data pointers
  if (data.byteLength >= 27) {
    const tempo = bytes[0];
    const posCount = bytes[1];
    if (tempo >= 1 && tempo <= 31 && posCount >= 1 && posCount <= 128) {
      // Plausible STC header - but this is weak, so only used after extension match
      return true;
    }
  }

  // For formats without clear magic bytes, return true when called from
  // extension-matched context in AmigaFormatParsers.ts
  return true;
}

// ── Parser ────────────────────────────────────────────────────────────────────

/**
 * Parse a ZXTune-supported file into a TrackerSong.
 *
 * Returns a minimal TrackerSong shell with one empty 3-channel pattern (AY has
 * 3 channels: A, B, C). The ZXTune WASM engine handles all actual playback.
 */
export async function parseZxtuneFile(
  fileName: string,
  data: ArrayBuffer,
  create?: CreatePt3Edit,
): Promise<TrackerSong> {
  if (data.byteLength < 2) {
    throw new Error(
      `Invalid ZXTune file: too small (${data.byteLength} bytes, minimum 2)`
    );
  }

  if (isPt3(new Uint8Array(data))) return parsePt3(fileName, data, create);

  const numChannels = 3; // AY-3-8910/8912 has 3 channels: A, B, C
  const numRows = 64;
  const baseName = songNameFromFilename(fileName);

  const channelNames = ['A', 'B', 'C'];

  const emptyRows = Array.from({ length: numRows }, () => ({
    note: 0, instrument: 0, volume: 0, effTyp: 0, eff: 0, effTyp2: 0, eff2: 0,
  }));

  const pattern = {
    id: 'pattern-0',
    name: 'Pattern 0',
    length: numRows,
    channels: Array.from({ length: numChannels }, (_, ch) => ({
      id: `channel-${ch}`,
      name: channelNames[ch],
      muted: false,
      solo: false,
      collapsed: false,
      volume: 100,
      pan: ch === 0 ? -50 : ch === 2 ? 50 : 0,
      instrumentId: null,
      color: null,
      rows: emptyRows,
    })),
    importMetadata: {
      sourceFormat: 'ZXTune' as const,
      sourceFile: fileName,
      importedAt: new Date().toISOString(),
      originalChannelCount: numChannels,
      originalPatternCount: 1,
      originalInstrumentCount: 0,
    },
  };

  const instruments: InstrumentConfig[] = [{
    id: 1, name: '', type: 'synth' as const,
    synthType: 'ZxtuneSynth' as const, effects: [], volume: 0, pan: 0,
  } as InstrumentConfig];

  return {
    name: `${baseName} [ZXTune]`,
    // The Zxtune engine descriptor activates on format 'ZXTune'; as 'MOD'
    // every ZXTune song fell to the tracker scheduler and played nothing.
    format: 'ZXTune' as TrackerFormat,
    patterns: [pattern],
    instruments,
    songPositions: [0],
    songLength: 1,
    restartPosition: 0,
    numChannels,
    initialSpeed: 6,
    initialBPM: 125,
    linearPeriods: false,
    zxtuneFileData: data.slice(0),
  };
}

/**
 * PT3 / Vortex Tracker II: the C++ decoder (public/pt3/Pt3Edit.js) gives the real patterns; the grid note is the
 * pitch the Bulba player plays. aylet plays the module through that player (ayFileData, the .ay wrapper);
 * zxtuneFileData stays the untouched file, so an unedited export is byte-exact.
 */
async function parsePt3(fileName: string, data: ArrayBuffer, create?: CreatePt3Edit): Promise<TrackerSong> {
  const grid = await pt3Grid(new Uint8Array(data), create);
  const { patterns, songPositions, pt3NoteOffsets, pt3SampleOffsets, pt3OrnamentOffsets, instruments } = pt3GridPatterns(grid, fileName);
  return {
    name: `${songNameFromFilename(fileName)} [PT3]`,
    format: 'ZXTune' as TrackerFormat,
    patterns,
    instruments,
    songPositions,
    songLength: songPositions.length,
    restartPosition: grid.loop,
    numChannels: 3,
    initialSpeed: grid.speed,
    initialBPM: 125,  // 50 Hz frames: one tick per frame
    linearPeriods: false,
    zxtuneFileData: data.slice(0),
    ayFileData: grid.ay,
    pt3NoteOffsets,
    pt3SampleOffsets,
    pt3OrnamentOffsets,
  };
}

/**
 * The song patterns, order, note/sample byte offsets and instruments of a decoded PT3 grid (.pt3 files and PT3
 * modules inside .ay). The instrument column is the PT3 sample number, so instrument id N is sample N; the aylet
 * engine plays the whole song, so the instruments are labels the sample column points at.
 */
export function pt3GridPatterns(grid: Omit<Pt3Grid, 'loop' | 'speed' | 'ay' | 'samples'> & { samples: { id: number }[] }, fileName: string, sourceFormat: ImportMetadata['sourceFormat'] = 'ZXTune'): {
  patterns: Pattern[]; songPositions: number[]; pt3NoteOffsets: number[][][]; pt3SampleOffsets: number[][][]; pt3OrnamentOffsets: number[][][];
  instruments: InstrumentConfig[];
} {
  const numbers = [...grid.patterns.keys()];
  const patterns: Pattern[] = numbers.map((p) => {
    const cells = grid.patterns.get(p) ?? [];
    return {
      id: `pattern-${p}`,
      name: `Pattern ${p}`,
      length: cells.length,
      channels: ['A', 'B', 'C'].map((name, ch) => ({
        id: `channel-${ch}`, name, muted: false, solo: false, collapsed: false, volume: 100,
        pan: ch === 0 ? -50 : ch === 2 ? 50 : 0, instrumentId: null, color: null,
        rows: cells.map((row) => row[ch]),
      })),
      importMetadata: {
        sourceFormat, sourceFile: fileName, importedAt: new Date().toISOString(),
        originalChannelCount: 3, originalPatternCount: numbers.length, originalInstrumentCount: 0,
      },
    };
  });
  return {
    patterns,
    songPositions: grid.positions.map((p) => numbers.indexOf(p)),
    pt3NoteOffsets: numbers.map((p) => grid.noteOffsets.get(p) ?? []),
    pt3SampleOffsets: numbers.map((p) => grid.sampleOffsets.get(p) ?? []),
    pt3OrnamentOffsets: numbers.map((p) => grid.ornamentOffsets.get(p) ?? []),
    instruments: grid.samples.map(({ id }) => ({
      id, name: `Sample ${String(id).padStart(2, '0')}`, type: 'synth' as const,
      synthType: 'AyletSynth' as const, effects: [], volume: 0, pan: 0,
    } as InstrumentConfig)),
  };
}
