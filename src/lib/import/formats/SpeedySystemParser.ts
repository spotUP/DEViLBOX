/**
 * SpeedySystemParser.ts - Speedy System (.ss) song as an editable grid, read as the player reads it
 * (third-party/nuade/players/speedysystem/ss_module.c). The 0x1190 long that ends the header is the base of the pointer
 * tables; the byte before it is the song speed (ticks per row = speed + 1). Speedy A1 System (.sas) is another format with
 * its own player: SpeedyA1SystemParser.ts.
 */

import { songNameFromFilename } from '../songNameFromFilename';
import { createSamplerInstrument } from './AmigaUtils';
import type { TrackerSong, TrackerFormat } from '@/engine/TrackerReplayer';
import type { InstrumentConfig, Pattern } from '@/types';
import type { UADEVariablePatternLayout } from '@/engine/uade/UADEPatternEncoder';
import { isSpeedySystemEndCell, speedySystemEncoder, unpackSpeedySystemPattern, SS_ROWS } from '@/engine/uade/encoders/SpeedySystemEncoder';

// ── Constants ─────────────────────────────────────────────────────────────────

const SS_MAGIC = 'SPEEDY-SYSTEM';
const NUM_CHANNELS = 4;
const MARKER = 0x00001190;
const MARKER_FIRST = 14;
const MARKER_STEPS = 128;

const NO_GRID_REASON = 'This file has no readable Speedy System position table, so it holds no notes to show.';

const u32 = (b: Uint8Array, o: number): number => o >= 0 && o + 4 <= b.length ? ((b[o] << 24) | (b[o + 1] << 16) | (b[o + 2] << 8) | b[o + 3]) >>> 0 : 0;

/** Check2 of the player: the magic text, then the 0x1190 long within 128 words from byte 14. */
export function isSpeedySystemFormat(buffer: ArrayBuffer): boolean {
  const buf = new Uint8Array(buffer);
  for (let i = 0; i < SS_MAGIC.length; i++) if (buf[i] !== SS_MAGIC.charCodeAt(i)) return false;
  for (let i = 0; i < MARKER_STEPS; i++) if (u32(buf, MARKER_FIRST + i * 2) === MARKER) return true;
  return false;
}

// ── Pattern grid (ss_module.c): pointer tables of 4 voices x 256 longs at the marker, offsets relative to it ──

const POSITIONS = 256;
const VOICE_TABLE = 0x400;

function findBase(b: Uint8Array): number {
  for (let o = 0x12; o + 4 <= b.length; o += 2) if (u32(b, o) === MARKER) return o;
  return -1;
}

