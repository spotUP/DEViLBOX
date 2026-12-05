import { describe, it, expect, beforeEach, vi } from 'vitest';
import {
  markInstrumentEditorOpenStart,
  measureInstrumentEditorFirstPaint,
  trackInstrumentEditorControlsLoad,
} from '../instrumentEditorOpenMarks';

const count = (name: string) => performance.getEntriesByName(name).length;

describe('instrumentEditorOpenMarks', () => {
  beforeEach(() => {
    performance.clearMarks();
    performance.clearMeasures();
    // Run animation frames at once: node has no requestAnimationFrame.
    vi.stubGlobal('requestAnimationFrame', (cb: FrameRequestCallback) => { cb(0); return 0; });
  });

  it('measures first paint and a controls load that began during the open', () => {
    markInstrumentEditorOpenStart();
    const controlsDone = trackInstrumentEditorControlsLoad();
    measureInstrumentEditorFirstPaint();
    controlsDone();
    expect(count('instrument-editor-open:start')).toBe(1);
    expect(count('instrument-editor-open:first-paint')).toBe(1);
    expect(count('instrument-editor-open:controls')).toBe(1);
  });

  it('ignores a controls load that begins after the open finished, and a mount without a start', () => {
    measureInstrumentEditorFirstPaint();
    expect(count('instrument-editor-open:first-paint')).toBe(0);

    markInstrumentEditorOpenStart();
    measureInstrumentEditorFirstPaint();
    trackInstrumentEditorControlsLoad()();
    expect(count('instrument-editor-open:first-paint')).toBe(1);
    expect(count('instrument-editor-open:controls')).toBe(0);
  });
});
