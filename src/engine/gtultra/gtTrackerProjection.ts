/**
 * GoatTracker song in the shared tracker store, so Grid, Piano Roll and Matrix draw and edit it.
 *
 * Single source of truth stays the GT Ultra WASM song, mirrored in useGTUltraStore
 * (orderData / patternData). The tracker store holds a projection of it:
 *
 *   tracker pattern p = GoatTracker order position p (the row GTUltraView's order matrix shows),
 *   channel ch        = the GT pattern channel ch's order list names at p (resolveOrderPattern,
 *                       command bytes skipped forward, as GTUltraView resolves it).
 *
 * A grid edit (useTrackerStore.setCell) writes the GT pattern cell into WASM and re-reads the
 * pattern; the GT store update re-projects every position that shares that pattern.
 *
 * shortcut: note and instrument only. GT commands 5-F have no XM meaning, so effects are neither
 * projected nor written back; the Tracker view stays the command editor. Order-list transposes
 * (0xE0..0xFE) are not reported through playTranspose, same as GTUltraView's display.
 */
import type { Pattern, TrackerCell } from '@/types';
import { emptyPattern } from '@/lib/import/formats/Sc68Parser';
import { resolveOrderPattern, GT_FIRSTNOTE, GT_LASTNOTE, GT_REST } from '@/components/gtultra/gtuAdapter';
import { NOTE_OFF_VALUE } from '@/lib/tracker/noteValue';
import { useGTUltraStore } from '@/stores/useGTUltraStore';

const GT_KEYOFF = 0xBE;
const GT_ORDER_END = 0xFF;

/** GT note byte -> tracker note (1 = C-0). REST and KEYON draw empty. */
export function gtNoteToTracker(b: number): number {
  if (b >= GT_FIRSTNOTE && b <= GT_LASTNOTE) return b - GT_FIRSTNOTE + 1;
  if (b === GT_KEYOFF) return NOTE_OFF_VALUE;
  return 0;
}

/** Tracker note -> GT note byte, or null when GoatTracker cannot hold it. */
export function trackerNoteToGt(n: number): number | null {
  if (n === 0) return GT_REST;
  if (n === NOTE_OFF_VALUE) return GT_KEYOFF;
  const b = n - 1 + GT_FIRSTNOTE;
  return n >= 1 && b <= GT_LASTNOTE ? b : null;
}

/** Order positions to show: the longest channel order list up to its end marker. */
function positionCount(orderData: ArrayLike<Uint8Array>, channelCount: number): number {
  let n = 1;
  for (let ch = 0; ch < channelCount; ch++) {
    const o = orderData[ch];
    if (!o) continue;
    const end = o.indexOf(GT_ORDER_END);
    n = Math.max(n, end < 0 ? o.length : end);
  }
  return n;
}

type PatternMap = Map<number, { length: number; data: Uint8Array }>;

/** Build the tracker patterns (one per order position) from the GT store data. */
export function projectGTSong(channelCount: number, orderData: ArrayLike<Uint8Array>, patternData: PatternMap): Pattern[] {
  const out: Pattern[] = [];
  for (let pos = 0, n = positionCount(orderData, channelCount); pos < n; pos++) {
    const pats = Array.from({ length: channelCount }, (_, ch) => patternData.get(resolveOrderPattern(orderData[ch], pos)));
    const len = Math.max(1, ...pats.map((p) => p?.length ?? 0));
    const pattern = emptyPattern(channelCount, len);
    pattern.id = `gt-pos-${pos}`;
    pattern.name = `Position ${pos.toString(16).toUpperCase().padStart(2, '0')}`;
    pattern.channels.forEach((c, ch) => {
      c.name = `Voice ${ch + 1}`;
      const p = pats[ch];
      if (!p) return;
      for (let row = 0; row < p.length; row++) {
        const cell: TrackerCell = c.rows[row];
        cell.note = gtNoteToTracker(p.data[row * 4]);
        cell.instrument = p.data[row * 4 + 1];
      }
    });
    out.push(pattern);
  }
  return out;
}

