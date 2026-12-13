/**
 * CheeseCutter song in the shared tracker store, so Grid, Piano Roll and Matrix draw and edit it.
 * Same pattern as gtTrackerProjection (GoatTracker).
 *
 * Single source of truth stays useCheeseCutterStore (sequences + track lists). The tracker store holds a projection:
 *
 *   tracker pattern p = track-list position p (the row the CheeseCutter track lists show),
 *   channel v         = the sequence voice v's track list names at p (end markers draw empty).
 *
 * Note mapping: CC note 3 = C-0 = tracker 1, CC 1 (OFF) = key-off, CC 0 (empty) and 2 (ON) draw empty.
 * CC instrument 0..47 = tracker instrument 1..48, -1 = empty.
 *
 * A grid edit (useTrackerStore.setCell) writes useCheeseCutterStore.setSequenceCell; the store
 * subscription here re-projects and writes the changed sequence bytes into the running
 * CheeseCutterEngine. It lives for the whole song (not only while CheeseCutterView is mounted),
 * so Grid / Piano Roll / Matrix edits reach the engine too.
 *
 * shortcut: note and instrument only. CC commands index the command table and have no XM meaning,
 * so effects are neither projected nor written back. Track-list transposes are not reported through
 * playTranspose, same as the CheeseCutter view's sequence display.
 */
import type { Pattern, TrackerCell } from '@/types';
import { emptyPattern } from '@/lib/import/formats/Sc68Parser';
import { NOTE_OFF_VALUE } from '@/lib/tracker/noteValue';
import { useCheeseCutterStore, type CCSequenceRow, type CCTrackListEntry } from '@/stores/useCheeseCutterStore';
import { ccSequenceWrites } from '@/hooks/useCheeseCutterEngine';
import { setProjectedPatterns, followPlayingPosition } from '@/engine/gtultra/gtTrackerProjection';

const CC_NOTE_OFF = 1;
const CC_NOTE_BASE = 3; // C-0
const CC_MAX_INSTRUMENT = 47;
const MAX_TRACKER_NOTE = 96;

type CCSequences = Array<{ rows: CCSequenceRow[] }>;

/** CC note byte -> tracker note. */
export function ccNoteToTracker(n: number): number {
  if (n >= CC_NOTE_BASE) return n - CC_NOTE_BASE + 1;
  return n === CC_NOTE_OFF ? NOTE_OFF_VALUE : 0;
}

/** Tracker note -> CC note byte, or null when CheeseCutter cannot hold it. */
export function trackerNoteToCC(n: number): number | null {
  if (n === 0) return 0;
  if (n === NOTE_OFF_VALUE) return CC_NOTE_OFF;
  return n >= 1 && n <= MAX_TRACKER_NOTE ? n - 1 + CC_NOTE_BASE : null;
}

const seqAt = (list: CCTrackListEntry[] | undefined, pos: number): number => {
  const e = list?.[pos];
  return e && !e.isEnd ? e.sequence : -1;
};

/** Positions to show: the longest voice track list up to its end marker. */
function positionCount(trackLists: CCTrackListEntry[][]): number {
  let n = 1;
  for (const list of trackLists) {
    const end = list.findIndex((e) => e.isEnd);
    n = Math.max(n, end < 0 ? list.length : end);
  }
  return n;
}

/** Build the tracker patterns (one per track-list position) from the CC store data. */
export function projectCCSong(trackLists: CCTrackListEntry[][], sequences: CCSequences): Pattern[] {
  const voices = trackLists.length;
  const out: Pattern[] = [];
  for (let pos = 0, n = positionCount(trackLists); pos < n; pos++) {
    const seqs = trackLists.map((list) => sequences[seqAt(list, pos)]);
    const pattern = emptyPattern(voices, Math.min(256, Math.max(1, ...seqs.map((s) => s?.rows.length ?? 0))));
    pattern.id = `cc-pos-${pos}`;
    pattern.name = `Position ${pos.toString(16).toUpperCase().padStart(2, '0')}`;
    pattern.channels.forEach((c, v) => {
      c.name = `Voice ${v + 1}`;
      const rows = seqs[v]?.rows;
      if (!rows) return;
      for (let row = 0; row < rows.length && row < c.rows.length; row++) {
        const cell: TrackerCell = c.rows[row];
        cell.note = ccNoteToTracker(rows[row].note);
        cell.instrument = rows[row].instrument >= 0 ? rows[row].instrument + 1 : 0;
      }
    });
    out.push(pattern);
  }
  return out;
}

