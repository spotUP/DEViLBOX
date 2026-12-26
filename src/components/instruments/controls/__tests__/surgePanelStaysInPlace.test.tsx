// Regression SURGE-PANEL-UX (owner 2026-12-25, after using the knob panel: "ux sucks a knob to change type and the panels
// resize and reflow, yuck"). Two faults: a parameter that is a list of names (type, mode, routing) or on/off was a knob,
// and a card took another size when a type changed: a picture gave way to a text line, the step picture came and went,
// notes appeared, and the cards stood in balanced columns, so one taller card moved the others.
// Invariant: the place of a card and of a control follows from the parameter names, never from a value.
// happy-dom has no layout, so the test compares the structure that decides the layout: cards, picture places, grid cells.
import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, screen, fireEvent, cleanup } from '@testing-library/react';
import { SurgeControls } from '../SurgeControls';
import { surgeInt, surgeIntValue, surgeIsSwitch, surgeOptions } from '../../curves/surgeCurves';
import type { InstrumentConfig } from '@typedefs/instrument';

const oscillator = (n: number) => ['Type', 'Pitch', 'Octave', 'Shape', 'Width 1', 'Width 2', 'Sub Mix', 'Sync', 'Unison Detune', 'Unison Voices',
  'Keytrack', 'Retrigger', 'Volume', 'Mute', 'Solo', 'Route'].map((name) => `A Osc ${n} ${name}`);
const filter = (n: number) => ['Type', 'Subtype', 'Cutoff', 'Resonance', 'FEG Mod Amount', 'Keytrack'].map((name) => `A Filter ${n} ${name}`);
const envelope = (name: string) => ['Attack', 'Decay', 'Sustain', 'Release', 'Attack Shape', 'Decay Shape', 'Release Shape', 'Envelope Mode']
  .map((stage) => `A ${name} ${stage}`);
const names = [
  ...oscillator(1), ...oscillator(2), ...oscillator(3),
  'A Noise Volume', 'A Noise Mute', 'A Noise Solo', 'A Noise Route',
  ...filter(1), ...filter(2), 'A Filter 2 Offset Mode', 'A Filter Configuration', 'A Filter Balance', 'A Link Resonance',
  ...envelope('Amp EG'), ...envelope('Filter EG'),
  ...['Type', 'Rate', 'Phase', 'Amplitude', 'Deform', 'Trigger Mode', 'Unipolar', 'Delay', 'Attack', 'Hold', 'Decay', 'Sustain', 'Release']
    .map((name) => `A LFO 1 ${name}`),
  'FX A1 FX Type', ...Array.from({ length: 12 }, (_, i) => `FX A1 Param ${i + 1}`),
  'Global Volume', 'Active Scene', 'Scene Mode', 'Polyphony Limit',
  'A Waveshaper Type', 'A Play Mode', 'A FM Routing', 'Character', 'FX Chain Bypass',
];
const params = names.map((name, id) => ({ id, name, min: 0, max: 1, defaultValue: 0.5 }));
const idOf = (name: string) => names.indexOf(name);
const values = new Map<number, number>();
vi.mock('../usePatchKnobs', () => ({
  usePatchKnobs: () => ({
    synthReady: true, load: {}, allParams: params, paramByName: new Map(params.map((p) => [p.name, p])),
    paramValues: new Map(values), setParam: (id: number, value: number) => { values.set(id, value); }, patchValuesKnown: true,
    picture: () => Promise.resolve(null), storedValue: () => undefined,
  }),
}));

afterEach(() => { cleanup(); values.clear(); });

