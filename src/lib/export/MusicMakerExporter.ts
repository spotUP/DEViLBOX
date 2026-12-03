/**
 * MusicMakerExporter.ts - save a Music Maker 4V/8V song as `.sdata`: the sdata it was loaded from with the grid's note,
 * instrument and volume edits patched into the triples they came from (MusicMakerParser.buildMusicMakerGrid gives the
 * offsets). Byte-exact where nothing was edited. A note typed into an empty cell splits the triple that covers it: that
 * triple keeps the rows before the cell and a new triple after it plays the rest (3 bytes longer; the macro index is
 * rebuilt by scanning, so no pointer moves). A macro shared by several positions changes everywhere it is played.
 * Edits the triple cannot hold (legato instrument, note off, other bank, cell no triple covers) come back as warnings.
 */
import type { TrackerSong } from '@/engine/TrackerReplayer';
import { buildMusicMakerGrid, type MusicMakerGrid, type MusicMakerCellSource, buildMusicMakerIff, MM_NOTE_PERIODS, MM_VOLUMES, readChunks, readMusicMakerIff } from '@lib/import/formats/MusicMakerParser';
import { noteToPeriod } from '@lib/amiga/periodNotes';

export interface MusicMakerExportResult { data: Uint8Array; filename: string; warnings: string[] }

const nearest = (table: readonly number[], v: number, from = 0): number => {
  let best = from;
  for (let i = from; i < table.length; i++) if (Math.abs(table[i] - v) < Math.abs(table[best] - v)) best = i;
  return best;
};

/** The sdata with the grid's edits patched in, plus warnings for edits it cannot hold. Single patch path for export and playback. */
function patchedSdata(song: TrackerSong): { out: Uint8Array; warnings: string[] } {
  if (!song.musicMakerFileData) throw new Error('Music Maker export needs the song it was loaded from');
  const { song: orig } = readMusicMakerIff(song.musicMakerFileData);
  const out = orig.sdata.slice();
  const base = buildMusicMakerGrid(orig);
  const warnings: string[] = [];
  const written = new Map<number, string>();
  const inserts = new Map<number, { rows: number; bytes: number[] }>();
  base.patterns.forEach((bp, p) => bp.channels.forEach((bc, v) => bc.rows.forEach((was, r) => {
    const now = song.patterns[p]?.channels[v]?.rows[r];
    if (!now || (now.note === was.note && now.instrument === was.instrument && now.volume === was.volume)) return;
    const where = `position ${p} voice ${v + 1} row ${r}`;
    const src = base.sources[p][v][r];
    if (!src) {
      const why = typedTriple(out, base.sources, p, v, r, now, inserts);
      if (why) warnings.push(`${where}: ${why}`);
      return;
    }
    if (!src.note) { warnings.push(`${where}: no note triple here to edit`); return; }
    const b0 = out[src.at], b1 = out[src.at + 1];
    let n0 = b0, n1 = b1;
    if (now.note !== was.note) {
      if (now.note < 1 || now.note > 96) { warnings.push(`${where}: note off or empty is not written in place`); return; }
      n1 = (b1 & 0xc0) | nearest(MM_NOTE_PERIODS, noteToPeriod(now.note));
    }
    if (now.instrument !== was.instrument) {
      const inst = now.instrument - 1 - src.bank;
      if (src.legato || inst < 0 || inst > 15) { warnings.push(`${where}: instrument ${now.instrument} cannot be held in this triple`); return; }
      n0 = (n0 & 0x0f) | (inst << 4);
    }
    if (now.volume !== was.volume) {
      n0 = (n0 & 0xf0) | nearest(MM_VOLUMES, now.volume - 0x10, 1);
    }
    const bytes = `${n0},${n1}`;
    const prev = written.get(src.at);
    if (prev !== undefined && prev !== bytes) { warnings.push(`${where}: shares a macro triple with a differently edited cell; first edit kept`); return; }
    written.set(src.at, bytes);
    out[src.at] = n0; out[src.at + 1] = n1;
  })));
  // Splits, from the end so earlier offsets stay valid: the covering triple keeps `rows` rows, the new one takes the rest.
  let res = out;
  for (const [at, { rows, bytes }] of [...inserts].sort((x, y) => y[0] - x[0])) {
    const d = res[at + 2] & 0x3f;
    res[at + 2] = (res[at + 2] & 0xc0) | (rows - 1);
    bytes[2] = d - rows;
    res = Uint8Array.from([...res.subarray(0, at + 3), ...bytes, ...res.subarray(at + 3)]);
  }
  return { out: res, warnings };
}

