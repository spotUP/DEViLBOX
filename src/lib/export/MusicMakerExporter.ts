/**
 * MusicMakerExporter.ts - save a Music Maker 4V/8V song as `.sdata`: the sdata it was loaded from with the grid's note,
 * instrument, volume and command value edits patched into the triples they came from (MusicMakerParser.buildMusicMakerGrid gives the
 * offsets). Byte-exact where nothing was edited. A note typed into an empty cell splits the triple that covers it: that
 * triple keeps the rows before the cell and a new triple after it plays the rest (3 bytes longer; the macro index is
 * rebuilt by scanning, so no pointer moves). A macro shared by several positions changes everywhere it is played;
 * musicMakerLinkedEdits shows that in the grid.
 * Edits the triple cannot hold (legato instrument, other bank, cell no triple covers, a command added or removed) come back as
 * warnings; exportedEditRefusal.ts turns them into refusals while typing.
 */
import type { TrackerSong } from '@/engine/TrackerReplayer';
import { buildMusicMakerGrid, cellEffects, musicMakerNoteByte, type MusicMakerGrid, type MusicMakerCellSource, buildMusicMakerIff, MM_INSTNUM, MM_VOLUMES, readChunks, readMusicMakerIff } from '@lib/import/formats/MusicMakerParser';
import { MM_FX } from '@lib/import/formats/commandStreamEffectGlyphs';

export interface MusicMakerExportResult { data: Uint8Array; filename: string; warnings: string[] }

const nearest = (table: readonly number[], v: number, from = 0): number => {
  let best = from;
  for (let i = from; i < table.length; i++) if (Math.abs(table[i] - v) < Math.abs(table[best] - v)) best = i;
  return best;
};

type Cell = TrackerSong['patterns'][number]['channels'][number]['rows'][number];
type Triple = { rows: number; bytes: number[] };
const isNote = (note: number) => note > 0 && note < 97;
const sameFx = (a: Cell, b: Cell) => cellEffects(a).every(([t, v], i) => { const o = cellEffects(b)[i]; return o[0] === t && o[1] === v; });

/** The bytes [offset, value] an edited cell changes in its own triple, or why the triple cannot hold it. */
function cellBytes(sdata: Uint8Array, src: MusicMakerCellSource, was: Cell, now: Cell): [number, number][] | string {
  const { at } = src;
  const pair = sdata[at + 3] === 0xf2 || sdata[at + 3] === 0xfb;
  if (now.note === 0 && was.note !== 0) return 'a stored event cannot be removed, only changed to a note off';
  if (src.kind === 'command' && (now.note || now.instrument || now.volume)) return 'a command uses this row, a note cannot be added';
  if (now.note === 97) {
    if (src.kind === 'mark') return 'the row keeps the place in the sample, a note off cannot be written over it';
    if (src.kind === 'off') return sameFx(was, now) ? [] : 'a command cannot be added to a note off';
    return pair ? 'a glide cannot become a note off' : [[at, sdata[at] & 0xf0]]; // volume level 0 is a rest
  }
  if (now.note > 97) return 'the note is outside C-1 to B-3';
  const isNew = src.kind !== 'note' && isNote(now.note);
  if (isNew) {
    if (pair) return 'a glide follows this event';
    const made = noteTriple(now, src.bank, 15);
    return typeof made === 'string' ? made : [[at, made[0]], [at + 1, made[1]], [at + 2, sdata[at + 2] & 0x3f]];
  }
  const out = new Map<number, number>();
  const put = (o: number, mask: number, value: number) => out.set(o, ((out.get(o) ?? sdata[o]) & ~mask) | value);
  if (src.kind === 'note') {
    if (now.note !== was.note) {
      const stored = musicMakerNoteByte(now.note);
      if (stored < 0) return 'the note is outside C-1 to B-3';
      put(at + 1, 0x3f, stored);
    }
    if (now.instrument !== was.instrument) {
      const inst = now.instrument - 1 - src.bank;
      if (src.legato) return 'a legato note keeps the instrument that plays';
      if (inst < 0 || inst > 14) return `the event holds instruments ${src.bank + 1} to ${src.bank + 15}`;
      put(at, 0xf0, inst << 4);
    }
    if (now.volume !== was.volume) {
      if (now.volume < 0x10 || now.volume > 0x50) return 'a note always stores a volume, 1 to 64';
      put(at, 0x0f, nearest(MM_VOLUMES, now.volume - 0x10, 1));
    }
  } else if (now.instrument !== was.instrument || now.volume !== was.volume) return 'only a note holds an instrument and a volume';
  if (!sameFx(was, now)) {
    const before = cellEffects(was);
    const looped = (c: Cell) => cellEffects(c).find(([t]) => t === MM_FX.loop);
    if (src.kind === 'note' && !src.legato && looped(was)?.[1] !== looped(now)?.[1]) {
      const v = looped(now)?.[1] ?? 0;
      if (v > 1) return 'R takes 0 or 1';
      put(at + 1, 0x80, v << 7);
    }
    const rest = (list: [number, number][]) => list.map(([t, v], col) => ({ t, v, col })).filter((f) => f.t && f.t !== MM_FX.loop);
    const old = rest(before), cur = rest(cellEffects(now));
    // A changed note names itself, so its stored quarter tone may stay in the cell or go.
    const kept = (f: { t: number }) => !(f.t === MM_FX.storedNote && now.note !== was.note);
    const o = old.filter(kept), n = cur.filter(kept);
    if (o.length !== n.length || o.some((f, i) => f.t !== n[i].t)) return 'a command cannot be added, removed or replaced';
    for (let i = 0; i < o.length; i++) {
      if (o[i].v === n[i].v) continue;
      const stored = src.fx[o[i].col];
      if (!stored) return 'the value is only shown, it has no byte of its own';
      if (n[i].v & ~stored.mask) return `the value takes 0 to ${stored.mask}`;
      put(stored.at, stored.mask, n[i].v);
    }
  }
  return [...out];
}

