/**
 * StoneTrackerParser.ts - StoneTracker (Amiga, .spm song + .sps sample bank).
 *
 * Playback is StoneTrackerEngine (stonetracker-wasm: the authors'
 * StonePlayer_Hard.bin on Musashi's 68020 with a Paula and CIA-B); this
 * parser draws the grid and carries both files. Layout from the authors'
 * includes (StonePlayer.I / StonePlayer_lib.h) and the player's own reader
 * (StonePlayer_Hard.bin $1E5C, $1730), recorded in
 * thoughts/shared/research/2026-10-05_stonetracker-replayer.md:
 *
 * - Module: 'SPM', version, name[31], flags, NbSong, NbPattern, NbPatternCTRL,
 *   PatternLength, private long, then NbSong + NbPattern + NbPatternCTRL long
 *   offsets (songs, track patterns, CTRL patterns).
 * - Song: name[31], BPM, NbVoice, CtrlList, NbPosition, then one list of
 *   NbPosition pattern numbers per track (plus one for the CTRL track).
 * - A pattern is ONE track. Words: byte 0 bit 7 ends the row; $7F nn = this
 *   row and nn more are empty; byte 0 < 37 = note (1-36) + sample in byte 1;
 *   byte 0 >= 37 = effect (byte 0 - 37) with byte 1 as its parameter. Up to
 *   seven effects per row (eight on the CTRL track).
 * - Note n is the period table's entry n - 1 with finetune 0 at 856 = C-1, so
 *   StoneTracker note n is DEViLBOX note n + 12.
 *
 * The grid shows song 1 (the song the engine plays): one grid pattern per
 * distinct combination of track patterns, notes and samples, and the first two
 * ProTracker-compatible effects of each row (00-0D and 0F as they are,
 * 10-1E as Exy). The other effects stay in the file, which the engine plays
 * whole.
 */
import type { TrackerSong, TrackerFormat } from '@/engine/TrackerReplayer';
import type { Pattern, TrackerCell, ChannelData, InstrumentConfig } from '@/types';
import type { UADEPatternLayout } from '@/engine/uade/UADEPatternEncoder';

const NOTE_OFFSET = 12;
const MAX_NOTE = 36;
const FIRST_EFFECT = 37;

const ascii = (bytes: Uint8Array, at: number, text: string): boolean => {
  if (bytes.length < at + text.length) return false;
  for (let i = 0; i < text.length; i++) if (bytes[at + i] !== text.charCodeAt(i)) return false;
  return true;
};
const u16 = (b: Uint8Array, at: number): number => (b[at] << 8) | b[at + 1];
const u32 = (b: Uint8Array, at: number): number => ((b[at] << 24) | (b[at + 1] << 16) | (b[at + 2] << 8) | b[at + 3]) >>> 0;
const text = (b: Uint8Array, at: number, len: number): string => {
  let s = '';
  for (let i = 0; i < len && at + i < b.length; i++) {
    const c = b[at + i];
    if (c === 0) break;
    s += c >= 0x20 && c < 0x7f ? String.fromCharCode(c) : ' ';
  }
  return s.trim();
};

/** StoneTracker song: 'SPM' magic. */
export function isStoneTrackerFormat(bytes: Uint8Array): boolean { return ascii(bytes, 0, 'SPM') && bytes.length >= 52; }

/** StoneTracker sample bank: 'SPS' magic. */
export function isStoneTrackerSampleBank(bytes: Uint8Array): boolean { return ascii(bytes, 0, 'SPS') && bytes.length >= 6; }

export interface StoneTrackerRow {
  note: number;      // 1-36, 0 none
  sample: number;    // 1-255, 0 none
  effects: Array<{ cmd: number; param: number }>;
  /** File offset of the note word's first byte (the word holding `note`), -1 when the row has no note word. */
  noteAt: number;
  /** File offset of the word whose second byte holds the sample (a note word, or a word with note 0), -1 when the row has none. */
  sampleAt: number;
  /** File offset of each effect word, in the order of `effects`. */
  effectAts: number[];
  /** File offset just past the row's last word, -1 when the row has no words of its own (inside an empty run, past the data). */
  endAt: number;
  /** File offset of the $7F word whose empty run this row is in, -1 otherwise; runRow is the row's index in that run (0 = the $7F row). */
  runAt: number;
  runRow: number;
}

