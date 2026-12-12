/**
 * Renoise (.xrns) writer. An .xrns is a zip holding Song.xml. The grid (ModuleLoader.ts XRNS branch) shows note
 * column 0 of each PatternTrack line as the cell and the further note columns as `extraNotes`; note, instrument and
 * volume are editable. This writer reads the original Song.xml as text, decodes the same cells the importer shows,
 * and rewrites only the NoteColumn fields an edit changed. Every other byte of Song.xml stays as Renoise wrote it, and
 * an unedited song comes back as the original file.
 *
 * Text scan, not a DOM: Renoise writes regular XML, the tags walked here never nest in themselves, and the scan keeps
 * the untouched bytes exact (a DOM serialiser would rewrite the whole document).
 */
import JSZip from 'jszip';
import type { TrackerSong } from '@engine/TrackerReplayer';
import type { TrackerCell } from '@/types';
import { getColumnField, type NoteColumnField } from '@lib/tracker/noteColumns';
import { xrnsNoteToMidi } from '@lib/import/formats/XRNSParser';

interface Span { start: number; end: number; open: number; inner: number; innerEnd: number }

/** Each `<tag ...>...</tag>` or `<tag .../>` starting inside [from, to). The tag must not nest in itself. */
function elements(xml: string, tag: string, from: number, to: number): Span[] {
  const re = new RegExp(`<${tag}(?=[\\s/>])`, 'g');
  re.lastIndex = from;
  const out: Span[] = [];
  for (let m = re.exec(xml); m && m.index < to; m = re.exec(xml)) {
    const gt = xml.indexOf('>', m.index);
    if (xml[gt - 1] === '/') {
      out.push({ start: m.index, end: gt + 1, open: gt + 1, inner: gt + 1, innerEnd: gt + 1 });
      re.lastIndex = gt + 1;
      continue;
    }
    const close = xml.indexOf(`</${tag}>`, gt);
    if (close < 0 || close >= to) break;
    out.push({ start: m.index, end: close + tag.length + 3, open: gt + 1, inner: gt + 1, innerEnd: close });
    re.lastIndex = close;
  }
  return out;
}

const first = (xml: string, tag: string, s: { inner: number; innerEnd: number }): Span | undefined =>
  elements(xml, tag, s.inner, s.innerEnd)[0];

/** Text of a child element, or null when absent or empty (XRNSParser's getText). */
function text(xml: string, tag: string, s: Span): string | null {
  const e = first(xml, tag, s);
  return e && e.innerEnd > e.inner ? xml.slice(e.inner, e.innerEnd) : null;
}

interface Col { note: number; instrument: number; volume: number }

/** The note columns of one Line as the importer shows them (ModuleLoader.ts XRNS branch). */
function lineColumns(xml: string, line: Span): (Col | undefined)[] {
  const ncs = first(xml, 'NoteColumns', line);
  const cols = ncs ? elements(xml, 'NoteColumn', ncs.inner, ncs.innerEnd) : [];
  return cols.map((c, i) => {
    const n = text(xml, 'Note', c);
    const ins = text(xml, 'Instrument', c);
    const vol = text(xml, 'Volume', c);
    const note = n ? xrnsNoteToMidi(n) : 0;
    const instrument = ins ? parseInt(ins, 16) + 1 : 0;
    const volume = vol ? parseInt(vol, 16) : 0;
    if (i > 0 && note === 0 && !ins) return undefined; // the importer keeps an extra column only with a note or instrument
    return { note, instrument, volume };
  });
}

const FIELD_TAGS: Record<'note' | 'instrument' | 'volume', string> = { note: 'Note', instrument: 'Instrument', volume: 'Volume' };
const COLUMN_ORDER = ['Note', 'Instrument', 'Volume', 'Panning', 'Delay'];
const NOTE_NAMES = ['C-', 'C#', 'D-', 'D#', 'E-', 'F-', 'F#', 'G-', 'G#', 'A-', 'A#', 'B-'];
const hex2 = (v: number) => v.toString(16).toUpperCase().padStart(2, '0');

