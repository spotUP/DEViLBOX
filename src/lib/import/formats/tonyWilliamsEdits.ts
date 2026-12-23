/**
 * tonyWilliamsEdits.ts - write grid cell edits back into the Tony Williams stream bytes.
 * Same-length edits patch a note byte, a D0 instrument byte, a duration/volume/envelope command
 * byte, or the one operand byte of transpose/slide/vibrato/envelope-params. Clearing an effect cell
 * deletes its command and filling an empty effect slot inserts duration/volume/arpeggio/transpose
 * before the tick's first command; those length changes go through tonyWilliamsRelocate.ts, which
 * moves the tail and patches every pointer (or refuses, keeping only the same-length edits).
 * An edit that cannot be written comes back as a warning.
 */
import type { Pattern } from '@/types';
import { buildTwGrid, TW_NOTE_BASE, TW_ROWS_PER_PATTERN, type TwSource } from './tonyWilliamsGrid';
import { TW_FX } from './tonyWilliamsEffectGlyphs';
import { twAdvancesTime, twEndsBlock, twInstrLo, walkTonyWilliams, type TwWalk } from './tonyWilliamsWalk';
import { relocateTonyWilliams, type TwSplice } from './tonyWilliamsRelocate';

type Cell = Record<string, number | undefined>;

function cellOf(patterns: Pattern[], s: TwSource): Cell | null {
  return (patterns[s.pattern]?.channels[s.channel]?.rows[s.row] as unknown as Cell | undefined) ?? null;
}

/** The same-length and length-changing edits, then each note typed on a row no note starts on (addNote). */
export function applyTwGridEdits(original: Uint8Array, walk: TwWalk, patterns: Pattern[], song = 0): { data: Uint8Array; warnings: string[] } {
  const r = applyTwStreamEdits(original, walk, patterns);
  const grid = buildTwGrid(walk);
  if (patterns.length !== grid.patterns.length) return r;
  const hasNote = new Set(grid.sources.filter((s) => s.kind === 'note').map((s) => `${s.pattern}/${s.channel}/${s.row}`));
  patterns.forEach((pat, p) => pat.channels.forEach((ch, c) => ch.rows.forEach((cell, row) => {
    if (c >= walk.channels || (cell.note ?? 0) < 1 || (cell.note ?? 0) >= 97 || hasNote.has(`${p}/${c}/${row}`)) return;
    if ((grid.patterns[p]?.channels[c]?.rows[row]?.note ?? 0) !== 0) return;
    r.data = addNote(r.data, { pattern: p, channel: c, row, note: cell.note, instrument: cell.instrument ?? 0 }, r.warnings, song);
  })));
  return r;
}

interface Add { pattern: number; channel: number; row: number; note: number; instrument: number }

/**
 * A note on a row inside a held note or rest. The covering command (it waits the sticky duration D) is cut at the row:
 * duration d1 goes before it, then after it duration D - d1, the new note and duration D again, so every later note
 * keeps its timing. Everything after moves through tonyWilliamsRelocate.ts. Unless the reloaded song has the same
 * length and the cell reads back as the note, nothing is written.
 */