const blankRow = (runAt = -1, runRow = 0): StoneTrackerRow => ({ note: 0, sample: 0, effects: [], noteAt: -1, sampleAt: -1, effectAts: [], endAt: -1, runAt, runRow });

/** One track pattern decoded to `rows` rows, exactly as the player reads it. */
export function decodeStoneTrackerPattern(bytes: Uint8Array, offset: number, rows: number): StoneTrackerRow[] {
  const out: StoneTrackerRow[] = [];
  let p = offset;
  while (out.length < rows && p + 1 < bytes.length) {
    const row = blankRow();
    let empty = 0;
    for (;;) {
      if (p + 1 >= bytes.length) break;
      const b0 = bytes[p], b1 = bytes[p + 1];
      const wordAt = p;
      p += 2;
      const code = b0 & 0x7f;
      if (code === 0x7f) { empty = b1; row.runAt = wordAt; }
      else if (code < FIRST_EFFECT) {
        if (code > 0 && code <= MAX_NOTE) { row.note = code; row.noteAt = wordAt; }
        if (b1) row.sample = b1;
        if (row.sampleAt < 0 || b1) row.sampleAt = wordAt;
      } else {
        row.effects.push({ cmd: code - FIRST_EFFECT, param: b1 });
        row.effectAts.push(wordAt);
      }
      if (b0 & 0x80) break;
    }
    row.endAt = p;
    out.push(row);
    for (let i = 0; i < empty && out.length < rows; i++) out.push(blankRow(row.runAt, i + 1));
  }
  while (out.length < rows) out.push(blankRow());
  return out;
}

/** The XM-numbered effect a StoneTracker effect shows as, or null if it has none. */
function gridEffect(cmd: number, param: number): { typ: number; val: number } | null {
  if (cmd <= 0x0d || cmd === 0x0f) return { typ: cmd, val: param };          // ProTracker 0-D, F
  if (cmd >= 0x10 && cmd <= 0x1e) return { typ: 0x0e, val: ((cmd & 0x0f) << 4) | (param & 0x0f) };  // 1x0y = Exy
  return null;   // 0E Set Note, 20-33: StoneTracker's own
}

/** The StoneTracker effect word a grid effect writes as, the inverse of gridEffect; null when the grid effect has no word. */
function effectWord(typ: number, val: number): { cmd: number; param: number } | null {
  if (typ <= 0x0d || typ === 0x0f) return { cmd: typ, param: val & 0xff };
  if (typ === 0x0e) return { cmd: 0x10 | ((val >> 4) & 0x0f), param: val & 0x0f };
  return null;
}

const emptyCell = (): TrackerCell => ({ note: 0, instrument: 0, volume: 0, effTyp: 0, eff: 0, effTyp2: 0, eff2: 0 });

function toCell(row: StoneTrackerRow | undefined, used: Set<number>): TrackerCell {
  const cell = emptyCell();
  if (!row) return cell;
  if (row.note) cell.note = row.note + NOTE_OFFSET;
  if (row.sample) { cell.instrument = row.sample; used.add(row.sample); }
  const shown = row.effects.map((e) => gridEffect(e.cmd, e.param)).filter((e): e is { typ: number; val: number } => e !== null);
  if (shown[0]) { cell.effTyp = shown[0].typ; cell.eff = shown[0].val; }
  if (shown[1]) { cell.effTyp2 = shown[1].typ; cell.eff2 = shown[1].val; }
  return cell;
}

/**
 * Parse an SPM song. `sampleBank` is the SPS file beside it; the engine needs
 * it to play, so a song without one is refused with the file it wants.
 */