/** CC sequence field writes for a grid edit at position `pos`; empty when it lands outside the sequence. */
export function ccCellWrites(
  pos: number, voice: number, row: number, update: Partial<TrackerCell>,
  trackLists: CCTrackListEntry[][], sequences: CCSequences,
): { seqIdx: number; field: 'note' | 'instrument'; value: number }[] {
  const seqIdx = seqAt(trackLists[voice], pos);
  const seq = sequences[seqIdx];
  if (!seq || row >= seq.rows.length) return [];
  const writes: { seqIdx: number; field: 'note' | 'instrument'; value: number }[] = [];
  if (update.note !== undefined) {
    const b = trackerNoteToCC(update.note);
    if (b !== null) writes.push({ seqIdx, field: 'note', value: b });
  }
  if (update.instrument !== undefined && update.instrument >= 0 && update.instrument <= CC_MAX_INSTRUMENT + 1) {
    writes.push({ seqIdx, field: 'instrument', value: update.instrument - 1 });
  }
  return writes;
}

/** Grid edit -> useCheeseCutterStore sequence; the store subscription re-projects and writes the engine. */
export function sendCCGridEdit(pos: number, voice: number, row: number, update: Partial<TrackerCell>): void {
  const cc = useCheeseCutterStore.getState();
  for (const w of ccCellWrites(pos, voice, row, update, cc.trackLists, cc.sequences)) {
    cc.setSequenceCell(w.seqIdx, row, w.field, w.value);
  }
}

/**
 * The C64 image a play start loads: the loaded file's image with every sequence of the store written into it.
 * Edits live in useCheeseCutterStore; the file image is the song as loaded, so loading it bare drops them.
 */
export function ccPlaybackImage(fileData: ArrayBuffer): ArrayBuffer {
  const s = useCheeseCutterStore.getState();
  if (!s.loaded) return fileData;
  // Diffed against empty sequences = every row, plus the end marker.
  const { addrs, values } = ccSequenceWrites(s.sequences.map(() => ({ rows: [] })), s.sequences, s.sequenceAddrs);
  const mem = new Uint8Array(fileData.slice(0));
  addrs.forEach((a, i) => { if (a < mem.length) mem[a] = values[i]; });
  return mem.buffer;
}

let installed = false;

/** Keep the tracker store projected from useCheeseCutterStore while a CheeseCutter song is active. Idempotent. */
export function installCCTrackerProjection(): void {
  if (installed) return;
  installed = true;
  let timer: ReturnType<typeof setTimeout> | null = null;
  const project = async () => {
    timer = null;
    if ((await import('@/stores/useFormatStore')).useFormatStore.getState().editorMode !== 'cheesecutter') return;
    const s = useCheeseCutterStore.getState();
    if (s.loaded) await setProjectedPatterns(projectCCSong(s.trackLists, s.sequences));
  };
  useCheeseCutterStore.subscribe((s, prev) => {
    if ((s.sequences !== prev.sequences || s.trackLists !== prev.trackLists || s.loaded !== prev.loaded) && !timer) {
      timer = setTimeout(() => { void project(); }, 16);
    }
    // Sequence edits (grid, CheeseCutter view, undo) into engine RAM. Moved here from useCheeseCutterLiveSync
    // so they reach the engine while another view is showing.
    const { addrs, values } = ccSequenceWrites(prev.sequences, s.sequences, s.sequenceAddrs);
    if (addrs.length > 0) {
      void import('@/engine/cheesecut/CheeseCutterEngine').then(({ CheeseCutterEngine }) => {
        if (CheeseCutterEngine.hasInstance()) CheeseCutterEngine.getInstance().writeBytes(addrs, values);
      });
    }
    if (s.playing && s.playbackPos.songPos !== prev.playbackPos.songPos) {
      void followPlayingPosition('cheesecutter', s.playbackPos.songPos);
    }
  });
  // Installed after the first song's store load (dynamic import): project that song now.
  timer = setTimeout(() => { void project(); }, 16);
}
