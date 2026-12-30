// Regression DRAWN-PANEL-WIDTH (owner 2026-12-25, PlayStation 1 chip: "ui is cut off horizontally"). The editor flows its
// content in two columns, so a 1240 px panel got 674 px of a 1440 px window, with a scrollbar that macOS hides.
// jsdom has no layout: the widths below were measured in Chrome (window 1440 leaves a panel at least 1358 px, window 1180 at least 1098).
import { beforeAll, describe, it, expect, vi, afterEach } from 'vitest';
import { render, cleanup, act } from '@testing-library/react';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { DEDICATED_UI_MAP, HardwareUIWrapper } from '../HardwareUIWrapper';
import { setVibeView } from '../vibeView';
import { preloadPackagePanels } from './preloadPackagePanels';
import { SynthRegistry } from '@engine/registry/SynthRegistry';
import { CHIP_SYNTH_DEFS } from '@constants/chipParameters';
import { useInstrumentStore } from '@stores/useInstrumentStore';
import type { InstrumentConfig, SynthType } from '@typedefs/instrument';

vi.mock('@/engine/ToneEngine', () => ({ getToneEngine: () => ({}) }));
beforeAll(preloadPackagePanels, 120_000);
afterEach(() => { cleanup(); setVibeView('editor'); vi.unstubAllGlobals(); });

const PANELS: SynthType[] = ['MAMEPS1SPU', 'MAMEFZPCM', 'MAMERolandGP', 'MAMERSA', 'RaffoSynth', 'MAMEDOC', 'MAMEES5503', 'TR909', 'Braids', 'Lace', 'Elements', 'Plaits', 'Rings',
  'Aeolus', 'MdaEPiano', 'MdaJX10', 'Melodica', 'OpenWurli', 'SetBfree', 'TonewheelOrgan', 'Synare', 'MAMETMS5220', 'ZynAddSubFX', 'VL1', 'MAMEVFX', 'Matrix1000', 'OberheimDMX', 'RetroDX7'];

// Regression PANELS-FULL-WIDTH (owner 2026-12-26: "the test rhodes pannel isnt full width"): an instrument's front panel
// grows with the editor; the modules keep their drawn size.
const FILLS: SynthType[] = ['MAMEPS1SPU', 'MAMEFZPCM', 'MAMERolandGP', 'MAMERSA', 'ZynAddSubFX', 'RaffoSynth', 'MAMEDOC', 'MAMEES5503', 'Aeolus', 'MdaEPiano', 'MdaJX10', 'Melodica', 'OpenWurli', 'SetBfree', 'TonewheelOrgan', 'Synare', 'MAMETMS5220', 'TR909', 'VL1', 'MAMEVFX', 'Matrix1000', 'OberheimDMX', 'RetroDX7'];