export function parseStoneTrackerFile(buffer: ArrayBuffer | Uint8Array, filename = 'song.spm', sampleBank?: ArrayBuffer | Uint8Array): TrackerSong {
  const bytes = buffer instanceof Uint8Array ? buffer : new Uint8Array(buffer);
  if (!isStoneTrackerFormat(bytes)) throw new Error(`${filename}: not a StoneTracker SPM song`);
  const bank = sampleBank ? (sampleBank instanceof Uint8Array ? sampleBank : new Uint8Array(sampleBank)) : undefined;
  if (!bank || !isStoneTrackerSampleBank(bank)) {
    throw new Error(`${filename}: a StoneTracker song plays from its sample bank - add SPS.<tune> (or <tune>.sps) beside it`);
  }

  const nbSong = u16(bytes, 36), nbPattern = u16(bytes, 38), nbCtrl = u16(bytes, 40);
  const patternLength = Math.max(1, u16(bytes, 42));
  const tableEnd = 48 + 4 * (nbSong + nbPattern + nbCtrl);
  if (nbSong < 1 || tableEnd > bytes.length) throw new Error(`${filename}: StoneTracker song table runs past the file`);
  const offsets = (first: number, count: number): number[] => Array.from({ length: count }, (_, i) => u32(bytes, 48 + 4 * (first + i)));
  const songOffsets = offsets(0, nbSong);
  const patternOffsets = offsets(nbSong, nbPattern);
  const ctrlOffsets = offsets(nbSong + nbPattern, nbCtrl);

  // Song 1 - the song StoneTrackerEngine starts (spSetPlayerPos(1, 0, 0)).
  const s = songOffsets[0];
  if (s + 36 > bytes.length) throw new Error(`${filename}: StoneTracker song header runs past the file`);
  const songName = text(bytes, s, 31);
  const bpm = bytes[s + 31] || 125;
  const voices = Math.max(1, Math.min(8, bytes[s + 32]));
  const hasCtrl = bytes[s + 33] !== 0;
  const positions = u16(bytes, s + 34);
  const listAt = (track: number, pos: number): number => u16(bytes, s + 36 + 2 * (track * positions + pos));

  const decoded = new Map<string, StoneTrackerRow[]>();
  const patternRows = (ctrl: boolean, index: number): StoneTrackerRow[] | undefined => {
    const table = ctrl ? ctrlOffsets : patternOffsets;
    if (index >= table.length || table[index] >= bytes.length) return undefined;
    const key = `${ctrl ? 'c' : 't'}${index}`;
    let rows = decoded.get(key);
    if (!rows) { rows = decodeStoneTrackerPattern(bytes, table[index], patternLength); decoded.set(key, rows); }
    return rows;
  };

  const channelCount = voices + (hasCtrl ? 1 : 0);
  const gridIndex = new Map<string, number>();
  const patterns: Pattern[] = [];
  const songPositions: number[] = [];
  // Editing: cellOffsetMap[grid pattern][channel][row] = file offset of the note word's first byte (-1: the row has no note
  // word, so nothing to overwrite). A track pattern shared by several positions is one set of bytes in the file.
  const cellOffsetMap: number[][][] = [];
  // trackOf[grid pattern][channel] = the track pattern the channel plays ('c' prefix: CTRL track), the stored identity of its rows.
  const trackOf: string[][] = [];
  const parsedRows: Array<Array<Array<StoneTrackerRow | undefined>>> = [];
  const usedSamples = new Set<number>();
  for (let pos = 0; pos < positions; pos++) {
    const tracks = Array.from({ length: voices }, (_, t) => listAt(t, pos));
    const ctrl = hasCtrl ? listAt(voices, pos) : -1;
    const key = `${tracks.join(',')}|${ctrl}`;
    let index = gridIndex.get(key);
    if (index === undefined) {
      const offs: number[][] = [];
      const kept: Array<Array<StoneTrackerRow | undefined>> = [];
      const channels = Array.from({ length: channelCount }, (_, ch): ChannelData => {
        const isCtrl = ch === voices;
        const rows = isCtrl ? patternRows(true, ctrl) : patternRows(false, tracks[ch]);
        offs.push(Array.from({ length: patternLength }, (_, r) => rows?.[r]?.noteAt ?? -1));
        kept.push(Array.from({ length: patternLength }, (_, r) => rows?.[r]));
        return {
          id: `ch${ch}`, name: isCtrl ? 'FX' : `Track ${ch + 1}`, muted: false, solo: false, collapsed: false,
          volume: 100, pan: 0, instrumentId: null, color: null,
          rows: Array.from({ length: patternLength }, (_, r) => toCell(rows?.[r], usedSamples)),
        };
      });
      index = patterns.length;
      cellOffsetMap.push(offs);
      trackOf.push(Array.from({ length: channelCount }, (_, ch) => (ch === voices ? `c${ctrl}` : `t${tracks[ch]}`)));
      parsedRows.push(kept);
      gridIndex.set(key, index);
      patterns.push({ id: `p${index}`, name: `Position ${pos}`, length: patternLength, channels });
    }
    songPositions.push(index);
  }

  // Instruments: the bank's sample headers (name[8], ..., volume).
  const nbSamples = bank[5];
  const instruments: InstrumentConfig[] = [...usedSamples].sort((a, b) => a - b).map((id) => {
    const at = 6 + (id - 1) * 32;
    const name = id <= nbSamples ? text(bank, at, 8) : '';
    return {
      id, name: name || '',
      type: 'synth' as const, synthType: 'StoneTrackerSynth' as const, effects: [] as [], volume: 0, pan: 0,
    };
  });

  const copy = (b: Uint8Array): ArrayBuffer => b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength) as ArrayBuffer;
  const moduleName = text(bytes, 4, 31);
  return {
    name: moduleName || songName || filename.replace(/^spm\.|\.spm$/i, ''),
    format: 'StoneTracker' as TrackerFormat,
    patterns,
    instruments,
    songPositions,
    songLength: songPositions.length,
    restartPosition: 0,
    numChannels: channelCount,
    // The player starts at speed 6 (spInitPlayer) and the song's BPM.
    initialSpeed: 6,
    initialBPM: bpm,
    stoneTrackerFileData: copy(bytes),
    uadeEditableFileData: copy(bytes),
    uadeEditableFileName: filename,
    uadePatternLayout: {
      formatId: 'stoneTracker',
      patternDataFileOffset: 0, // not used (getCellFileOffset overrides)
      bytesPerCell: 1,
      rowsPerPattern: patternLength,
      numChannels: channelCount,
      numPatterns: patterns.length,
      moduleSize: bytes.length,
      // The note word's first byte: note 1-36 (0 = no note, the sample stays) with the end-of-row bit kept. A note outside the
      // format's range has no code; the stored byte comes back unchanged rather than a zeroed word.
      encodeOverStored: true,
      encodeCell: (cell, stored) => {
        const old = stored?.[0] ?? 0;
        const n = cell.note ? cell.note - NOTE_OFFSET : 0;
        return Uint8Array.of(n >= 0 && n <= MAX_NOTE ? (old & 0x80) | n : old);
      },
      decodeCell: () => emptyCell(),
      // A changed note (on a row that already holds a note word), sample (second byte of that word) or one of the two shown
      // effects (rewritten in its own effect word) is written; the word's end-of-row bit stays. Row structure, effects the
      // grid does not show and a field the row has no word for stay as stored.
      effectPatches: (pattern, row, channel, cell) => {
        const was = parsedRows[pattern]?.[channel]?.[row];
        const patches: Array<[number, number]> = [];
        const wasNote = was?.note ? was.note + NOTE_OFFSET : 0;
        if (was === undefined) return { patches, noteUnchanged: true };
        if (was.sampleAt >= 0 && cell.instrument !== was.sample && cell.instrument >= 1 && cell.instrument <= 255) patches.push([was.sampleAt + 1, cell.instrument]);
        const shown = was.effects.map((e, i) => ({ ...e, at: was.effectAts[i], grid: gridEffect(e.cmd, e.param) })).filter((e) => e.grid !== null);
        const edits = [{ typ: cell.effTyp, val: cell.eff }, { typ: cell.effTyp2 ?? 0, val: cell.eff2 ?? 0 }];
        edits.forEach((e, i) => {
          const old = shown[i];
          if (!old?.grid || (e.typ === old.grid.typ && e.val === old.grid.val)) return;
          const w = effectWord(e.typ, e.val);
          if (w) patches.push([old.at, (bytes[old.at] & 0x80) | (w.cmd + FIRST_EFFECT)], [old.at + 1, w.param]);
        });
        // A changed note goes through encodeCell at the note word (getCellFileOffset); no note word: unplaced.
        return { patches, noteUnchanged: cell.note === wasNote };
      },
      // A field the row has no word for, put in by growing the module. An effect (a row without effects, or the second grid
      // effect on a row with one): new words after the row's last word (its end-of-row bit moves to the new last word). A note
      // 1-36 on a row without a note word: written into the row's sample-only word, else a new note word first in the row. An
      // empty row is split out of its $7F run. Every following byte moves by the words added and the header's song/pattern
      // offsets move with it.
      growCell: (module, pattern, row, channel, cell) => {
        const was = parsedRows[pattern]?.[channel]?.[row];
        if (!was) return 'this row is past its track pattern';
        const shownCount = was.effects.filter((e) => gridEffect(e.cmd, e.param) !== null).length;
        const edits = [{ typ: cell.effTyp, val: cell.eff }, { typ: cell.effTyp2 ?? 0, val: cell.eff2 ?? 0 }].slice(shownCount).filter((e) => e.typ || e.val);
        const noteCode = cell.note ? cell.note - NOTE_OFFSET : 0;
        const newNote = was.noteAt < 0 && noteCode >= 1 && noteCode <= MAX_NOTE;
        if (edits.length === 0 && !newNote) return module;
        const words = edits.map((e) => effectWord(e.typ, e.val));
        if (words.some((w) => w === null)) return 'an effect StoneTracker has no command for is not written';
        if (was.effects.length + words.length > (channel === voices ? 8 : 7)) return 'the row already holds the most effects StoneTracker allows';
        const effectBytes = words.flatMap((w) => [w!.cmd + FIRST_EFFECT, w!.param]);
        // Put `insert` at `at` (replacing `remove` bytes); header offsets at or past `from` move.
        const splice = (m: Uint8Array, at: number, remove: number, insert: number[], from: number): Uint8Array => {
          const delta = insert.length - remove;
          const grown = new Uint8Array(m.length + delta);
          grown.set(m.subarray(0, at)); grown.set(insert, at); grown.set(m.subarray(at + remove), at + insert.length);
          for (let i = 0; i < nbSong + nbPattern + nbCtrl; i++) {
            const o = 48 + 4 * i, v = u32(grown, o);
            if (v >= from) { const nv = v + delta; grown[o] = nv >>> 24; grown[o + 1] = (nv >>> 16) & 0xff; grown[o + 2] = (nv >>> 8) & 0xff; grown[o + 3] = nv & 0xff; }
          }
          return grown;
        };
        let out: Uint8Array = module.slice();
        const sample = cell.instrument >= 1 && cell.instrument <= 255 ? cell.instrument : 0;
        if (was.endAt >= 0 && was.runAt < 0) {
          // Effects first (at the row's end), then the note word at its start, so the second offset is still the parsed one.
          if (effectBytes.length > 0) {
            effectBytes[effectBytes.length - 2] |= 0x80;
            out[was.endAt - 2] &= 0x7f;
            out = splice(out, was.endAt, 0, effectBytes, was.endAt);
          }
          if (newNote && was.sampleAt >= 0) out[was.sampleAt] = (out[was.sampleAt] & 0x80) | noteCode;
          else if (newNote) {
            const words = [was.sampleAt, ...was.effectAts].filter((a) => a >= 0);
            if (words.length === 0) return 'this row has no words of its own to add to';
            const rowStart = Math.min(...words);
            // A track pattern starting at this row keeps its offset: the note word becomes its first word.
            out = splice(out, rowStart, 0, [noteCode, sample], rowStart + 1);
          }
          return out;
        }
        if (was.runAt >= 0 && was.noteAt < 0 && was.sampleAt < 0 && was.effects.length === 0) {
          // $7F nn = this row and nn more are empty: rows before this one keep a run, this row gets its words, the rest a run.
          const own = [...(newNote ? [noteCode, sample] : []), ...effectBytes];
          own[own.length - 2] |= 0x80;
          const rest = out[was.runAt + 1] - was.runRow;
          const insert = [...(was.runRow > 0 ? [0xff, was.runRow - 1] : []), ...own, ...(rest > 0 ? [0xff, rest - 1] : [])];
          return splice(out, was.runAt, 2, insert, was.runAt + 2);
        }
        return 'this row has no words of its own to add to';
      },
      relayout: (module) => parseStoneTrackerFile(module, filename, sampleBank).uadePatternLayout,
      getCellFileOffset: (pattern: number, row: number, channel: number): number => cellOffsetMap[pattern]?.[channel]?.[row] ?? -1,
      // A track pattern plays at every position naming it: an edit at one position is the track's row, so it reaches the others.
      // Keyed by track and row, not file offset: an empty row has no word yet (offset -1) but is still the one shared row.
      // No field is position-bound: the song list holds only track numbers (no transpose or volume per position).
      propagateSharedCells: true,
      sharedCellKey: (pattern: number, row: number, channel: number): string => `${trackOf[pattern]?.[channel] ?? `p${pattern}`}:${row}`,
    } as UADEPatternLayout,
    stoneTrackerSampleData: copy(bank),
  };
}

