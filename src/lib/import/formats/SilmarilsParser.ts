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
 * The grid is the music blocks' command streams (third-party/nuade/players/silmarils/sil_music.c): one pattern per
 * music block, one row per wait byte, a Note command's note byte is the editable cell. Waits, volumes, Select
 * and Tail commands stay carrier bytes. A note's instrument is the slot the voice's last Select command chose, plus 1; the
 * song's script names each slot's sample and note base (silmarilsScript.ts).
 */

import type { TrackerSong, TrackerFormat } from '@/engine/TrackerReplayer';
import type { InstrumentConfig, Pattern, TrackerCell } from '@/types';
import type { UADEPatternLayout } from '@/engine/uade/UADEPatternEncoder';
import { encodeSilmarilsCell, decodeSilmarilsCell } from '@/engine/uade/encoders/SilmarilsEncoder';
import { AMIGA_RATE_AT_C2, createSamplerInstrument } from './AmigaUtils';
import { SIL_SLOTS, readSilmarilsSlots } from './silmarilsScript';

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

/** One row of a music block, per voice: the file offset of the note byte and the instrument slot it plays, each -1 for none. */
interface StreamRow { at: number[]; slot: number[] }
type Stream = StreamRow[];

/** Walk one command stream (run_batch): 0xFF + command introduces, a byte below 0x80 repeats, from 0x80 a wait. */
function readStream(buf: Uint8Array, start: number, end: number): Stream | null {
  const rows: Stream = [];
  const selected = [-1, -1, -1];
  const emptyRow = (): StreamRow => ({ at: [-1, -1, -1], slot: [-1, -1, -1] });
  let cur = emptyRow();
  let used = false;
  const flush = () => { rows.push(cur); cur = emptyRow(); used = false; };
  let pos = start;
  let command = -1;
  let ch = 0;
  while (pos < end) {
    const byte = buf[pos++];
    if (byte >= 0x80 && byte !== 0xFF) { flush(); continue; }
    if (byte === 0xFF) {
      if (pos >= end) return null;
      const c = buf[pos++];
      command = c & 0x3F;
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

function musicBlocks(buf: Uint8Array): Array<{ entry: number; block: number; rows: Stream }> {
  return (readContainer(buf)?.blocks ?? []).flatMap(({ entry, block }) => {
    if (u16(buf, block + 6) !== 0xFF02) return [];
    const rows = readStream(buf, block + 6, Math.min(buf.length, block + u32(buf, block + 2)));
    return rows ? [{ entry, block, rows }] : [];
  });
}

/**
 * A note on an empty row: a Note command for the voice goes in at the end of the row (before the wait, the same-voice
 * note or the end command that closes it), with the volume of the voice's last note. The running command the stream
 * had there is re-sent before the next repeat byte, so the bytes behind keep their meaning. The grown block is copied
 * to the file end (even address) and its table entry repointed; no other block moves.
 */
function insertSilmarilsNote(buf: Uint8Array, pattern: number, row: number, channel: number, cell: TrackerCell): Uint8Array | null {
  const b = musicBlocks(buf)[pattern];
  if (!b || channel >= NUM_CH) return null;
  const noteByte = encodeSilmarilsCell({ ...cell, period: undefined })[0];
  if (decodeSilmarilsCell(new Uint8Array([noteByte])).note !== cell.note) return null;
  const size = u32(buf, b.block + 2);
  const end = Math.min(buf.length, b.block + size);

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
    if (byte === 0xFF) { command = buf[pos] & 0x3F; ch = buf[pos] >> 6; pos++; } else pos--;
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
  const grown = new Uint8Array(size + note.length + restore.length);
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

export function parseSilmarilsFile(buffer: ArrayBuffer, filename: string): TrackerSong {
  const buf = new Uint8Array(buffer);
  const baseName = filename.split('/').pop() ?? filename;
  const moduleName = baseName.replace(/^mok\./i, '').replace(/\.mok$/i, '') || baseName;
  const streams = musicBlocks(buf).map((b) => b.rows);
  const container = readContainer(buf);
  if (!container || streams.length === 0) throw new Error('Silmarils: no readable music block');
  const slots = readSilmarilsSlots(buf, container.base, container.blocks.map((b) => b.block));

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
    numChannels: NUM_CH, initialSpeed: 6, initialBPM: 125, linearPeriods: false,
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
      insertNote: insertSilmarilsNote,
    } satisfies UADEPatternLayout,
  };
}
