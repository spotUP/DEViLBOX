/**
 * DUB-DECK-HEADER-TO-BUS-TAB (owner 2026-12-28: "Header to Bus tab"). The header wrapped to four lines
 * (108px of a 380px panel) and the deck scrolled. Only what is played stays in the header; every setting
 * is in the Bus tab, still mounted with the bus off, and still writes its store.
 *
 * Limit: happy-dom does no layout, so the 380px fit is measured in the page, not here. Selects and faders
 * are checked for presence; their store wiring is held by liveRowIsFaders and dubDeckStripInteractions.
 */
import { describe, it, expect, beforeAll, vi } from 'vitest';
import { render, act, cleanup, fireEvent, within } from '@testing-library/react';
import { DubDeckStrip } from '../DubDeckStrip';
import { useUIStore } from '@/stores/useUIStore';
import { useDrumPadStore } from '@/stores/useDrumPadStore';
import { useDubStore } from '@/stores/useDubStore';

// The deck wires the audio bus on mount; happy-dom has no AudioContext.
vi.mock('@hooks/drumpad/useMIDIPadRouting', () => {
  const stub: unknown = new Proxy(function () {}, { get: () => stub, apply: () => stub });
  return { ensureDrumPadEngine: () => stub };
});

/** Captions of the moved settings: buttons, select labels and slider labels. */
const MOVED = ['Style', 'Echo', 'Compare', 'EQ:', 'Bus Bleed', 'Chorus', 'Club Simulator', 'Quantize', 'Echo → Spring',
  'Microphone', 'Intensity', 'Vinyl', 'Shape', 'Sub', 'Siren voice'];

describe('the dub deck header holds what is played, the Bus tab holds the settings', () => {
  beforeAll(() => {
    globalThis.ResizeObserver ??= class { observe() {} unobserve() {} disconnect() {} } as unknown as typeof ResizeObserver;
  });

  it('keeps every moved control in the Bus tab, out of the header, writing its store', () => {
    act(() => {
      useDrumPadStore.getState().setDubBus({ enabled: true, chainOrder: 'echoSpring' });
      useUIStore.getState().setBottomPanelOpen('dub', true);
    });
    const { container } = render(<DubDeckStrip />);
    const tabs = container.querySelector('[data-testid="dub-deck-tabs"]') as HTMLElement;
    const header = tabs.parentElement as HTMLElement;

    const headerButtons = [...header.querySelectorAll('button')].map((b) => b.textContent || b.getAttribute('aria-label'));
    for (const kept of ['Bus', 'Record', 'Auto Dub', 'Audition', 'Perform', 'Bus settings', 'Kill', 'Close Dub Deck']) {
      expect(headerButtons, `${kept} stays in the header`).toContain(kept);
    }
    for (const caption of MOVED) expect(header.textContent, `${caption} left the header`).not.toContain(caption);

    fireEvent.click(within(tabs).getByText('Bus settings'));
    const settings = container.querySelector('[data-testid="dub-bus-settings"]') as HTMLElement;
    expect(settings, 'the Bus tab draws the settings row').not.toBeNull();
    for (const caption of MOVED) expect(settings.textContent, `${caption} is in the Bus tab`).toContain(caption);
    expect(within(settings).getByLabelText('Auto Dub settings')).toBeTruthy();
    expect(settings.querySelector('[aria-label^="Audition "]'), 'the style audition button').not.toBeNull();

    const dub = () => useDubStore.getState();
    const before = { ghostBus: dub().ghostBus, masterChorus: dub().masterChorus, clubSim: dub().clubSim, quantize: dub().quantize, eq: dub().autoDubEqMode ?? 'both' };
    const click = (name: string | RegExp) => fireEvent.click(within(settings).getByRole('button', { name }));
    click('Bus Bleed');
    expect(dub().ghostBus).toBe(!before.ghostBus);
    click('Chorus');
    expect(dub().masterChorus).toBe(!before.masterChorus);
    click('Club Simulator');
    expect(dub().clubSim).toBe(!before.clubSim);
    click('Quantize');
    expect(dub().quantize).toBe(!before.quantize);
    click(/^EQ:/);
    expect(dub().autoDubEqMode).not.toBe(before.eq);
    click('Echo → Spring');
    expect(useDrumPadStore.getState().dubBus.chainOrder).toBe('springEcho');

    // Still there with the bus off: greyed, never unmounted ("knobs never hide").
    act(() => { useDrumPadStore.getState().setDubBus({ enabled: false }); });
    for (const caption of MOVED.filter((c) => c !== 'Echo → Spring')) expect(settings.textContent).toContain(caption);
    cleanup();
  });
});
