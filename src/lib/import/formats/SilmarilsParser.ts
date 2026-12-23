/**
 * SilmarilsParser.ts — Silmarils Amiga music format (3-voice MIDI clone)
 *
 * Used in Silmarils games from "Targhan" to "Ishar I" (ECS), 1989-92.
 * 3-voice format with built-in sample depacking routine.
 *
 * Some modules use an external "main file" (Boston Bomb Club: MOK.BostonBombClub + _??? suffix).
 *
 * UADE eagleplayer.conf: Silmarils  prefixes=mok
 *
 * One subsong per music block (the player's own count); the song's script, run with the subsong's number, names the block.
 * The grid is that block's command stream (third-party/nuade/players/silmarils/sil_music.c): one pattern, one row per wait byte (it lasts what the player counts that wait down in: layout rowTicks), a Note command's note byte is the editable cell. Waits, volumes, Select
 * and Tail commands stay carrier bytes. A note's instrument is the slot the voice's last Select command chose, plus 1; the
 * song's script names each slot's sample and note base (silmarilsScript.ts).
 */

import type { TrackerSong, TrackerFormat } from '@/engine/TrackerReplayer';
import type { InstrumentConfig, Pattern, TrackerCell } from '@/types';
import type { UADEPatternLayout } from '@/engine/uade/UADEPatternEncoder';
import { encodeSilmarilsCell, decodeSilmarilsCell } from '@/engine/uade/encoders/SilmarilsEncoder';
import { AMIGA_RATE_AT_C2, createSamplerInstrument } from './AmigaUtils';
import { SIL_SLOTS, readSilmarilsSubsong, silmarilsMusicBlocks } from './silmarilsScript';
import { tempoForRowMs } from '../rowTempo';
import { fileSubsongsField, type FileSubsongs } from '../fileSubsongs';

export function isSilmarilsFormat(_buffer: ArrayBuffer | Uint8Array, filename?: string): boolean {
  if (filename) {
    const base = (filename.split('/').pop() ?? '').toLowerCase();
    if (base.startsWith('mok.') || base.endsWith('.mok')) return true;
  }
  return false;
}

const NUM_CH = 3;
const BLOCK_HEADER = 0x10;
const MAX_BLOCKS = 4096;
const u16 = (b: Uint8Array, o: number) => (b[o] << 8) | b[o + 1];
const u32 = (b: Uint8Array, o: number) => ((b[o] << 24) | (b[o + 1] << 16) | (b[o + 2] << 8) | b[o + 3]) >>> 0;

/** The player's timer interrupt: 0xCD0 counts of the PAL CIA clock (SIL_TICK_LENGTH). */
const TICK_MS = 1000 * 0xCD0 / 709379;

/**
 * One row of a music block, per voice: the file offset of the note byte and the instrument slot it plays, each -1 for none.
 * `wait`: the units of the wait byte that closes the row, -1 when no wait does (the next row starts on the same tick).
 */
interface StreamRow { at: number[]; slot: number[]; wait: number }
type Stream = StreamRow[];

/** The command a byte behind 0xFF introduces (decode_command); 0xFF itself is the end command. */
const commandOf = (byte: number) => (byte === 0xFF ? 0 : byte & 0x3F);

/**
 * Two songs come with their last music block one byte short: its end command 0xFF 0x00 has lost the 0x00. The player knows
 * them by a long in the file and writes the 0x00 when it starts a subsong (sil_patch_find).
 */
const CUT_ENDS = [{ at: 0x3E78, mark: 0x9BFF020A }, { at: 0x3410, mark: 0xCFFF020A }];
const endIsCut = (buf: Uint8Array, end: number) => CUT_ENDS.some(({ at, mark }) => end === at + 2 && at + 4 <= buf.length && u32(buf, at) === mark);

