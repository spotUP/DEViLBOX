// Regression SURGE-REAL-INTERFACE, knob panel (owner 2026-12-25: "it has one column only should have atleast 3 and some
// menu/tab bar is flying in the middle of the page"). The panel root was the column flow, so the scene and tab bar was
// column one (its buttons centred in a 1468 px tall column) and every section stood in column two.
// happy-dom has no layout. Measured in Chrome: 4 columns of 396 px in a 1700 px window, 3 of 332 px in a 1100 px window.
import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, screen, fireEvent, cleanup } from '@testing-library/react';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { SurgeControls } from '../SurgeControls';
import { VitalControls } from '../VitalControls';
import { hertzToCutoff } from '../../curves/surgeCurves';
import type { InstrumentConfig } from '@typedefs/instrument';

const names = ['Foo Bar One', 'Foo Bar Two', 'Baz Qux One', 'A Filter 1 Type', 'A Filter 1 Subtype', 'A Filter 1 Cutoff', 'A Filter 1 Resonance',
  'A Amp EG Attack', 'A Amp EG Decay', 'A Amp EG Sustain', 'A Amp EG Release'];
const LOW_PASS_12 = 0.005 + 0.99 / 35; // filter type 1 of 0..35
const params = names.map((name, id) => ({ id, name, min: 0, max: 1, defaultValue: name.endsWith(' Type') ? LOW_PASS_12 : name.endsWith('Subtype') ? 0.005 : 0.5 }));
const idOf = (name: string) => names.indexOf(name);
const values = new Map<number, number>();
const setParam = vi.fn((id: number, value: number) => { values.set(id, value); });
vi.mock('../usePatchKnobs', () => ({
  usePatchKnobs: () => ({
    synthReady: true, load: {}, allParams: params, paramByName: new Map(params.map((p) => [p.name, p])),
    paramValues: new Map(values), setParam, patchValuesKnown: true, picture: async () => null, storedValue: () => undefined,
  }),
}));

afterEach(() => { cleanup(); values.clear(); setParam.mockClear(); });

const panel = () => <SurgeControls instrument={{ id: 1, name: 'New', synthType: 'Surge' } as InstrumentConfig} onChange={() => undefined} />;
/** happy-dom has no layout: give the plot of a handle a size, then press and move on the handle. */
const drag = (handle: HTMLElement, clientX: number, clientY: number) => {
  handle.parentElement!.getBoundingClientRect = () => ({ left: 0, top: 0, width: 200, height: 88, right: 200, bottom: 88, x: 0, y: 0, toJSON: () => ({}) });
  fireEvent(handle, new MouseEvent('pointerdown', { bubbles: true }));
  fireEvent(handle, new MouseEvent('pointermove', { bubbles: true, clientX, clientY }));
};

// Owner 2026-12-25: "knob panels opens but its very basic only knobs no visualization at all".
describe('the Surge knob panel pictures', () => {
  it('draws the filter from the stored values, moves with them, and leaves out a type it cannot compute', () => {
    const { container, rerender } = render(panel());
    fireEvent.click(screen.getByRole('tab', { name: 'Filters' }));
    expect(screen.getByText('A - Filter 1: LP 12 dB')).toBeTruthy();
    const handle = () => container.querySelector<HTMLElement>('[data-surge-handle="filter-1"]');
    const before = handle()!.style.left;
    expect(before).toMatch(/%$/);
    values.set(idOf('A Filter 1 Cutoff'), 0.9);
    rerender(panel());
    expect(handle()!.style.left).not.toBe(before);
    values.set(idOf('A Filter 1 Type'), 0.005 + (0.99 * 3) / 35); // legacy ladder
    rerender(panel());
    expect(handle()).toBeNull();
    expect(screen.getByText(/No response picture/)).toBeTruthy();
    expect(screen.getAllByRole('slider', { name: 'Cutoff' })).toHaveLength(1); // the knobs stay
  });

  it('a drag in the filter picture sets cutoff and resonance, a drag in the envelope sets the stage', () => {
    const { container } = render(panel());
    fireEvent.click(screen.getByRole('tab', { name: 'Filters' }));
    drag(container.querySelector<HTMLElement>('[data-surge-handle="filter-1"]')!, 100, 22); // half way across, three quarters up
    expect(setParam).toHaveBeenCalledWith(idOf('A Filter 1 Cutoff'), expect.closeTo(hertzToCutoff(20 * Math.sqrt(1000)), 6));
    expect(setParam).toHaveBeenCalledWith(idOf('A Filter 1 Resonance'), expect.closeTo(0.75, 6));
    fireEvent.click(screen.getByRole('tab', { name: 'Envelopes' }));
    drag(container.querySelector<HTMLElement>('[data-surge-handle="amp-eg-attack"]')!, 40, 50); // 0.2 of 3.5 stage widths
    expect(setParam).toHaveBeenCalledWith(idOf('A Amp EG Attack'), expect.closeTo(0.7, 6));
  });
});

