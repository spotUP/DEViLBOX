/**
 * SCR-P9.4 (section 64): the Auto DJ debug view shows the Auto Scratch
 * telemetry the scratch performer publishes to `autoDJScratchTelemetry` -
 * mode, state, style, bar, arc, source, opportunity, budget, last phrase fit
 * and the reasons - and an empty note before Auto Scratch has run.
 */
import { describe, it, expect, afterEach } from 'vitest';
import { render, cleanup } from '@testing-library/react';

import { DJAutoDJDebugPanel } from '../DJAutoDJDebugPanel';
import { useDJStore } from '@/stores/useDJStore';
import type { ScratchDJTelemetry } from '@/engine/dj/scratch/DJScratchDJ';

const fixture: ScratchDJTelemetry = {
  state: 'FEATURE',
  mode: 'MUSICAL',
  style: 'boomBap',
  bar: 17,
  arcPhase: 'peak',
  arcPhases: ['establish', 'build', 'peak'],
  budget: 0.42,
  budgetBand: 'feature',
  peak: true,
  source: 'crate AH_STANDARD',
  opportunity: { kind: 'breakdownEntry', bar: 17, role: 'ANSWER', maxLevel: 3, reason: 'breakdown entry' },
  lastEvaluation: null,
  reasons: ['breakdown entry', 'vocal free'],
};

describe('Auto DJ debug view - Auto Scratch section', () => {
  afterEach(() => {
    cleanup();
    useDJStore.getState().setAutoDJScratchTelemetry(null);
  });

  it('says Auto Scratch has not run before any telemetry', () => {
    useDJStore.getState().setAutoDJScratchTelemetry(null);
    const { getByTestId } = render(<DJAutoDJDebugPanel />);
    expect(getByTestId('autodj-scratch-empty').textContent).toContain('Auto Scratch has not run yet');
  });

  it('renders every telemetry row from the store', () => {
    useDJStore.getState().setAutoDJScratchTelemetry(fixture);
    const { getByTestId } = render(<DJAutoDJDebugPanel />);
    const text = getByTestId('autodj-scratch').textContent ?? '';
    for (const part of [
      'Scratch Mode', 'MUSICAL', 'Scratch State', 'FEATURE', 'Style', 'boomBap', 'Bar', '17',
      'Arc Phase', 'peak', 'Arc So Far', 'establish, build, peak', 'Source', 'crate AH_STANDARD',
      'Opportunity', 'breakdownEntry bar 17, ANSWER, up to level 3', 'Budget', '0.42 (feature), peak',
      'Last Phrase Fit', 'breakdown entry; vocal free',
    ]) expect(text, part).toContain(part);
  });
});