/** First two bytes of a new note event, or why there is none. `max`: instruments the bank leaves room for. */
function noteTriple(now: Cell, bank: number, max: number, level = 15): [number, number] | string {
  const stored = musicMakerNoteByte(now.note);
  if (stored < 0) return 'the note is outside C-1 to B-3';
  const inst = now.instrument - 1 - bank;
  if (inst < 0 || inst >= max) return `the note needs an instrument, ${bank + 1} to ${bank + max}`;
  const fx = cellEffects(now).filter(([t]) => t && t !== MM_FX.mark);
  if (fx.some(([t, v]) => t !== MM_FX.loop || v > 1)) return 'a new note takes no command but R01';
  const vol = now.volume >= 0x10 ? nearest(MM_VOLUMES, now.volume - 0x10, 1) : level;
  return [(inst << 4) | vol, stored | (fx[0]?.[1] ? 0x80 : 0)];
}

/** The song's bytes with the grid's edits patched in, plus warnings for edits it cannot hold. Single patch path for export, playback and refusal. */
function patchedSdata(iff: ArrayBuffer | Uint8Array | null | undefined, edited: Readonly<TrackerSong['patterns']>): { out: Uint8Array; warnings: string[] } {
  if (!iff) throw new Error('Music Maker export needs the song it was loaded from');
  const { song: orig } = readMusicMakerIff(iff);
  const out = orig.sdata.slice();
  const base = buildMusicMakerGrid(orig);
  const warnings: string[] = [];
  const written = new Map<number, string>();
  const inserts = new Map<number, Triple>();
  base.patterns.forEach((bp, p) => bp.channels.forEach((bc, v) => bc.rows.forEach((was, r) => {
    const now = edited[p]?.channels[v]?.rows[r];
    if (!now || (now.note === was.note && now.instrument === was.instrument && now.volume === was.volume && sameFx(was, now))) return;
    // The form exportedEditRefusal.ts looks a cell up by.
    const refuse = (why: string) => { warnings.push(`Music Maker: voice ${v + 1}, pattern ${p}, row ${r}: ${why}; the edit was not written.`); };
    const src = base.sources[p][v][r];
    if (!src) {
      const why = typedTriple(orig.sdata, base.sources, p, v, r, now, inserts);
      if (why) refuse(why);
      return;
    }
    const bytes = cellBytes(orig.sdata, src, was, now);
    if (typeof bytes === 'string') { refuse(bytes); return; }
    const key = bytes.join(' ');
    const prev = written.get(src.at);
    if (prev !== undefined && prev !== key) { refuse('the same event plays in another place and was edited differently there'); return; }
    written.set(src.at, key);
    for (const [o, b] of bytes) out[o] = b;
  })));
  // Splits, from the end so earlier offsets stay valid: the covering triple keeps `rows` rows, the new one takes the rest.
  let res = out;
  for (const [at, { rows, bytes }] of [...inserts].sort((x, y) => y[0] - x[0])) {
    const d = res[at + 2] & 0x3f;
    res[at + 2] = (res[at + 2] & 0xc0) | (rows - 1);
    res = Uint8Array.from([...res.subarray(0, at + 3), ...bytes, d - rows, ...res.subarray(at + 3)]);
  }
  return { out: res, warnings };
}