const panel = () => <SurgeControls instrument={{ id: 1, name: 'New', synthType: 'Surge' } as InstrumentConfig} onChange={() => undefined} />;
const TABS = ['Oscillators', 'Mixer', 'Filters', 'Envelopes', 'LFOs', 'Effects', 'Global', 'Other'];
const tabOf = (name: string): string =>
  / (Mute|Solo|Route|Volume)$/.test(name) && name !== 'Global Volume' ? 'Mixer'
    : / Osc \d /.test(name) ? 'Oscillators'
    : / Filter \d | Filter Configuration$| Link Resonance$/.test(name) ? 'Filters'
    : / EG /.test(name) ? 'Envelopes'
    : / LFO \d /.test(name) ? 'LFOs'
    : name.startsWith('FX A1 ') ? 'Effects'
    : ['Active Scene', 'Scene Mode', 'FX Chain Bypass'].includes(name) ? 'Global' : 'Other';
const lists = names.filter((name) => surgeOptions(name));

/** What decides the layout: the cards in order, their picture places, and every control cell with its kind and span. */
const skeleton = (node: Element): string => {
  if (node.hasAttribute('data-surge-picture')) return `[picture ${node.className}]`;
  if (node.hasAttribute('data-surge-chain')) return `[chain ${node.children.length}]`;
  if (node.hasAttribute('data-surge-cell')) return `[${node.getAttribute('data-surge-cell')} ${node.getAttribute('data-surge-param')} ${node.className}]`;
  return `<${node.tagName} ${node.getAttribute('data-surge-card') ?? ''} ${node.className} ${node.getAttribute('style') ?? ''}>${[...node.children].map(skeleton).join('')}`;
};

describe('the Surge knob panel is calm to use', () => {
  it('writes the engine value of a list step so that the engine reads the same step back', () => {
    for (const name of lists) {
      const top = surgeOptions(name)!.length - 1;
      for (let i = 0; i <= top; i++) expect(surgeInt(surgeIntValue(i, top), top)).toBe(i);
    }
  });

  it('shows no list of names and no on/off parameter as a knob', () => {
    const { container } = render(panel());
    const seen = new Set<string>();
    for (const tab of TABS) {
      fireEvent.click(screen.getByRole('tab', { name: tab }));
      for (const cell of container.querySelectorAll('[data-surge-cell]')) {
        const name = cell.getAttribute('data-surge-param')!;
        seen.add(name);
        const isKnob = cell.querySelector('[role="slider"]') !== null;
        expect([name, isKnob]).toEqual([name, !surgeOptions(name) && !surgeIsSwitch(name)]);
      }
    }
    expect(names.filter((name) => !seen.has(name))).toEqual([]); // every parameter has a control on some tab
    fireEvent.click(screen.getByRole('tab', { name: 'Filters' }));
    expect(screen.queryByRole('slider', { name: 'Type' })).toBeNull();
    expect(screen.getAllByRole('slider', { name: 'Cutoff' }).length).toBe(2);
  });

  it('a list control sets the step that was picked', () => {
    const { container } = render(panel());
    fireEvent.click(screen.getByRole('tab', { name: 'Envelopes' }));
    const mode = container.querySelector('[data-surge-param="A Amp EG Envelope Mode"]')!;
    fireEvent.click([...mode.querySelectorAll('button')].find((button) => button.textContent === 'Analog')!);
    expect(surgeInt(values.get(idOf('A Amp EG Envelope Mode'))!, 1)).toBe(1);
  });

  it.each(lists)('keeps every card and control in its place for every value of %s', (name) => {
    const page = render(panel());
    fireEvent.click(screen.getByRole('tab', { name: tabOf(name) }));
    const sections = () => skeleton(page.container.querySelector('[data-surge-sections]')!);
    const top = surgeOptions(name)!.length - 1;
    values.set(idOf(name), surgeIntValue(0, top));
    page.rerender(panel());
    const first = sections();
    expect(first).toContain(` ${name} `); // the parameter has its control on this tab
    for (let i = 1; i <= top; i++) {
      values.set(idOf(name), surgeIntValue(i, top));
      page.rerender(panel());
      expect(sections(), `${name} = ${surgeOptions(name)![i]}`).toBe(first);
    }
  });
});
