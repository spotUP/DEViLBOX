/**
 * MarkIIParser.ts — Mark II Sound System (Darius Zendeh / Cachet Software), mk2.* / mkii.* / .mk2 / .mkii
 *
 * The module is a 68k executable: replay code, then its variables, then the song. Playback is the nuade port
 * (third-party/nuade/players/markii); this parser only reads the song.
 *
 * Grammar (markii.c, mk2_module.c): the version is named by an FNV-1a 64 hash of the code (the 16 envelope bytes
 * skipped). Its variables give the row table (`data`: `rows` rows of 8 bytes, a (sequence, flags) pair per column;
 * flags & $1F = transpose, $80 = transpose down, $40/$20 = volume rise/fall), the sequences (data + long at
 * `sequence_offset`, `block_size` bytes each, a 4-byte step per row step: sample (bit 7 = slide in the sliding
 * versions), note (bit 7 = slide by the rest), volume (bit 7 = swap with the voice below), parameter (bit 0 = keep
 * DMA, no retrigger)) and the period table. Paula channel v reads the pair at row + 2v. Every voice advances one step
 * per two ticks; after block_size / 4 steps the song moves to the next row.
 *
 * The display is one pattern per song row, a row per step. A step's cell is a pure function of its sequence's bytes, so
 * every play of a sequence looks the same: the typed note (note byte + 1), the sample and the volume; the row's transpose
 * is the layout's `playTranspose` (docs/FORMAT_TYPED_NOTE_GRID.md). A step that keeps the DMA on the note and sample of the
 * step before it carries that note on and is blank (its volume shows where it changes). Slides, holds, voice swaps, the
 * keep-DMA bit and the row's volume ramps are effect columns (MK2_FX), read-only. The row table and every played sequence
 * are also file blocks whose `blockRows` carry their bytes. Edits: markIIEdits.ts. Proof:
 * __tests__/markIITickExactNuade.test.ts.
 */

import type { TrackerSong, TrackerFormat } from '@/engine/TrackerReplayer';
import type { InstrumentConfig, Pattern, TrackerCell } from '@/types';
import type { UADEVariablePatternLayout } from '@/engine/uade/UADEPatternEncoder';
import { markIIEncoder } from '@/engine/uade/encoders/MarkIIEncoder';
import { AMIGA_RATE_AT_C2, createSamplerInstrument } from './AmigaUtils';
import { MK2_FX } from './commandStreamEffectGlyphs';
import { EFFECT_SLOTS } from './paulRobothamGrid';

export function isMarkIIFormat(_buffer: ArrayBuffer | Uint8Array, filename?: string): boolean {
  if (filename) {
    const base = (filename.split('/').pop() ?? '').toLowerCase();
    if (base.startsWith('mk2.') || base.startsWith('mkii.') ||
        base.endsWith('.mk2') || base.endsWith('.mkii')) return true;
  }
  return false;
}

// ── The versions (mk2_module.c mk2_layouts) ──────────────────────────────────────────────────────────────────

export interface MarkIILayout {
  codeHash: bigint;
  codeSize: number;
  envelope: number;
  sequenceOffset: number;
  songRows: number;
  blockSize: number;
  periods: number;
  data: number;
  holdsNote: boolean;
  masksSample: boolean;
}

const LAYOUTS: MarkIILayout[] = [
  { codeHash: 0x99FECD64AA8E2BA4n, codeSize: 0x330, envelope: 0x2B2, sequenceOffset: 0x38A, songRows: 0x392, blockSize: 0x394, periods: 0x556, data: 0x5BA, holdsNote: true, masksSample: true },
  { codeHash: 0x318302C3E5D5F251n, codeSize: 0x324, envelope: 0x2A6, sequenceOffset: 0x37E, songRows: 0x386, blockSize: 0x388, periods: 0x54A, data: 0x5AE, holdsNote: false, masksSample: true },
  { codeHash: 0xEF3286FED5ACEF71n, codeSize: 0x2A0, envelope: 0x222, sequenceOffset: 0x2E2, songRows: 0x2EA, blockSize: 0x2EC, periods: 0x4AE, data: 0x512, holdsNote: false, masksSample: false },
  { codeHash: 0xD06229BF65B510EEn, codeSize: 0x2A0, envelope: 0x222, sequenceOffset: 0x2E2, songRows: 0x2EA, blockSize: 0x2EC, periods: 0x4AE, data: 0x512, holdsNote: false, masksSample: false },
  { codeHash: 0x3095C288A4A4DE55n, codeSize: 0x2A2, envelope: 0x224, sequenceOffset: 0x2DA, songRows: 0x2E2, blockSize: 0x2E4, periods: 0x4A6, data: 0x50A, holdsNote: false, masksSample: false },
];

