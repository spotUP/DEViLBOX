// Owner, 31 December 2026: Surge opens with its knobs on the phone, and no tab is one endless list. Measured at
// 390 x 660 before: the Effects tab drew all sixteen effects at once (192 knobs, 6800 px), and in every card the
// value of a knob lay on the name of the knob below (rows of 88 px, a knob with name and value is 96 px on a phone).
import { describe, it, expect, vi, afterEach } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { render, screen, fireEvent, cleanup } from '@testing-library/react';
import { SurgeControls } from '../SurgeControls';
import { PhoneEditorTabsContext } from '../../mobile/phoneEditorTabs';
import type { InstrumentConfig } from '@typedefs/instrument';

const SLOTS = ['A1', 'A2', 'A3', 'A4', 'B1', 'B2', 'B3', 'B4', 'S1', 'S2', 'S3', 'S4', 'G1', 'G2', 'G3', 'G4'];
const OTHER = ['Foo Bar One', 'Foo Bar Two', 'Baz Qux One', 'Baz Qux Two', 'Baz Qux Three', 'Zed Zed One'];
const names = [...SLOTS.flatMap((slot) => [`FX ${slot} FX Type`, ...Array.from({ length: 12 }, (_, i) => `FX ${slot} Param ${i + 1}`)]),
  ...OTHER, 'A Osc 1 Type', 'A Osc 1 Pitch'];
const params = names.map((name, id) => ({ id, name, min: 0, max: 1, defaultValue: name.endsWith('Type') ? 0.005 : 0.5 }));
vi.mock('@components/common/CustomSelect', () => ({
  CustomSelect: ({ value, onChange, options, title }: { value: string; onChange: (v: string) => void; options: { value: string; label: string }[]; title?: string }) => (
    <select aria-label={title} value={value} onChange={(e) => onChange(e.target.value)}>
      <option value="" />
      {options.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
    </select>
  ),
}));
vi.mock('../usePatchKnobs', () => ({
  usePatchKnobs: () => ({
    synthReady: true, load: {}, allParams: params, paramByName: new Map(params.map((p) => [p.name, p])),
    paramValues: new Map(), setParam: () => undefined, patchValuesKnown: true, picture: async () => null, storedValue: () => undefined,
  }),
}));

afterEach(cleanup);
const panel = <SurgeControls instrument={{ id: 1, name: 'New', synthType: 'Surge' } as InstrumentConfig} onChange={() => undefined} />;
const effectCards = (c: HTMLElement) => [...c.querySelectorAll('[data-surge-card]')].map((e) => e.getAttribute('data-surge-card') ?? '').filter((k) => k !== 'chain');

describe('the Surge knob view on a phone', () => {
  it('shows one effect at a time, chosen in the chain; all sixteen stay reachable', () => {
    const { container } = render(<PhoneEditorTabsContext.Provider value={{ tab: '' }}>{panel}</PhoneEditorTabsContext.Provider>);
    fireEvent.click(screen.getByRole('tab', { name: 'Effects' }));
    expect(effectCards(container)).toEqual(['A1']);
    expect(container.querySelectorAll('[role=slider]')).toHaveLength(12);
    const reached: string[] = [];
    for (const slot of SLOTS) {
      fireEvent.click(container.querySelector(`[data-surge-effect-slot="${slot}"]`)!);
      reached.push(...effectCards(container));
      expect(container.querySelector(`[data-surge-effect-slot="${slot}"]`)!.getAttribute('aria-pressed')).toBe('true');
      expect(screen.getAllByRole('slider', { name: 'Param 7' })).toHaveLength(1);
    }
    expect(reached).toEqual(SLOTS);
  });

  it('gives a knob with its name and value the height it has there', () => {
    const { container } = render(<PhoneEditorTabsContext.Provider value={{ tab: '' }}>{panel}</PhoneEditorTabsContext.Provider>);
    fireEvent.click(screen.getByRole('tab', { name: 'Effects' }));
    expect(container.querySelector<HTMLElement>('[data-surge-controls]')!.style.gridAutoRows).toBe('104px');
  });

  it('on a desk the Effects tab is as before: every effect, rows of 88 px, the chain not pressable', () => {
    const { container } = render(panel);
    fireEvent.click(screen.getByRole('tab', { name: 'Effects' }));
    expect(effectCards(container)).toEqual(SLOTS);
    expect(container.querySelector('[data-surge-effect-slot]')).toBeNull();
    expect(container.querySelector<HTMLElement>('[data-surge-controls]')!.style.gridAutoRows).toBe('88px');
  });

  // Coordinator, 31 December 2026: the Other tab was 42 knobs in one list of about 4200 px.
  it('shows one group of the Other tab at a time, and loses no control of it', () => {
    const desk = render(panel);
    fireEvent.click(screen.getByRole('tab', { name: 'Other' }));
    const sliders = (c: HTMLElement) => [...c.querySelectorAll('[data-surge-card]')].flatMap((card) =>
      [...card.querySelectorAll('[role=slider]')].map((k) => `${card.getAttribute('data-surge-card')}/${k.getAttribute('aria-label')}`));
    const onDesk = sliders(desk.container);
    expect(onDesk).toHaveLength(OTHER.length);
    cleanup();

    const { container } = render(<PhoneEditorTabsContext.Provider value={{ tab: '' }}>{panel}</PhoneEditorTabsContext.Provider>);
    fireEvent.click(screen.getByRole('tab', { name: 'Other' }));
    const chooser = container.querySelector<HTMLSelectElement>('[data-surge-other-chooser] select')!;
    const groups = [...chooser.options].map((o) => o.value).filter(Boolean);
    expect(groups).toEqual(['Foo Bar', 'Baz Qux', 'Zed Zed']);
    expect(container.querySelectorAll('[data-surge-card]')).toHaveLength(1);
    const onPhone: string[] = [];
    for (const group of groups) {
      fireEvent.change(chooser, { target: { value: group } });
      expect(container.querySelectorAll('[data-surge-card]')).toHaveLength(1);
      onPhone.push(...sliders(container));
    }
    expect(onPhone).toEqual(onDesk);
  });

  // The waveform (136 px box), an empty status row and a divider pushed every knob off the first screen.
  it('leaves room for knobs on opening: a low waveform, no empty row above the first card, no lone divider', () => {
    const { container } = render(<PhoneEditorTabsContext.Provider value={{ tab: '' }}>{panel}</PhoneEditorTabsContext.Provider>);
    expect(container.querySelector('[data-surge-picture]')!.className).toContain('h-[68px]');
    expect(container.querySelector('[data-surge-sections] [role=status]')).toBeNull();
    expect(container.querySelector('[data-surge-bar] .w-px')).toBeNull();
    expect(container.querySelector('[data-surge-bar]')!.className).not.toContain('border-b');
    cleanup();
    const desk = render(panel);
    expect(desk.container.querySelector('[data-surge-picture]')!.className).toContain('h-[136px]');
    expect(desk.container.querySelector('[data-surge-sections] [role=status]')).not.toBeNull();
    expect(desk.container.querySelector('[data-surge-bar] .w-px')).not.toBeNull();
  });

  it('names the waveform in one plain word', () => {
    const source = readFileSync(resolve(__dirname, '../SurgeControls.tsx'), 'utf8');
    expect(source).toContain('label="Waveform"');
    expect(source).toMatch(/get=\{noMarker\}\s+plainLabel/);
    const canvas = readFileSync(resolve(__dirname, '../../curves/CurveCanvas.tsx'), 'utf8');
    expect(canvas).toContain("plainLabel ? 'text-[9px]' : 'text-[8px] uppercase tracking-wider'");
  });
});
