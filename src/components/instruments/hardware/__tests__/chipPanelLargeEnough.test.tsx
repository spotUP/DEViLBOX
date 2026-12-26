// Regression CHIP-PANEL-SIZE (owner 2026-12-26, MSM5232: "the msm5232 ui is too small"). The shared chip panel sat in one
// of the editor's two columns (828 px of 1684), with print of 7 to 9 px and knobs without a pointer.
// The test DOM has no layout: the column span, the declared type sizes and the control per parameter are checked.
import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, cleanup } from '@testing-library/react';
import { HardwareUIWrapper } from '../HardwareUIWrapper';
import { MAME_GENERIC_TYPES } from '../MAMEGenericHardware';
import { ChipSynthControls } from '@components/instruments/controls/ChipSynthControls';
import { getChipSynthDef } from '@/constants/chipParameters';
import type { SynthType } from '@typedefs/instrument';

vi.mock('@/engine/ToneEngine', () => ({ getToneEngine: () => ({}) }));
afterEach(cleanup);

/** The chips whose one view is this panel, and the four that open it as their hardware UI */
const CHIPS: SynthType[] = [...MAME_GENERIC_TYPES, 'MAMESWP00', 'MAMESWP20', 'MAMEKS0164', 'MAMEZSG2'];
const TAILWIND_PX: Record<string, number> = { 'text-xs': 12, 'text-sm': 14, 'text-base': 16, 'text-lg': 18 };

/** Type size an element declares itself, in px */
function declaredSize(el: Element): number | undefined {
  const inline = parseFloat((el as HTMLElement).style?.fontSize ?? '') || Number(el.getAttribute('font-size'));
  if (inline) return inline;
  for (const name of el.classList) {
    const px = /^text-\[(\d+(?:\.\d+)?)px\]$/.exec(name);
    if (px) return Number(px[1]);
    if (name in TAILWIND_PX) return TAILWIND_PX[name];
  }
  return undefined;
}

describe('the shared MAME chip panel is large enough', () => {
  it('covers the chips of the list', () => expect(CHIPS.length).toBe(27));

  it.each(CHIPS)('%s: full width, a control for every parameter, print of 10 px or more', (synthType) => {
    const def = getChipSynthDef(synthType)!;
    const { container } = render(
      MAME_GENERIC_TYPES.includes(synthType)
        ? <ChipSynthControls synthType={synthType} parameters={{}} onParamChange={() => undefined} onLoadPreset={() => undefined} instrumentId={1} />
        : <HardwareUIWrapper synthType={synthType} parameters={{}} onParamChange={() => undefined} instrumentId={1} />,
    );
    const panel = container.querySelector(`[data-chip-panel="${synthType}"]`)!;
    expect(panel).toBeTruthy();
    expect([...panel.classList]).toEqual(expect.arrayContaining(['[column-span:all]', 'w-full']));

    const shown = def.parameters.filter((p) => p.type !== 'text' && p.type !== 'vowelEditor');
    expect(shown.length).toBeGreaterThan(0);
    for (const p of shown) {
      const cell = panel.querySelector(`[data-chip-param="${p.key}"]`);
      expect(cell, p.key).toBeTruthy();
      if (p.type === 'toggle') expect(cell!.tagName, p.key).toBe('BUTTON');
      else if (p.type === 'select' && p.options?.length) expect(cell!.querySelectorAll('button').length, p.key).toBe(p.options.length);
      // A knob with a pointer that shows the position
      else expect(cell!.querySelector('.knob-body svg line'), p.key).toBeTruthy();
    }

    for (const el of panel.querySelectorAll('*')) {
      const own = [...el.childNodes].some((n) => n.nodeType === 3 && n.textContent!.trim());
      if (!own) continue;
      let at: Element | null = el;
      let size: number | undefined;
      while (at && size === undefined) { size = declaredSize(at); at = at === panel ? null : at.parentElement; }
      expect(size ?? 16, `"${el.textContent}"`).toBeGreaterThanOrEqual(10);
      const classes = [...el.classList].join(' ');
      expect(classes, `"${el.textContent}"`).not.toMatch(/uppercase|tracking-|font-(semibold|bold|extrabold|black)/);
    }
  });
});