const MASK64 = (1n << 64n) - 1n;
const ENVELOPE_BYTES = 16;

/** The version of a module, or null (mk2_module.c identify: the code hash without the envelope bytes). */
export function identifyMarkII(b: Uint8Array): MarkIILayout | null {
  for (const l of LAYOUTS) {
    if (b.length < l.data) continue;
    let h = 0xcbf29ce484222325n;
    for (let i = 0; i < l.codeSize; i++) {
      if (i >= l.envelope && i < l.envelope + ENVELOPE_BYTES) continue;
      h = ((h ^ BigInt(b[i])) * 0x100000001b3n) & MASK64;
    }
    if (h === l.codeHash) return l;
  }
  return null;
}

const u16 = (b: Uint8Array, o: number): number => (b[o] << 8) | b[o + 1];
const u32 = (b: Uint8Array, o: number): number => ((b[o] << 24) | (b[o + 1] << 16) | (b[o + 2] << 8) | b[o + 3]) >>> 0;

/** The notes the period table names: its words up to the $FFFF end (at most 96). */
export function markIIPeriodCount(b: Uint8Array, l: MarkIILayout): number {
  let n = 0;
  while (n < 96 && l.periods + 2 * n + 1 < b.length && u16(b, l.periods + 2 * n) !== 0xffff) n++;
  return n;
}

const INSTRUMENT_BYTES = 8;

/**
 * The samples of the module by instrument number, as mk2_instrument_pcm in markii.c reads them: the table of (offset
 * long, word, length in words) entries lies behind the song variables and ends at the period table. The player never
 * sets a repeat, so Paula plays the whole sound again and again. An entry of one word is the empty sound, which songs
 * play to silence a voice: it keeps its number and its bytes.
 */
export function markIISamples(b: Uint8Array, l: MarkIILayout): Map<number, Uint8Array> {
  const samples = new Map<number, Uint8Array>();
  // In every version the sample offset follows the sequence offset, and the table follows the rows and block size words.
  const sampleStart = l.data + u32(b, l.sequenceOffset + 4);
  const table = l.songRows + 4;
  for (let at = table, id = 1; at < l.periods; at += INSTRUMENT_BYTES, id++) {
    const start = Math.floor((sampleStart + u32(b, at)) / 2) * 2;
    const bytes = 2 * u16(b, at + 6);
    if (bytes > 0 && start + bytes <= b.length) samples.set(id, b.slice(start, start + bytes));
  }
  return samples;
}

const ROW_BYTES = 8;
const STEP_BYTES = 4;
const NUM_CHANNELS = 4;
export const MARK_II_HOLD_NOTE = 0x32;

function carrierRows(b: Uint8Array, start: number, size: number, token: number): TrackerCell[] {
  const rows: TrackerCell[] = [];
  for (let t = start; t < start + size; t += token) {
    for (let p = t, left = token; left > 0;) {
      const n = Math.min(3, left);
      rows.push({
        note: 0, instrument: 0, volume: 0, effTyp: 0, eff: 0, effTyp2: 0, eff2: 0,
        cutoff: n, period: b[p], pan: n > 1 ? b[p + 1] : 0, resonance: n > 2 ? b[p + 2] : 0,
      } as TrackerCell);
      p += n;
      left -= n;
    }
  }
  return rows;
}

/** The highest note byte the grid can show (note value 96). */
export const MARK_II_MAX_NOTE_BYTE = 95;

/** A step's cell without its row's volume ramp; `plain` = the step plays a note byte of its own (no slide, hold or byte past the grid). */
export interface MarkIIStep { cell: TrackerCell; plain: boolean }

const emptyCell = (): TrackerCell => ({ note: 0, instrument: 0, volume: 0, effTyp: 0, eff: 0, effTyp2: 0, eff2: 0 });

function addEffect(cell: TrackerCell, effTyp: number, value: number): void {
  const slot = EFFECT_SLOTS.find(([typ]) => !cell[typ]);
  if (!slot) return; // a step has at most five: note, step slide, swap, keep, ramp
  cell[slot[0]] = effTyp;
  cell[slot[1]] = value;
}

