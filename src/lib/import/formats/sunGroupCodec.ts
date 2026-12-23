/**
 * sunGroupCodec.ts — SunTronic V1.3 per-group display decoder
 *
 * `decodeSunGroup` converts one grammar group (stream items until 0x00) into a
 * single TrackerCell with note, instrument, effect columns, and the byte-exact
 * sunRaw carrier.  It mirrors `walkV13Voice`'s inner-loop logic but adds
 * effect-column decoding via SUN_EFFECT_BY_OP (Task 1) so the editable grid
 * can surface all control opcodes.
 *
 * Task 5 will replace walkV13Voice's inner loop with this function; behavioral
 * parity on note/instrument is required.
 *
 * Instrument mapping (CRITICAL — must match walkV13Voice, NOT sunSelectToInstrument):
 *   sel >= 0x40  →  numSampled + (sel & 0x3f) + 1
 *   sel <  0x40  →  sel
 * Do NOT use sunSelectToInstrument (fixed 0x40 base, different context).
 */

import type { TrackerCell } from '@/types';
import { sunCommandLen, sunPitchToNote, noteToSunPitch, nearestSunPitch } from './SunTronicV13';
import type { SunCmdWidths } from './SunTronicV13';
import { SUN_EFFECT_BY_OP, sunEncodeEffect } from './sunEffectMap';
import { SUN_FX } from './sunEffectGlyphs';

// ---------------------------------------------------------------------------
// Public interface
// ---------------------------------------------------------------------------

export interface SunGroup {
  /** Decoded display cell for this grammar row. */
  cell: TrackerCell;
  /** Stream cursor after the 0x00 terminator. */
  nextPos: number;
}

/**
 * Decode one SunTronic V1.3 grammar group starting at `pos` in hunk#1 (`h1`).
 *
 * @param h1         Hunk#1 byte array (full chip hunk — shared by all voices).
 * @param pos        Start of this grammar group in h1.
 * @param transpose  Per-voice, per-position transpose (from sequence entry).
 * @param curInstr   Running instrument number (caller maintains across groups).
 * @param numSampled Number of sampled instruments in this module (for mapping).
 * @param widths     Variant-dependent operand widths (mirrors audio player).
 * @returns          { cell, nextPos, curInstr } — the updated curInstr MUST be
 *                   threaded back into the next call.
 */