/**
 * Cells that show the same stored bytes carry the same key, by original file: the triple's offset, plus the distance from it
 * for an empty row it covers (a note typed there splits the triple, so it plays wherever the triple does).
 */
const keyCache = new WeakMap<ArrayBufferLike, string[][][]>();
function cellKeys(original: Uint8Array): string[][][] {
  const known = keyCache.get(original.buffer);
  if (known) return known;
  const { sources } = buildMusicMakerGrid(readMusicMakerIff(original).song);
  const last: { at: number; k: number }[] = [];
  const keys = sources.map((voices) => voices.map((rows, v) => rows.map((src) => {
    if (src) last[v] = { at: src.at, k: 0 };
    else if (last[v]) last[v].k++;
    return last[v] ? `${last[v].at}+${last[v].k}` : '';
  })));
  keyCache.set(original.buffer, keys);
  return keys;
}

const FIELDS = ['note', 'instrument', 'volume', 'effTyp', 'eff', 'effTyp2', 'eff2', 'effTyp3', 'eff3'] as const;
type GridPatterns = ReadonlyArray<{ channels: ReadonlyArray<{ rows: ReadonlyArray<Cell> }> }>;
export interface MusicMakerLinkedEdit { pattern: number; row: number; channel: number; values: Partial<Cell> }

/** Every cell of `patterns` that shows an edited event and does not hold its new value yet. Of two edits to one event the last counts. */
function linkedEdits(original: Uint8Array, edits: { pattern: number; channel: number; row: number; cell: Cell }[], patterns: GridPatterns): MusicMakerLinkedEdit[] {
  const keys = cellKeys(original);
  const byKey = new Map(edits.map((e) => [keys[e.pattern]?.[e.channel]?.[e.row] ?? '', e.cell]));
  byKey.delete('');
  const out: MusicMakerLinkedEdit[] = [];
  if (byKey.size === 0) return out;
  keys.forEach((voices, pattern) => voices.forEach((rows, channel) => rows.forEach((key, row) => {
    const cell = byKey.get(key), there = patterns[pattern]?.channels[channel]?.rows[row];
    if (!cell || !there || cell === there) return;
    const values: Partial<Cell> = {};
    for (const f of FIELDS) if ((there[f] ?? 0) !== (cell[f] ?? 0)) values[f] = cell[f] ?? 0;
    if (Object.keys(values).length) out.push({ pattern, row, channel, values });
  })));
  return out;
}

/** The other places that play an event edited in `patternIndex`, with what they now show (the store writes them in the same undo step). */
export function musicMakerLinkedEdits(original: Uint8Array, patternIndex: number, before: GridPatterns[number], after: GridPatterns[number], patterns: GridPatterns): MusicMakerLinkedEdit[] {
  const edits = after.channels.flatMap((ch, channel) => ch.rows.flatMap((cell, row) => {
    const was = before.channels[channel]?.rows[row];
    return was && was !== cell && FIELDS.some((f) => (was[f] ?? 0) !== (cell[f] ?? 0)) ? [{ pattern: patternIndex, channel, row, cell }] : [];
  }));
  return linkedEdits(original, edits, patterns);
}

/** The grid with one edited cell carried to every place its event plays: what the refusal check has to judge. */
export function withMusicMakerCellLinked(original: Uint8Array, patterns: TrackerSong['patterns'], pattern: number, channel: number, row: number, cell: Cell): TrackerSong['patterns'] {
  const links = linkedEdits(original, [{ pattern, channel, row, cell }], patterns);
  if (links.length === 0) return patterns;
  return patterns.map((p, pi) => !links.some((l) => l.pattern === pi) ? p : {
    ...p, channels: p.channels.map((ch, ci) => {
      const here = links.filter((l) => l.pattern === pi && l.channel === ci);
      return here.length === 0 ? ch : { ...ch, rows: ch.rows.map((c, ri) => ({ ...c, ...here.find((l) => l.row === ri)?.values })) };
    }),
  });
}

/** What the exporter would refuse of a grid, for exportedEditRefusal.ts. `original`: the FORM/MMV8 the song plays from. */
export const applyMusicMakerGridEdits = (original: Uint8Array, patterns: Readonly<TrackerSong['patterns']>): { warnings: string[] } => patchedSdata(original, patterns);