/** The steps of the sequence at `start`, read as markii.c play_column reads them. */
export function markIISteps(b: Uint8Array, l: MarkIILayout, start: number, steps: number): MarkIIStep[] {
  const out: MarkIIStep[] = [];
  let lastNote = -1, lastSample = -1, lastVolume = -1; // lastNote -1: the step before played no note byte
  for (let p = start; p < start + steps * STEP_BYTES; p += STEP_BYTES) {
    const sample = l.masksSample ? b[p] & 0x7f : b[p];
    const note = b[p + 1], volume = b[p + 2] & 0x7f, param = b[p + 3];
    const keep = (param & 1) !== 0;
    const hold = l.holdsNote && note === MARK_II_HOLD_NOTE;
    const plain = !hold && note <= MARK_II_MAX_NOTE_BYTE;
    const carriesOn = plain && keep && note === lastNote && sample === lastSample;
    const cell = emptyCell();
    if (plain && !carriesOn) cell.note = note + 1;
    if (hold) addEffect(cell, MK2_FX.hold, 0);
    else if (note & 0x80) addEffect(cell, param & 0x80 ? MK2_FX.periodUp : MK2_FX.periodDown, note & 0x7f);
    else if (!plain) addEffect(cell, MK2_FX.noteByte, note);
    if (cell.note || sample !== lastSample) cell.instrument = sample + 1;
    if (cell.note || volume !== lastVolume) cell.volume = 0x10 + Math.min(64, volume);
    if (l.masksSample && b[p] & 0x80) addEffect(cell, param & 0x40 ? MK2_FX.stepDown : MK2_FX.stepUp, (param >> 1) & 0x1f);
    if (b[p + 2] & 0x80) addEffect(cell, MK2_FX.swap, 0);
    if (keep && !carriesOn) addEffect(cell, MK2_FX.keep, 0);
    out.push({ cell, plain });
    lastNote = plain ? note : -1;
    lastSample = sample;
    lastVolume = volume;
  }
  return out;
}

export interface MarkIIPlay { row: number; channel: number; start: number; transpose: number }
export interface MarkIIGrid { patterns: Pattern[]; plays: MarkIIPlay[]; sequences: Map<number, MarkIIStep[]>; blockSize: number }

/** The step grid of the song: one pattern per song row. Null for an unknown version or tables outside the file. */
export function buildMarkIIGrid(b: Uint8Array): MarkIIGrid | null {
  const l = identifyMarkII(b);
  if (!l) return null;
  const rows = u16(b, l.songRows), blockSize = u16(b, l.blockSize), steps = blockSize / STEP_BYTES;
  const rowsEnd = l.data + rows * ROW_BYTES, seqStart = l.data + u32(b, l.sequenceOffset);
  if (rows === 0 || blockSize === 0 || blockSize % STEP_BYTES !== 0 || rowsEnd > b.length) return null;
  const plays: MarkIIPlay[] = [];
  const sequences = new Map<number, MarkIIStep[]>();
  const patterns: Pattern[] = [];
  for (let row = 0; row < rows; row++) {
    const channels: Pattern['channels'] = [];
    for (let channel = 0; channel < NUM_CHANNELS; channel++) {
      const at = l.data + row * ROW_BYTES + 2 * channel;
      const flags = b[at + 1];
      // mulu.w, then the low word of the product, sign-extended (markii.c play_column).
      const start = seqStart + (((b[at] * blockSize) & 0xffff) << 16 >> 16);
      if (start < rowsEnd || start + blockSize > b.length) return null;
      let seq = sequences.get(start);
      if (!seq) sequences.set(start, seq = markIISteps(b, l, start, steps));
      plays.push({ row, channel, start, transpose: flags & 0x80 ? -(flags & 0x1f) : flags & 0x1f });
      const cells = seq.map(({ cell }) => ({ ...cell }));
      // markii.c step_volume: the falling counter is taken off the volume (fade in) and wins over the rising one (fade out).
      if (flags & 0x20) addEffect(cells[0], MK2_FX.fadeIn, 0);
      else if (flags & 0x40) addEffect(cells[0], MK2_FX.fadeOut, 0);
      channels.push({
        id: `channel-${channel}`, name: `Channel ${channel + 1}`,
        muted: false, solo: false, collapsed: false, volume: 100, pan: channel === 0 || channel === 3 ? -50 : 50,
        instrumentId: null, color: null, rows: cells,
      });
    }
    patterns.push({ id: `pattern-${row}`, name: `Pattern ${row}`, length: steps, channels });
  }
  return { patterns, plays, sequences, blockSize };
}