describe('the Surge knob panel', () => {
  // SURGE-PANEL-UX: the sections stand in a grid of equal columns (no column balancing: a card never changes column).
  it('keeps the scene and tab bar on top, outside the columns, and places its sections in a grid of 320 px columns', () => {
    const { container } = render(panel());
    fireEvent.click(screen.getByRole('tab', { name: 'Other' }));
    expect(screen.getByRole('tab', { name: 'Oscillators' }).closest('[data-surge-sections]')).toBeNull();
    const sections = container.querySelector<HTMLElement>('[data-surge-sections]')!;
    expect([...sections.classList]).toContain('grid');
    expect([...sections.classList]).not.toContain('synth-controls-flow');
    expect(sections.style.gridTemplateColumns).toContain('320px');
    expect(sections.children.length).toBe(4); // the status line, the note and one card per group
  });

  it('gets as many columns of 320 px as fit: three from about 1000 px of panel', () => {
    const css = readFileSync(resolve(__dirname, '../../../../index.css'), 'utf8');
    const rule = /\.synth-controls-flow\.synth-controls-flow--wide \{([^}]*)\}/.exec(css)?.[1] ?? '';
    const width = Number(/columns:\s*(\d+)px/.exec(rule)?.[1]);
    const gap = Number(/column-gap:\s*(\d+)px/.exec(rule)?.[1]);
    expect(rule).toContain('display: block !important');
    const columns = (panel: number) => Math.floor((panel + gap) / (width + gap));
    expect(columns(1052 - 32)).toBeGreaterThanOrEqual(3); // 1100 px window: panel 1052 px, 16 px padding each side
    expect(columns(1652 - 32)).toBeGreaterThanOrEqual(3);
  });
});

// The same fault: a panel with columns of its own in a wrapper with columns stands in the left column of the wrapper.
describe('the other panels with their own columns', () => {
  const dispatcher = readFileSync(resolve(__dirname, '../../editors/SynthTypeDispatcher.tsx'), 'utf8');
  it.each(['TonewheelOrganControls', 'MelodicaControls', 'VitalControls', 'SurgeControls'])('%s stands in a wrapper without columns', (panel) => {
    const wrapper = dispatcher.slice(0, dispatcher.indexOf(`<${panel}\n`)).match(/className="synth-editor-content[^"]*"/g)?.at(-1);
    expect(wrapper).toContain('synth-editor-content--no-columns');
  });

  it('Vital keeps its preset and tab bars on top and flows its sections in columns', () => {
    const { container } = render(<VitalControls instrument={{ id: 1, name: 'New', synthType: 'Vital' } as InstrumentConfig} onChange={() => undefined} />);
    const flow = container.querySelector('[data-vital-card]')!.parentElement!;
    expect(flow.style.gridTemplateColumns).toContain('auto-fill');
    expect(flow.children.length).toBe(3); // one section per oscillator
    expect(flow.querySelector('[role="tab"]')).toBeNull();
  });
});
