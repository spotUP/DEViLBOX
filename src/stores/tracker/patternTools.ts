/**
 * Pattern tools over a selection, a channel, a pattern or the whole song: filtered transpose, split
 * channel, effect operand tools, relocate effects.
 *
 * The functions follow MilkyTracker's pattern tools (PatternEditorTools: noteTranspose, splitTrack,
 * zeroOperands, fillOperands, relocateCommands), written by Peter "pailes" Barth and the MilkyTracker
 * team, GPL-3-or-later. Written new against this cell model, with two differences: a transposed note
 * that leaves the range stays as typed (MilkyTracker erases it), and split channel refuses to write
 * over cells that hold data.
 *
 * All functions mutate immer drafts in place. A cell keeps the typed note; nothing here reads or
 * writes a play-time transpose (docs/FORMAT_TYPED_NOTE_GRID.md).
 */

import type { Pattern, TrackerCell, BlockSelection, CursorPosition } from '@typedefs';
import { EMPTY_CELL } from '@typedefs';
import { effectToVolumeColumnByte, type EffectSlot } from '@/lib/tracker/volumeColumn';
import { tingTransposePatch } from './tingTranspose';

export type PatternToolScope = 'block' | 'track' | 'pattern' | 'song';

export interface TransposeFilter {
  /** Instrument range, inclusive. A note without an instrument number counts as the last one set above it in its channel. */
  instrumentFirst: number;
  instrumentLast: number;
  /** Note range, inclusive, as cell note values 1 to 96 (C-0 to B-7). */
  noteFirst: number;
  noteLast: number;
}

export type PatternTool =
  | { kind: 'transpose'; scope: PatternToolScope; semitones: number; filter: TransposeFilter }
  | { kind: 'split'; channels: number; noteOff: boolean }
  | { kind: 'operands'; scope: PatternToolScope; mode: 'zero' | 'fill' }
  | { kind: 'relocate'; scope: PatternToolScope; direction: 'toVolume' | 'toEffect' };

export const PATTERN_TOOL_NAME: Record<PatternTool['kind'], string> = {
  transpose: 'Transpose Notes', split: 'Split Channel', operands: 'Effect Operands', relocate: 'Relocate Effects',
};

interface Range { pattern: Pattern; minChannel: number; maxChannel: number; minRow: number; maxRow: number }

function rangesFor(
  patterns: Pattern[], current: number, sel: BlockSelection | null, cursor: CursorPosition, scope: PatternToolScope,
): Range[] {
  const whole = (p: Pattern): Range => ({ pattern: p, minChannel: 0, maxChannel: p.channels.length - 1, minRow: 0, maxRow: p.length - 1 });
  if (scope === 'song') return patterns.map(whole);
  const p = patterns[current];
  if (!p) return [];
  if (scope === 'pattern') return [whole(p)];
  if (scope === 'track') return [{ ...whole(p), minChannel: cursor.channelIndex, maxChannel: cursor.channelIndex }];
  const r = sel
    ? {
        minChannel: Math.min(sel.startChannel, sel.endChannel), maxChannel: Math.max(sel.startChannel, sel.endChannel),
        minRow: Math.min(sel.startRow, sel.endRow), maxRow: Math.max(sel.startRow, sel.endRow),
      }
    : { minChannel: cursor.channelIndex, maxChannel: cursor.channelIndex, minRow: cursor.rowIndex, maxRow: cursor.rowIndex };
  return [{
    pattern: p,
    minChannel: Math.max(0, r.minChannel), maxChannel: Math.min(p.channels.length - 1, r.maxChannel),
    minRow: Math.max(0, r.minRow), maxRow: Math.min(p.length - 1, r.maxRow),
  }];
}

// ---------------------------------------------------------------------------
// Transpose with instrument and note range filters
// ---------------------------------------------------------------------------

function transposeRange(r: Range, semitones: number, f: TransposeFilter): void {
  for (let ch = r.minChannel; ch <= r.maxChannel; ch++) {
    const rows = r.pattern.channels[ch].rows;
    let instrument = 0;
    // From row 0, so a note inside the range knows the instrument set above the range.
    for (let row = 0; row <= r.maxRow; row++) {
      const cell = rows[row];
      if (!cell) continue;
      if (cell.instrument) instrument = cell.instrument;
      if (row < r.minRow) continue;
      if (!(cell.note >= 1 && cell.note <= 96)) continue;
      if (cell.note < f.noteFirst || cell.note > f.noteLast) continue;
      if (instrument < f.instrumentFirst || instrument > f.instrumentLast) continue;
      const ting = tingTransposePatch(r.pattern.channels[ch], row, semitones);
      if (ting) { Object.assign(cell, ting); continue; }
      const next = cell.note + semitones;
      if (next >= 1 && next <= 96) cell.note = next;
    }
  }
}

