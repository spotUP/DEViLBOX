/**
 * Timing marks for opening the instrument / synth editor (User Timing API).
 *
 * Read them in the browser console:
 *   performance.getEntriesByName('instrument-editor-open:first-paint').at(-1)?.duration
 *   performance.getEntriesByName('instrument-editor-open:controls').at(-1)?.duration
 *
 *   instrument-editor-open:start        mark    openModal('instruments') was called
 *   instrument-editor-open:first-paint  measure start -> first frame painted with the modal mounted
 *   instrument-editor-open:controls     measure start -> the per-synth lazy controls replaced the
 *                                               "Loading controls..." spinner. Only written when the
 *                                               spinner was shown during that open; no entry means
 *                                               the controls were already loaded.
 */

const START = 'instrument-editor-open:start';
const FIRST_PAINT = 'instrument-editor-open:first-paint';
const CONTROLS = 'instrument-editor-open:controls';

// 'opening' lasts from the start mark to the first painted frame.
let opening = false;

function measureFromStart(name: string): number | null {
  try {
    return performance.measure(name, START).duration;
  } catch {
    return null; // start mark missing (modal mounted by another path)
  }
}

export function markInstrumentEditorOpenStart(): void {
  performance.clearMarks(START);
  performance.mark(START);
  opening = true;
}

/** Call once the modal is mounted; measures after the next painted frame. */
export function measureInstrumentEditorFirstPaint(): void {
  if (!opening) return;
  requestAnimationFrame(() => requestAnimationFrame(() => {
    if (!opening) return;
    opening = false;
    measureFromStart(FIRST_PAINT);
  }));
}

/**
 * Call when the "Loading controls..." spinner mounts; call the returned function
 * when it unmounts. A spinner that appears after the open finished (the user
 * switched synth type later) is ignored, so the measure never spans idle time.
 */
export function trackInstrumentEditorControlsLoad(): () => void {
  if (!opening) return () => {};
  return () => { measureFromStart(CONTROLS); };
}
