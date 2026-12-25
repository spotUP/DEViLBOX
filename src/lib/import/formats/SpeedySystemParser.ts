/**
 * SpeedySystemParser.ts - Speedy System (.ss) song as an editable grid, read as the player reads it
 * (third-party/nuade/players/speedysystem/ss_module.c). The 0x1190 long that ends the header is the base of the pointer
 * tables; the byte before it is the song speed (ticks per row = speed + 1). Speedy A1 System (.sas) is another format with
 * its own player: SpeedyA1SystemParser.ts.
 */

import { songNameFromFilename } from '../songNameFromFilename';
import { AMIGA_RATE_AT_C2, createSamplerInstrument } from './AmigaUtils';
import { samplePcm8 } from '@/lib/export/chipRamSamplePatch';
import { exportLoopPoints } from '@/lib/export/exportLoopPoints';
import type { TrackerSong, TrackerFormat } from '@/engine/TrackerReplayer';
import type { InstrumentConfig, Pattern } from '@/types';
import type { UADEVariablePatternLayout } from '@/engine/uade/UADEPatternEncoder';
import { isSpeedySystemEndCell, speedySystemEncoder, unpackSpeedySystemPattern, SS_ROWS } from '@/engine/uade/encoders/SpeedySystemEncoder';

// ── Constants ─────────────────────────────────────────────────────────────────

const SS_MAGIC = 'SPEEDY-SYSTEM';
const NUM_CHANNELS = 4;
/** The player finds the pointer tables by this long, which is itself the first pointer: voice 0 of position 0. */
export const MARKER = 0x00001190;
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

export function findBase(b: Uint8Array): number {
  for (let o = 0x12; o + 4 <= b.length; o += 2) if (u32(b, o) === MARKER) return o;
  return -1;
}

/** One grid pattern per song position (up to the first end cell of voice 0), with the variable layout that repacks edits. */
export function parseSpeedySystemGrid(buf: Uint8Array, base: number): { patterns: Pattern[]; layout: UADEVariablePatternLayout; filename: string } | null {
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

/** The bytes the player sends to Paula for one sample, its loop in bytes (0, 0 = none) and the IFF NAME text; null when the file holds none. */
interface StoredSample { pcm: Uint8Array; loopStart: number; loopEnd: number; name: string; start: number; writeLength: (dv: DataView, frames: number, loopStart: number) => void }

function readSample(b: Uint8Array, base: number, sample: number): StoredSample | null {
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
  let writeLength: StoredSample['writeLength'] = (dv, frames) => dv.setUint32(entry + SAMPLE_TABLE_ENTRIES * 4, frames + 12);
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
    // Only a sample with the chunks after VHDR can loop, and its repeat part starts where the one shot ends.
    writeLength = !named ? (dv, frames) => dv.setUint32(even + 0x14, frames + 4) : (dv, frames, loop) => {
      dv.setUint32(even + 0x18, loop > 0 ? frames - loop : 0);
      if (loop > 0) dv.setUint32(even + 0x14, loop + 4);
      else dv.setUint32(even + body + 4, frames);
    };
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
  return { pcm: b.subarray(start, start + frames), loopStart, loopEnd: Math.min(loopEnd, frames), name, start, writeLength };
}

/** One sampler per sample the file holds; the id is the number the grid shows (sample + 1). Volume is the note's envelope, not stored per sample. */
function readInstruments(b: Uint8Array, base: number): InstrumentConfig[] {
  const out: InstrumentConfig[] = [];
  for (let i = 0; i < PLAYABLE_SAMPLES; i++) {
    const s = readSample(b, base, i);
    if (s) out.push(createSamplerInstrument(i + 1, s.name, s.pcm, 64, AMIGA_RATE_AT_C2, s.loopStart, s.loopEnd));
  }
  return out;
}

/**
 * The song file `source` with every edited sample written over its own bytes, its length and loop in the fields the player
 * reads. What the file cannot hold (a longer sample, a loop its sample form has no field for) is named in `warnings`, found by
 * reading the written file back.
 */
export function writeSpeedySystemSamples(source: Uint8Array, instruments: readonly InstrumentConfig[]): { data: Uint8Array; warnings: string[] } {
  const data = source.slice();
  const warnings: string[] = [];
  const base = findBase(source);
  if (base < 0) return { data, warnings };
  const loaded = new Map(readInstruments(source, base).map((i) => [i.id, i]));
  const same = (a: ArrayLike<number>, b: ArrayLike<number>) => a.length === b.length && Array.prototype.every.call(a, (v: number, i: number) => v === b[i]);
  const edited = new Map<number, { pcm: Uint8Array; loopStart: number; loopEnd: number }>();
  const dv = new DataView(data.buffer);
  for (const inst of instruments) {
    const wanted = samplePcm8(inst.sample);
    if (!wanted?.length) continue;
    const pcm = new Uint8Array(wanted.buffer);
    const loop = exportLoopPoints(inst.sample, pcm.length);
    const old = loaded.get(inst.id);
    const stored = old && readSample(source, base, inst.id - 1);
    if (!old || !stored) { warnings.push(`Instrument ${inst.id}: the song file has no sample with this number; not saved.`); continue; }
    const oldPcm = samplePcm8(old.sample)!;
    const oldLoop = exportLoopPoints(old.sample, oldPcm.length);
    const sameSize = pcm.length === oldPcm.length && loop.loopStart === oldLoop.loopStart && loop.loopEnd === oldLoop.loopEnd;
    if (sameSize && same(wanted, oldPcm)) continue;
    edited.set(inst.id, { pcm, ...loop });
    const looped = loop.loopEnd - loop.loopStart > 2;
    const frames = Math.min(looped ? loop.loopEnd : pcm.length, stored.pcm.length) & ~1;
    if (frames < 2) continue;
    data.set(pcm.subarray(0, Math.min(frames, stored.pcm.length)), stored.start);
    if (!sameSize) stored.writeLength(dv, frames, looped && frames - loop.loopStart > 2 ? loop.loopStart & ~1 : 0);
  }
  if (edited.size === 0) return { data, warnings };
  const text = (s: { pcm: Uint8Array; loopStart: number; loopEnd: number }) =>
    `${s.pcm.length} bytes, ${s.loopEnd > s.loopStart ? `loop ${s.loopStart} to ${s.loopEnd}` : 'no loop'}`;
  for (const id of loaded.keys()) {
    const now = readSample(data, base, id - 1);
    const want = edited.get(id) ?? readSample(source, base, id - 1)!;
    if (now && same(now.pcm, want.pcm) && now.loopStart === want.loopStart && now.loopEnd === want.loopEnd) continue;
    warnings.push(edited.has(id)
      ? `Instrument ${id}: the edited sample (${text(want)}) does not fit its place in the song file; saved as ${now ? text(now) : 'no sample'}.`
      : `Instrument ${id}: shares its bytes with an edited sample, so it changed too.`);
  }
  return { data, warnings };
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