// ---------------------------------------------------------------------------
// Split channel: each new note goes to the next of N channels in turn
// ---------------------------------------------------------------------------

const cellIsEmpty = (c: TrackerCell): boolean =>
  !c.note && !c.instrument && !c.volume && !c.effTyp && !c.eff && !c.effTyp2 && !c.eff2
  && !c.effTyp3 && !c.eff3 && !c.effTyp4 && !c.eff4 && !c.effTyp5 && !c.eff5
  && !c.effTyp6 && !c.eff6 && !c.effTyp7 && !c.eff7 && !c.effTyp8 && !c.eff8;

/**
 * Spread the notes of `channel` over `channel .. channel + count - 1`. Rows without a new note (effects,
 * note off) follow the channel of the note they come after. With `noteOff`, the channel that held the
 * note before gets a note off on the row where the next note starts.
 */
function splitChannel(p: Pattern, channel: number, count: number, noteOff: boolean): string | null {
  if (count < 2) return 'Split needs at least 2 channels.';
  if (channel < 0 || channel + count > p.channels.length) return `There are not ${count - 1} channels to the right of this one.`;
  for (let k = 1; k < count; k++) {
    if (p.channels[channel + k].rows.some((c) => !cellIsEmpty(c))) {
      return `Channel ${channel + k + 1} holds data. Split Channel only writes into empty channels.`;
    }
  }
  let turn = -1;
  for (let row = 0; row < p.length; row++) {
    const cell = p.channels[channel].rows[row];
    if (cellIsEmpty(cell)) continue;
    const previous = turn;
    if (cell.note >= 1 && cell.note <= 96) turn = (turn + 1) % count;
    if (turn > 0) {
      p.channels[channel + turn].rows[row] = { ...cell };
      p.channels[channel].rows[row] = { ...EMPTY_CELL };
    }
    if (noteOff && previous >= 0 && previous !== turn) {
      const old = p.channels[channel + previous].rows[row];
      if (cellIsEmpty(old)) old.note = 97;
    }
  }
  return null;
}

// ---------------------------------------------------------------------------
// Effect operands with memory (FastTracker 2 rules)
// ---------------------------------------------------------------------------

/**
 * The memory an effect reads when its operand is 0, or null when the effect has none. Effects that share
 * one memory in FastTracker 2 share a key: 5xx, 6xx and Axy all read the volume slide memory.
 */
function operandMemory(effTyp: number, eff: number): { key: string; operand: number; keep: number } | null {
  switch (effTyp) {
    case 0x1: case 0x2: case 0x3: case 0x4: case 0x7: case 0x11: case 0x19: case 0x1B:
      return { key: String(effTyp), operand: eff, keep: 0 };
    case 0x5: case 0x6: case 0xA:
      return { key: 'volume-slide', operand: eff, keep: 0 };
    case 0xE: {
      const sub = eff >> 4;
      return sub === 0x1 || sub === 0x2 || sub === 0xA || sub === 0xB ? { key: `E${sub}`, operand: eff & 0x0F, keep: eff & 0xF0 } : null;
    }
    case 0x21: {
      const sub = eff >> 4;
      return sub === 0x1 || sub === 0x2 ? { key: `X${sub}`, operand: eff & 0x0F, keep: eff & 0xF0 } : null;
    }
    default: return null;
  }
}

/**
 * zero: an operand equal to the one before it in the same memory becomes 0, so the effect reads its memory.
 * fill: a 0 operand becomes the value the memory holds.
 * Memory starts unknown at the first row of every pattern and channel, so the first use is never touched.
 * shortcut: effect column 1 only and rows read top to bottom; a pattern entered in the middle (pattern
 * break to a row, pattern loop) is not followed. Upgrade when the app's own multi-column memory rules are written down.
 */
function operandsRange(r: Range, mode: 'zero' | 'fill'): void {
  for (let ch = r.minChannel; ch <= r.maxChannel; ch++) {
    const memory = new Map<string, number>();
    const rows = r.pattern.channels[ch].rows;
    for (let row = 0; row <= r.maxRow; row++) {
      const cell = rows[row];
      if (!cell) continue;
      const m = operandMemory(cell.effTyp, cell.eff);
      if (!m) continue;
      const held = memory.get(m.key);
      if (m.operand !== 0) memory.set(m.key, m.operand);
      if (row < r.minRow || held === undefined) continue;
      if (mode === 'zero' && m.operand === held) cell.eff = m.keep;
      else if (mode === 'fill' && m.operand === 0) cell.eff = m.keep | held;
    }
  }
}