/**
 * Plan a new triple for a note typed into an empty cell: find the triple played last before it in the same voice and,
 * when that triple's own duration covers the cell, split it there (no bank prefix, so instruments 1..16). Returns a
 * warning, or null when planned.
 */
function typedTriple(
  sdata: Uint8Array, sources: MusicMakerGrid['sources'], p: number, v: number, r: number,
  now: { note: number; instrument: number; volume: number }, inserts: Map<number, { rows: number; bytes: number[] }>,
): string | null {
  if (now.note < 1 || now.note > 96) return 'note off or empty is not written in an empty cell';
  if (now.instrument < 1 || now.instrument > 16) return `instrument ${now.instrument} needs a bank prefix; not written in an empty cell`;
  let k = 0;
  let src: MusicMakerCellSource | null = null;
  for (let pp = p, rr = r - 1; pp >= 0 && !src; pp--, rr = (sources[pp]?.[v]?.length ?? 0) - 1) {
    for (; rr >= 0; rr--) { k++; if ((src = sources[pp][v][rr])) break; }
  }
  if (!src) return 'no triple plays before this cell';
  const at = src.at;
  if (sdata[at + 3] === 0xf2 || sdata[at + 3] === 0xfb) return 'the triple before it carries a slide; not split';
  if (k > (sdata[at + 2] & 0x3f)) return 'no note triple covers this cell (pause, effect or later macro)';
  if (inserts.has(at)) return 'the triple before it is already split by another typed note';
  const vol = now.volume >= 0x10 ? nearest(MM_VOLUMES, now.volume - 0x10, 1) : (src.note && sdata[at] & 0x0f) || 15;
  inserts.set(at, { rows: k, bytes: [((now.instrument - 1) << 4) | vol, nearest(MM_NOTE_PERIODS, noteToPeriod(now.note)), 0] });
  return null;
}

/** The FORM/MMV8 the engine loads (musicMakerFileData) with the edited sdata written over its SDAT body (same length). */
export function editedMusicMakerIff(song: TrackerSong): ArrayBuffer {
  const iff = new Uint8Array(song.musicMakerFileData!);
  const sdat = readChunks(iff).get('SDAT')!;
  const sdata = patchedSdata(song).out;
  const dv = new DataView(iff.buffer, iff.byteOffset);
  // Keep the chunk's pad bytes after the internal length (roetzmegoem.mm8); a typed note makes the body longer.
  const size = sdat.size + sdata.length - dv.getUint32(sdat.offset);
  const body = new Uint8Array(size + (size & 1));
  new DataView(body.buffer).setUint32(0, sdata.length);
  body.set(sdata, 4);
  body.set(iff.subarray(sdat.offset + sdat.size - (size - 4 - sdata.length), sdat.offset + sdat.size), 4 + sdata.length);
  const out = Uint8Array.from([...iff.subarray(0, sdat.offset), ...body, ...iff.subarray(sdat.offset + sdat.size + (sdat.size & 1))]);
  const ov = new DataView(out.buffer);
  ov.setUint32(sdat.offset - 4, size);
  ov.setUint32(4, out.length - 8);
  return out.buffer;
}

export async function exportMusicMaker(song: TrackerSong): Promise<MusicMakerExportResult> {
  const { out, warnings } = patchedSdata(song);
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