/**
 * The song with one note left in it, for a key: song 1 plays `note` (grid note) with `sample` on the first row of track 1
 * and nothing else. Two track patterns are added at the end (the note, and empty rows), the offsets of the stored ones point
 * at the empty one. Null when the format has no such note (it has 36).
 */
export function stoneTrackerKeyCopy(bytes: Uint8Array, sample: number, note: number): Uint8Array<ArrayBuffer> | null {
  const code = note - NOTE_OFFSET;
  if (code < 1 || code > MAX_NOTE || sample < 1 || sample > 255) return null;
  const nbSong = u16(bytes, 36), nbPattern = u16(bytes, 38), nbCtrl = u16(bytes, 40);
  const rows = Math.max(1, u16(bytes, 42));
  const empty: number[] = []; // $7F words: a row and the empty rows after it
  for (let left = rows; left > 0; left -= 256) empty.push(0xff, Math.min(left, 256) - 1);
  const emptyAt = bytes.length + (bytes.length & 1);
  const noteAt = emptyAt + empty.length;
  // The note row has its end-of-row bit set; the empty rows after it run over the pattern's end by one, which is never read.
  const out = new Uint8Array(noteAt + 2 + empty.length);
  out.set(bytes);
  out.set(empty, emptyAt);
  out.set([0x80 | code, sample, ...empty], noteAt);
  const view = new DataView(out.buffer);
  for (let i = 0; i < nbPattern + nbCtrl; i++) view.setUint32(48 + 4 * (nbSong + i), emptyAt);
  // Song 1's lists: every track plays pattern 1 (empty), but for the first position of track 1, which plays pattern 0 (the note).
  const song = u32(bytes, 48);
  const voices = Math.max(1, Math.min(8, bytes[song + 32])), positions = u16(bytes, song + 34);
  if (nbPattern < 2 || positions < 1) return null;
  view.setUint32(48 + 4 * nbSong, noteAt);
  for (let k = 0; k < voices * positions; k++) view.setUint16(song + 36 + 2 * k, k === 0 ? 0 : 1);
  return out;
}
