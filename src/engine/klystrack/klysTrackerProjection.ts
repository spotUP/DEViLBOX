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
 * shortcut: note and instrument only. Volume (0-0x80) and the 16-bit klystrack commands have no XM column
 * meaning, so they are neither projected nor written back; KlysView stays their editor. Sequence noteOffset
 * transposes are not reported through playTranspose (KlysView shows them in the channel label): follow-up.
 */
import type { Pattern, TrackerCell } from '@/types';
import type { KlysNativeData } from '@/types/tracker';
import { emptyPattern } from '@/lib/import/formats/Sc68Parser';
import { NOTE_OFF_VALUE } from '@/lib/tracker/noteValue';
import { klysCellAt, klysSequenceSteps, klysWindowAt } from '@/components/klystrack/klysAdapter';
import { klysCellChangeFor } from '@/components/klystrack/klysEdit';
import { useFormatStore } from '@stores/useFormatStore';

const KLYS_NOTE_NONE = 0xFF;
const KLYS_NOTE_RELEASE = 0xFE;
const KLYS_LAST_NOTE = 95; // B-7; klystrack note 0 = C-0 (music.h)
const KLYS_INST_NONE = 0xFF;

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
    pattern.id = `klys-step-${i}`;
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

async function project(): Promise<void> {
  const native = projectable();
  if (!native) return;
  const { useTrackerStore } = await import('@/stores/useTrackerStore');
  const { patterns, patternOrder } = projectKlysSong(native);
  const steps = klysSequenceSteps(native);
  // Dynamic like klysEdit: a static engine import would join the stores' import cycle.
  void import('./KlysEngine').then(({ KlysEngine }) => { if (KlysEngine.hasInstance()) KlysEngine.getInstance().setSequenceSteps(steps); });
  const pos = Math.min(useTrackerStore.getState().currentPositionIndex, patternOrder.length - 1);
  useTrackerStore.setState({ patterns, patternOrder, currentPositionIndex: pos, currentPatternIndex: patternOrder[pos] });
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
