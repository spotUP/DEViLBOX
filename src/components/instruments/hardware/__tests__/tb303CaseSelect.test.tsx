/**
 * TB303-MODELS-AND-CASES, step 2. Owner 2026-12-26: "can we add all behringer td colored cases as theme variants
 * for the 303?" The Case select in the header of the drawn unit paints it as one of the thirteen Behringer cases
 * (thoughts/shared/research/td3-case-references-2026-12-26.md) and stores the choice with the instrument.
 */
import { describe, it, expect, afterEach, vi } from 'vitest';
import { render, cleanup, fireEvent } from '@testing-library/react';

vi.mock('@engine/ToneEngine', () => {
  const engine = { instruments: new Map(), getInstrumentAnalyser: () => null, rebuildInstrumentEffects: () => Promise.resolve() };
  return { getToneEngine: () => engine, ToneEngine: { getInstance: () => engine } };
});

import { DEFAULT_TB303 } from '@typedefs/instrument';
import type { TB303Config } from '@typedefs/instrument';
import { TB303DevilFishPanel, TB303_CASES } from '../TB303DevilFishPanel';

const open = (panelCase?: string) => {
  const writes: Array<Partial<TB303Config>> = [];
  const view = render(<TB303DevilFishPanel config={{ ...DEFAULT_TB303, panelCase }} onChange={(u) => writes.push(u)} />);
  const unit = view.container.querySelector<HTMLElement>('[data-tb303-hardware]')!;
  return { ...view, writes, paint: (name: string) => unit.style.getPropertyValue(name), smiley: () => view.container.querySelector('svg[data-smiley]') };
};

afterEach(cleanup);

describe('TB-303 case select', () => {
  it('has the thirteen Behringer cases, named in full words', () => {
    expect(Object.values(TB303_CASES).map((c) => c.name)).toEqual([
      'Silver', 'Blue', 'Red', 'Black', 'Yellow Acid Smiley', 'Baby Blue', 'Lime', 'Strawberry', 'Purple', 'Tangerine',
      'Modded Out Silver', 'Modded Out Yellow', 'Modded Out Black',
    ]);
  });

  it('is the silver unit when no case is stored, or one this version does not know', () => {
    for (const stored of [undefined, 'gone']) {
      const panel = open(stored);
      expect(panel.paint('--db303-top'), String(stored)).toBe(TB303_CASES.silver.top);
      expect(panel.paint('--db303-print')).toBe('');
      expect(panel.smiley()).toBeNull();
      cleanup();
    }
  });

  it('paints the stored case, with light print on a dark case', () => {
    const panel = open('blue');
    expect(panel.paint('--db303-top')).toBe('#455f9b');
    expect(panel.paint('--db303-kb')).toBe('#455f9b');
    expect(panel.paint('--db303-print')).toBe('#c4c3c0');
    expect(panel.smiley()).toBeNull();
  });

  it('draws the smiley on the yellow acid case only', () => {
    expect(open('yellowAcid').smiley()).not.toBeNull();
    cleanup();
    expect(open('moddedOutYellow').smiley()).toBeNull();
  });

  it('gives the three Modded Out cases black knobs, and no other case', () => {
    expect(Object.keys(TB303_CASES).filter((id) => TB303_CASES[id].blackKnobs)).toEqual(['moddedOutSilver', 'moddedOutYellow', 'moddedOutBlack']);
    expect(open('moddedOutSilver').container.querySelector('[data-tb303-hardware]')!.getAttribute('data-knobs')).toBe('black');
    cleanup();
    expect(open('red').container.querySelector('[data-tb303-hardware]')!.hasAttribute('data-knobs')).toBe(false);
  });

  it('draws the selector and waveform print in the print colour of the case', () => {
    const panel = open('black');
    const dark = [...panel.container.querySelectorAll('.db303-dial [stroke], .db303-dial [fill], .db303-dial span:not([aria-checked=true])')]
      .filter((el) => [el.getAttribute('stroke'), el.getAttribute('fill'), (el as HTMLElement).style?.color].some((c) => c === '#121214' || c === '#232126' || c === 'rgb(35, 33, 38)'));
    expect(dark).toEqual([]);
  });

  it('writes the picked case and nothing else', () => {
    const panel = open();
    fireEvent.click(panel.getByTitle('Case'));
    fireEvent.click(panel.getByText('Tangerine'));
    expect(panel.writes).toEqual([{ panelCase: 'tangerine' }]);
  });
});