function addNote(file: Uint8Array, a: Add, warnings: string[], song: number): Uint8Array {
  const where = `pattern ${a.pattern} channel ${a.channel + 1} row ${a.row}`;
  const refuse = (why: string): Uint8Array => { warnings.push(`${where}: ${why}; the note was not written.`); return file; };
  const walk = walkTonyWilliams(file, song);
  if (!walk) return refuse('the stream could not be walked');
  if (walk.info.dialect === 2) return refuse('the Generation 2 driver has no relocation');
  // the Instrument command: D0-DF, or C0-DF where the player's dispatch has no D0 step
  const lo = twInstrLo(walk.info.dialect);
  const maxInstrument = 0xe0 - lo;
  const tick = a.pattern * TW_ROWS_PER_PATTERN + a.row;
  let dur = walk.info.startDur?.[a.channel] ?? 1;
  let instrument = 0;
  let cover: { e: (typeof walk.events)[number]; dur: number } | null = null;
  for (const e of walk.events) {
    if (e.channel !== a.channel) continue;
    const op = e.cmd.op;
    if (op >= 0xe0) dur = op - 0xdf;
    else if (op >= lo && op <= 0xdf) { if (!cover) instrument = op - lo + 1; }
    else if (twAdvancesTime(op, walk.info.op87, walk.info.cmds) && e.tick < tick && tick < e.tick + dur) cover = { e, dur };
  }
  if (!cover) return refuse('no note or rest is held across this row');
  const swap = a.instrument !== 0 && a.instrument !== instrument;
  if (swap && a.instrument > maxInstrument) return refuse(`instrument ${a.instrument} is outside 1..${maxInstrument}`);
  if (swap && instrument === 0) return refuse("no Instrument command is in force before this row, so the instrument the player starts the voice with (set in its compiled code, not named by any stream byte) cannot be restored after the new instrument; the corpus has no voice with a later Instrument command ahead of its next note either");
  // The next note start of the voice plays whatever Instrument command was last seen: restore the old one unless one already sits before it.
  let restore = swap;
  if (swap) {
    let seen = false;
    for (const e of walk.events) {
      if (e.channel !== a.channel) continue;
      if (e === cover.e) { seen = true; continue; }
      if (!seen) continue;
      const op = e.cmd.op;
      if (op >= lo && op <= 0xdf) { restore = false; break; }
      if (twAdvancesTime(op, walk.info.op87, walk.info.cmds)) break;
    }
  }
  const byte = a.note - TW_NOTE_BASE;
  if (a.note < TW_NOTE_BASE || byte < 0 || byte > 0x3f) return refuse(`note ${a.note} is outside the player's table`);
  const d1 = tick - cover.e.tick;
  const at = cover.e.cmd.offset;
  const r = relocateTonyWilliams(file, [
    { at, remove: 0, insert: Uint8Array.of(0xdf + d1) },
    { at: at + cover.e.cmd.length, remove: 0, insert: Uint8Array.from([0xdf + cover.dur - d1, ...(swap ? [lo + a.instrument - 1] : []), byte, ...(restore ? [lo + instrument - 1] : []), 0xdf + cover.dur]) },
  ]);
  if ('error' in r) return refuse(r.error);
  const w2 = walkTonyWilliams(r.data, song);
  const g1 = buildTwGrid(walk).patterns;
  const g2 = w2 ? buildTwGrid(w2).patterns : [];
  const got = g2[a.pattern]?.channels[a.channel]?.rows[a.row];
  const same = g2.length === g1.length && g1.every((pt, p) => pt.channels.every((ch, c) => ch.rows.every((x, r) => {
    const y = g2[p]?.channels[c]?.rows[r];
    if (p === a.pattern && c === a.channel && r === a.row) return true;
    // a restored Instrument command shows on the next note, which showed none before
    return !!y && y.note === x.note && (y.instrument === x.instrument || (swap && x.instrument === 0));
  })));
  if (!w2 || w2.ticks !== walk.ticks || got?.note !== a.note || (swap && got.instrument !== a.instrument) || !same) return refuse('the song did not read back as the note on this row');
  return r.data;
}

