// Regression DRAWN-PANEL-WIDTH (owner 2026-12-25, PlayStation 1 chip: "ui is cut off horizontally"). The editor flows its
// content in two columns, so a 1240 px panel got 674 px of a 1440 px window, with a scrollbar that macOS hides.
// jsdom has no layout: the widths below were measured in Chrome (window 1440 leaves a panel at least 1358 px, window 1180 at least 1098).
import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, cleanup } from '@testing-library/react';
import { HardwareUIWrapper } from '../HardwareUIWrapper';
import { setVibeView } from '../vibeView';
import { useInstrumentStore } from '@stores/useInstrumentStore';
import type { InstrumentConfig, SynthType } from '@typedefs/instrument';

vi.mock('@/engine/ToneEngine', () => ({ getToneEngine: () => ({}) }));
afterEach(() => { cleanup(); setVibeView('editor'); });

const PANELS: SynthType[] = ['MAMEPS1SPU', 'MAMEFZPCM', 'MAMERolandGP', 'MAMERSA', 'Braids', 'Lace', 'Elements', 'Plaits', 'Rings'];

describe('a drawn panel fits the instrument editor', () => {
  for (const synthType of PANELS) {
    it(`${synthType}: whole at 1440 px, shrinks to 1180 px with print of 10 px or more, then scrolls visibly`, () => {
      setVibeView('full');
      useInstrumentStore.setState({ instruments: [{ id: 1, name: 'Test', synthType } as InstrumentConfig] });
      const { container } = render(
        <HardwareUIWrapper synthType={synthType} parameters={{}} onParamChange={() => undefined} instrumentId={1} />,
      );
      const svg = container.querySelector<SVGSVGElement>('svg[aria-label$="front panel"]')!;
      const full = Number(svg.getAttribute('viewBox')!.split(' ')[2]);
      const least = parseFloat(svg.style.minWidth);
      expect(svg.style.width).toBe('100%');
      expect(svg.style.height).toBe('auto');
      expect(parseFloat(svg.style.maxWidth)).toBe(full);
      expect(full).toBeLessThanOrEqual(1358);
      expect(least).toBeLessThanOrEqual(1098);
      const print = [...svg.querySelectorAll('text')].map((t) => Number(t.getAttribute('font-size')));
      expect((Math.min(...print) * least) / full).toBeGreaterThanOrEqual(10);
      const host = [...svg.parentElement!.classList];
      expect(host).toEqual(expect.arrayContaining(['overflow-auto', 'scrollbar-always', '[column-span:all]']));
    });
  }
});
