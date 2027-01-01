/**
 * Owner 2027-01-01: with the phone held sideways and the Dub Deck open, the piano keys are hidden; they come
 * back when the deck closes. Before, both stood under the pattern and the deck had one row of its moves left.
 */
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { sidewaysPianoShown } from '../sidewaysPianoShown';

describe('piano keys of a phone held sideways', () => {
  it('give way to an open Dub Deck and are back when it closes', () => {
    expect(sidewaysPianoShown({ sidewaysKeys: true, dubOpen: false })).toBe(true);
    expect(sidewaysPianoShown({ sidewaysKeys: true, dubOpen: true })).toBe(false);
    expect(sidewaysPianoShown({ sidewaysKeys: true, dubOpen: false })).toBe(true);
  });
  it('are not brought up by the deck where there were none', () => {
    expect(sidewaysPianoShown({ sidewaysKeys: false, dubOpen: false })).toBe(false);
    expect(sidewaysPianoShown({ sidewaysKeys: false, dubOpen: true })).toBe(false);
  });
  it('is the rule the tracker view mounts the keys by, fed from the open bottom panel', () => {
    const view = readFileSync(resolve(__dirname, '../../TrackerView.tsx'), 'utf8');
    expect(view).toContain("const dubOpen = useUIStore((s) => s.bottomPanel === 'dub');");
    expect(view).toContain('const sidewaysPiano = sidewaysPianoShown({ sidewaysKeys, dubOpen });');
    expect(view).toMatch(/\{sidewaysPiano && <SidewaysKeys /);
    expect(view).not.toMatch(/\{sidewaysKeys && <SidewaysKeys /);
    // the row of edit tools does not go with them
    expect(view).toMatch(/\{sidewaysKeys && \(\s*<SidewaysTrackerBar /);
  });
});
