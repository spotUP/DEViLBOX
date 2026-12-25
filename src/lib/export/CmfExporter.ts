/**
 * CmfExporter.ts - save a Creative Music File (.cmf), a LucasArts or Sierra AdLib song (.laa, .sci), a Ken Silverman song (.ksm), a Bob's Adlib Music song (.bam) or an HSC-Tracker song (.hsc): the file it was loaded from with the grid's edits written over the
 * bytes they were read from (cmfGrid.ts, lucasGrid.ts, hscGrid.ts), so an unedited export is byte-identical. Edits the stream has no place for come
 * back as warnings.
 */
import type { TrackerSong } from '@/engine/TrackerReplayer';
import type { UADEPatternLayout } from '@/engine/uade/UADEPatternEncoder';
import { cmfNotesNotPlayed } from '@/lib/import/formats/cmfGrid';
import { ksmNotesNotPlayed } from '@/lib/import/formats/ksmGrid';
import { lucasNotesNotPlayed } from '@/lib/import/formats/lucasGrid';
import { HSC_FORMAT_ID, HSC_MAX_PATTERNS, HSC_MAX_POSITIONS, HSC_PATTERN_BYTES, HSC_PATTERNS_AT, HSC_ROWS, hscOrder, hscPatternCount, hscWriteOrder } from '@/lib/import/formats/hscGrid';
import { adplugLayoutInfo } from '@/lib/import/formats/cmodGrid';
import { editedCells, gridIsEdited } from '@/lib/song/gridBaseline';
import { exportToRAD } from './AdPlugExporter';
import { writableA2mVersion, writeA2m } from './A2mExporter';
import { patchModuleByLayout } from './layoutPatch';

export interface CmfExportResult {
  data: Uint8Array;
  filename: string;
  warnings: string[];
}

/** The file AdPlug plays: as loaded, or with the grid's edits when the song has an exact grid of its own (Creative Music File, LucasArts AdLib, HSC-Tracker). */
export function adplugModuleForPlay(song: TrackerSong, file: ArrayBuffer): ArrayBuffer {
  if (song.radFileData) {
    try { return exportToRAD(song); } catch (err) {
      console.warn('[AdPlug] the edits do not fit the .rad file, playing it as loaded:', err);
      return file;
    }
  }
  if (song.uadePatternLayout?.formatId === HSC_FORMAT_ID) return hscModule(song, file).bytes.slice().buffer as ArrayBuffer;
  if (!song.uadePatternLayout || !gridIsEdited(song.patterns)) return file;
  return patchModuleByLayout(file, song.uadePatternLayout, song.patterns).bytes.slice().buffer as ArrayBuffer;
}

export const exportCmf = (song: TrackerSong): Promise<CmfExportResult> => exportStream(song, 'Creative Music File', 'song.cmf', cmfNotesNotPlayed);
export const exportLucasArts = (song: TrackerSong): Promise<CmfExportResult> => exportStream(song, 'LucasArts AdLib', 'song.laa', lucasNotesNotPlayed);
export const exportSierra = (song: TrackerSong): Promise<CmfExportResult> => exportStream(song, 'Sierra AdLib', 'song.sci', lucasNotesNotPlayed);
export const exportKsm = (song: TrackerSong): Promise<CmfExportResult> => exportStream(song, "Ken's AdLib Music", 'song.ksm', ksmNotesNotPlayed);
/** A Bob's Adlib Music edit moves no other note (bamGrid.ts). */
export const exportBam = (song: TrackerSong): Promise<CmfExportResult> => exportStream(song, "Bob's Adlib Music", 'song.bam', () => []);
/** Every Visual Composer edit keeps the event times, so no other note can change. */
export const exportRol = (song: TrackerSong): Promise<CmfExportResult> => exportStream(song, 'Visual Composer', 'song.rol', () => []);

/** A song of AdPlug's module player or an EdLib song (cmodGrid.ts, d00Grid.ts). Only the cells are written, not the order list. */
export async function exportAdPlugModule(song: TrackerSong): Promise<CmfExportResult> {
  const info = song.uadePatternLayout && adplugLayoutInfo.get(song.uadePatternLayout), label = info?.label ?? 'AdPlug';
  const out = await exportStream(song, label, 'song.bin', () => []);
  const order = song.songPositions;
  if (info && (order.length !== info.positions.length || order.some((p, i) => p !== info.positions[i]))) out.warnings.push(`the order list of ${label} cannot be changed here; it is not written`);
  return out;
}