/** Walk one command stream (run_batch): 0xFF + command introduces, a byte below 0x80 repeats, from 0x80 a wait. */
function readStream(buf: Uint8Array, start: number, end: number): Stream | null {
  const rows: Stream = [];
  const selected = [-1, -1, -1];
  const emptyRow = (): StreamRow => ({ at: [-1, -1, -1], slot: [-1, -1, -1], wait: -1 });
  let cur = emptyRow();
  let used = false;
  const flush = () => { rows.push(cur); cur = emptyRow(); used = false; };
  let pos = start;
  let command = -1;
  let ch = 0;
  while (pos < end) {
    const byte = buf[pos++];
    if (byte >= 0x80 && byte !== 0xFF) { cur.wait = byte - 0x80; flush(); continue; }
    if (byte === 0xFF) {
      if (pos >= end && !endIsCut(buf, end)) return null;
      const c = pos >= end ? 0 : buf[pos++];
      command = commandOf(c);
      ch = c >> 6;
    } else {
      pos--;
    }
    if (command === 0) { if (used) flush(); return rows.length > 0 ? rows : null; }
    if (ch >= NUM_CH) return null;
    if (command === 1) {
      if (pos + 2 > end) return null;
      if (cur.at[ch] >= 0) flush();
      cur.at[ch] = pos;
      cur.slot[ch] = selected[ch];
      used = true;
      pos += 2;
    } else if (command === 2) {
      if (pos >= end || buf[pos] >= SIL_SLOTS) return null;
      selected[ch] = buf[pos++];
    } else if (command !== 3) {
      return null;
    }
  }
  return null;
}

/** The container (sil_container_parse): the form at +4 (0 or 6 prefix), the header, the block table. */
function readContainer(buf: Uint8Array): { base: number; blocks: Array<{ entry: number; block: number }> } | null {
  const base = u16(buf, 4) === 0x16 ? 0 : u16(buf, 4 + 6) === 0x16 ? 6 : -1;
  if (base < 0 || buf.length < base + 0x12) return null;
  const header = base + u32(buf, base + 0xE);
  if (header + 0x12 > buf.length || u32(buf, header) !== 0x58) return null;
  const table = header + 0x58;
  const blocks: Array<{ entry: number; block: number }> = [];
  for (let i = 0; i < MAX_BLOCKS; i++) {
    const entry = table + 4 * i;
    if (entry + 4 > buf.length) return null;
    const off = u32(buf, entry);
    if (off === 0 || off >>> 24) break;
    const block = entry + off;
    if (block + BLOCK_HEADER > buf.length) return null;
    blocks.push({ entry, block });
  }
  return { base, blocks };
}

/** The subsongs the player offers: one per music block. 0 when the file is no Silmarils song. */
export function silmarilsSubsongCount(buf: Uint8Array): number {
  return silmarilsMusicBlocks(buf, (readContainer(buf)?.blocks ?? []).map((b) => b.block)).length;
}

/** Does the subsong's stream hold a note? */
export function silmarilsSubsongAudible(buf: Uint8Array, subsong: number): boolean {
  const container = readContainer(buf);
  const start = container && readSilmarilsSubsong(buf, container.base, container.blocks.map((b) => b.block), subsong);
  return !!start && !!blockRows(buf, start.block)?.some((row) => row.at.some((at) => at >= 0));
}

const blockEnd = (buf: Uint8Array, block: number) => Math.min(buf.length, block + u32(buf, block + 2));
const blockRows = (buf: Uint8Array, block: number) => readStream(buf, block + 6, blockEnd(buf, block));

/** Ticks a row lasts (sil_music_tick): the wait counts down from units * 256 and is over on the tick that finds at most one rate left. */
const ticksOf = (row: StreamRow, rate: number) => (row.wait < 0 ? 0 : Math.max(1, Math.ceil(row.wait * 256 / rate)));

/** The length most rows with a note have: what the speed and tempo shown stand for. */
function usualRowTicks(rows: Stream, ticks: readonly number[]): number {
  const counts = new Map<number, number>();
  rows.forEach((row, r) => { if (ticks[r] > 0 && row.at.some((at) => at >= 0)) counts.set(ticks[r], (counts.get(ticks[r]) ?? 0) + 1); });
  return [...counts].sort((a, b) => b[1] - a[1] || a[0] - b[0])[0]?.[0] ?? 0;
}

/**
 * A note on an empty row: a Note command for the voice goes in at the end of the row (before the wait, the same-voice
 * note or the end command that closes it), with the volume of the voice's last note. The running command the stream
 * had there is re-sent before the next repeat byte, so the bytes behind keep their meaning. The grown block is copied
 * to the file end (even address) and its table entry (`entry`, a file offset) repointed; no other block moves.
 */
