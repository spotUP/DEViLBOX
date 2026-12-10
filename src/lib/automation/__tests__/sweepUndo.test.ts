import { describe, it, expect } from 'vitest';
import { insertShapeOverRange, SWEEP_TEMPLATES } from '../sweep';
import { useAutomationStore } from '@stores/useAutomationStore';
import { useTrackerStore } from '@stores/useTrackerStore';

describe('sweep insert undo', () => {
  it('one undo step removes a sweep that spans two patterns', async () => {
    const before = useAutomationStore.getState().curves;
    insertShapeOverRange('masterFx.fx1.wet', [
      { patternId: 'p1', rowStart: 0, rowEnd: 63 },
      { patternId: 'p2', rowStart: 0, rowEnd: 15 },
    ], SWEEP_TEMPLATES[0], 0, 1, 1, false, () => 64);
    const after = useAutomationStore.getState().curves;
    expect(after).not.toBe(before);
    expect(after.filter((c) => c.parameter === 'masterFx.fx1.wet')).toHaveLength(2);

    useTrackerStore.getState().undoEdit();
    await new Promise((r) => setTimeout(r, 0));
    await import('@stores/useAutomationStore');
    await new Promise((r) => setTimeout(r, 0));
    expect(useAutomationStore.getState().curves).toEqual(before);

    useTrackerStore.getState().redoEdit();
    await new Promise((r) => setTimeout(r, 0));
    expect(useAutomationStore.getState().curves).toEqual(after);
  });
});