/** The edits of an HSC-Tracker song: its cells, its order list, and patterns added behind the stored ones. */
function hscModule(song: Pick<TrackerSong, 'patterns' | 'uadePatternLayout' | 'songPositions'>, file: ArrayBuffer): { bytes: Uint8Array; warnings: string[] } {
  const source = new Uint8Array(file), order = hscOrder(source), stored = hscPatternCount(source);
  const count = Math.max(stored, Math.min(song.patterns.length, HSC_MAX_PATTERNS)), warnings: string[] = [];
  let bytes: Uint8Array = source;
  if (count > stored) {
    bytes = new Uint8Array(HSC_PATTERNS_AT + count * HSC_PATTERN_BYTES);
    bytes.set(source.subarray(0, HSC_PATTERNS_AT + stored * HSC_PATTERN_BYTES));
  }
  bytes = patchModuleByLayout(bytes, song.uadePatternLayout!, song.patterns).bytes;
  const wanted = song.songPositions, changed = wanted.length !== Math.max(order.positions.length, 1) || wanted.some((p, i) => p !== (order.positions[i] ?? 0));
  if (changed && wanted.length > HSC_MAX_POSITIONS) warnings.push(`HSC-Tracker holds ${HSC_MAX_POSITIONS} positions, the song has ${wanted.length}; the order list is not written`);
  else if (changed && wanted.some((p) => p >= count)) warnings.push(`HSC-Tracker holds ${HSC_MAX_PATTERNS} patterns; the order list uses more and is not written`);
  else if (changed) hscWriteOrder(bytes, wanted, order.end);
  // A stored entry for a pattern the file did not have ended the song; with patterns added it would play.
  else if (count > stored) hscWriteOrder(bytes, order.positions, order.end);
  song.patterns.slice(0, count).forEach((p, i) => { if (p.length !== HSC_ROWS) warnings.push(`HSC-Tracker plays ${HSC_ROWS} rows of every pattern; pattern ${i} has ${p.length}`); });
  return { bytes, warnings };
}

export async function exportHsc(song: TrackerSong): Promise<CmfExportResult> {
  const src = song.adplugFileData, layout = song.uadePatternLayout;
  if (!src || !layout?.effectPatches) throw new Error('HSC-Tracker export needs the file the song was loaded from');
  const { bytes, warnings } = hscModule(song, src);
  refusedCells(song, layout, (p) => `HSC-Tracker voice ${p.channel + 1}, pattern ${p.pattern}, row ${p.row}`, warnings);
  return { data: bytes, filename: (song.adplugFileName ?? 'song.hsc').split('/').pop() ?? 'song.hsc', warnings };
}

/** An AdLib Tracker 2 file with the grid and the order list written in; the writer gives an unedited song its own bytes back. */
async function a2mForPlay(song: TrackerSong, file: ArrayBuffer): Promise<ArrayBuffer> {
  try { return (await writeA2m(song)).bytes.slice().buffer as ArrayBuffer; } catch (err) {
    console.warn('[AdPlug] the edits do not fit the .a2m file, playing it as loaded:', err);
    return file;
  }
}

/** What AdPlug is given for a song, at play and at a live edit: the file, its name, its companion files, the capture row length. */
export async function adplugLoadArgs(song: TrackerSong, file: ArrayBuffer): Promise<[ArrayBuffer, string, Array<{ name: string; data: Uint8Array }>, number | undefined]> {
  return [
    writableA2mVersion(song.adplugFileData) ? await a2mForPlay(song, file) : adplugModuleForPlay(song, file),
    song.adplugFileName || 'song.d00',
    [...song.uadeCompanionFiles ?? []].map(([name, data]) => ({ name, data: new Uint8Array(data) })),
    song.adplugTicksPerRow,
  ];
}

type CellPlace = { pattern: number; row: number; channel: number };

/** The places of edited cells the layout cannot write, each with a warning. */
function refusedCells(song: TrackerSong, layout: UADEPatternLayout, place: (p: CellPlace) => string, warnings: string[]): Set<string> {
  const refused = new Set<string>();
  for (const e of editedCells(song.patterns)) {
    const refusal = layout.effectPatches?.(e.pattern, e.row, e.channel, e.cell).refusal;
    if (!refusal) continue;
    refused.add(place(e));
    warnings.push(`${place(e)}: ${refusal}; it is not written`);
  }
  return refused;
}

async function exportStream(song: TrackerSong, label: string, fallbackName: string, notesNotPlayed: typeof cmfNotesNotPlayed): Promise<CmfExportResult> {
  const src = song.adplugFileData, layout = song.uadePatternLayout;
  if (!src || !layout?.effectPatches) throw new Error(`${label} export needs the file the song was loaded from`);
  const place = (p: CellPlace) => `${label} voice ${p.channel + 1}, pattern ${p.pattern}, row ${p.row}`;
  const warnings: string[] = [];
  const refused = refusedCells(song, layout, place, warnings);
  const { bytes, growRefused } = patchModuleByLayout(src, layout, song.patterns);
  for (const g of growRefused) if (!refused.has(place(g))) warnings.push(`${place(g)}: ${g.reason}; it is not written`);
  for (const n of notesNotPlayed(new Uint8Array(src), bytes, song.patterns)) {
    if (!refused.has(place(n))) warnings.push(`${place(n)}: the edits together make the player start or end this note differently`);
  }
  return { data: bytes, filename: (song.adplugFileName ?? fallbackName).split('/').pop() ?? fallbackName, warnings };
}
