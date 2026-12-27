/**
 * StartrekkerAMExporter.ts — Export TrackerSong as StarTrekker AM format
 *
 * StarTrekker AM is a two-file format:
 *   - .mod file: standard ProTracker MOD with FLT4/FLT8 signature
 *   - .nt file: AM synthesis instrument definitions
 *
 * The exporter produces both files bundled together. The .mod file follows
 * standard ProTracker layout. The .nt file contains the "ST1.2 ModuleINFO"
 * header followed by up to 31 × 120-byte AM instrument blocks.
 *
 * Export strategy:
 *   1. If `startrekkerAMFileData` exists, return it as the .mod file.
 *      Optionally rebuild the .nt file from instrument configs.
 *   2. If no original data, build the full MOD from pattern data.
 *
 * Reference: StartrekkerAMParser.ts (import), StartrekkerAMEncoder.ts (cell encoding)
 */

import type { TrackerSong } from '@/engine/TrackerReplayer';
import { NT_FULL_SIZE, writeAMBlock, writeNTHeader } from '@/engine/startrekker-am/stamNtBlock';
import { DEFAULT_STARTREKKER_AM } from '@/types/instrument/defaults';
import { encodeStartrekkerAMCell } from '@/engine/uade/encoders/StartrekkerAMEncoder';
import { exportLoopPoints } from './exportLoopPoints';
import { withInstrumentSlots } from './instrumentSlots';
import { modEffectsOnly } from './modEffectsOnly';

// ── Constants ───────────────────────────────────────────────────────────────

const MAX_INSTRUMENTS = 31;
const NUM_CHANNELS    = 4;
const ROWS_PER_PAT    = 64;
const BYTES_PER_CELL  = 4;
const PATTERN_SIZE    = ROWS_PER_PAT * NUM_CHANNELS * BYTES_PER_CELL; // 1024


// ── Result type ─────────────────────────────────────────────────────────────

export interface StartrekkerAMExportResult {
  /** The .mod file data */
  modData: Blob;
  /** The .nt companion file data */
  ntData: Blob;
  modFilename: string;
  ntFilename: string;
  warnings: string[];
}

// ── Helpers ─────────────────────────────────────────────────────────────────

function writeU16BE(view: DataView, off: number, val: number): void {
  view.setUint16(off, val, false);
}

function writeStr(buf: Uint8Array, off: number, str: string, len: number): void {
  for (let i = 0; i < len; i++) {
    buf[off + i] = i < str.length ? str.charCodeAt(i) & 0xFF : 0;
  }
}

function sanitizeName(name: string): string {
  return name
    .replace(/\s*\[StarTrekker AM\].*$/i, '')
    .replace(/[^\w\s.-]/g, '')
    .trim() || 'untitled';
}

// ── Build NT file ───────────────────────────────────────────────────────────

export function buildNTFile(song: TrackerSong): Uint8Array {
  song = withInstrumentSlots(song);
  // The song's own .nt is the base (keeps the words no editor field covers); an AM instrument's
  // block is rewritten from its config. song.instruments[i] is MOD instrument i+1, at 24 + (i+1)*120.
  const src = song.startrekkerAMNtData ? new Uint8Array(song.startrekkerAMNtData) : null;
  const nt = new Uint8Array(Math.max(NT_FULL_SIZE, src?.length ?? 0));
  if (src) nt.set(src);
  else writeNTHeader(nt);
  for (let i = 0; i < Math.min(MAX_INSTRUMENTS, song.instruments.length); i++) {
    const inst = song.instruments[i];
    if (inst.synthType === 'StartrekkerAMSynth') {
      writeAMBlock(nt, i + 1, { ...DEFAULT_STARTREKKER_AM, ...inst.startrekkerAM });
    }
  }
  return nt;
}

// ── Build MOD file ──────────────────────────────────────────────────────────

