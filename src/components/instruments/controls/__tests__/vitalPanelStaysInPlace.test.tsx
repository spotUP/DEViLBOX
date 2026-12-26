// Regression VITAL-KNOBS-DEAD (owner 2026-12-25: "frame, spec morph and distortion dont work. filters dont work. clicking
// the lfo tab killed the synth"). The panel drew amount knobs for oscillators and filters that were off, with no switch
// and no type list to bring them in. Same layout rule as surgePanelStaysInPlace: names decide places, never values.
import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, screen, fireEvent, cleanup } from '@testing-library/react';
import { VitalControls } from '../VitalControls';
import type { InstrumentConfig } from '@typedefs/instrument';

const of = (prefix: string, names: string[]) => names.map((name) => `${prefix}_${name}`);
const names = [
  ...[1, 2, 3].flatMap((n) => of(`osc_${n}`, ['on', 'destination', 'level', 'wave_frame', 'spectral_morph_type', 'spectral_morph_amount',
    'distortion_type', 'distortion_amount', 'stack_style'])),
  ...['1', '2', 'fx'].flatMap((n) => of(`filter_${n}`, ['on', 'model', 'style', 'cutoff', 'resonance', 'drive', 'blend', 'mix', 'formant_x'])),
  ...of('env_1', ['attack', 'sustain']),
  ...[1, 2].flatMap((n) => of(`lfo_${n}`, ['frequency', 'sync', 'sync_type', 'tempo', 'smooth_mode', 'fade_time', 'delay_time', 'stereo', 'phase'])),
  ...of('distortion', ['on', 'type', 'drive', 'mix']), ...of('delay', ['on', 'style', 'sync', 'tempo', 'frequency']),
  'oversampling', 'volume', 'macro_control_1', 'modulation_1_amount', 'modulation_1_bypass',
];
const LISTS = /_destination$|_type$|_model$|^filter_\w+_style$|^delay_style$|_sync$|_tempo$|_smooth_mode$|^oversampling$/;
const SWITCHES = /_on$|_bypass$/;
const params = names.map((name, id) => ({ id, name, min: 0, max: LISTS.test(name) ? 12 : 1, defaultValue: 0 }));
const idOf = (name: string) => names.indexOf(name);
const values = new Map<number, number>();
const setParam = vi.fn((id: number, value: number) => { values.set(id, value); });
vi.mock('../usePatchKnobs', () => ({
  usePatchKnobs: () => ({
    synthReady: true, load: {}, allParams: params, paramByName: new Map(params.map((p) => [p.name, p])),
    paramValues: new Map(values), setParam, patchBusy: false, loadPatch: () => Promise.resolve(),
  }),
}));

afterEach(() => { cleanup(); values.clear(); setParam.mockClear(); });

const panel = () => <VitalControls instrument={{ id: 1, name: 'New', synthType: 'Vital' } as InstrumentConfig} onChange={() => undefined} />;
const TABS = ['Oscillators', 'Filters', 'Envelopes', 'LFOs', 'Effects', 'Global', 'Other'];
const open = (tab: string) => fireEvent.click(screen.getByRole('tab', { name: tab }));
const skeleton = (root: Element) => [...root.querySelectorAll('[data-vital-card], [data-vital-param]')]
  .map((el) => `${el.getAttribute('data-vital-card') ?? el.getAttribute('data-vital-param')} ${el.getAttribute('data-vital-kind') ?? ''} ${el.className}`);

describe('the Vital knob panel', () => {
  it('reaches every parameter, with lists as lists and on/off as switches', () => {
    const { container } = render(panel());
    const kinds = new Map<string, string>();
    const collect = () => container.querySelectorAll('[data-vital-param]')
      .forEach((el) => kinds.set(el.getAttribute('data-vital-param')!, el.getAttribute('data-vital-kind')!));
    for (const tab of TABS) {
      open(tab);
      collect();
      if (tab === 'LFOs') { fireEvent.click(screen.getByRole('button', { name: 'LFO 2' })); collect(); }
    }
    for (const name of names) expect([name, kinds.get(name)]).toEqual([name, LISTS.test(name) ? 'list' : SWITCHES.test(name) ? 'switch' : 'knob']);
  });

  it('keeps every control in its place when switches and types change', () => {
    const { container, rerender } = render(panel());
    for (const tab of TABS) {
      open(tab);
      values.clear();
      rerender(panel());
      const before = skeleton(container);
      expect(before.length).toBeGreaterThan(0);
      params.forEach((p) => values.set(p.id, LISTS.test(p.name) ? 4 : 1));
      rerender(panel());
      expect(skeleton(container)).toEqual(before);
    }
  });

  it('opens every tab without writing to the synth', () => {
    render(panel());
    TABS.forEach(open);
    expect(setParam).not.toHaveBeenCalled();
  });

  it('switches a filter on, and says what feeds it', () => {
    const { container, rerender } = render(panel());
    open('Filters');
    const card = () => container.querySelector('[data-vital-card="Filter 1"]')!;
    expect(card().textContent).toContain('Off.');
    const toggle = card().querySelector('[data-vital-param="filter_1_on"]')!;
    fireEvent.click(toggle.querySelector('button, [role="switch"], input') ?? toggle);
    expect(setParam).toHaveBeenCalledWith(idOf('filter_1_on'), 1);
    rerender(panel());
    expect(card().textContent).toContain('nothing is sent here');
    values.set(idOf('osc_2_on'), 1);
    rerender(panel());
    expect(card().textContent).toContain('fed by Oscillator 2');
  });
});