/** One grid pattern per song position (up to the first end cell of voice 0), with the variable layout that repacks edits. */
function parseSpeedySystemGrid(buf: Uint8Array, base: number): { patterns: Pattern[]; layout: UADEVariablePatternLayout; filename: string } | null {
  const offsetOf = (voice: number, pos: number) => base + (u32(buf, base + voice * VOICE_TABLE + pos * 4) | 0);
  const fileIndex = new Map<number, number>(); // pattern offset -> file pattern index
  const addrs: number[] = [], sizes: number[] = [], refs: number[][] = [];
  const stored: ReturnType<typeof unpackSpeedySystemPattern>[] = [];
  for (let voice = 0; voice < 4; voice++) for (let pos = 0; pos < POSITIONS; pos++) {
    const off = offsetOf(voice, pos);
    const at = base + voice * VOICE_TABLE + pos * 4;
    if (!fileIndex.has(off)) {
      const u = unpackSpeedySystemPattern(buf, off);
      if (!u) continue;
      fileIndex.set(off, addrs.length); addrs.push(off); sizes.push(u.size); refs.push([]); stored.push(u);
    }
    refs[fileIndex.get(off)!]?.push(at);
  }
  const trackMap: number[][] = [];
  const patterns: Pattern[] = [];
  for (let pos = 0; pos < POSITIONS; pos++) {
    const fps = [0, 1, 2, 3].map((v) => fileIndex.get(offsetOf(v, pos)) ?? -1);
    if (fps.some((f) => f < 0)) break;
    // an end cell of voice 0 restarts the song at once, so its row is not played; the rows below it stay in the file block
    const end = stored[fps[0]]!.rows.findIndex(isSpeedySystemEndCell);
    if (end === 0 && patterns.length > 0) break;
    trackMap.push(fps);
    patterns.push({
      id: `pattern-${pos}`, name: `Position ${pos}`, length: end > 0 ? end : SS_ROWS,
      channels: fps.map((fp, ch) => ({
        id: `channel-${ch}`, name: `Channel ${ch + 1}`, muted: false, solo: false, collapsed: false, volume: 100,
        pan: [-50, 50, 50, -50][ch], instrumentId: null, color: null, rows: stored[fp]!.rows.map((r) => ({ ...r })),
      })),
    } as Pattern);
    if (end >= 0) break;
  }
  if (patterns.length === 0) return null;
  const layout: UADEVariablePatternLayout = {
    formatId: 'speedySystem', numChannels: 4, numFilePatterns: addrs.length, rowsPerPattern: SS_ROWS, moduleSize: buf.length,
    encoder: speedySystemEncoder, filePatternAddrs: addrs, filePatternSizes: sizes, trackMap,
    blockRows: stored.map((u) => u!.rows), blockRawBytes: addrs.map((a, i) => buf.slice(a, a + sizes[i])),
    // every pointer long that reaches a pattern, so a grown pattern can move to the file end and be repointed
    sectionRefs: { base, at: refs },
  };
  return { patterns, layout, filename: '' };
}

// ── Samples (ss_module.c read_sample_entry, ss_module_sample; speedysystem.c ss_sample_pcm) ──────────────────

const SAMPLE_TABLE = 0x1000; // 50 pointer longs (relative to the marker), then 50 length longs
const SAMPLE_TABLE_ENTRIES = 50;
const PLAYABLE_SAMPLES = 49; // a cell's sample byte is 0..0x30; the grid shows it plus one
const TAG_BODY = 0x424f4459;
const TAG_NAME = 0x4e414d45;
const IFF_BODY_PLAIN = 0x28; // the chunk after VHDR: BODY, or NAME with BODY at IFF_BODY_NAMED
const IFF_BODY_NAMED = 0x60;
const RATE_AT_C2 = 8287; // Paula's PAL rate at period 428

/** The bytes the player sends to Paula for one sample, its loop in bytes (0, 0 = none) and the IFF NAME text; null when the file holds none. */
function readSample(b: Uint8Array, base: number, sample: number): { pcm: Uint8Array; loopStart: number; loopEnd: number; name: string } | null {
  const entry = base + SAMPLE_TABLE + sample * 4;
  const length = u32(b, entry + SAMPLE_TABLE_ENTRIES * 4) | 0;
  if (length <= 0) return null;
  const address = base + (u32(b, entry) | 0) + 7; // the player adds 3 and 4 to every pointer
  const even = address & ~1;
  const words = (bytes: number) => (bytes >> 1) & 0xffff;
  let start = (address + 1) & ~1;
  let lenWords = words(length - 12);
  let repeat = -1;
  let repeatWords = 0;
  let name = '';
  const named = u32(b, even + IFF_BODY_NAMED) === TAG_BODY;
  if (named || u32(b, even + IFF_BODY_PLAIN) === TAG_BODY) {
    const body = named ? IFF_BODY_NAMED : IFF_BODY_PLAIN;
    const oneShot = u32(b, even + 0x14) | 0;
    const repeatBytes = u32(b, even + 0x18) | 0;
    start = even + body + 8;
    if (named && repeatBytes !== 0 && oneShot !== 0) {
      lenWords = words(oneShot - 4);
      repeat = even + oneShot + body + 4;
      repeatWords = words(repeatBytes);
    } else {
      lenWords = words(named ? u32(b, even + body + 4) | 0 : oneShot - 4);
    }
    if (named && u32(b, even + IFF_BODY_PLAIN) === TAG_NAME) {
      const at = even + IFF_BODY_PLAIN + 8;
      const text = b.subarray(at, Math.min(at + u32(b, at - 4), even + IFF_BODY_NAMED));
      const nul = text.indexOf(0);
      name = String.fromCharCode(...(nul < 0 ? text : text.subarray(0, nul)));
    }
  }
  if (lenWords === 0 || start < 0 || start >= b.length || repeat > b.length) return null;
  let frames = lenWords * 2;
  let loopStart = 0;
  let loopEnd = 0;
  if (repeatWords > 1 && repeat >= start) {
    loopStart = repeat - start;
    loopEnd = loopStart + repeatWords * 2;
    frames = Math.max(frames, loopEnd);
  }
  frames = Math.min(frames, b.length - start);
  if (loopStart >= frames) loopStart = loopEnd = 0;
  return { pcm: b.subarray(start, start + frames), loopStart, loopEnd: Math.min(loopEnd, frames), name };
}