function applyTwStreamEdits(original: Uint8Array, walk: TwWalk, patterns: Pattern[]): { data: Uint8Array; warnings: string[] } {
  const data = new Uint8Array(original);
  const warnings: string[] = [];
  const grid = buildTwGrid(walk);
  if (patterns.length !== grid.patterns.length) {
    warnings.push(`Pattern count ${patterns.length} differs from the stream (${grid.patterns.length}); structure edits are not written.`);
    return { data, warnings };
  }
  const written = new Map<number, number>();
  const put = (offset: number, value: number, what: string): void => {
    const prev = written.get(offset);
    if (prev !== undefined && prev !== value) warnings.push(`${what}: shared block byte at 0x${offset.toString(16)} edited two ways; last edit kept.`);
    written.set(offset, value);
    data[offset] = value;
  };
  const splices: TwSplice[] = [];
  const have = new Set<string>();
  for (const s of grid.sources) {
    have.add(`${s.pattern}/${s.channel}/${s.row}/${s.kind === 'effect' ? s.slot : -1}`);
    const cell = cellOf(patterns, s);
    if (!cell) continue;
    const where = `pattern ${s.pattern} channel ${s.channel + 1} row ${s.row}`;
    if (s.kind === 'note') {
      const n = cell.note ?? 0;
      if (n === s.value) continue;
      const byte = n - TW_NOTE_BASE;
      if (n < TW_NOTE_BASE || byte < 0 || byte > 0x3f) warnings.push(`${where}: note ${n} is outside the player's table.`);
      else put(s.offset, byte, where);
    } else if (s.kind === 'instrument') {
      const i = cell.instrument ?? 0;
      if (i === s.value) continue;
      const max = s.op === 0 ? 256 : 0xe0 - s.op;
      if (i < 1 || i > max) warnings.push(`${where}: instrument ${i} is outside 1..${max}.`);
      else put(s.offset, s.op + i - 1, where);
    } else {
      const key = SLOT[s.slot];
      if (!key) continue;
      if ((cell[key[0]] ?? 0) === 0 && (cell[key[1]] ?? 0) === 0) {
        const cmd = walk.events.find((e) => e.cmd.offset === s.offset)?.cmd;
        if (!cmd || twAdvancesTime(cmd.op, walk.info.op87, walk.info.cmds) || twEndsBlock(cmd.op, walk.info.dialect, walk.info.cmds)) warnings.push(`${where}: this command cannot be removed.`);
        else splices.push({ at: cmd.offset, remove: cmd.length, insert: new Uint8Array(0) });
        continue;
      }
      if ((cell[key[0]] ?? 0) !== s.effTyp) { warnings.push(`${where}: effect changed kind; not written.`); continue; }
      const v = (cell[key[1]] ?? 0) & 0xff;
      if (v === s.value) continue;
      switch (s.effTyp) {
        case TW_FX.duration:
          if (v < 1 || v > 32) warnings.push(`${where}: duration ${v} is outside 1..32.`); else put(s.offset, 0xdf + v, where);
          break;
        // keep the command's high nibble: generation 2 has two volume forms (A0 bare, B0 with envelope operands)
        case TW_FX.volume: case TW_FX.envelope: case TW_FX.arpeggio: put(s.offset, (s.op & 0xf0) | (v & 15), where); break;
        case TW_FX.envelopeParams: case TW_FX.transpose: case TW_FX.slide: case TW_FX.vibrato:
          put(s.offset + 1, v, where); break;
        default: warnings.push(`${where}: this command is shown read-only.`);
      }
    }
  }
  // filled effect slots with no stream command: insert before the first command of that voice at that tick
  const first = new Map<string, number>();
  for (const e of walk.events) { const k = `${e.channel}/${e.tick}`; if (!first.has(k)) first.set(k, e.cmd.offset); }
  const ins = new Map<number, number[]>();
  patterns.forEach((pat, p) => pat.channels.forEach((ch, c) => ch.rows.forEach((row, r) => {
    const cell = row as unknown as Cell;
    SLOT.forEach(([tk, vk], slot) => {
      const typ = cell[tk] ?? 0;
      if (typ === 0 || have.has(`${p}/${c}/${r}/${slot}`)) return;
      const v = (cell[vk] ?? 0) & 0xff;
      const where = `pattern ${p} channel ${c + 1} row ${r}`;
      const at = first.get(`${c}/${p * TW_ROWS_PER_PATTERN + r}`);
      let bytes: number[] | null = null;
      if (typ === TW_FX.duration) bytes = v >= 1 && v <= 32 ? [0xdf + v] : null;
      // dialect 3 volume carries 3 envelope operand bytes the cell does not hold
      else if (typ === TW_FX.volume) bytes = walk.info.dialect === 3 ? null : [0xb0 | (v & 15)];
      else if (typ === TW_FX.arpeggio) bytes = [(walk.info.cmds?.get(0xb0)?.arpeggio ? 0xb0 : 0xa0) | (v & 15)];
      else if (typ === TW_FX.transpose) {
        // the player's transpose command from its handler table (chuckie egg 2: 0x89, future basketball-3: 0x88), else dialect 1 0x87
        const tr = walk.info.cmds ? [...walk.info.cmds].find(([, c]) => c.tr && c.len === 1)?.[0] : undefined;
        const op = tr ?? (walk.info.op87 === 'rest' ? undefined : 0x87);
        bytes = op === undefined ? null : [op, v];
      }
      if (at === undefined || !bytes) { warnings.push(`${where}: this effect cannot be added here.`); return; }
      ins.set(at, [...(ins.get(at) ?? []), ...bytes]);
    });
  })));
  for (const [at, bytes] of ins) splices.push({ at, remove: 0, insert: Uint8Array.from(bytes) });

  if (splices.length === 0) return { data, warnings };
  const clash = splices.some((a, i) => splices.some((x, j) => i !== j && x.at >= a.at && x.at < a.at + Math.max(a.remove, 1)));
  if (clash) { warnings.push('Length-changing edits overlap; they were not written.'); return { data, warnings }; }
  const r = relocateTonyWilliams(data, splices);
  if ('error' in r) { warnings.push(`Length-changing edits were not written (${r.error}).`); return { data, warnings }; }
  return { data: r.data, warnings };
}

const SLOT: Array<[string, string]> = [['effTyp', 'eff'], ['effTyp2', 'eff2'], ['effTyp3', 'eff3'], ['effTyp4', 'eff4'], ['effTyp5', 'eff5']];
