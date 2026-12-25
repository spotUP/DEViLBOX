/** ZYN-KNOB-LABELS-OVERLAP (owner 2026-12-25): the ZynAddSubFX panels keep their labels and tabs clear of each other. */
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { DEFAULT_ZYNADDSUBFX } from '@/engine/zynaddsubfx/ZynAddSubFXSynth';
import { ZYNADDSUBFX_LAYOUT } from '@/constants/synthLayouts/zynaddsubfx';
import { ZynAddSubFXControls } from '../ZynAddSubFXControls';
import * as sizing from '../synthPanelSizing';

afterEach(cleanup);

describe('ZynAddSubFX labels', () => {
  it('a knob cell holds its label in a square bitmap face too (PT2 and Press Start 2P: 10 px a character)', () => {
    const labels = ZYNADDSUBFX_LAYOUT.tabs!.flatMap((t) => t.sections).flatMap((s) => s.controls).map((c) => c.label);
    for (const label of labels) {
      const [, px, ch] = /^max\((\d+)px, calc\((\d+)ch \+ 8px\)\)$/.exec(sizing.knobCellCss(label))!;
      expect(Math.max(Number(px), Number(ch) * 10 + 8), label).toBeGreaterThanOrEqual(label.length * 10);
    }
  });

  it('the side panel gives the tab bar the whole width, on every tab', () => {
    render(<ZynAddSubFXControls config={{ ...DEFAULT_ZYNADDSUBFX }} onChange={() => undefined} />);
    for (const name of ['ADDsynth', 'SUBsynth', 'PADsynth', 'Filter/Env', 'Effects']) {
      const tab = screen.getByRole('button', { name });
      fireEvent.click(tab);
      expect(tab.closest('.synth-controls-flow, .grid'), name).toBeNull();
      expect([...tab.parentElement!.classList]).toContain('flex-wrap');
    }
  });
});