export function decodeSunGroup(
  h1: Uint8Array,
  pos: number,
  transpose: number,
  curInstr: number,
  numSampled: number,
  widths: SunCmdWidths,
  limit: number = h1.length,
): SunGroup & { curInstr: number } {
  // Initialise with all required fields (mirrors emptyV13Cell + TrackerCell shape).
  const cell: TrackerCell = {
    note: 0, instrument: 0, volume: 0,
    effTyp: 0, eff: 0,
    effTyp2: 0, eff2: 0,
  };

  const groupStart = pos;

  // FX slot index — fills effTyp/eff, effTyp2/eff2, effTyp3/eff3 … effTyp6/eff6.
  // We track a running slot index (0-based); slots beyond 6 are silently dropped.
  let fxSlot = 0;

  /** Write {effTyp, param} into the next free FX slot on `cell`. */
  function pushFx(effTyp: number, param: number): void {
    switch (fxSlot) {
      case 0: cell.effTyp  = effTyp; cell.eff  = param; break;
      case 1: cell.effTyp2 = effTyp; cell.eff2 = param; break;
      case 2: cell.effTyp3 = effTyp; cell.eff3 = param; break;
      case 3: cell.effTyp4 = effTyp; cell.eff4 = param; break;
      case 4: cell.effTyp5 = effTyp; cell.eff5 = param; break;
      case 5: cell.effTyp6 = effTyp; cell.eff6 = param; break;
    }
    fxSlot++;
  }

  // Walk all items in this grammar group until the 0x00 terminator or limit.
  for (;;) {
    if (pos >= limit) break;
    const b = h1[pos];
    const len = sunCommandLen(h1, pos, widths);

    // Truncate consumption at the block boundary — do not read bytes at/after limit.
    if (pos + len > limit) {
      pos = limit;
      break;
    }

    if (b === 0x00) {
      // Terminator — consume and stop.
      pos += len;
      break;
    }

    if (b >= 0xb8) {
      // Note byte: optional trailing instrument select byte included in `len`.
      if (len >= 2) {
        const sel = h1[pos + 1];
        curInstr = sel >= 0x40 ? numSampled + (sel & 0x3f) + 1 : sel;
      }
      // Player gate (SunTronicPlayer.getNextNote:370-371): a pitch byte fires a
      // note-on ONLY when a select has been staged (`stagedSel != 0`). Because a
      // select byte in 0x01..0x7f always maps to a non-zero instrument, that gate
      // is exactly `curInstr != 0` here. A pitch byte with no instrument ever
      // staged sets the Paula period only (silent glide target) — the player does
      // NOT retrigger, so the grid must NOT show a note there (that was a phantom
      // "ghost note"). The LAST qualifying note wins: every pitch byte of a group fires
      // on the same player step and each note-on replaces the voice's instrument, so the
      // note that sounds is the last one (mic-0001 voice 3 row 57: four retriggers of one
      // pitch on instruments 1,2,1,2 sound instrument 2).
      if (curInstr !== 0) {
        // Pitch decode MUST mirror the player byte-for-byte (SunTronicPlayer
        // getNextNote:364 `u8(~d0 - v.transpose)`): the 68k does `MOVE.B`, so the
        // transpose subtraction wraps to 8 bits BEFORE the pitch-table lookup.
        // Masking `~b` first and subtracting after (the old `((~b)&0xff)-transpose`)
        // leaves a negative operand at transpose underflow, which sunPitchToNote
        // maps to a VALID note where the real replayer wraps out of range and
        // sounds nothing — a phantom "ghost note" (comming0 ch0, tank-special
        // ch1/ch3). Wrap-then-lookup makes the grid show exactly what plays.
        cell.note = sunPitchToNote((~b - transpose) & 0xff);
        cell.instrument = curInstr;
      }
      pos += len;
      continue;
    }

    if (b === 0x94) {
      // setPitchNoRetrig (player controlOpcode 0x94, SunTronicPlayer.ts:452-454):
      // sets the Paula pitch WITHOUT retriggering the instrument — the player
      // fires NO note-on. So this is a pure glide EFFECT, never a note column;
      // emitting a note here produced a phantom "ghost note" the player never
      // plays. Carry the raw pitch byte verbatim as the effTyp-3 (glide) param so
      // encodeSunGroup reconstructs the exact [0x94, argByte] with no note byte.
      if (len >= 2) {
        const argByte = h1[pos + 1];
        // Use pushFx so the glide lands in the next free slot and does not
        // clobber any prior effect already written to slot 0.
        pushFx(3, argByte);
      }
      pos += len;
      continue;
    }

    if (b >= 0x01 && b <= 0x7f) {
      // Instrument-select byte alone (no note).
      curInstr = b >= 0x40 ? numSampled + (b & 0x3f) + 1 : b;
      pos += len;
      continue;
    }

    // Control opcode range: 0x8b..0x9c (0x97 = 151 is already within this range).
    if (b >= 0x8b && b <= 0x9c) {
      const def = SUN_EFFECT_BY_OP.get(b);
      if (def) {
        // Slice the arg bytes (everything after the opcode byte).
        const argCount = len - 1;
        const argBytes: number[] = [];
        const readEnd = Math.min(h1.length, limit);
        for (let i = 1; i <= argCount; i++) {
          argBytes.push(pos + i < readEnd ? h1[pos + i] : 0);
        }

        const { effTyp, param } = def.decode(argBytes);
        pushFx(effTyp, param);

        // 0x9a with 2 arg bytes (volSlideRateFromStream variant): also emit the
        // rate as a sibling volSlideRate column.
        if (b === 0x9a && argBytes.length === 2) {
          pushFx(SUN_FX.volSlideRate, argBytes[1]);
        }
      }
      pos += len;
      continue;
    }

    // Unknown byte: consume one byte (mirrors sunCommandLen's default:1).
    pos += len;
  }

  // Capture exact source bytes for byte-exact round-trip (sunRaw carrier).
  cell.sunRaw = Array.from(h1.subarray(groupStart, Math.min(pos, limit)));

  return { cell, nextPos: pos, curInstr };
}

// ---------------------------------------------------------------------------
// encodeSunGroup — display cell → group bytes
// ---------------------------------------------------------------------------

export { noteToSunPitch };

