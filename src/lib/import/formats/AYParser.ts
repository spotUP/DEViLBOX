/**
 * AYParser.ts — ZX Spectrum .ay (Project AY "ZXAY" container, EMUL, AMAD and STRC payloads)
 *
 * Playback is aylet (third-party/aylet-0.5, GPL-2) compiled to wasm: the song
 * carries the whole file as `ayFileData` and `AyletEngine` runs the tune's
 * own Z80 code with a real AY. The grid is a VIEW of that: the same wasm
 * runs the tune for 300 frames (AyletWasmExtractor), the AY registers after
 * each frame become one 3-channel pattern. One Z80, so the grid shows what
 * plays. A STRC file holds patterns, so its grid is the stored song
 * (bbmp's replayer, third-party/bbmp/ay, plays it in the same wasm).
 *
 * Layout (Project AY / DeliAY, Patrik Rak; Amiga origin, so every word is
 * big-endian and every pointer a signed 16-bit offset RELATIVE TO ITS OWN
 * POSITION) - verified against the corpus in
 * thoughts/shared/research/2026-10-04_ay-strc-amad.md:
 *
 *   Header        +0 'ZXAY'  +4 TypeID 'EMUL'|'STRC'|'AMAD'  +8 FileVersion
 *                 +9 PlayerVersion  +10 PSpecialPlayer  +12 PAuthor  +14 PMisc
 *                 +16 NumOfSongs-1  +17 FirstSong  +18 PSongsStructure
 *   SongStructure +0 PSongName  +2 PSongData                 (4 bytes a song)
 *   SongData      +0..3 ChanA ChanB ChanC Noise  +4 SongLength  +6 FadeLength
 *                 +8 HiReg  +9 LoReg  +10 PPoints  +12 PAddresses
 *   Points        Stack, Init, Interrupt (u16 each)
 *   Addresses     { Address u16, Length u16, POffset } ... until Address == 0
 *
 * Until 2026-10-04 this file read the song data at the wrong offsets, so the
 * Z80 never ran and every .ay / .emul showed an empty stub grid (ledger F15).
 */

import type { TrackerSong, TrackerFormat } from '@/engine/TrackerReplayer';
import type { Pattern, TrackerCell, ChannelData, InstrumentConfig } from '@/types';
import { extractAYRegisterFrames, extractStrcGrid } from './AyletWasmExtractor';
import { STRC_FX_BASE } from './commandStreamEffectGlyphs';
import type { CreatePt3Edit } from '@/engine/pt3/pt3EditWasm';

// ── Helpers ───────────────────────────────────────────────────────────────────

function emptyCell(): TrackerCell {
  return { note: 0, instrument: 0, volume: 0, effTyp: 0, eff: 0, effTyp2: 0, eff2: 0 };
}

function emptyPattern(numCh: number): Pattern {
  return {
    id: 'p0', name: 'Pattern 1', length: 16,
    channels: Array.from({ length: numCh }, (_, i): ChannelData => ({
      id: `ch${i}`, name: `AY ${String.fromCharCode(65 + i)}`, muted: false, solo: false,
      collapsed: false, volume: 100, pan: 0, instrumentId: null, color: null,
      rows: Array.from({ length: 16 }, emptyCell),
    })),
  };
}

/** Resolve a signed big-endian pointer at `ptrOff`, relative to its own position; -1 when it points outside the file or is 0. */
function relPtr(buf: Uint8Array, ptrOff: number): number {
  if (ptrOff < 0 || ptrOff + 2 > buf.length) return -1;
  const dv  = new DataView(buf.buffer, buf.byteOffset, buf.byteLength);
  const rel = dv.getInt16(ptrOff, false);
  if (rel === 0) return -1;
  const abs = ptrOff + rel;
  return abs < 0 || abs >= buf.length ? -1 : abs;
}

/**
 * The PT3 module an EMUL song carries in one of its memory blocks (many .ay rips are the S.V. Bulba player plus the
 * untouched module): its file offset, length to the block end, and the Z80 address the block loads it at. Null when
 * no block of the song holds a "ProTracker 3" / "Vortex Tracker" module header.
 */