/** Renoise text for a grid value, '' to remove the field, null when it has no encoding. */
function fieldText(field: 'note' | 'instrument' | 'volume', v: number): string | null {
  if (v === 0) return '';
  if (field === 'note') {
    if (v === 97) return 'OFF';
    return v >= 12 && v <= 96 ? `${NOTE_NAMES[v % 12]}${Math.floor(v / 12) - 1}` : null; // inverse of xrnsNoteToMidi
  }
  if (field === 'instrument') return v >= 1 && v <= 256 ? hex2(v - 1) : null;
  return v >= 0 && v <= 0xff ? hex2(v) : null;
}

/** Set (text) or remove ('') one field of a NoteColumn's inner XML, keeping Renoise's child order. */
function setField(inner: string, tag: string, value: string): string {
  const s = elements(inner, tag, 0, inner.length)[0];
  if (s) return value === '' ? inner.slice(0, s.start) + inner.slice(s.end) : inner.slice(0, s.start) + `<${tag}>${value}</${tag}>` + inner.slice(s.end);
  if (value === '') return inner;
  const later = COLUMN_ORDER.slice(COLUMN_ORDER.indexOf(tag) + 1)
    .map((t) => elements(inner, t, 0, inner.length)[0]?.start).filter((p): p is number => p !== undefined);
  const at = later.length ? Math.min(...later) : inner.length;
  return inner.slice(0, at) + `<${tag}>${value}</${tag}>` + inner.slice(at);
}

const innerOf = (xml: string, s: Span) => xml.slice(s.inner, s.innerEnd);

export function isXrnsSong(song: TrackerSong): boolean {
  return song.patterns[0]?.importMetadata?.sourceFormat === 'XRNS' && !!song.libopenmptFileData;
}

