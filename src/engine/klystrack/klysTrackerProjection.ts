/**
 * Klystrack song in the shared tracker store, so Grid, Piano Roll and Matrix draw and edit it.
 *
 * Single source of truth stays `useFormatStore.klysNative` (the engine's patterns + per-channel sequences).
 * The tracker store holds a projection of it:
 *
 *   tracker pattern p   = sequence step p (klysSequenceSteps): song rows steps[p] .. steps[p+1]-1,
 *                         every channel at its own offset into its pattern (klysCellAt), as KlysView draws it.
 *   tracker position p  = sequence step p (patternOrder[p] = p), tracker row = song row inside the step.
 *                         KlysEngine reports and seeks in step + row; it converts to the absolute song row at
 *                         the wasm boundary only (klys_set_song_position, g_mus.song_position).
 *
 * A grid edit (useTrackerStore.setCell) goes through klysCellChangeFor, the KlysView's own write path
 * (store + KlysEngine.setPatternStep); the klysNative update re-projects every step sharing the pattern.
 *
 * An order edit (insert, remove, repeat, move, another pattern) is written back into the sequences (klysOrder.ts) and the
 * engine, then projected again; one the file cannot hold is refused and taken back.
 *
 * shortcut: note and instrument only. Volume (0-0x80) and the 16-bit klystrack commands have no XM column
 * meaning, so they are neither projected nor written back; KlysView stays their editor. Sequence noteOffset
 * transposes are not reported through playTranspose (KlysView shows them in the channel label): follow-up.
 */
import type { Pattern, TrackerCell } from '@/types';
import type { KlysNativeData } from '@/types/tracker';
import { emptyPattern } from '@/lib/import/formats/Sc68Parser';
import { NOTE_OFF_VALUE } from '@/lib/tracker/noteValue';
import { klysCellAt, klysSequenceSteps, klysWindowAt } from '@/components/klystrack/klysAdapter';
import { klysCellChangeFor, pushKlysSequences } from '@/components/klystrack/klysEdit';
import { setLoadedOrder } from '@/lib/song/gridBaseline';
import { notify } from '@stores/useNotificationStore';
import { reorderKlysSong } from './klysOrder';
import { useFormatStore } from '@stores/useFormatStore';

const KLYS_NOTE_NONE = 0xFF;
const KLYS_NOTE_RELEASE = 0xFE;
const KLYS_LAST_NOTE = 95; // B-7; klystrack note 0 = C-0 (music.h)
const KLYS_INST_NONE = 0xFF;
/** Pattern id of a projected sequence step, followed by its number: an order edit is read back by it. */
const STEP_ID = 'klys-step-';

/** klystrack note byte -> tracker note (1 = C-0). */
export function klysNoteToTracker(n: number): number {
  if (n >= 0 && n <= KLYS_LAST_NOTE) return n + 1;
  return n === KLYS_NOTE_RELEASE ? NOTE_OFF_VALUE : 0;
}

/** Tracker note -> klystrack note byte, or null when klystrack cannot hold it. */
export function trackerNoteToKlys(n: number): number | null {
  if (n === 0) return KLYS_NOTE_NONE;
  if (n === NOTE_OFF_VALUE) return KLYS_NOTE_RELEASE;
  return n >= 1 && n <= KLYS_LAST_NOTE + 1 ? n - 1 : null;
}

/** Build the tracker patterns and the order: one of each per sequence step. */
export function projectKlysSong(native: KlysNativeData): { patterns: Pattern[]; patternOrder: number[] } {
  const steps = klysSequenceSteps(native);
  const patterns = steps.map((start, i) => {
    const { length } = klysWindowAt(native, steps, start);
    const pattern = emptyPattern(native.channels, length);
    pattern.id = `${STEP_ID}${i}`;
    pattern.name = `Row ${start}`;
    pattern.channels.forEach((c, ch) => {
      c.name = `Channel ${ch + 1}`;
      for (let r = 0; r < length; r++) {
        const at = klysCellAt(native, ch, start + r);
        if (!at) continue;
        const step = native.patterns[at.patternIdx].steps[at.stepIdx];
        if (!step) continue;
        const cell: TrackerCell = c.rows[r];
        cell.note = klysNoteToTracker(step.note);
        cell.instrument = step.instrument === KLYS_INST_NONE ? 0 : step.instrument + 1;
      }
    });
    return pattern;
  });
  const patternOrder = steps.map((_, i) => i);
  return { patterns, patternOrder };
}