export function embeddedPt3Module(buf: Uint8Array, songIndex: number): { offset: number; length: number; z80Addr: number } | null {
  if (String.fromCharCode(...buf.subarray(4, 8)) !== 'EMUL') return null;
  const songs = relPtr(buf, OFF_SONGS);
  const data = songs < 0 ? -1 : relPtr(buf, songs + songIndex * 4 + 2);
  let at = data < 0 ? -1 : relPtr(buf, data + 12);
  if (at < 0) return null;
  const dv = new DataView(buf.buffer, buf.byteOffset, buf.byteLength);
  for (; at + 6 <= buf.length; at += 6) {
    const addr = dv.getUint16(at, false);
    if (addr === 0) break;
    const blk = relPtr(buf, at + 4);
    if (blk < 0) continue;
    const len = Math.min(dv.getUint16(at + 2, false), buf.length - blk, 0x10000 - addr);
    const text = String.fromCharCode(...buf.subarray(blk, blk + len));
    const k = [text.indexOf('ProTracker 3'), text.indexOf('Vortex Tracker')].filter((i) => i >= 0).sort((a, b) => a - b)[0];
    if (k !== undefined) return { offset: blk + k, length: len - k, z80Addr: addr + k };
  }
  return null;
}

/** Read a null-terminated string through a relative pointer at `ptrOff`. */
function readRelStr(buf: Uint8Array, ptrOff: number): string {
  const abs = relPtr(buf, ptrOff);
  if (abs < 0) return '';
  let s = '', i = abs;
  while (i < buf.length && buf[i] !== 0) s += String.fromCharCode(buf[i++]);
  return s.trim();
}

// ── AY chip emulation ────────────────────────────────────────────────────────

/** ZX Spectrum PAL AY clock frequency */
const AY_CLOCK = 1773400;

/** Convert a 12-bit AY tone period to a MIDI note number (1–96), or 0 if out of range. */
function ayPeriodToNote(period: number): number {
  if (period <= 0) return 0;
  const freq = AY_CLOCK / (16 * period);
  if (freq < 20 || freq > 20000) return 0;
  const note = Math.round(12 * Math.log2(freq / 440) + 69);
  return note >= 1 && note <= 96 ? note : 0;
}

const OFF_NUM_SONGS = 16;
const OFF_FIRST_SONG = 17;
const OFF_SONGS = 18;

/** The name of song `songIndex` (SongStructure.PSongName), '' when absent. */
function songName(buf: Uint8Array, songIndex: number): string {
  const songs = relPtr(buf, OFF_SONGS);
  if (songs < 0) return '';
  const off = songs + songIndex * 4;
  return off + 4 <= buf.length ? readRelStr(buf, off) : '';
}

// ── Frames → Pattern ─────────────────────────────────────────────────────────

const MAX_ROWS = 256;

/**
 * Convert AY register frame snapshots to a tracker pattern.
 * Mirrors YMParser.ts::framesToPattern, using ZX Spectrum AY clock.
 */
function framesToPattern(frames: Uint8Array[]): Pattern {
  const step = Math.max(1, Math.ceil(frames.length / MAX_ROWS));
  const rows = Math.min(MAX_ROWS, Math.ceil(frames.length / step));

  const pat: Pattern = {
    id: 'p0', name: 'Pattern 1', length: rows,
    channels: Array.from({ length: 3 }, (_, i): ChannelData => ({
      id: `ch${i}`, name: `AY ${String.fromCharCode(65 + i)}`, muted: false, solo: false,
      collapsed: false, volume: 100, pan: 0, instrumentId: null, color: null,
      rows: Array.from({ length: rows }, emptyCell),
    })),
  };

  const lastNote = [0, 0, 0];
  const lastVol  = [-1, -1, -1];

  for (let row = 0; row < rows; row++) {
    const f     = frames[Math.min(row * step, frames.length - 1)];
    const mixer = f[7] ?? 0xFF;

    for (let ch = 0; ch < 3; ch++) {
      const periodLo = f[ch * 2]      ?? 0;
      const periodHi = (f[ch * 2 + 1] ?? 0) & 0x0F;
      const period   = (periodHi << 8) | periodLo;
      const vol      = (f[8 + ch]     ?? 0) & 0x0F;
      const toneOn   = !((mixer >> ch) & 1); // bit 0 = tone A enable (0 = enabled)

      const note = (toneOn && vol > 0 && period > 0) ? ayPeriodToNote(period) : 0;
      const cell = pat.channels[ch].rows[row];

      if (note !== lastNote[ch]) {
        cell.note = note > 0 ? note : (lastNote[ch] > 0 ? 97 : 0);
        if (note > 0) cell.instrument = 1;
        lastNote[ch] = note;
      }
      if (vol !== lastVol[ch]) {
        cell.volume = vol > 0 ? Math.round((vol / 15) * 64) : 0;
        lastVol[ch] = vol;
      }
    }
  }

  return pat;
}

