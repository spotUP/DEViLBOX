/**
 * Plain (Hardware UI off) panels must fit the width they are given, not the window's:
 * - Monique: three cards across by a window breakpoint (`sm:grid-cols-3`) inside one column of the two-column
 *   editor flow put LFO 3 Phase 65 px outside the window at 1440x900 and laid the Oscillator FM knobs over each other.
 * - MAMECMI at 390 px: rows that could not wrap and 420 px wide plots made the panel wider than the phone,
 *   73 controls right of the window.
 * jsdom has no layout, so this checks the structure that decides it: every row holding two or more controls wraps,
 * no card grid follows a window breakpoint, and nothing wide has a fixed width without a cap.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render } from '@testing-library/react';
import type { MoniqueConfig } from '@/engine/monique/MoniqueSynth';
import { MoniqueControls } from '../MoniqueControls';
import { CMIControls } from '../CMIControls';
import { CMI_TAB_DEFS } from '@engine/cmi/useCMIPanel';

beforeEach(() => {
  vi.stubGlobal('ResizeObserver', class { observe() {} unobserve() {} disconnect() {} });
  vi.stubGlobal('fetch', async () => new Response(JSON.stringify({ categories: [] })));
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(() => new Proxy({}, { get: () => () => {}, set: () => true }) as never);
});
afterEach(() => { cleanup(); vi.unstubAllGlobals(); vi.restoreAllMocks(); });

const CONTROLS = '[role="slider"], button, canvas, [role="combobox"]';
const holdsControl = (el: Element) => el.matches(CONTROLS) || el.querySelector(CONTROLS) !== null;

/** Faults that let content leave a narrow container sideways. */
function sidewaysFaults(root: HTMLElement): string[] {
  const faults: string[] = [];
  for (const el of Array.from(root.querySelectorAll<HTMLElement>('*'))) {
    const classes = el.className.toString().split(/\s+/);
    if (classes.some((c) => /^(sm|md|lg|xl|2xl):grid-cols-/.test(c))) faults.push(`window breakpoint grid: ${el.className}`);
    const row = classes.includes('flex') && !classes.includes('flex-col');
    if (row && !classes.includes('flex-wrap') && Array.from(el.children).filter(holdsControl).length >= 2) {
      faults.push(`row of controls cannot wrap: ${el.className}`);
    }
    if (parseFloat(el.style.width) > 300 && el.style.maxWidth !== '100%') faults.push(`fixed ${el.style.width} without a cap: <${el.tagName.toLowerCase()}>`);
  }
  return faults;
}

describe('plain panels fit the width they are given', () => {
  it('Monique: all knobs present, card grids follow their own width, knob rows wrap', () => {
    const { container, getAllByRole } = render(<MoniqueControls config={{} as MoniqueConfig} onChange={() => {}} />);
    expect(getAllByRole('slider').length).toBeGreaterThan(60);
    expect(container.querySelectorAll('[class*="auto-fit"]')).toHaveLength(5);
    expect(sidewaysFaults(container)).toEqual([]);
  });

  it('MAMECMI: every page wraps and no plot is wider than the panel', () => {
    const { container, getByText } = render(
      <CMIControls synthType="MAMECMI" parameters={{}} instrumentId={1} onParamChange={() => {}} onLoadPreset={() => {}} />,
    );
    for (const tab of CMI_TAB_DEFS) {
      fireEvent.click(getByText(tab.label));
      expect(container.querySelector(CONTROLS)).not.toBeNull();
      expect(sidewaysFaults(container), tab.label).toEqual([]);
    }
  });
});
