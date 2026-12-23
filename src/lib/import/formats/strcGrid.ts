/**
 * strcGrid.ts - the bytes of a ZXAY STRC song (compiled Sound Tracker) as grid cells, and edited cells back as bytes.
 *
 * Read as the replayer reads them (third-party/bbmp/ay/stc_cr.cpp, Player::row; strc_grid() in the aylet wasm):
 *   the song's memory image starts at file offset S + 10 and loads at the address stored at S + 4;
 *   image +0 ticks per row, +1 rows per pattern, +162 positions of 7 bytes { channel A, B, C address, transpose },
 *   ended by a zero high byte of A. A pattern is one distinct set of these 7 bytes.
 *   A channel stream holds per row: 0xFF = rest; 0x80..0xFE = the sound goes on; below 0x80 a note of 3 bytes
 *   { note, sample << 4 | command, value }. Command 1 = no ornament, 7..14 = envelope shape with the value as its
 *   period, 15 = ornament (value & 15); the others do nothing.
 */
import type { Pattern, TrackerCell } from '@/types';
import { STRC_FX_BASE } from './commandStreamEffectGlyphs';

/** STRC note index 0 (AY period 3832) is A#0 at the Spectrum's clock, XM note 11 (A-4 = 58). */
const STRC_NOTE_BASE = 11;
const REST = 0xff;
const HOLD = 0x80;
const POSITIONS = 162;

type CellFields = Pick<TrackerCell, 'note' | 'instrument' | 'effTyp' | 'eff'> & { ornament: number };

/** The grid fields of one stored row. Ornament -1 = the row sets none. */
export function strcCellFields(note: number, sampleAndCommand: number, value: number): CellFields {
  const cell: CellFields = { note: note === REST ? 97 : 0, instrument: 0, ornament: -1, effTyp: 0, eff: 0 };
  if (note >= HOLD) return cell;
  const command = sampleAndCommand & 15;
  // Indices 86..95 (above 3 kHz, used as drum hits) lie above the grid's top note B-7: such a cell shows its
  // sample and command without a note name, never 97 (note off).
  if (note + STRC_NOTE_BASE <= 96) cell.note = note + STRC_NOTE_BASE;
  cell.instrument = sampleAndCommand >> 4; // 0 = the channel's last sample
  if (command === 1) cell.ornament = 0;
  else if (command === 15) cell.ornament = value & 15;
  else if (command >= 7) { cell.effTyp = STRC_FX_BASE + command; cell.eff = value; }
  return cell;
}

/** The stored bytes of an edited cell, or the reason it has none. `raw`: the row's bytes before the edit. */
function encodeCell(cell: TrackerCell, raw: number[]): number[] | string {
  const was = strcCellFields(raw[0], raw[1] ?? 0, raw[2] ?? 0);
  const note = cell.note ?? 0, instrument = cell.instrument ?? 0, effTyp = cell.effTyp ?? 0, eff = cell.eff ?? 0;
  const ornament = cell.ornament ?? -1;
  if (cell.volume || cell.effTyp2 || cell.eff2) return 'A STRC row holds a note, a sample, and one ornament or envelope, nothing else';
  const sameCommand = ornament === was.ornament && effTyp === was.effTyp && eff === was.eff;
  if (sameCommand && note === was.note && instrument === was.instrument) return raw;
  if (note === 97) {
    return instrument || effTyp || eff || ornament >= 0 ? 'A rest holds no sample, ornament or envelope: clear the cell first' : [REST];
  }
  // A hit above B-7 has no note name in the grid: it keeps its note while its sample is there.
  const keepsHit = !note && raw[0] < HOLD && !was.note && instrument > 0;
  if (!note && !keepsHit) {
    // An ornament left behind by clearing the note and sample columns goes with the note.
    if (instrument || effTyp || eff || (ornament >= 0 && ornament !== was.ornament)) return 'A sample, ornament or envelope needs a note on the same row';
    return [HOLD];
  }
  if (note && (note < STRC_NOTE_BASE || note > 96)) return 'The lowest STRC note is A#0';
  if (instrument < 0 || instrument > 15) return 'STRC has samples 1 to 15';
  let command = 0, value = 0;
  if (sameCommand && raw[0] < HOLD) { command = raw[1] & 15; value = raw[2]; }
  else if (effTyp || eff) {
    command = effTyp - STRC_FX_BASE;
    if (command < 7 || command > 14) return 'STRC has only the envelope commands 7 to E';
    // Ornament 0 is no conflict: an envelope command switches the ornament off itself.
    if (ornament > 0) return 'A STRC note holds an ornament or an envelope, not both: clear the other one first';
    value = eff & 0xff;
  } else if (ornament > 15) return 'STRC has ornaments 0 to F';
  else if (ornament === 0) command = 1;
  else if (ornament > 0) { command = 15; value = ornament; }
  return [keepsHit ? raw[0] : note - STRC_NOTE_BASE, (instrument << 4) | command, value];
}

interface StrcSong {
  /** File offset of the memory image, and the address it loads at. */
  image: number; base: number;
  /** Highest address in use plus one. */
  end: number;
  rows: number;
  /** File offset of each position's 7 bytes, and the pattern it plays. */
  positions: Array<{ at: number; pattern: number }>;
  /** The three channel addresses of each pattern. */
  patterns: number[][];
}