/** Grid edit of tracker pattern `patternIndex` (a sequence step) -> klysNative + running engine. */
export function sendKlysGridEdit(patternIndex: number, channel: number, row: number, update: Partial<TrackerCell>): void {
  const native = useFormatStore.getState().klysNative;
  if (!native) return;
  const start = klysSequenceSteps(native)[patternIndex];
  if (start === undefined) return;
  const change = klysCellChangeFor({ start, length: 1 });
  if (update.note !== undefined) {
    const b = trackerNoteToKlys(update.note);
    if (b !== null) change(channel, row, 'note', b);
  }
  if (update.instrument !== undefined && update.instrument >= 0 && update.instrument <= 255) {
    change(channel, row, 'instrument', update.instrument === 0 ? KLYS_INST_NONE : update.instrument - 1);
  }
}

/** The parser's stub (before the engine posts the song) has no real cells: nothing to project. */
function projectable(): KlysNativeData | null {
  const f = useFormatStore.getState();
  return f.editorMode === 'klystrack' && f.klysNative && f.klysNative.instrumentsFrom !== 'stub' ? f.klysNative : null;
}

/** Kept: a test with two people in one process must not get the other one's store on a later projection. */
let trackerModule: Promise<TrackerModule> | null = null;

async function project(): Promise<void> {
  const native = projectable();
  if (!native) return;
  const { useTrackerStore, refusalNotice } = await (trackerModule ??= import('@/stores/useTrackerStore'));
  const { patterns, patternOrder } = projectKlysSong(native);
  const steps = klysSequenceSteps(native);
  // Dynamic like klysEdit: a static engine import would join the stores' import cycle.
  void import('./KlysEngine').then(({ KlysEngine }) => { if (KlysEngine.hasInstance()) KlysEngine.getInstance().setSequenceSteps(steps); });
  const pos = Math.min(useTrackerStore.getState().currentPositionIndex, patternOrder.length - 1);
  setLoadedOrder(patternOrder); // the file holds this order (nativeExportRouter compares with it)
  shown = native;
  watchOrder(useTrackerStore, refusalNotice);
  writing = true;
  try { useTrackerStore.setState({ patterns, patternOrder, currentPositionIndex: pos, currentPatternIndex: patternOrder[pos] }); }
  finally { writing = false; }
}

type TrackerModule = typeof import('@/stores/useTrackerStore');

/** The song the tracker store shows. It lags klysNative until the next projection, and the order's numbers are its steps. */
let shown: KlysNativeData | null = null;
/** The tracker store is being written from here: not an edit. */
let writing = false;
let watching = false;

/** Write the user's order edits into the song. The store comes in as an argument: a static import would join the stores' cycle. */
function watchOrder(store: TrackerModule['useTrackerStore'], refusalNotice: TrackerModule['refusalNotice']): void {
  if (watching) return;
  watching = true;
  store.subscribe((state, prev) => {
    if (writing || state.patternOrder === prev.patternOrder || !shown) return;
    const native = projectable();
    // Another song being loaded replaces the projected patterns.
    if (!native || !prev.patterns[0]?.id.startsWith(STEP_ID) || !state.patterns.some((p) => p.id.startsWith(STEP_ID))) return;
    const order = state.patternOrder.map((p) => {
      const id = state.patterns[p]?.id ?? '';
      return id.startsWith(STEP_ID) ? Number(id.slice(STEP_ID.length)) : -1;
    });
    // The order the song has already: nothing to write, unless an edit made since the last projection is being taken back.
    if (native.sequences === shown.sequences && order.length === prev.patterns.length && order.every((s, i) => s === i)) return;
    const next = reorderKlysSong({ ...shown, patterns: native.patterns }, order);
    if ('refused' in next) {
      notify.warning(refusalNotice(next.refused));
      writing = true;
      try { store.setState(prev); } finally { writing = false; }
      return;
    }
    useFormatStore.setState({ klysNative: { ...native, ...next } });
    pushKlysSequences();
  });
}

let installed = false;

/**
 * Keep the tracker store projected from klysNative while a klystrack song is the active song, and have the
 * engine read the song (the parser reads only the header) without waiting for KlysView to mount.
 * Called when a klystrack song is applied; the subscription is installed once.
 */
export function installKlysTrackerProjection(): void {
  const file = useFormatStore.getState().klysFileData;
  if (file) void import('@/hooks/useKlysSongData').then((m) => m.loadKlysSongData(file));
  void project();
  if (installed) return;
  installed = true;
  let timer: ReturnType<typeof setTimeout> | null = null;
  useFormatStore.subscribe((s, prev) => {
    if (s.klysNative !== prev.klysNative && !timer) {
      timer = setTimeout(() => { timer = null; void project(); }, 16);
    }
  });
}
