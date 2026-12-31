// Owner, 31 December 2026: Surge opens with its knobs on the phone, and no tab is one endless list. Measured at
// 390 x 660 before: the Effects tab drew all sixteen effects at once (192 knobs, 6800 px), and in every card the
// value of a knob lay on the name of the knob below (rows of 88 px, a knob with name and value is 96 px on a phone).
import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, screen, fireEvent, cleanup } from '@testing-library/react';
import { SurgeControls } from '../SurgeControls';
import { PhoneEditorTabsContext } from '../../mobile/phoneEditorTabs';
import type { InstrumentConfig } from '@typedefs/instrument';

const SLOTS = ['A1', 'A2', 'A3', 'A4', 'B1', 'B2', 'B3', 'B4', 'S1', 'S2', 'S3', 'S4', 'G1', 'G2', 'G3', 'G4'];
const names = SLOTS.flatMap((slot) => [`FX ${slot} FX Type`, ...Array.from({ length: 12 }, (_, i) => `FX ${slot} Param ${i + 1}`)]);
const params = names.map((name, id) => ({ id, name, min: 0, max: 1, defaultValue: name.endsWith('Type') ? 0.005 : 0.5 }));
vi.mock('../usePatchKnobs', () => ({
  usePatchKnobs: () => ({
    synthReady: true, load: {}, allParams: params, paramByName: new Map(params.map((p) => [p.name, p])),
    paramValues: new Map(), setParam: () => undefined, patchValuesKnown: true,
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
});