function insertSilmarilsNote(buf: Uint8Array, entry: number, row: number, channel: number, cell: TrackerCell): Uint8Array | null {
  if (channel >= NUM_CH) return null;
  const b = { entry, block: entry + u32(buf, entry) };
  const noteByte = encodeSilmarilsCell({ ...cell, period: undefined })[0];
  if (decodeSilmarilsCell(new Uint8Array([noteByte])).note !== cell.note) return null;
  const size = u32(buf, b.block + 2);
  const end = blockEnd(buf, b.block);
  const cut = endIsCut(buf, end);

  // Re-walk the stream as readStream does, up to the byte that closes `row`.
  let r = 0;
  let cur = [-1, -1, -1];
  let pos = b.block + 6;
  let command = -1;
  let ch = 0;
  let volume = -1;
  let anyVolume = -1;
  let at = -1;
  let runAt = { command: -1, ch: 0 };
  while (pos < end && at < 0) {
    const here = pos;
    const byte = buf[pos++];
    if (byte >= 0x80 && byte !== 0xFF) {
      if (r === row) at = here; else { r++; cur = [-1, -1, -1]; }
      continue;
    }
    const prev = { command, ch };
    if (byte === 0xFF) { const c = pos >= end ? 0 : buf[pos]; command = commandOf(c); ch = c >> 6; pos++; } else pos--;
    if (command === 0) { if (r === row) { at = here; runAt = prev; } break; }
    if (command === 1) {
      if (cur[ch] >= 0) {
        if (r === row) { at = here; runAt = prev; break; }
        r++; cur = [-1, -1, -1];
      }
      cur[ch] = pos;
      anyVolume = buf[pos + 1];
      if (ch === channel) volume = buf[pos + 1];
      pos += 2;
    } else if (command === 2) pos += 1;
    else if (command !== 3) return null;
    if (at < 0) runAt = { command, ch };
  }
  if (at < 0 || cur[channel] >= 0) return null;
  // shortcut: 0x40 when the block has no note at all, read the instrument default if such a block turns up.
  const vol = volume >= 0 ? volume : anyVolume >= 0 ? anyVolume : 0x40;

  // The next non-wait byte behind the insert: a repeat byte there needs the old running command back.
  let next = at;
  while (next < end && buf[next] >= 0x80 && buf[next] !== 0xFF) next++;
  const restore = next < end && buf[next] < 0x80 && (runAt.command === 1 || runAt.command === 2)
    ? [0xFF, (runAt.ch << 6) | runAt.command] : [];

  const note = [0xFF, (channel << 6) | 1, noteByte, vol];
  // A block whose end command the player completes in place gets its 0x00 here: the copy is out of the patch's reach.
  const grown = new Uint8Array(size + note.length + restore.length + (cut ? 1 : 0));
  const rel = (o: number) => o - b.block;
  grown.set(buf.subarray(b.block, at), 0);
  grown.set(note, rel(at));
  grown.set(buf.subarray(at, next), rel(at) + note.length);
  grown.set(restore, rel(next) + note.length);
  grown.set(buf.subarray(next, b.block + size), rel(next) + note.length + restore.length);
  const g = grown.length;
  grown[2] = g >>> 24; grown[3] = (g >>> 16) & 0xFF; grown[4] = (g >>> 8) & 0xFF; grown[5] = g & 0xFF;

  const addr = buf.length + (buf.length & 1);
  const offset = addr - b.entry;
  if (offset >>> 24) return null;
  const out = new Uint8Array(addr + g);
  out.set(buf, 0);
  out.set(grown, addr);
  out[b.entry] = offset >>> 24; out[b.entry + 1] = (offset >>> 16) & 0xFF; out[b.entry + 2] = (offset >>> 8) & 0xFF; out[b.entry + 3] = offset & 0xFF;
  return out;
}