/** Song.xml with the edited cells of `song` written in; `changed` is false when no cell differs. */
export function patchSongXml(xml: string, song: TrackerSong): { xml: string; changed: boolean; warnings: string[] } {
  const warnings = new Set<string>();
  const reps: { at: number; end: number; row: number; text: string }[] = [];
  const pool = elements(xml, 'PatternPool', 0, xml.length)[0];
  const pats = pool ? first(xml, 'Patterns', pool) : undefined;
  const patterns = pats ? elements(xml, 'Pattern', pats.inner, pats.innerEnd) : [];
  if (song.patterns.length !== patterns.length) warnings.add('added or removed patterns are not saved');

  patterns.forEach((pSpan, p) => {
    const pat = song.patterns[p];
    if (!pat) return;
    const tracksSpan = first(xml, 'Tracks', pSpan);
    const tracks = tracksSpan ? elements(xml, 'PatternTrack', tracksSpan.inner, tracksSpan.innerEnd) : [];
    tracks.forEach((tSpan, ch) => {
      const rows = pat.channels[ch]?.rows;
      if (!rows) return;
      const linesSpan = first(xml, 'Lines', tSpan);
      const lines = linesSpan ? elements(xml, 'Line', linesSpan.inner, linesSpan.innerEnd) : [];
      const byIndex = new Map(lines.map((l) => [parseInt(/index="(\d+)"/.exec(xml.slice(l.start, l.open))?.[1] ?? '0'), l]));
      const pending: { row: number; text: string }[] = [];
      rows.forEach((cell: TrackerCell, r) => {
        if (cell.effTyp || cell.eff || cell.effTyp2 || cell.eff2) warnings.add('effect column edits are not saved (the grid does not show Renoise effects)');
        const line = byIndex.get(r);
        const base = line ? lineColumns(xml, line) : [];
        const nCols = Math.max(base.length, 1 + (cell.extraNotes?.length ?? 0));
        const colPatches: { col: number; field: 'note' | 'instrument' | 'volume'; value: string }[] = [];
        for (let c = 0; c < nCols; c++) {
          for (const field of ['note', 'instrument', 'volume'] as const) {
            const want = getColumnField(cell, c, field as NoteColumnField) ?? 0;
            const had = base[c]?.[field] ?? 0;
            if (Object.is(want, had)) continue;
            const t = fieldText(field, want);
            if (t === null) { warnings.add(`a ${field} value with no Renoise encoding was not saved`); continue; }
            colPatches.push({ col: c, field, value: t });
          }
        }
        if (colPatches.length === 0) return;
        let lineInner = line ? innerOf(xml, line) : '';
        let ncs = elements(lineInner, 'NoteColumns', 0, lineInner.length)[0];
        if (!ncs) {
          const eff = elements(lineInner, 'EffectColumns', 0, lineInner.length)[0];
          const at = eff ? eff.start : lineInner.length;
          lineInner = lineInner.slice(0, at) + '<NoteColumns></NoteColumns>' + lineInner.slice(at);
          ncs = elements(lineInner, 'NoteColumns', 0, lineInner.length)[0];
        }
        const cols = elements(lineInner, 'NoteColumn', ncs.inner, ncs.innerEnd).map((c) => innerOf(lineInner, c));
        for (const { col, field, value } of colPatches) {
          while (cols.length <= col) cols.push('');
          cols[col] = setField(cols[col], FIELD_TAGS[field], value);
        }
        // Only touched lines are rebuilt, so this rewrites their NoteColumn list; untouched lines keep their bytes.
        const colsXml = cols.map((c) => (c === '' ? '<NoteColumn/>' : `<NoteColumn>${c}</NoteColumn>`)).join('');
        lineInner = lineInner.slice(0, ncs.inner) + colsXml + lineInner.slice(ncs.innerEnd);
        if (line) reps.push({ at: line.inner, end: line.innerEnd, row: r, text: lineInner });
        else pending.push({ row: r, text: `<Line index="${r}">${lineInner}</Line>` });
      });
      if (pat.channels[ch]?.rows.length !== undefined && rows.length > (parseInt(text(xml, 'NumberOfLines', pSpan) ?? '64') || 64)) {
        warnings.add('longer patterns are not saved');
      }
      for (const { row, text: t } of pending) {
        if (linesSpan) {
          const next = lines.find((l) => (parseInt(/index="(\d+)"/.exec(xml.slice(l.start, l.open))?.[1] ?? '0')) > row);
          reps.push({ at: next ? next.start : linesSpan.innerEnd, end: next ? next.start : linesSpan.innerEnd, row, text: t });
        } else {
          // An empty track has no <Lines>; Renoise writes it after SelectedPresetIsModified.
          const sel = first(xml, 'SelectedPresetIsModified', tSpan);
          const at = sel ? sel.end : tSpan.inner;
          reps.push({ at, end: at, row: -1, text: `<Lines>${pending.map((x) => x.text).join('')}</Lines>` });
          break;
        }
      }
    });
  });

  // Apply from the end; insertions at one place go in row order.
  reps.sort((a, b) => b.at - a.at || b.row - a.row);
  let out = xml;
  for (const r of reps) out = out.slice(0, r.at) + r.text + out.slice(r.end);
  const order = song.songPositions;
  const seq = elements(xml, 'SequenceEntry', 0, xml.length).map((s) => parseInt(text(xml, 'Pattern', s) ?? '0'));
  if (order.length !== seq.length || order.some((v, i) => v !== seq[i])) warnings.add('order list changes are not saved');
  return { xml: out, changed: reps.length > 0, warnings: [...warnings] };
}

export async function exportXRNS(song: TrackerSong, baseName: string): Promise<{ data: Blob; filename: string; warnings: string[] }> {
  const src = song.libopenmptFileData!;
  const zip = await JSZip.loadAsync(src);
  const entry = zip.file('Song.xml');
  if (!entry) throw new Error('XRNS export failed: the loaded file has no Song.xml');
  const { xml, changed, warnings } = patchSongXml(await entry.async('string'), song);
  const filename = `${baseName}.xrns`;
  if (!changed) return { data: new Blob([src], { type: 'application/octet-stream' }), filename, warnings };
  zip.file('Song.xml', xml);
  const out = await zip.generateAsync({ type: 'arraybuffer', compression: 'DEFLATE' });
  return { data: new Blob([out], { type: 'application/octet-stream' }), filename, warnings };
}