/**
 * FX columns in TrackerCell order (slot 0→5).
 * Returns {effTyp, param} for each occupied slot (effTyp > 0).
 */
function fxColumns(cell: TrackerCell): Array<{ effTyp: number; param: number }> {
  return [
    { effTyp: cell.effTyp  ?? 0, param: cell.eff  ?? 0 },
    { effTyp: cell.effTyp2 ?? 0, param: cell.eff2 ?? 0 },
    { effTyp: cell.effTyp3 ?? 0, param: cell.eff3 ?? 0 },
    { effTyp: cell.effTyp4 ?? 0, param: cell.eff4 ?? 0 },
    { effTyp: cell.effTyp5 ?? 0, param: cell.eff5 ?? 0 },
    { effTyp: cell.effTyp6 ?? 0, param: cell.eff6 ?? 0 },
  ].filter(c => c.effTyp !== 0);
}

/**
 * Encode one SunTronic V1.3 grammar group from a display TrackerCell.
 *
 * **Verbatim path:** if `cell.sunRaw` is present AND re-decoding it with the
 * same `transpose`/`curInstr`/`numSampled`/`widths` produces display fields
 * that match `cell` (note, instrument, effTyp1-6 / eff1-6), the raw bytes are
 * returned unchanged — preserving the exact byte sequence from the original
 * file.
 *
 * **Re-encode path:** FX opcodes (column order, via sunEncodeEffect, with
 * effTyp-40 rate paired onto 0x9a) → note byte (+select byte) → 0x00.
 *
 * @param cell       Display cell to encode (may carry a sunRaw carrier).
 * @param transpose  Per-voice per-position transpose (must match the decode call).
 * @param curInstr   Running instrument cursor (caller maintains across groups,
 *                   mirrors decodeSunGroup's curInstr param).
 * @param numSampled Number of sampled instruments in this module.
 * @param widths     Variant-dependent operand widths.
 * @returns          Array of bytes for this grammar group (includes terminator).
 */
export function encodeSunGroup(
  cell: TrackerCell,
  transpose: number,
  curInstr: number,
  numSampled: number,
  widths: SunCmdWidths,
): number[] {
  // -------------------------------------------------------------------------
  // Verbatim path: re-decode sunRaw and compare display fields.
  // -------------------------------------------------------------------------
  if (cell.sunRaw && cell.sunRaw.length > 0) {
    const raw = new Uint8Array(cell.sunRaw);
    const redecoded = decodeSunGroup(raw, 0, transpose, curInstr, numSampled, widths, raw.length).cell;

    const fieldsMatch =
      redecoded.note       === cell.note       &&
      redecoded.instrument === cell.instrument &&
      (redecoded.effTyp  ?? 0) === (cell.effTyp  ?? 0) && (redecoded.eff  ?? 0) === (cell.eff  ?? 0) &&
      (redecoded.effTyp2 ?? 0) === (cell.effTyp2 ?? 0) && (redecoded.eff2 ?? 0) === (cell.eff2 ?? 0) &&
      (redecoded.effTyp3 ?? 0) === (cell.effTyp3 ?? 0) && (redecoded.eff3 ?? 0) === (cell.eff3 ?? 0) &&
      (redecoded.effTyp4 ?? 0) === (cell.effTyp4 ?? 0) && (redecoded.eff4 ?? 0) === (cell.eff4 ?? 0) &&
      (redecoded.effTyp5 ?? 0) === (cell.effTyp5 ?? 0) && (redecoded.eff5 ?? 0) === (cell.eff5 ?? 0) &&
      (redecoded.effTyp6 ?? 0) === (cell.effTyp6 ?? 0) && (redecoded.eff6 ?? 0) === (cell.eff6 ?? 0);

    if (fieldsMatch) {
      return [...cell.sunRaw];
    }
  }

  // -------------------------------------------------------------------------
  // Re-encode path: emit FX opcodes → note (+select) → 0x00 terminator.
  // -------------------------------------------------------------------------
  const out: number[] = [];

  // Gather all FX slots.
  const cols = fxColumns(cell);

  // Emit FX opcodes in column order (slot 0→5).
  // volSlideRate has no independent opcode — it is paired onto the preceding
  // 0x9a when widths.volSlideRateFromStream is true.
  for (const col of cols) {
    if (col.effTyp === SUN_FX.volSlideRate) {
      // No standalone opcode for rate — handled as 0x9a second byte above.
      continue;
    }

    const enc = sunEncodeEffect(col.effTyp, col.param, widths);
    if (!enc) continue; // unknown / unencodable

    if (enc.op === 0x9a && widths.volSlideRateFromStream) {
      // Pair with the volSlideRate sibling: find the first such column.
      const rateSibling = cols.find(c => c.effTyp === SUN_FX.volSlideRate);
      out.push(enc.op);
      out.push(...enc.argBytes); // amount byte
      // Always two bytes: this player reads the next byte as the rate, so a missing one swallows the
      // note. Without a rate column, 1 = the rate the one-byte player variant has fixed in code.
      out.push((rateSibling?.param ?? 1) & 0xff);
    } else {
      out.push(enc.op);
      out.push(...enc.argBytes);
    }
  }

  // Emit note byte (+ optional instrument-select byte).
  // A 0x94 glide (effTyp 3) is an effect and never carries the cell's note, so a note typed on a
  // glide row needs its own byte.
  if (cell.note) {
    const tablePitch = noteToSunPitch(cell.note);
    const pitch = tablePitch < 0 ? -1 : tablePitch + transpose;
    if (pitch < 0 || pitch > 71) {
      throw new Error(
        `encodeSunGroup: note ${cell.note} at transpose ${transpose} is unrepresentable ` +
        `in SunTronic's note range (raw ${pitch} is outside 0..71; ` +
        `byte would be 0x${((~pitch) & 0xff).toString(16).toUpperCase().padStart(2, '0')} < 0xB8)`,
      );
    }
    const noteByte = (~pitch) & 0xff;
    out.push(noteByte);
  }

  // Emit instrument select only when instrument changed from the running cursor.
  if (cell.note) {
    const id = cell.instrument ?? 0;
    if (id > 0 && id !== curInstr) {
      const sel = id > numSampled ? (0x40 | (id - numSampled - 1)) : id;
      out.push(sel);
    }
  }

  // Terminator.
  out.push(0x00);

  return out;
}