export function parseMarkIIFile(buffer: ArrayBuffer, filename: string): TrackerSong {
  const buf = new Uint8Array(buffer);
  const baseName = filename.split('/').pop() ?? filename;
  const moduleName = baseName
    .replace(/^mk2\./i, '').replace(/^mkii\./i, '')
    .replace(/\.mk2$/i, '').replace(/\.mkii$/i, '') || baseName;

  const l = identifyMarkII(buf);
  const grid = buildMarkIIGrid(buf);
  const sorted: Array<[number, { size: number; token: number }]> = [];
  if (l && grid) {
    sorted.push([l.data, { size: grid.patterns.length * ROW_BYTES, token: 2 }]);
    for (const start of grid.sequences.keys()) sorted.push([start, { size: grid.blockSize, token: STEP_BYTES }]);
    sorted.sort((a, c) => a[0] - c[0]);
  }
  // Blocks must not overlap: two streams sharing bytes would encode them twice.
  const ok = grid !== null && sorted.every(([at], i) => i === 0 || sorted[i - 1][0] + sorted[i - 1][1].size <= at);
  // An unknown version, or tables outside the file, keep an empty grid with no layout.
  const patterns: Pattern[] = ok ? grid.patterns : [{
    id: 'pattern-0', name: 'Pattern 0', length: 64,
    channels: Array.from({ length: NUM_CHANNELS }, (_, ch) => ({
      id: `channel-${ch}`, name: `Channel ${ch + 1}`, muted: false, solo: false, collapsed: false, volume: 100,
      pan: ch === 0 || ch === 3 ? -50 : 50, instrumentId: null, color: null, rows: Array.from({ length: 64 }, emptyCell),
    })),
  }];
  const plays = ok ? grid.plays : [];
  const perStep = <T>(of: (pattern: number, channel: number, row: number, p: number) => T): T[] => plays.flatMap(({ row, channel, start }) =>
    patterns[row].channels[channel].rows.map((_, j) => of(row, channel, j, start + STEP_BYTES * j)));
  const usedInstruments = new Set(patterns.flatMap((p) => p.channels.flatMap((c) => c.rows.map((r) => r.instrument)).filter((i) => i > 0)));

  const layout: UADEVariablePatternLayout | undefined = ok ? {
    formatId: 'markII',
    numChannels: NUM_CHANNELS,
    numFilePatterns: sorted.length,
    rowsPerPattern: patterns[0].length,
    moduleSize: buf.length,
    encoder: markIIEncoder,
    filePatternAddrs: sorted.map(([start]) => start),
    filePatternSizes: sorted.map(([, s]) => s.size),
    // The display is a step grid, not the file streams: no display pattern maps to a block.
    trackMap: patterns.map(() => Array.from({ length: NUM_CHANNELS }, () => -1)),
    blockRows: sorted.map(([start, s]) => carrierRows(buf, start, s.size, s.token)),
    noteBytes: perStep((pattern, channel, row, p) => ({ pattern, channel, row, offset: p + 1, note: patterns[pattern].channels[channel].rows[row].note })),
    columnBytes: [
      ...perStep((pattern, channel, row, p) => ({ pattern, channel, row, offset: p, fields: ['instrument' as const] })),
      ...perStep((pattern, channel, row, p) => ({ pattern, channel, row, offset: p + 2, fields: ['volume' as const] })),
    ],
    playTranspose: (pattern, _row, channel) => plays[pattern * NUM_CHANNELS + channel]?.transpose ?? 0,
    propagateSharedCells: true,
  } : undefined;

  const samples = layout && l ? markIISamples(buf, l) : new Map<number, Uint8Array>();
  // The table is filled up with empty sounds behind the last real one; those are listed only when a step plays them.
  const sounding = [...samples].filter(([, pcm]) => pcm.length > 2).map(([id]) => id);
  const instruments: InstrumentConfig[] = [...new Set([...usedInstruments, ...sounding])].sort((a, c) => a - c).map((id) => {
    const pcm = samples.get(id);
    if (pcm) {
      const inst = createSamplerInstrument(id, '', pcm, 64, AMIGA_RATE_AT_C2, 0, pcm.length);
      const isEmptySound = pcm.length === 2 && pcm.every((byte) => byte === 0);
      return isEmptySound ? { ...inst, metadata: { ...inst.metadata!, emptySound: true } } : inst;
    }
    return { id, name: '', type: 'synth' as const, synthType: 'Synth' as const, effects: [], volume: 0, pan: 0 } as InstrumentConfig;
  });

  const songPositions = patterns.map((_, i) => i);
  return {
    name: `${moduleName} [Mark II]`,
    format: 'MOD' as TrackerFormat,
    patterns,
    instruments: layout ? instruments : [],
    songPositions,
    songLength: songPositions.length,
    restartPosition: 0,
    numChannels: NUM_CHANNELS,
    initialSpeed: 2,
    initialBPM: 125,
    linearPeriods: false,
    uadePlayerTickGrid: true,
    ...(layout ? { uadeVariableLayout: layout } : {}),
    uadeEditableFileData: buffer.slice(0) as ArrayBuffer,
    uadeEditableFileName: filename,
  } as TrackerSong;
}