/** @param tunes  The file's subsongs and the one to draw (0-based); absent, the first. */
export function parseSilmarilsFile(buffer: ArrayBuffer, filename: string, tunes?: FileSubsongs): TrackerSong {
  const buf = new Uint8Array(buffer);
  const baseName = filename.split('/').pop() ?? filename;
  const moduleName = baseName.replace(/^mok\./i, '').replace(/\.mok$/i, '') || baseName;
  const container = readContainer(buf);
  const start = container && readSilmarilsSubsong(buf, container.base, container.blocks.map((b) => b.block), tunes?.current ?? 0);
  const rows = start && blockRows(buf, start.block);
  if (!container || !start || !rows) throw new Error('Silmarils: the subsong names no readable music block');
  const { slots } = start;
  const streams = [rows];
  const rowTicks = [rows.map((row) => ticksOf(row, start.rate))];
  // The player finds a skipped stream by its distance from the block before it, so that one stays where it is.
  const entry = start.skipped ? undefined : container.blocks.find((b) => b.block === start.block)?.entry;
  const usual = usualRowTicks(rows, rowTicks[0]);
  const tempo = usual ? tempoForRowMs(usual * TICK_MS) : { speed: 6, bpm: 125 };

  const empty = { note: 0, instrument: 0, volume: 0, effTyp: 0, eff: 0, effTyp2: 0, eff2: 0 };
  const patterns: Pattern[] = streams.map((rows, k) => ({
    id: `pattern-${k}`,
    name: `Pattern ${k}`,
    length: rows.length,
    channels: Array.from({ length: NUM_CH }, (_, c) => ({
      id: `channel-${c}`, name: `Voice ${c + 1}`, muted: false, solo: false, collapsed: false, volume: 100,
      pan: c === 0 ? -50 : c === 1 ? 0 : 50, instrumentId: null, color: null,
      rows: rows.map(({ at, slot }) => (at[c] < 0 ? empty : { ...decodeSilmarilsCell(buf.subarray(at[c], at[c] + 1)), instrument: slot[c] + 1 })),
    })),
    importMetadata: {
      sourceFormat: 'MOD' as const, sourceFile: filename, importedAt: new Date().toISOString(),
      originalChannelCount: NUM_CH, originalPatternCount: streams.length, originalInstrumentCount: slots?.size ?? 0,
    },
  }));

  // A slot the notes select but this file has no sample for (a song whose samples are in a main file) stays an empty instrument.
  const used = streams.flatMap((rows) => rows.flatMap((r) => r.slot)).filter((s) => s >= 0);
  const instruments = [...new Set([...(slots?.keys() ?? []), ...used])].sort((a, b) => a - b).map((slot): InstrumentConfig => {
    const sample = slots?.get(slot);
    return sample
      ? createSamplerInstrument(slot + 1, '', sample.pcm, 64, AMIGA_RATE_AT_C2, sample.loopStart, sample.loopEnd)
      : { id: slot + 1, name: '', type: 'synth', synthType: 'Synth', effects: [], volume: 0, pan: 0 } as InstrumentConfig;
  });
  const transposed = [...(slots?.values() ?? [])].some((s) => s.noteBase !== 0);

  return {
    name: `${moduleName} [Silmarils]`,
    format: 'MOD' as TrackerFormat,
    patterns, instruments,
    songPositions: patterns.map((_, k) => k), songLength: patterns.length, restartPosition: 0,
    numChannels: NUM_CH, initialSpeed: tempo.speed, initialBPM: tempo.bpm, linearPeriods: false,
    uadeEditableFileData: buffer.slice(0) as ArrayBuffer, uadeEditableFileName: filename,
    uadePatternLayout: {
      formatId: 'silmarils',
      patternDataFileOffset: 0,
      bytesPerCell: 1,
      rowsPerPattern: Math.max(1, ...streams.map((s) => s.length)),
      numChannels: NUM_CH,
      numPatterns: streams.length,
      moduleSize: buffer.byteLength,
      encodeCell: encodeSilmarilsCell,
      encodeOverStored: true,
      decodeCell: decodeSilmarilsCell,
      getCellFileOffset: (p, r, c) => streams[p]?.[r]?.at[c] ?? -1,
      ...(transposed ? { playTranspose: (p: number, r: number, c: number) => ((slots?.get(streams[p]?.[r]?.slot[c] ?? -1)?.noteBase ?? 0) << 16) >> 16 } : {}),
      insertNote: (b, _pattern, r, c, cell) => (entry === undefined ? null : insertSilmarilsNote(b, entry, r, c, cell)),
      rowTicks,
    } satisfies UADEPatternLayout,
    ...(tunes ? fileSubsongsField(tunes) : {}),
  };
}
