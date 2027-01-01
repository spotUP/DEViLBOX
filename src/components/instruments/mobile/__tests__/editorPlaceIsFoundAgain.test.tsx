/**
 * Owner 2027-01-01: the phone's Instruments page is a view; "returning finds the same instrument, section tab and
 * scroll place". The page is unmounted while another view is on screen, so the tab and the scroll place of the
 * instrument it was left on are kept (phoneEditorPlace.ts) and taken up again by the section tabs.
 */
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { ParamSection } from '@/components/instruments/shared/ParamSection';
import { PhoneSectionTabs } from '../PhoneSectionTabs';
import { forgetPhoneEditorPlace, keepPhoneEditorPlace, readPhoneEditorPlace } from '../phoneEditorPlace';

const editor = (placeKey: string) => (
  <div data-editor-scroll="">
    <PhoneSectionTabs enabled placeKey={placeKey}>
      <div className="synth-controls-flow">
        <ParamSection title="Oscillators"><button>Wave</button></ParamSection>
        <ParamSection title="Filter"><button>Cutoff</button></ParamSection>
        <ParamSection title="Envelope"><button>Attack</button></ParamSection>
      </div>
    </PhoneSectionTabs>
  </div>
);
const chosen = () => screen.getAllByRole('tab').find((t) => t.getAttribute('aria-selected') === 'true')?.textContent;
const scroller = () => document.querySelector<HTMLElement>('[data-editor-scroll]')!;
/** jsdom lays nothing out: the scroller is given something to scroll. */
const tall = (el: HTMLElement) => {
  Object.defineProperty(el, 'scrollHeight', { configurable: true, value: 900 });
  Object.defineProperty(el, 'clientHeight', { configurable: true, value: 400 });
};

beforeEach(forgetPhoneEditorPlace);
afterEach(cleanup);

describe('the place the Instruments page was left at', () => {
  it('the section tab is shown again when the page comes back', async () => {
    const first = render(editor('7:Synth'));
    expect(chosen()).toBe('Oscillators');
    fireEvent.click(screen.getByRole('tab', { name: 'Envelope' }));
    expect(chosen()).toBe('Envelope');
    expect(readPhoneEditorPlace('7:Synth')?.tab).toBe('Envelope');
    first.unmount();

    render(editor('7:Synth'));
    await act(async () => {});
    expect(chosen()).toBe('Envelope');
    expect(screen.getByText('Attack').closest('[data-phone-section]')!.hasAttribute('hidden')).toBe(false);
    expect(screen.getByText('Wave').closest('[data-phone-section]')!.hasAttribute('hidden')).toBe(true);
  });

  it('the controls are scrolled to where they were', async () => {
    const first = render(editor('7:Synth'));
    tall(scroller());
    scroller().scrollTop = 170;
    fireEvent.scroll(scroller());
    expect(readPhoneEditorPlace('7:Synth')?.scroll).toBe(170);
    first.unmount();

    const before = Object.getOwnPropertyDescriptor(Element.prototype, 'scrollHeight');
    Object.defineProperty(Element.prototype, 'scrollHeight', { configurable: true, get: () => 900 });
    try {
      render(editor('7:Synth'));
      await act(async () => {});
      expect(scroller().scrollTop).toBe(170);
    } finally {
      if (before) Object.defineProperty(Element.prototype, 'scrollHeight', before); else delete (Element.prototype as { scrollHeight?: number }).scrollHeight;
    }
  });

  it('is the place of one instrument: another one starts on its first tab, at the top', async () => {
    keepPhoneEditorPlace('7:Synth', { tab: 'Envelope', scroll: 170 });
    render(editor('8:Synth'));
    await act(async () => {});
    expect(chosen()).toBe('Oscillators');
    expect(scroller().scrollTop).toBe(0);
    expect(readPhoneEditorPlace('7:Synth'), 'the page is on another instrument now').toBeNull();
  });

  it('a tab chosen by the finger wins over the place that is still being taken up', async () => {
    keepPhoneEditorPlace('7:Synth', { tab: 'Envelope', scroll: 0 });
    render(editor('7:Synth'));
    fireEvent.click(screen.getByRole('tab', { name: 'Filter' }));
    await act(async () => {});
    expect(chosen()).toBe('Filter');
  });

  it('a tab that is gone leaves the first tab, and nothing is asked for ever', async () => {
    keepPhoneEditorPlace('7:Synth', { tab: 'Arpeggiator', scroll: 0 });
    render(editor('7:Synth'));
    await act(async () => {});
    expect(chosen()).toBe('Oscillators');
  });
});