// ── Public API ────────────────────────────────────────────────────────────────

/** The ZXAY container's TypeID ('EMUL', 'STRC', 'AMAD', ...), or null when the file is not a ZXAY container. */
export function ayContainerType(buffer: ArrayBuffer): string | null {
  const b = new Uint8Array(buffer);
  if (b.length < 8) return null;
  if (String.fromCharCode(b[0], b[1], b[2], b[3]) !== 'ZXAY') return null;
  return String.fromCharCode(b[4], b[5], b[6], b[7]);
}

/** True for the ZXAY payloads the wasm plays: EMUL (Z80 code), AMAD (Amadeus, FXM song data) and STRC (compiled Sound Tracker). */
export function isAYFormat(buffer: ArrayBuffer): boolean {
  const t = ayContainerType(buffer);
  return t === 'EMUL' || t === 'AMAD' || t === 'STRC';
}

/** True for the ZXAY payload that is a compiled Sound Tracker song (STRC). */
export function isAYStructuredFormat(buffer: ArrayBuffer): boolean {
  return ayContainerType(buffer) === 'STRC';
}

/** STRC note index 0 (AY period 3832) is A#0 at the Spectrum's clock, XM note 11 (A-4 = 58). */
const STRC_NOTE_BASE = 11;

/**
 * The stored patterns of a STRC file, as its replayer reads them (strc_grid() in the aylet wasm). The pattern
 * transpose is not added to the notes: it stands in the pattern's name.
 */
async function strcPatterns(buffer: ArrayBuffer, filename: string) {
  const { pt3GridPatterns } = await import('./ZxtuneParser');
  const g = await extractStrcGrid(buffer);
  const word = (o: number) => g[o] | (g[o + 1] << 8);
  const rows = g[0];
  const positions = Array.from({ length: word(2) }, (_, i) => word(6 + i * 2));
  const transposes: number[] = [];
  const patterns = new Map<number, TrackerCell[][]>();
  const samples = new Set<number>();
  let at = 6 + positions.length * 2;
  for (let p = 0; p < word(4); p++) {
    transposes.push((g[at++] << 24) >> 24);
    patterns.set(p, Array.from({ length: rows }, () => Array.from({ length: 3 }, () => {
      const cell = emptyCell();
      const note = g[at], sample = g[at + 1] >> 4, command = g[at + 1] & 15, value = g[at + 2];
      at += 3;
      if (note === 0xff) cell.note = 97;
      if (note >= 0x80) return cell;
      // Indices 86..95 (above 3 kHz, used as drum hits) lie above the grid's top note B-7: such a cell shows its
      // sample and command without a note name, never 97 (note off).
      if (note + STRC_NOTE_BASE <= 96) cell.note = note + STRC_NOTE_BASE;
      cell.instrument = sample; // 0 = the channel's last sample
      if (sample) samples.add(sample);
      if (command === 1) cell.ornament = 0;
      else if (command === 15) cell.ornament = value & 15;
      else if (command >= 7) { cell.effTyp = STRC_FX_BASE + command; cell.eff = value; }
      return cell;
    })));
  }
  const noOffsets = new Map<number, number[][]>();
  const grid = pt3GridPatterns({
    patterns, positions, samples: [...samples].sort((a, b) => a - b).map((id) => ({ id })),
    noteOffsets: noOffsets, sampleOffsets: noOffsets, ornamentOffsets: noOffsets,
  }, filename, 'AY');
  transposes.forEach((t, p) => { if (t) grid.patterns[p].name += ` (transpose ${t > 0 ? '+' : ''}${t})`; });
  return { ...grid, speed: g[1] };
}