// ---------------------------------------------------------------------------
// Relocate effects between the volume column and effect column 1
// ---------------------------------------------------------------------------

/** The effect an XM volume-column byte stands for, before any check that the two play the same. */
function inverseVolumeByte(byte: number): EffectSlot | null {
  const y = byte & 0x0F;
  if (byte >= 0x10 && byte <= 0x50) return { effTyp: 0xC, eff: byte - 0x10 };
  switch (byte & 0xF0) {
    case 0x60: return { effTyp: 0xA, eff: y };
    case 0x70: return { effTyp: 0xA, eff: y << 4 };
    case 0x80: return { effTyp: 0xE, eff: 0xB0 | y };
    case 0x90: return { effTyp: 0xE, eff: 0xA0 | y };
    case 0xB0: return { effTyp: 0x4, eff: y };
    case 0xC0: return { effTyp: 0x8, eff: y << 4 };
    case 0xF0: return { effTyp: 0x3, eff: y << 4 };
    default: return null; // vibrato speed and panning slide have no effect that plays the same
  }
}

/**
 * The volume-column byte for an effect, only when nothing is lost: the byte maps back to the same
 * effect, and the operand is not a 0 that reads effect memory (the volume column has no memory).
 */
function losslessVolumeByte(slot: EffectSlot): number {
  const byte = effectToVolumeColumnByte(slot.effTyp, slot.eff);
  if (byte === 0) return 0;
  if (byte >= 0x60 && byte <= 0x9F && (byte & 0x0F) === 0) return 0;
  const back = inverseVolumeByte(byte);
  return back && back.effTyp === slot.effTyp && back.eff === slot.eff ? byte : 0;
}

/** The effect that plays the same as XM volume-column byte `byte`, or null when there is none. */
export function volumeColumnByteToEffect(byte: number): EffectSlot | null {
  const slot = inverseVolumeByte(byte);
  return slot && losslessVolumeByte(slot) === byte ? slot : null;
}

function relocateRange(r: Range, direction: 'toVolume' | 'toEffect'): void {
  for (let ch = r.minChannel; ch <= r.maxChannel; ch++) {
    for (let row = r.minRow; row <= r.maxRow; row++) {
      const cell = r.pattern.channels[ch].rows[row];
      if (!cell) continue;
      if (direction === 'toVolume') {
        if (cell.volume !== 0 || cell.effTyp === 0) continue;
        const byte = losslessVolumeByte({ effTyp: cell.effTyp, eff: cell.eff });
        if (byte === 0) continue;
        cell.volume = byte; cell.effTyp = 0; cell.eff = 0;
      } else {
        if (cell.effTyp !== 0 || cell.eff !== 0) continue;
        const slot = volumeColumnByteToEffect(cell.volume);
        if (!slot) continue;
        cell.effTyp = slot.effTyp; cell.eff = slot.eff; cell.volume = 0;
      }
    }
  }
}

// ---------------------------------------------------------------------------

/**
 * Why a tool cannot run on this song, or null. The operand and relocate tools rest on FastTracker 2
 * effect memory and the XM volume-column byte, so they run on XM songs and on projects without a format.
 */
export function patternToolRefusal(kind: PatternTool['kind'], formatId: string | null, rawVolumeColumn: boolean): string | null {
  if (kind !== 'operands' && kind !== 'relocate') return null;
  if ((formatId === null || formatId === 'xm') && !rawVolumeColumn) return null;
  return `${PATTERN_TOOL_NAME[kind]} follows FastTracker 2 effect rules and works on XM songs only.`;
}

/** Run one tool. Returns a refusal text when nothing was changed for a reason the user should read. */
export function applyPatternToolHelper(
  patterns: Pattern[], current: number, sel: BlockSelection | null, cursor: CursorPosition, tool: PatternTool,
): string | null {
  if (tool.kind === 'split') {
    const p = patterns[current];
    return p ? splitChannel(p, cursor.channelIndex, tool.channels, tool.noteOff) : null;
  }
  for (const r of rangesFor(patterns, current, sel, cursor, tool.scope)) {
    if (tool.kind === 'transpose') transposeRange(r, tool.semitones, tool.filter);
    else if (tool.kind === 'operands') operandsRange(r, tool.mode);
    else relocateRange(r, tool.direction);
  }
  return null;
}