// ---------------------------------------------------------------------------
// patchSunGroup — change only the edited part of a group's bytes
// ---------------------------------------------------------------------------

/** The fields an edit changes; everything absent keeps its bytes. */
export interface SunGroupEdit {
  /** The typed note at transpose 0; 0 clears it. */
  note?: number;
  /** Instrument number; 0 = none on this row. */
  instrument?: number;
  /** Effect slot (0-based) → its new command; effTyp 0 clears it. */
  fx?: Map<number, { effTyp: number; param: number }>;
}

/**
 * Apply an edit to a group's own bytes. A cell shows one note and one instrument, but a group may hold more: several
 * notes, a select after the sounding note that the next row's bare note plays. Re-encoding from the cell drops those;
 * this keeps every byte the edit does not name.
 *
 * Returns undefined when the bytes cannot carry the edit (no note and no select to place a note at, a command that has
 * no opcode, a truncated group): the caller then re-encodes from the cell.
 */
export function patchSunGroup(
  raw: readonly number[],
  edit: SunGroupEdit,
  numSampled: number,
  widths: SunCmdWidths,
): number[] | undefined {
  type Token = { kind: 'note' | 'select' | 'fx' | 'other'; bytes: number[]; slots: Array<{ effTyp: number; param: number }> };
  const src = Uint8Array.from(raw);
  let tokens: Token[] = [];
  let terminated = false;
  for (let pos = 0; pos < src.length;) {
    const b = src[pos];
    const len = sunCommandLen(src, pos, widths);
    if (pos + len > src.length) return undefined;
    const bytes = Array.from(src.subarray(pos, pos + len));
    pos += len;
    if (b === 0x00) { terminated = true; break; }
    if (b >= 0xb8) {
      tokens.push({ kind: 'note', bytes, slots: [] });
      continue;
    }
    if (b <= 0x7f) {
      tokens.push({ kind: 'select', bytes, slots: [] });
      continue;
    }
    const slots = fxColumns(decodeSunGroup(Uint8Array.from([...bytes, 0]), 0, 0, 0, numSampled, widths).cell);
    tokens.push({ kind: slots.length > 0 ? 'fx' : 'other', bytes, slots });
  }

  if (edit.fx && edit.fx.size > 0) {
    const encode = (at: { effTyp: number; param: number }, rate?: { effTyp: number; param: number }): Token | undefined => {
      const enc = sunEncodeEffect(at.effTyp, at.param, widths);
      if (!enc) return undefined;
      const bytes = [enc.op, ...enc.argBytes];
      if (enc.op === 0x9a && widths.volSlideRateFromStream) {
        // This player always reads a rate byte; 1 is the rate the other variant has fixed in code.
        bytes.push((rate?.effTyp === SUN_FX.volSlideRate ? rate.param : 1) & 0xff);
      }
      return { kind: 'fx', bytes, slots: [] };
    };
    const kept: Token[] = [];
    let slot = 0;
    for (const token of tokens) {
      const first = slot;
      slot += token.slots.length;
      if (!token.slots.some((_, i) => edit.fx!.has(first + i))) { kept.push(token); continue; }
      const [at, rate] = token.slots.map((s, i) => edit.fx!.get(first + i) ?? s);
      if (at.effTyp === 0) continue;
      const patched = encode(at, rate);
      if (!patched) return undefined;
      kept.push(patched);
    }
    const added: Token[] = [];
    for (const [s, fx] of [...edit.fx].sort((a, b) => a[0] - b[0])) {
      // A slide rate is the second byte of the volume slide before it, never a command of its own.
      if (s < slot || fx.effTyp === 0 || fx.effTyp === SUN_FX.volSlideRate) continue;
      const token = encode(fx, edit.fx.get(s + 1));
      if (!token) return undefined;
      added.push(token);
    }
    kept.splice(kept.map((t) => t.kind).lastIndexOf('fx') + 1, 0, ...added);
    tokens = kept;
  }

  const lastNote = () => tokens.map((t) => t.kind).lastIndexOf('note');
  if (edit.note !== undefined) {
    if (edit.note === 0) {
      // The selects stay: a later bare note plays the instrument they stage.
      tokens = tokens.flatMap((t) => (t.kind !== 'note' ? [t]
        : t.bytes.length > 1 ? [{ kind: 'select' as const, bytes: t.bytes.slice(1), slots: [] }] : []));
    } else {
      const noteByte = ~nearestSunPitch(edit.note) & 0xff;
      const at = lastNote();
      if (at >= 0) {
        const old = tokens[at].bytes;
        if (sunPitchToNote(~old[0] & 0xff) !== edit.note) tokens[at] = { ...tokens[at], bytes: [noteByte, ...old.slice(1)] };
      } else if (tokens.some((t) => t.kind === 'select')) {
        tokens.push({ kind: 'note', bytes: [noteByte], slots: [] });
      } else return undefined;
    }
  }

  const at = lastNote();
  // An instrument on a row without a note has no meaning in the grid and would change the rows below: left alone.
  if (edit.instrument !== undefined && at >= 0) {
    const id = edit.instrument;
    const select = id > numSampled ? 0x40 | (id - numSampled - 1) : id;
    let before = at - 1;
    while (before >= 0 && tokens[before].kind !== 'note' && tokens[before].kind !== 'select') before--;
    if (tokens[at].bytes.length === 1 && before >= 0 && tokens[before].kind === 'select') {
      if (id > 0) tokens[before] = { ...tokens[before], bytes: [select] };
      else tokens.splice(before, 1);
    } else {
      const note = tokens[at].bytes[0];
      tokens[at] = { ...tokens[at], bytes: id > 0 ? [note, select] : [note] };
    }
  }

  // The bytes must read back as edited, or the caller re-encodes.
  const bytes = tokens.flatMap((t) => t.bytes);
  if (terminated) bytes.push(0x00);
  const back = decodeSunGroup(Uint8Array.from(bytes), 0, 0, 1, numSampled, widths, bytes.length).cell;
  if (edit.note !== undefined && back.note !== (edit.note === 0 ? 0 : sunPitchToNote(nearestSunPitch(edit.note)))) return undefined;
  if (edit.instrument && at >= 0 && back.instrument !== edit.instrument) return undefined;
  const shown = fxColumns(back);
  for (const fx of edit.fx?.values() ?? []) {
    if (fx.effTyp !== 0 && !shown.some((c) => c.effTyp === fx.effTyp && c.param === fx.param)) return undefined;
  }
  return bytes;
}
