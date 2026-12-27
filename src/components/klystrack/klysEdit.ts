/**
 * Klystrack edits - ONE write path for the klystrack view's pattern grid and sequence matrix.
 *
 * The cells the view draws are `klysNative` (patterns + per-channel sequences, the model the engine plays and
 * the exporter serializes through the engine). An edit writes the store and then the running engine's own
 * memory (klys_set_pattern_step / klys_set_sequence_entry), so it is heard the next time the song reaches it.
 * Before this the grid mutated the store's step object in place and the matrix never told the engine.
 */
import { useFormatStore } from '@stores/useFormatStore';
import type { OnCellChange } from '@/components/shared/format-editor-types';
import type { KlysNativeData } from '@/types/tracker';
import { sameJson } from '@/lib/tracker/patternMerge';
import { klysCellAt, type KlysWindow } from './klysAdapter';

type StepField = 'note' | 'instrument' | 'ctrl' | 'volume' | 'command';
const STEP_FIELDS: readonly string[] = ['note', 'instrument', 'ctrl', 'volume', 'command'];

/**
 * Loaded files (klysFileData) whose song was edited in the running engine. The engine's memory then holds
 * the edits and the file bytes do not: Play loads the engine's own serialisation instead (editedModuleForPlay).
 */
const editedFiles = new WeakSet<ArrayBuffer>();

export function markEdited(): void {
  const { klysFileData: file, klysNative } = useFormatStore.getState();
  if (file) editedFiles.add(file);
  // Saved with the project. Without wavetables the engine has not read the file yet and the patterns are the parser's placeholders.
  if (klysNative?.wavetables && !klysNative.songEdited) {
    useFormatStore.setState((s) => { if (s.klysNative) s.klysNative.songEdited = true; });
  }
}

/** True when the song loaded from `file` was edited in the engine since it was opened. */
export function klysFileIsEdited(file: ArrayBuffer | undefined): boolean {
  return !!file && editedFiles.has(file);
}

/** Hand one pattern step to the running engine. No engine yet: the next load reads the edited store via export. */
function pushStep(patternIdx: number, stepIdx: number): void {
  const step = useFormatStore.getState().klysNative?.patterns[patternIdx]?.steps[stepIdx];
  if (!step) return;
  void import('@/engine/klystrack/KlysEngine').then(({ KlysEngine }) => {
    if (!KlysEngine.hasInstance()) return;
    markEdited();
    KlysEngine.getInstance().setPatternStep(
      patternIdx, stepIdx, step.note, step.instrument, step.ctrl, step.volume,
      step.command & 0xFF, (step.command >> 8) & 0xFF,
    );
  });
}

const EMPTY_STEP = { note: 0xFF, instrument: 0xFF, ctrl: 0, volume: 0xFF, command: 0 } as const;

/**
 * Shift the steps of pattern `patternIdx` from `stepIdx` on by one (klystrack Insert / Backspace in the pattern
 * editor, event.c): `dir` +1 opens an empty step at stepIdx and drops the last; -1 removes stepIdx and leaves an
 * empty last step. The pattern length stays (the original grows or shrinks it only with Alt).
 */
function shiftKlysSteps(patternIdx: number, stepIdx: number, dir: 1 | -1): void {
  const steps = useFormatStore.getState().klysNative?.patterns[patternIdx]?.steps;
  if (!steps || stepIdx < 0 || stepIdx >= steps.length) return;
  const snapshot = steps.map((s) => ({ ...s }));
  const set = useFormatStore.getState().setKlysPatternStep;
  for (let i = stepIdx; i < snapshot.length; i++) {
    const src = dir === 1 ? (i === stepIdx ? EMPTY_STEP : snapshot[i - 1]) : (snapshot[i + 1] ?? EMPTY_STEP);
    for (const f of STEP_FIELDS as readonly StepField[]) set(patternIdx, i, f, src[f]);
    pushStep(patternIdx, i);
  }
}

/** Insert an empty step at `stepIdx` of pattern `patternIdx`, shifting the rest down. */
export function insertKlysStep(patternIdx: number, stepIdx: number): void { shiftKlysSteps(patternIdx, stepIdx, 1); }

/** Delete step `stepIdx` of pattern `patternIdx`, shifting the rest up. */
export function deleteKlysStep(patternIdx: number, stepIdx: number): void { shiftKlysSteps(patternIdx, stepIdx, -1); }

/**
 * The pattern grid's cell edit for a window of song rows (klysToFormatChannels): row r of channel ch is the
 * step that channel plays at song row window.start + r. A row where the channel plays nothing has no step to edit.
 */
export function klysCellChangeFor(window: KlysWindow): OnCellChange {
  return (channelIdx, rowIdx, columnKey, value) => {
    if (!STEP_FIELDS.includes(columnKey)) return;
    const native = useFormatStore.getState().klysNative;
    if (!native) return;
    const at = klysCellAt(native, channelIdx, window.start + rowIdx);
    if (!at) return;
    useFormatStore.getState().setKlysPatternStep(at.patternIdx, at.stepIdx, columnKey as StepField, value);
    pushStep(at.patternIdx, at.stepIdx);
  };
}

/** Hand every channel's sequence, the song length and the loop start to the running engine. */
export function pushKlysSequences(): void {
  const native = useFormatStore.getState().klysNative;
  if (!native) return;
  void import('@/engine/klystrack/KlysEngine').then(({ KlysEngine }) => {
    if (!KlysEngine.hasInstance()) return;
    markEdited();
    KlysEngine.getInstance().setSequences(native);
  });
}

/** The sequence matrix's edit of channel `ch`'s entry at song row `songRow`. */
export function klysSequenceChange(ch: number, songRow: number, field: 'pattern' | 'noteOffset', value: number): void {
  const count = useFormatStore.getState().klysNative?.sequences[ch]?.entries.length;
  useFormatStore.getState().setKlysSequenceEntry(ch, songRow, field, value);
  const entries = useFormatStore.getState().klysNative?.sequences[ch]?.entries ?? [];
  const pos = entries.findIndex((e) => e.position === songRow);
  if (pos < 0) return;
  // A new entry moves the ones after it: writing it alone overwrote the entry the engine had at that place.
  if (entries.length !== count) { pushKlysSequences(); return; }
  const e = entries[pos];
  void import('@/engine/klystrack/KlysEngine').then(({ KlysEngine }) => {
    if (!KlysEngine.hasInstance()) return;
    markEdited();
    KlysEngine.getInstance().setSequenceEntry(ch, pos, e.position, e.pattern, e.noteOffset);
  });
}

/** Write patterns and sequences changed by the other person of a session: the store, then the running engine. */
export function writeKlysSong(next: Pick<KlysNativeData, 'patterns' | 'sequences' | 'songLength' | 'loopPoint'>): void {
  const was = useFormatStore.getState().klysNative;
  if (!was) return;
  useFormatStore.setState({ klysNative: { ...was, ...next } });
  markEdited(); // also without an engine: one that starts later must not put the file's song back
  next.patterns.forEach((p, i) => {
    if (p === was.patterns[i]) return;
    p.steps.forEach((step, s) => { if (!sameJson(step, was.patterns[i]?.steps[s])) pushStep(i, s); });
  });
  if (next.sequences !== was.sequences) pushKlysSequences();
}