describe('a drawn panel fits the instrument editor', () => {
  for (const synthType of PANELS) {
    it(`${synthType}: whole at 1440 px, shrinks to 1180 px with print of 8.75 px or more, then scrolls visibly`, () => {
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
      if (FILLS.includes(synthType)) expect(svg.style.maxWidth).toBe('');
      else expect(parseFloat(svg.style.maxWidth)).toBe(full);
      expect(full).toBeLessThanOrEqual(1358);
      expect(least).toBeLessThanOrEqual(960); // what a 1000 px editor leaves a panel
      const print = [...svg.querySelectorAll('text')].map((t) => Number(t.getAttribute('font-size')));
      expect((Math.min(...print) * least) / full).toBeGreaterThanOrEqual(8.75);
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
    // A tall narrow room: the width decides, with no cap of the panel's own
    roomHeight = 4000;
    act(() => { for (const fn of resized) fn(); });
    expect(parseFloat(svg.style.maxWidth)).toBe(fit(4000));
    clientHeight.mockRestore();
  });
});

// Regression PANELS-FULL-WIDTH-ALL (owner 2026-12-26: "many of the hardware ui's that can be full width are still not").
// Every panel of the registry takes the whole editor, or stands here with the reason why it does not.
const KEEPS_DRAWN_SIZE: Partial<Record<SynthType, string>> = {
  Braids: 'upright module', Plaits: 'upright module', Elements: 'upright module', Rings: 'upright module', Lace: 'upright module',
};
// Their editor view has no columns and the picture is fitted to its width and height (or --s of the player panel).
const FITTED_IN_OWN_VIEW: SynthType[] = ['OBXf', 'Odin2', 'Helm', 'Surge', 'TR808', 'VibeHost', 'Tulle', 'Bass303', 'DfdAcid', 'MiniTone303',
  'Atek303', 'Chordism', 'Fm1Dub', 'KWasub', 'Fm1Amb', 'Monk', 'LemusMs20', 'LemusSH101', 'LemusTB303', ...SynthRegistry.packages().map((p) => p.id)];

describe('every hardware panel fills the width of the editor', () => {
  for (const synthType of Object.keys(DEDICATED_UI_MAP) as SynthType[]) {
    if (KEEPS_DRAWN_SIZE[synthType]) continue;
    it(synthType, () => {
      setVibeView('full');
      useInstrumentStore.setState({ instruments: [{ id: 1, name: 'Test', synthType } as InstrumentConfig] });
      const { container } = render(
        <HardwareUIWrapper synthType={synthType} parameters={{}} onParamChange={() => undefined} instrumentId={1} />,
      );
      const root = container.firstElementChild as HTMLElement;
      if (!FITTED_IN_OWN_VIEW.includes(synthType)) {
        expect(root.querySelector('[class*="column-span:all"]') ?? root.closest('[class*="column-span:all"]'), 'spans both columns').not.toBeNull();
      }
      // The CMI scales a panel of fixed width by width and height (cmiPanelFit).
      // Down to the panel itself: a box that is the only child still is the whole panel
      for (let el: Element | null = root; el; el = el.childElementCount === 1 ? el.firstElementChild : null) {
        const { maxWidth, width } = (el as HTMLElement).style;
        expect(maxWidth, 'no width cap').not.toMatch(/px$/);
        expect(el.getAttribute('class') ?? '').not.toMatch(/(^|\s)max-w-(?!full|none)/);
        if (synthType !== 'MAMECMI' && !el.closest('[data-panel-fill]')) expect(width, 'no fixed width').not.toMatch(/px$/);
      }
    });
  }
});

// Regression PANELS-FIT-HEIGHT (owner 2026-12-26: "we made all hw ui's fullwidth but if that makes them not fit vertically
// thats not good vertical max has to decide width"). happy-dom has no layout, so the room's height is fed in.
describe('the height of the room decides the width of a panel', () => {
  const drawInRoom = (synthType: SynthType, roomHeight: number) => {
    vi.stubGlobal('ResizeObserver', class { observe() {} disconnect() {} });
    const height = vi.spyOn(HTMLElement.prototype, 'clientHeight', 'get').mockReturnValue(roomHeight);
    const width = vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockReturnValue(1600);
    setVibeView('full');
    useInstrumentStore.setState({ instruments: [{ id: 1, name: 'Test', synthType } as InstrumentConfig] });
    const { container } = render(
      <div data-panel-room>
        <HardwareUIWrapper synthType={synthType} parameters={{}} onParamChange={() => undefined} instrumentId={1} />
      </div>,
    );
    height.mockRestore();
    width.mockRestore();
    return container;
  };

  it.each([...PANELS, 'MAMETR707', 'Minimoog', 'ESQ1', 'CZ101'].filter((t) => t in DEDICATED_UI_MAP) as SynthType[])('%s: a drawn panel', (synthType) => {
    const svg = drawInRoom(synthType, 460).querySelector<SVGSVGElement>('svg[role="group"]')!;
    const [, , w, h] = svg.getAttribute('viewBox')!.split(' ').map(Number);
    const widest = parseFloat(svg.style.maxWidth);
    // whole in the room, or at half its drawn size, where the editor scrolls
    if (widest > Math.ceil(w / 2)) expect((widest * h) / w).toBeLessThanOrEqual(460);
    expect(parseFloat(svg.style.minWidth)).toBeLessThanOrEqual(widest);
    expect(widest).toBeGreaterThan(0);
  });

  it.each([['V2', 660]] as Array<[SynthType, number]>)('%s: a panel laid out in HTML', (synthType, drawn) => {
    const fill = drawInRoom(synthType, 380).querySelector<HTMLElement>('[data-panel-fill]')!;
    const zoom = Number((fill.firstElementChild as HTMLElement).style.zoom);
    expect(zoom).toBeGreaterThanOrEqual(0.5);
    if (zoom > 0.5) expect(zoom * drawn).toBeLessThanOrEqual(380);
  });
});

// Regression PS1-PANEL-THEME (owner 2026-12-25, PlayStation 1 panel: "ugly as it mixes light/dark theme"). A rack unit
// that copies no real device had a plate in theme colours under drawn cream knobs, dark buttons and silver screws. It is
// one drawn unit now (RealRackCase): nothing inside the panel takes a theme colour, and its colours have one source.
describe('a rack unit that copies no real device is one drawn look', () => {
  for (const [synthType, file] of [['MAMEPS1SPU', 'PS1SPUHardware'], ['MAMEFZPCM', 'FZHardware'], ['MAMERolandGP', 'RolandGPHardware']] as Array<[SynthType, string]>) {
    it(`${synthType}: no colour of its own in the panel file, no theme colour inside the drawn panel`, () => {
      const source = readFileSync(join(__dirname, '..', `${file}.tsx`), 'utf8');
      expect(source.match(/#[0-9a-fA-F]{3,8}\b|rgba?\(/g)).toBeNull();
      setVibeView('full');
      useInstrumentStore.setState({ instruments: [{ id: 1, name: 'Test', synthType } as InstrumentConfig] });
      const { container } = render(
        <HardwareUIWrapper synthType={synthType} parameters={{}} onParamChange={() => undefined} instrumentId={1} />,
      );
      const svg = container.querySelector<SVGSVGElement>('svg[aria-label$="front panel"]')!;
      expect([...svg.classList]).not.toContain('panel-themed');
      // plate, wells, legends, lamps: none on a surface or text token (the focus ring alone follows the accent)
      expect([...svg.querySelectorAll('*')].filter((el) => /(fill|stroke|bg|text)-(dark|text)-/.test(el.getAttribute('class') ?? ''))).toEqual([]);
      const print = [...svg.querySelectorAll('text')];
      expect(print.length).toBeGreaterThan(10);
      for (const t of print) expect(t.getAttribute('fill')).toBe('#f3f1ec');
      // every knob wears the drawn cap, none the cream module cap
      const knobs = [...svg.querySelectorAll('[role="slider"]')];
      expect(knobs.length).toBeGreaterThan(0);
      for (const k of knobs) expect(k.querySelector('circle[fill="url(#rp-metal)"]')).not.toBeNull();
    });
  }
  // Regression PANEL-ENVELOPE-OUTSIDE (owner 2026-12-27: "casio fz has envelop display outside its ui. they all do.").
  // Each of the three panels mounted its plots in a div under the drawn unit. They sit behind a glass in the case now.
  // The counts are those of the panels before the move: no control may be lost.
  // (knobs and one-bit buttons counted in the panel source at a98d8d8808; a choice has one button for each option)
  for (const [synthType, sliders, bits, choices, plots] of [
    ['MAMEPS1SPU', 15, 7, ['wave', 'modulatorWave', 'reverbType'], 2], ['MAMEFZPCM', 3, 0, ['wave', 'loop_mode'], 2], ['MAMERolandGP', 36, 8, ['bank'], 4],
  ] as Array<[SynthType, number, number, string[], number]>) {
    it(`${synthType}: the plots are inside the drawn unit and every control is still there`, () => {
      setVibeView('full');
      useInstrumentStore.setState({ instruments: [{ id: 1, name: 'Test', synthType } as InstrumentConfig] });
      const { container } = render(
        <HardwareUIWrapper synthType={synthType} parameters={{}} onParamChange={() => undefined} instrumentId={1} />,
      );
      const svg = container.querySelector<SVGSVGElement>('svg[aria-label$="front panel"]')!;
      const defs = CHIP_SYNTH_DEFS[synthType as keyof typeof CHIP_SYNTH_DEFS].parameters;
      const buttons = bits + choices.reduce((n, key) => n + (defs.find((p) => p.key === key)?.options?.length ?? 0), 0);
      expect([container.querySelectorAll('[role="slider"]').length, container.querySelectorAll('[role="button"], button').length]).toEqual([sliders, buttons]);
      expect(container.querySelectorAll('canvas').length).toBe(plots);
      expect(svg.querySelectorAll('canvas').length).toBe(plots);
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