function buildMODFile(song: TrackerSong): Uint8Array {
  song = withInstrumentSlots(song);
  const numPatterns = Math.max(1, song.patterns.length);

  // MOD header: 20 (title) + 31×30 (samples) + 1 (songlen) + 1 (restart) + 128 (order) + 4 (tag) = 1084
  const MOD_HEADER_SIZE = 1084;

  // Collect sample PCM data
  const samplePCMs: Uint8Array[] = [];
  const sampleLens: number[] = [];
  const sampleVols: number[] = [];
  const sampleLoopStarts: number[] = [];
  const sampleLoopLens: number[] = [];

  for (let i = 0; i < MAX_INSTRUMENTS; i++) {
    const inst = i < song.instruments.length ? song.instruments[i] : undefined;

    if (inst?.sample?.audioBuffer) {
      const wav = new DataView(inst.sample.audioBuffer);
      const dataLen = wav.getUint32(40, true);
      const frames  = Math.floor(dataLen / 2);
      const pcm = new Uint8Array(frames);
      for (let j = 0; j < frames; j++) {
        const s16 = wav.getInt16(44 + j * 2, true);
        pcm[j] = (s16 >> 8) & 0xFF; // signed 8-bit
      }
      samplePCMs.push(pcm);
      sampleLens.push(Math.ceil(frames / 2)); // length in words
      sampleVols.push(Math.min(64, inst.volume ?? 64));
      const { loopStart, loopEnd } = exportLoopPoints(inst.sample, frames);
      sampleLoopStarts.push(Math.ceil(loopStart / 2));
      sampleLoopLens.push(loopEnd > loopStart ? Math.ceil((loopEnd - loopStart) / 2) : 1);
    } else {
      samplePCMs.push(new Uint8Array(0));
      sampleLens.push(0);
      sampleVols.push(0);
      sampleLoopStarts.push(0);
      sampleLoopLens.push(1);
    }
  }

  const totalSampleBytes = samplePCMs.reduce((a, p) => a + ((p.length + 1) & ~1), 0);
  const totalSize = MOD_HEADER_SIZE + numPatterns * PATTERN_SIZE + totalSampleBytes;

  const output = new Uint8Array(totalSize);
  const view = new DataView(output.buffer);

  // ── Title (20 bytes) ──────────────────────────────────────────────────
  const title = sanitizeName(song.name).substring(0, 20);
  writeStr(output, 0, title, 20);

  // ── Sample headers (31 × 30 bytes) ────────────────────────────────────
  for (let i = 0; i < MAX_INSTRUMENTS; i++) {
    const base = 20 + i * 30;
    const inst = i < song.instruments.length ? song.instruments[i] : undefined;
    const name = (inst?.name ?? '').substring(0, 22);
    writeStr(output, base, name, 22);
    writeU16BE(view, base + 22, sampleLens[i]);
    output[base + 24] = 0;                          // finetune
    output[base + 25] = sampleVols[i] & 0x3F;       // volume (0-64)
    writeU16BE(view, base + 26, sampleLoopStarts[i]);
    writeU16BE(view, base + 28, sampleLoopLens[i]);
  }

  // ── Song length + restart + order table ───────────────────────────────
  const songLen = Math.min(128, song.songPositions.length);
  output[950] = songLen;
  output[951] = song.restartPosition ?? 0;

  for (let i = 0; i < 128; i++) {
    output[952 + i] = i < songLen ? (song.songPositions[i] ?? 0) : 0;
  }

  // ── Format tag (FLT4 for StarTrekker) ─────────────────────────────────
  writeStr(output, 1080, 'FLT4', 4);

  // ── Pattern data ──────────────────────────────────────────────────────
  let offset = MOD_HEADER_SIZE;
  for (let p = 0; p < numPatterns; p++) {
    const pat = song.patterns[p];

    for (let row = 0; row < ROWS_PER_PAT; row++) {
      for (let ch = 0; ch < NUM_CHANNELS; ch++) {
        if (pat && ch < pat.channels.length && row < pat.length) {
          const cell = pat.channels[ch].rows[row];
          const encoded = encodeStartrekkerAMCell(cell);
          output.set(encoded, offset);
        }
        offset += BYTES_PER_CELL;
      }
    }
  }

  // ── Sample data ───────────────────────────────────────────────────────
  for (const pcm of samplePCMs) {
    output.set(pcm, offset);
    offset += pcm.length;
    if (pcm.length & 1) offset++; // word align
  }

  return output;
}

// ── Main export function ────────────────────────────────────────────────────

export async function exportStartrekkerAM(
  song: TrackerSong,
): Promise<StartrekkerAMExportResult> {
  const warnings: string[] = [];

  // The original file (EXO8/FLT8 included) is written back as read; only a rebuild is 4 channels.
  if (song.numChannels > NUM_CHANNELS && !song.startrekkerAMFileData?.byteLength) {
    warnings.push(
      `StarTrekker AM supports 4 channels but song has ${song.numChannels}. Extra channels truncated.`
    );
  }
  if (song.instruments.length > MAX_INSTRUMENTS) {
    warnings.push(
      `StarTrekker AM supports max ${MAX_INSTRUMENTS} instruments; ${song.instruments.length - MAX_INSTRUMENTS} will be dropped.`
    );
  }

  // Build the .mod file
  let modBuf: Uint8Array;
  const fileData = song.startrekkerAMFileData;
  if (fileData && fileData.byteLength > 0) {
    modBuf = new Uint8Array(fileData);
  } else {
    modBuf = buildMODFile(modEffectsOnly(song, warnings, 'StarTrekker AM'));
  }

  // Build the .nt companion file
  const ntBuf = buildNTFile(song);

  const baseName = sanitizeName(song.name);
  const modFilename = baseName.endsWith('.mod') ? baseName : `${baseName}.mod`;
  // StarTrekker names the bank after the whole module file (`x.mod.nt`); the loader keys the AM route on it.
  const ntFilename = `${modFilename}.nt`;

  return {
    modData: new Blob([new Uint8Array(modBuf) as BlobPart], { type: 'application/octet-stream' }),
    ntData: new Blob([new Uint8Array(ntBuf) as BlobPart], { type: 'application/octet-stream' }),
    modFilename,
    ntFilename,
    warnings,
  };
}
