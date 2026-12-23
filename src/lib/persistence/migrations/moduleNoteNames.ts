/**
 * DigiBooster Pro, PTM, TCB Tracker and Face The Music grids saved before 2026-12-23 name every note 12
 * (DBM, PTM) or 36 (TCB, FTM) semitones above the note the module plays. A saved song keeps its module
 * bytes, so the old grid is told from a new one by comparing it with today's decode of those bytes: that
 * makes the step idempotent, and a grid that fits neither is left alone.
 */
import { isDigiBoosterProFormat, parseDigiBoosterProFile } from '@/lib/import/formats/DigiBoosterProParser';
import { isPTMFormat, decodePTM } from '@/lib/import/formats/PTMParser';
import { isTCBTrackerFormat, decodeTCBTracker } from '@/lib/import/formats/TCBTrackerParser';
import { isFaceTheMusicFormat, parseFaceTheMusicFile } from '@/lib/import/formats/FaceTheMusicParser';
import { hashCell } from '@/lib/song/gridBaseline';
import { noteValueToPitch, pitchToNoteValue } from '@/lib/tracker/noteValue';
import type { TrackerSong } from '@/engine/TrackerReplayer';
import type { InstrumentConfig } from '@/types/instrument';
import type { Pattern } from '@/types/tracker';

type Bytes = ArrayBuffer | Uint8Array | null | undefined;
export interface ModuleNoteBytes {
  digiBoosterProFileData?: Bytes;
  libopenmptFileData?: Bytes;
  uadeEditableFileData?: Bytes;
  faceTheMusicFileData?: Bytes;
}

/** Today's decode of the saved module and how far above it the old names were; null for every other song. */
function decodeSaved(engine: ModuleNoteBytes): { song: TrackerSong; shift: number } | null {
  for (const data of [engine.digiBoosterProFileData, engine.faceTheMusicFileData, engine.libopenmptFileData, engine.uadeEditableFileData]) {
    if (!data) continue;
    const bytes = new Uint8Array(data).slice();
    try {
      if (isDigiBoosterProFormat(bytes)) {
        const song = parseDigiBoosterProFile(bytes, 'saved.dbm');
        return song && { song, shift: 12 };
      }
      if (isFaceTheMusicFormat(bytes)) {
        const song = parseFaceTheMusicFile(bytes, 'saved.ftm');
        return song && { song, shift: 36 };
      }
      if (isPTMFormat(bytes.buffer)) return { song: decodePTM(bytes.buffer, 'saved.ptm'), shift: 12 };
      if (isTCBTrackerFormat(bytes.buffer)) return { song: decodeTCBTracker(bytes.buffer, 'saved.tcb'), shift: 36 };
    } catch (e) {
      console.warn('[migration] saved module not readable, note names kept as saved', e);
      return null;
    }
  }
  return null;
}

/** Mutates its arguments. `baseline` (hashes of the unedited cells) moves along, or every note would count as an edit. */
export function migrateModuleNoteNames(
  patterns: Pattern[], instruments: InstrumentConfig[], engine: ModuleNoteBytes, baseline?: number[][] | null,
): void {
  const decoded = decodeSaved(engine);
  if (!decoded) return;
  const { song, shift } = decoded;
  const freshNote = (p: number, c: number, r: number) => song.patterns[p]?.channels[c]?.rows[r]?.note ?? 0;

  let old = 0, named = 0;
  patterns.forEach((p, pi) => p.channels.forEach((ch, c) => ch.rows.forEach((cell, r) => {
    const pitch = noteValueToPitch(freshNote(pi, c, r));
    if (pitch === null) return;
    if (cell.note === pitch + shift) old++;
    else if (cell.note === freshNote(pi, c, r)) named++;
  })));
  if (old <= named) return;

  // An instrument the user swapped for a synth plays the grid note itself: its notes keep their pitch.
  const fileType = new Map(song.instruments.map((i) => [i.id, i.synthType]));
  const swapped = new Set(instruments.filter((i) => fileType.get(i.id) !== i.synthType).map((i) => i.id));
  // shortcut: a cell without an instrument number takes the channel's last one in pattern order, not play order;
  // walk the song order when a swapped instrument is reported an octave off.
  const last: number[] = [];

  patterns.forEach((p, pi) => {
    let flat = 0;
    p.channels.forEach((ch, c) => ch.rows.forEach((cell, r) => {
      const i = flat++;
      if (cell.instrument > 0) last[c] = cell.instrument;
      const unedited = baseline?.[pi]?.[i] === hashCell(cell);
      const kept = cell.note;
      // 97 was also the old name of a pitched note; the module says which one it is.
      const isKeyOff = kept === 97 && noteValueToPitch(freshNote(pi, c, r)) !== 97 - shift;
      if (kept > 0 && !isKeyOff) cell.note = pitchToNoteValue(kept - shift);
      for (const col of cell.extraNotes ?? []) {
        if (col.note && col.note !== 97 && !swapped.has(col.instrument || last[c])) col.note = pitchToNoteValue(col.note - shift);
      }
      if (unedited) baseline![pi][i] = hashCell(cell);
      if (swapped.has(last[c])) cell.note = kept;
    }));
  });

  // DBM and PTM samplers were built for ProTracker names and Amiga periods; the file's own are C-4 at the sample's rate.
  if (shift === 12) for (const inst of instruments) {
    const mod = inst.metadata?.modPlayback;
    if (inst.synthType !== 'Sampler' || inst.sample?.baseNote !== 'C3' || !mod?.usePeriodPlayback) continue;
    inst.sample.baseNote = 'C4';
    mod.usePeriodPlayback = false;
  }
}