function readSong(b: Uint8Array): StrcSong | null {
  const word = (p: number) => (b[p] << 8) | b[p + 1];
  const pointer = (p: number) => p + ((word(p) << 16) >> 16);
  // The player is asked for the file's first song (track -1).
  const track = b[17] <= b[16] ? b[17] : 0;
  const song = pointer(pointer(18) + 4 * track + 2);
  const image = song + 10, base = word(song + 4);
  if (!(image >= 0) || image + POSITIONS + 7 > b.length) return null;
  const positions: StrcSong['positions'] = [];
  const patterns: number[][] = [];
  const seen = new Map<string, number>();
  for (let at = image + POSITIONS; at + 7 <= b.length && b[at + 1]; at += 7) {
    const key = b.subarray(at, at + 7).join();
    if (!seen.has(key)) {
      seen.set(key, patterns.length);
      patterns.push([0, 2, 4].map((o) => b[at + o] | (b[at + o + 1] << 8)));
    }
    positions.push({ at, pattern: seen.get(key)! });
  }
  return { image, base, end: base + b.length - image, rows: b[image + 1], positions, patterns };
}

/**
 * The song file with the grid's edits in it. An unedited grid gives the same bytes. A stream keeps its place when the
 * edit fits there; else it moves to freed bytes or to the end of the image, and only the edited pattern points to it.
 * Edits the format has no bytes for keep the stored row and are named in `warnings`.
 */
export function applyStrcGridEdits(original: Uint8Array, patterns: readonly Pattern[]): { bytes: Uint8Array; warnings: string[] } {
  const warnings: string[] = [];
  const refuse = (p: number, ch: number, row: number, why: string) =>
    warnings.push(`STRC voice ${ch + 1}, pattern ${p}, row ${row}: ${why}; the edit was not written`);
  const song = readSong(original);
  if (!song) return { bytes: original.slice(), warnings: ['STRC: the song data in the file cannot be read; no edit was written'] };
  const byteAt = (address: number) => original[song.image + address - song.base] ?? 0;

  interface Stream { from: number; length: number; bytes: number[]; edited: Array<[number, number, number]> }
  const streams = song.patterns.map((addresses, p) => addresses.map((from, ch): Stream => {
    const stream: Stream = { from, length: 0, bytes: [], edited: [] };
    for (let row = 0; row < song.rows; row++) {
      const at = from + stream.length;
      const raw = byteAt(at) < HOLD ? [byteAt(at), byteAt(at + 1), byteAt(at + 2)] : [byteAt(at)];
      stream.length += raw.length;
      const cell = patterns[p]?.channels[ch]?.rows[row];
      const coded = cell ? encodeCell(cell, raw) : raw;
      if (typeof coded === 'string') refuse(p, ch, row, coded);
      else if (coded !== raw) stream.edited.push([p, ch, row]);
      stream.bytes.push(...(typeof coded === 'string' ? raw : coded));
    }
    return stream;
  }));

  // Cells outside the stored song: added patterns, rows and channels.
  patterns.forEach((pattern, p) => pattern.channels.forEach((channel, ch) => channel.rows.forEach((cell, row) => {
    if (p < streams.length && ch < 3 && row < song.rows) return;
    if (cell.note || cell.instrument || cell.effTyp || cell.eff) refuse(p, ch, row, `The song has room for its own ${streams.length} patterns of 3 channels and ${song.rows} rows`);
  })));

  const all = streams.flat();
  const changed = all.filter((s) => s.edited.length);
  if (!changed.length) return { bytes: original.slice(), warnings };

  // Bytes only an edited stream held are free; every other byte of the image stays.
  const free = new Uint8Array(0x10000);
  for (const s of changed) free.fill(1, s.from, s.from + s.length);
  for (const s of all) if (!s.edited.length) free.fill(0, s.from, s.from + s.length);
  free.fill(0, song.base, song.base + POSITIONS + 7 * song.positions.length + 2);
  // The 16 samples' tones, 16 ornaments, 16 volume and 16 mixer tables the header points to.
  for (let i = 0; i < 64; i++) {
    const table = byteAt(song.base + 2 + 2 * i) | (byteAt(song.base + 3 + 2 * i) << 8);
    free.fill(0, table, table + (i < 16 ? 64 : 32));
  }

  const out = Array.from(original);
  const placed = new Map<string, number>(); // streams of the same origin and content stay one stream
  let end = song.end;
  const fits = (at: number, n: number) => { for (let i = 0; i < n; i++) if (!free[at + i]) return false; return true; };
  const place = (s: Stream): number | null => {
    const n = s.bytes.length;
    let at = fits(s.from, n) ? s.from : -1;
    // Address 0x100 up: a zero high byte would end the position list.
    for (let a = Math.max(0x100, song.base); at < 0 && a + n <= song.end; a++) if (fits(a, n)) at = a;
    if (at < 0) {
      if (end + n > 0x10000) return null;
      at = end;
      end += n;
    }
    free.fill(0, at, at + n);
    s.bytes.forEach((v, i) => { out[song.image + at - song.base + i] = v; });
    return at;
  };
  for (const [p, channels] of streams.entries()) {
    for (const [ch, s] of channels.entries()) {
      if (!s.edited.length) continue;
      const key = `${s.from}:${s.bytes.join()}`;
      const at = placed.get(key) ?? place(s);
      if (at === null) {
        // Which edit is one too many depends on the order of placing, so none is kept.
        for (const t of changed) for (const [tp, tch, row] of t.edited) refuse(tp, tch, row, 'The song has no free Spectrum memory left');
        return { bytes: original.slice(), warnings };
      }
      placed.set(key, at);
      for (const position of song.positions) {
        if (position.pattern !== p) continue;
        out[position.at + ch * 2] = at & 0xff;
        out[position.at + ch * 2 + 1] = at >> 8;
      }
    }
  }
  return { bytes: Uint8Array.from(out), warnings };
}

/** Pattern played at each position, and the file offset of the ticks per row; null when the file cannot be read. */
export function strcSongInfo(original: Uint8Array): { order: number[]; speedAt: number } | null {
  const song = readSong(original);
  return song && { order: song.positions.map((p) => p.pattern), speedAt: song.image };
}