/** GT pattern / column writes for a grid edit at order position `pos`; empty when it lands outside the GT pattern. */
export function gtCellWrites(
  pos: number, channel: number, row: number, update: Partial<TrackerCell>,
  orderData: ArrayLike<Uint8Array>, patternData: PatternMap,
): { pattern: number; col: number; value: number }[] {
  const pattern = resolveOrderPattern(orderData[channel], pos);
  const p = patternData.get(pattern);
  if (!p || row >= p.length) return [];
  const writes: { pattern: number; col: number; value: number }[] = [];
  if (update.note !== undefined) {
    const b = trackerNoteToGt(update.note);
    if (b !== null) writes.push({ pattern, col: 0, value: b });
  }
  if (update.instrument !== undefined && update.instrument >= 0 && update.instrument <= 63) {
    writes.push({ pattern, col: 1, value: update.instrument });
  }
  return writes;
}

/** Grid edit -> GT Ultra WASM pattern, then re-read it so GT store, Tracker view and grid agree. */
export function sendGTGridEdit(pos: number, channel: number, row: number, update: Partial<TrackerCell>): void {
  const gt = useGTUltraStore.getState();
  if (!gt.engine) return;
  const writes = gtCellWrites(pos, channel, row, update, gt.orderData, gt.patternData);
  for (const w of writes) gt.engine.setPatternCell(w.pattern, row, w.col, w.value);
  if (writes.length) gt.refreshPatternData(writes[0].pattern);
}

/** FT2 Length on a GT song: every channel's GT pattern at order position `pos` gets `rows` rows in WASM, so the song (and its export) changes, then re-reads them. */
export function setGTPositionLength(pos: number, rows: number): void {
  const gt = useGTUltraStore.getState();
  if (!gt.engine) return;
  const pats = new Set(gt.orderData.slice(0, gt.sidCount * 3).map((o) => resolveOrderPattern(o, pos)));
  for (const p of pats) gt.engine.setPatternLength(p, rows);
  gt.engine.checkpointUndo();
  for (const p of pats) gt.refreshPatternData(p);
}

/** Put a format projection (one tracker pattern per order position) into the tracker store. Shared by the GT, SF2 and CheeseCutter projections. */
export async function setProjectedPatterns(patterns: Pattern[]): Promise<void> {
  const { useTrackerStore } = await import('@/stores/useTrackerStore');
  const t = useTrackerStore.getState();
  useTrackerStore.setState({
    patterns,
    patternOrder: patterns.map((_, i) => i),
    currentPatternIndex: Math.min(t.currentPatternIndex, patterns.length - 1),
    currentPositionIndex: Math.min(t.currentPositionIndex, patterns.length - 1),
  });
}

/** Move the grid to the playing order position when `mode` is the active editor. */
export async function followPlayingPosition(mode: string, songPos: number): Promise<void> {
  if ((await import('@/stores/useFormatStore')).useFormatStore.getState().editorMode !== mode) return;
  // Position, not pattern: the order/position counter reads currentPositionIndex (projection: pattern i = position i).
  (await import('@/stores/useTrackerStore')).useTrackerStore.getState().setCurrentPosition(songPos, true);
}

let installed = false;

/**
 * Keep the tracker store projected from the GT store while a GoatTracker song is the active song.
 * Idempotent; installed when a GoatTracker song is applied.
 */
export function installGTTrackerProjection(): void {
  if (installed) return;
  installed = true;
  let timer: ReturnType<typeof setTimeout> | null = null;
  const isGTSong = async () => (await import('@/stores/useFormatStore')).useFormatStore.getState().editorMode === 'goattracker';
  const project = async () => {
    timer = null;
    if (!(await isGTSong())) return;
    const gt = useGTUltraStore.getState();
    await setProjectedPatterns(projectGTSong(gt.sidCount * 3, gt.orderData, gt.patternData));
  };
  useGTUltraStore.subscribe((s, prev) => {
    // One projection per burst: a song load answers with one message per pattern.
    if ((s.orderData !== prev.orderData || s.patternData !== prev.patternData || s.sidCount !== prev.sidCount) && !timer) {
      timer = setTimeout(() => { void project(); }, 16);
    }
    // The grid follows the playing order position.
    if (s.playing && s.playbackPos.songPos !== prev.playbackPos.songPos) {
      void followPlayingPosition('goattracker', s.playbackPos.songPos);
    }
  });
}
