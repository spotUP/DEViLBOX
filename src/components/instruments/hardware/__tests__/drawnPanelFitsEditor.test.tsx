// Regression DRAWN-PANEL-WIDTH (owner 2026-12-25, PlayStation 1 chip: "ui is cut off horizontally"). The editor flows its
// content in two columns, so a 1240 px panel got 674 px of a 1440 px window, with a scrollbar that macOS hides.
// jsdom has no layout: the widths below were measured in Chrome (window 1440 leaves a panel at least 1358 px, window 1180 at least 1098).
import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, cleanup, act } from '@testing-library/react';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { HardwareUIWrapper } from '../HardwareUIWrapper';
import { setVibeView } from '../vibeView';
import { useInstrumentStore } from '@stores/useInstrumentStore';
import type { InstrumentConfig, SynthType } from '@typedefs/instrument';

vi.mock('@/engine/ToneEngine', () => ({ getToneEngine: () => ({}) }));
afterEach(() => { cleanup(); setVibeView('editor'); vi.unstubAllGlobals(); });

const PANELS: SynthType[] = ['MAMEPS1SPU', 'MAMEFZPCM', 'MAMERolandGP', 'MAMERSA', 'RaffoSynth', 'MAMEDOC', 'TR909', 'Braids', 'Lace', 'Elements', 'Plaits', 'Rings',
  'MdaEPiano', 'OpenWurli', 'SetBfree', 'TonewheelOrgan', 'Synare', 'MAMETMS5220'];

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

// Regression D50-PANEL-FIT-HEIGHT (owner 2026-12-25, D-50 hardware view: "can we make it more responsive? i have to scroll
// up/down"). The panel fitted the width only. happy-dom has no layout: the room's height is fed in, and a change of it
// arrives through the ResizeObserver, as in the browser.
describe('the drawn D-50 panel fits the height of its room', () => {
  it('is as wide as the height of the room allows, follows a resize, stops at 700 px, and keeps the width fit in a tall room', () => {
    const resized: Array<() => void> = [];
    vi.stubGlobal('ResizeObserver', class { constructor(fn: () => void) { resized.push(fn); } observe() {} disconnect() {} });
    let roomHeight = 500;
    const clientHeight = vi.spyOn(HTMLElement.prototype, 'clientHeight', 'get').mockImplementation(() => roomHeight);
    useInstrumentStore.setState({ instruments: [{ id: 1, name: 'Test', synthType: 'D50' } as InstrumentConfig] });
    const { container } = render(
      <div data-panel-room>
        <HardwareUIWrapper synthType="D50" parameters={{}} onParamChange={() => undefined} instrumentId={1} />
      </div>,
    );
    const svg = container.querySelector<SVGSVGElement>('svg[aria-label="D-50 front panel"]')!;
    const [, , width, height] = svg.getAttribute('viewBox')!.split(' ').map(Number);
    const fit = (room: number) => Math.floor((room * width) / height);
    expect(svg.style.width).toBe('100%');
    expect(svg.style.height).toBe('auto');
    expect(parseFloat(svg.style.maxWidth)).toBe(fit(500));
    expect((parseFloat(svg.style.maxWidth) * height) / width).toBeLessThanOrEqual(500);
    roomHeight = 600;
    act(() => { for (const fn of resized) fn(); });
    expect(parseFloat(svg.style.maxWidth)).toBe(fit(600));
    // A room too short for readable print: the panel stops shrinking at 700 px and the editor scrolls
    roomHeight = 320;
    act(() => { for (const fn of resized) fn(); });
    expect(fit(320)).toBeLessThan(700);
    expect(parseFloat(svg.style.maxWidth)).toBe(700);
    // A tall narrow room: the width decides, up to the panel's largest size
    roomHeight = 4000;
    act(() => { for (const fn of resized) fn(); });
    expect(parseFloat(svg.style.maxWidth)).toBe(1400);
    clientHeight.mockRestore();
  });
});

// Regression PS1-PANEL-THEME (owner 2026-12-25, PlayStation 1 panel: "ugly as it mixes light/dark theme"). A rack unit
// that copies no real device had a fixed silver plate with fixed black bands over plots in the app theme.
describe('a rack unit that copies no real device takes the app theme', () => {
  for (const [synthType, file] of [['MAMEPS1SPU', 'PS1SPUHardware'], ['MAMEFZPCM', 'FZHardware'], ['MAMERolandGP', 'RolandGPHardware']] as Array<[SynthType, string]>) {
    it(`${synthType}: no fixed colour in the panel file, plate and print on theme tokens`, () => {
      const source = readFileSync(join(__dirname, '..', `${file}.tsx`), 'utf8');
      expect(source.match(/#[0-9a-fA-F]{3,8}\b|rgba?\(/g)).toBeNull();
      setVibeView('full');
      useInstrumentStore.setState({ instruments: [{ id: 1, name: 'Test', synthType } as InstrumentConfig] });
      const { container } = render(
        <HardwareUIWrapper synthType={synthType} parameters={{}} onParamChange={() => undefined} instrumentId={1} />,
      );
      const svg = container.querySelector<SVGSVGElement>('svg[aria-label$="front panel"]')!;
      expect([...svg.classList]).toContain('panel-themed');
      expect([...svg.querySelector('rect')!.classList]).toEqual(['fill-dark-bgSecondary', 'stroke-dark-border']);
      const print = [...svg.querySelectorAll('text')];
      expect(print.length).toBeGreaterThan(10);
      for (const t of print) expect(t.getAttribute('class')).toBe('[.panel-themed_&]:fill-text-primary');
    });
  }
  it('a real front panel keeps its own plate', () => {
    setVibeView('full');
    useInstrumentStore.setState({ instruments: [{ id: 1, name: 'Test', synthType: 'Plaits' } as InstrumentConfig] });
    const { container } = render(<HardwareUIWrapper synthType="Plaits" parameters={{}} onParamChange={() => undefined} instrumentId={1} />);
    const svg = container.querySelector<SVGSVGElement>('svg[aria-label$="front panel"]')!;
    expect([...svg.classList]).not.toContain('panel-themed');
    expect(svg.querySelector('rect')!.getAttribute('class')).toBeNull();
  });
});