export async function parseAYFile(buffer: ArrayBuffer, filename: string, create?: CreatePt3Edit): Promise<TrackerSong> {
  if (!isAYFormat(buffer)) throw new Error('Not a valid AY file');
  // AMAD plays the same way: the aylet wasm runs its FXM player where an EMUL
  // file has Z80 code, and the grid is drawn from the AY registers either way.
  const buf = new Uint8Array(buffer);

  const numSongs  = (buf[OFF_NUM_SONGS] ?? 0) + 1;
  const firstSong = Math.min(buf[OFF_FIRST_SONG] ?? 0, numSongs - 1);

  const author = readRelStr(buf, 12);
  const misc   = readRelStr(buf, 14);

  const instruments: InstrumentConfig[] = Array.from({ length: 3 }, (_, i) => ({
    id: i + 1,
    name: `AY ${String.fromCharCode(65 + i)}`,
    type: 'synth' as const,
    synthType: 'AyletSynth' as const,
    effects: [] as [],
    volume: 0,
    pan: 0,
  }));

  const name = songName(buf, firstSong) || misc || filename.replace(/\.(ay|emul|amad|strc)$/i, '');
  const title = name + (author ? ` — ${author}` : '');

  if (isAYStructuredFormat(buffer)) {
    const { patterns, songPositions, instruments: samples, speed } = await strcPatterns(buffer, filename);
    return {
      name: title, format: 'AY' as TrackerFormat, patterns, instruments: samples,
      songPositions, songLength: songPositions.length, restartPosition: 0, numChannels: 3,
      initialSpeed: speed, initialBPM: 125, linearPeriods: false, ayFileData: buffer.slice(0),
    };
  }

  // A PT3 module in the song's memory: the C++ PT3 decoder gives the stored patterns (the tune's own player reads
  // the same bytes), so the grid is the song and a note edit is a poke into that module.
  const pt3 = embeddedPt3Module(buf, firstSong);
  if (pt3) {
    try {
      const { pt3Grid } = await import('@/engine/pt3/pt3EditWasm');
      const { pt3GridPatterns } = await import('./ZxtuneParser');
      const grid = await pt3Grid(buf.slice(pt3.offset, pt3.offset + pt3.length), create);
      const { patterns, songPositions, pt3NoteOffsets, pt3SampleOffsets, pt3OrnamentOffsets, instruments: samples } = pt3GridPatterns(grid, filename, 'AY');
      return {
        name: title, format: 'AY' as TrackerFormat, patterns, instruments: samples,
        songPositions, songLength: songPositions.length, restartPosition: grid.loop, numChannels: 3,
        initialSpeed: grid.speed, initialBPM: 125, linearPeriods: false,
        ayFileData: buffer.slice(0), pt3NoteOffsets, pt3SampleOffsets, pt3OrnamentOffsets, pt3ModuleAt: pt3,
      };
    } catch (err) {
      console.warn(`[AYParser] ${filename}: the PT3 module in the tune does not decode, showing the register view:`, err);
    }
  }

  // The grid: aylet runs the tune for 300 frames and the registers after
  // each frame become the pattern. A file aylet cannot run still loads with
  // an empty grid, and the console says why.
  let pattern: Pattern;
  try {
    const { frames } = await extractAYRegisterFrames(buffer, firstSong, 300);
    pattern = framesToPattern(frames);
  } catch (err) {
    console.warn(`[AYParser] ${filename}: aylet could not run the tune for the grid, showing an empty grid:`, err);
    pattern = emptyPattern(3);
  }

  return {
    name: title,
    format: 'AY' as TrackerFormat,
    patterns: [pattern],
    instruments,
    songPositions: [0],
    songLength: 1,
    restartPosition: 0,
    numChannels: 3,
    initialSpeed: 6,
    initialBPM: 125,
    ayFileData: buffer.slice(0),
  };
}