/** One sampler per sample the file holds; the id is the number the grid shows (sample + 1). Volume is the note's envelope, not stored per sample. */
function readInstruments(b: Uint8Array, base: number): InstrumentConfig[] {
  const out: InstrumentConfig[] = [];
  for (let i = 0; i < PLAYABLE_SAMPLES; i++) {
    const s = readSample(b, base, i);
    if (s) out.push(createSamplerInstrument(i + 1, s.name, s.pcm, 64, RATE_AT_C2, s.loopStart, s.loopEnd));
  }
  return out;
}

// ── Parser ────────────────────────────────────────────────────────────────────

/** Parse a Speedy System module. A file whose tables cannot be read gives an empty grid with a notice (never throws). */
export async function parseSpeedySystemFile(
  buffer: ArrayBuffer,
  filename: string,
): Promise<TrackerSong> {
  const buf = new Uint8Array(buffer);
  const songName = songNameFromFilename(filename);

  const emptyRows = Array.from({ length: 64 }, () => ({
    note: 0, instrument: 0, volume: 0,
    effTyp: 0, eff: 0, effTyp2: 0, eff2: 0,
  }));

  // Amiga LRRL panning
  const CHAN_PAN = [-50, 50, 50, -50];

  const base = findBase(buf);
  const grid = base < 0 ? null : parseSpeedySystemGrid(buf, base);
  const instruments = base < 0 ? [] : readInstruments(buf, base);

  const pattern = {
    id:      'pattern-0',
    name:    'Pattern 0',
    length:  64,
    channels: Array.from({ length: NUM_CHANNELS }, (_, ch) => ({
      id:           `channel-${ch}`,
      name:         `Channel ${ch + 1}`,
      muted:        false,
      solo:         false,
      collapsed:    false,
      volume:       100,
      pan:          CHAN_PAN[ch],
      instrumentId: null,
      color:        null,
      rows:         emptyRows,
    })),
    importMetadata: {
      sourceFormat:            'MOD' as const,
      sourceFile:              filename,
      importedAt:              new Date().toISOString(),
      originalChannelCount:    NUM_CHANNELS,
      originalPatternCount:    1,
      originalInstrumentCount: instruments.length,
    },
  };

  return {
    name:            `${songName} [Speedy System]`,
    format:          'MOD' as TrackerFormat,
    patterns:        grid ? grid.patterns : [pattern],
    instruments,
    songPositions:   grid ? grid.patterns.map((_, i) => i) : [0],
    songLength:      grid ? grid.patterns.length : 1,
    ...(grid ? { uadeVariableLayout: grid.layout } : { gridUnmatchedReason: NO_GRID_REASON }),
    restartPosition: 0,
    numChannels:     NUM_CHANNELS,
    initialSpeed:    base < 0 ? 6 : buf[base - 1] + 1,
    initialBPM:      125,
    linearPeriods:   false,
    uadeEditableFileData: buffer.slice(0) as ArrayBuffer,
    uadeEditableFileName: filename,
  };
}