/**
 * Plan a new triple for a note typed into an empty cell: find the triple played last before it in the same voice and,
 * when that triple's own duration covers the cell, split it there. An instrument above 15 gets a bank prefix ($F8).
 * Returns why not, or null when planned.
 */
function typedTriple(
  sdata: Uint8Array, sources: MusicMakerGrid['sources'], p: number, v: number, r: number, now: Cell, inserts: Map<number, Triple>,
): string | null {
  if (!isNote(now.note)) return 'an empty row takes only a note';
  let k = 0;
  let src: MusicMakerCellSource | null = null;
  for (let pp = p, rr = r - 1; pp >= 0 && !src; pp--, rr = (sources[pp]?.[v]?.length ?? 0) - 1) {
    for (; rr >= 0; rr--) { k++; if ((src = sources[pp][v][rr])) break; }
  }
  if (!src) return 'no event plays before this row';
  const at = src.at;
  if (sdata[at + 3] === 0xf2 || sdata[at + 3] === 0xfb) return 'a glide runs over this row';
  if (k > (sdata[at + 2] & 0x3f)) return 'the row lies in a pause no event covers';
  const bank = now.instrument > 15 ? now.instrument - 1 : 0;
  const made = noteTriple(now, bank, 15, (src.note && sdata[at] & 0x0f) || 15);
  if (typeof made === 'string') return bank ? made : made.replace('1 to 15', '1 to 37');
  if (now.instrument > MM_INSTNUM + 1) return 'the note needs an instrument, 1 to 37';
  const bytes = [...(bank ? [0xf8, bank, 0] : []), ...made];
  const prev = inserts.get(at);
  if (prev && (prev.rows !== k || prev.bytes.join() !== bytes.join())) return 'the event before it is already split by another typed note';
  inserts.set(at, { rows: k, bytes });
  return null;
}

/** The FORM/MMV8 the engine loads (musicMakerFileData) with the edited sdata written over its SDAT body (same length). */
export function editedMusicMakerIff(song: TrackerSong): ArrayBuffer {
  const iff = new Uint8Array(song.musicMakerFileData!);
  const sdat = readChunks(iff).get('SDAT')!;
  const sdata = patchedSdata(song.musicMakerFileData, song.patterns).out;
  const dv = new DataView(iff.buffer, iff.byteOffset);
  // Keep the chunk's pad bytes after the internal length (roetzmegoem.mm8); a typed note makes the body longer.
  // An odd size is padded inside the chunk: the player finds the next chunk without IFF padding.
  const size = sdat.size + sdata.length - dv.getUint32(sdat.offset);
  const body = new Uint8Array(size + (size & 1));
  new DataView(body.buffer).setUint32(0, sdata.length);
  body.set(sdata, 4);
  body.set(iff.subarray(sdat.offset + sdat.size - (size - 4 - sdata.length), sdat.offset + sdat.size), 4 + sdata.length);
  const out = Uint8Array.from([...iff.subarray(0, sdat.offset), ...body, ...iff.subarray(sdat.offset + sdat.size + (sdat.size & 1))]);
  const ov = new DataView(out.buffer);
  ov.setUint32(sdat.offset - 4, body.length);
  ov.setUint32(4, out.length - 8);
  return out.buffer;
}

export async function exportMusicMaker(song: TrackerSong): Promise<MusicMakerExportResult> {
  const { out, warnings } = patchedSdata(song.musicMakerFileData, song.patterns);
  const stem = (song.name || 'song').replace(/[^\w.-]+/g, '_');
  // A file loaded as a single FORM/MMV8 (.mm4/.mm8) leaves as that file; a split .sdata song (whose IFF the parser built) as .sdata.
  const orig = new Uint8Array(song.musicMakerFileData!);
  const { song: dec, instruments } = readMusicMakerIff(orig);
  const ic = readChunks(orig);
  const c = ic.get('PINS') ?? ic.get('INST')!;
  const built = new Uint8Array(buildMusicMakerIff(dec.sdata, orig.subarray(c.offset, c.offset + c.size), instruments.packed));
  if (built.length !== orig.length || built.some((x, i) => x !== orig[i])) {
    return { data: new Uint8Array(editedMusicMakerIff(song)), filename: `${stem}.mm${dec.voices === 8 ? 8 : 4}`, warnings };
  }
  return { data: out, filename: `${stem}.sdata`, warnings };
}
