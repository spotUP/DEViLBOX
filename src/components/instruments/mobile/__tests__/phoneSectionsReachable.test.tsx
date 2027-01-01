/**
 * Instrument editor on a phone and tablet (row MOBILE-TABLET-ALL-VIEWS, part 3; mockup `?mobile-mock`
 * instrument). Before: the phone got the desktop editor, 300 to 400 controls under 24 px, and the instrument
 * list was not drawn at all. Now a phone shows one section of the present editor per tab, and every section
 * has a tab; a desktop gets nothing of it.
 */
import { act, cleanup, fireEvent, render, screen, within, waitFor } from '@testing-library/react';
import { readFileSync } from 'node:fs';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';

interface Size { isPhone: boolean; isCoarsePointer: boolean; width: number; height: number }
const size = vi.hoisted((): Size => ({ isPhone: false, isCoarsePointer: false, width: 1440, height: 900 }));
vi.mock('@/contexts/ResponsiveContext', () => ({ useResponsiveSafe: () => size, useResponsive: () => size }));
vi.mock('@/hooks/useBreakpoint', async (original) => ({ ...(await original<object>()), usePhonePortrait: () => size.isPhone && size.height >= size.width }));
// The Surge panel draws its sections only when the synth has given its parameter list, and there is no synth here.
vi.mock('@/components/instruments/controls/usePatchKnobs', () => {
  const names = ['A Osc 1 Pitch', 'A Osc 1 Param 1', 'A Osc 2 Pitch', 'A Filter 1 Cutoff', 'A Filter 1 Resonance', 'A Amp EG Attack', 'A Amp EG Decay', 'Foo Bar One', 'Baz Qux One'];
  const allParams = names.map((name, id) => ({ id, name, min: 0, max: 1, defaultValue: 0.5 }));
  return { usePatchKnobs: () => ({ synthReady: true, load: {}, allParams, paramByName: new Map(allParams.map((q) => [q.name, q])), paramValues: new Map(), setParam: () => {}, storedValue: () => 0.5, patchValuesKnown: false, picture: async () => null }) };
});
vi.mock('@/components/tracker/PatternEditorCanvas', () => ({ PatternEditorCanvas: () => null }));
vi.mock('@/engine/ToneEngine', () => {
  const anything: unknown = new Proxy(() => anything, { get: (_t, key) => (key === 'instruments' ? new Map() : key === 'instancesOf' ? () => [] : key === 'then' || typeof key === 'symbol' ? undefined : anything) });
  return { getToneEngine: () => anything };
});

import { UnifiedInstrumentEditor } from '@/components/instruments/editors/UnifiedInstrumentEditor';
import { ParamSection } from '@/components/instruments/shared/ParamSection';
import { applySynthTypeDefaults } from '@stores/instrument/synthTypeDefaults';
import { buildInstrumentConfig, useInstrumentStore } from '@stores/useInstrumentStore';
import type { InstrumentConfig, SynthType } from '@typedefs/instrument';
import { PhoneSectionTabs } from '../PhoneSectionTabs';
import { collectSections, faceplateZoom, instrumentTouchLayout, plainTabName } from '../instrumentTouchLayout';

const DESKTOP: Size = { isPhone: false, isCoarsePointer: false, width: 1440, height: 900 };
const phone = (width: number, height: number): Size => ({ isPhone: true, isCoarsePointer: true, width, height });
const tablet = (width: number, height: number): Size => ({ isPhone: false, isCoarsePointer: true, width, height });
const be = (s: Size) => { Object.assign(size, s); };

const make = (synthType: SynthType): InstrumentConfig => {
  const built = buildInstrumentConfig(0, { synthType });
  applySynthTypeDefaults(built, synthType, false);
  useInstrumentStore.setState({ instruments: [] });
  const id = useInstrumentStore.getState().createInstrument(built);
  return useInstrumentStore.getState().instruments.find((i) => i.id === id)!;
};

beforeAll(() => {
  vi.stubGlobal('ResizeObserver', class { observe() {} unobserve() {} disconnect() {} });
  // The editors fetch presets, samples and wavetables. With nothing stubbed each fetch opened a real connection to
  // localhost:3000 that nobody answers; one still open when the file ended was ended by the window, and that
  // error was counted against the run now and then ("2 unhandled errors", Surge case, under load). Every file
  // is "not there", at once: no connection is ever open.
  vi.stubGlobal('fetch', vi.fn(async () => new Response('', { status: 404, statusText: 'Not Found' })));
});
afterEach(() => { cleanup(); be(DESKTOP); });

describe('which layout the instrument editor takes', () => {
  it('a phone, upright or sideways, has one section per tab and the list as a sheet', () => {
    for (const s of [phone(390, 844), phone(844, 390)]) {
      expect(instrumentTouchLayout(s)).toMatchObject({ touch: true, sections: 'tabs', list: 'sheet' });
    }
  });
  it('a tablet, upright or sideways, has columns and the list at the side', () => {
    for (const s of [tablet(820, 1180), tablet(1180, 820)]) {
      const layout = instrumentTouchLayout(s);
      expect(layout).toMatchObject({ touch: true, sections: 'columns', list: 'side' });
      expect(layout.className).toContain('instrument-touch-columns');
    }
  });
  it('a desktop has none of it, at any width', () => {
    for (const s of [DESKTOP, { ...DESKTOP, width: 390 }]) {
      expect(instrumentTouchLayout(s)).toEqual({ touch: false, sections: 'desktop', list: 'side', className: '' });
    }
  });
  it('a faceplate starts with its whole width in the frame, zooms in, and never becomes smaller than the fit', () => {
    expect(faceplateZoom(1200, 390, 1)).toBeCloseTo(0.325);
    expect(faceplateZoom(1200, 390, 1.5)).toBeCloseTo(0.4875);
    expect(faceplateZoom(1200, 390, 0.2)).toBeCloseTo(0.325);
    expect(faceplateZoom(300, 390, 1), 'a panel that fits is not blown up').toBe(1);
    expect(faceplateZoom(1200, 390, 100)).toBe(4);
    expect(faceplateZoom(0, 390, 1), 'not measured yet').toBe(1);
  });
});

/** The titles of the cards that are drawn now, read from the page. */
const drawn = (root: HTMLElement) => [...root.querySelectorAll('[data-section-title]')].filter((t) => !t.closest('[hidden]')).map((t) => t.textContent);

/** The header's panels of a real editor are tabs after its sections (phoneEditorOneView.test.tsx). */
const headerTabs = (root: HTMLElement) =>
  [...root.querySelectorAll<HTMLElement>('[data-phone-tab]')].filter((el) => el.childElementCount > 0).map((el) => el.dataset.phoneTab ?? '');

/** Every section has a tab, and choosing a tab shows the cards of that section and no other card. */
const walkTabs = (root: HTMLElement): string[] => {
  const sections = collectSections(root);
  const all = within(screen.getByRole('tablist', { name: 'Section' })).getAllByRole('tab');
  // A tab is named after its section, in plain case (plainTabName: "OSCILLATOR" is "Oscillator").
  expect(all.map((t) => t.textContent)).toEqual([...sections.map((s) => plainTabName(s.title)), ...headerTabs(root)]);
  const tabs = all.slice(0, sections.length);
  tabs.forEach((tab, i) => {
    expect(tab.style.minHeight, 'a finger target').toBe('44px');
    fireEvent.click(tab);
    expect(collectSections(root).map((s) => s.cards.map((c) => c.hidden))).toEqual(sections.map((s, k) => s.cards.map(() => k !== i)));
  });
  return tabs.map((t) => t.textContent ?? '');
};

/** The tabs an editor draws itself, without the phone's own strip above them. */
const ownTabs = (root: HTMLElement) => [...root.querySelectorAll<HTMLElement>('[role="tab"]')].filter((t) => !t.closest('[data-phone-section-strip]'));

/**
 * An editor with tabs of its own (owner 2026-12-30, "One row, the synth's tabs at the top"): the strip is those tabs,
 * then the header's panels. Each opens the editor's own page, the editor's own row is put away, nothing else is hidden.
 */
const walkOwnTabs = (root: HTMLElement, names: string[]) => {
  const strip = () => within(screen.getByRole('tablist', { name: 'Section' })).getAllByRole('tab');
  const own = (name: string) => ownTabs(root).find((t) => t.textContent?.trim() === name)!;
  expect(strip().map((t) => t.textContent)).toEqual([...names.map((n) => plainTabName(n)), ...headerTabs(root)]);
  names.forEach((name, i) => {
    fireEvent.click(strip()[i]);
    expect(own(name).getAttribute('aria-selected'), name).toBe('true');
    expect(strip()[i].getAttribute('aria-selected'), `${name}: chosen in the strip`).toBe('true');
    expect(own(name).closest('[hidden]'), `${name}: the editor's own row is put away`).not.toBeNull();
    expect(root.querySelector('[data-phone-section]'), `${name}: nothing hidden`).toBeNull();
    expect(root.hasAttribute('data-phone-extra'), `${name}: the controls are shown`).toBe(false);
  });
  // The header's panels come last and put the editor's controls away while they show.
  headerTabs(root).forEach((_, k) => {
    fireEvent.click(strip()[names.length + k]);
    expect(strip()[names.length + k].getAttribute('aria-selected')).toBe('true');
    expect(root.hasAttribute('data-phone-extra')).toBe(true);
  });
  if (names.length) { fireEvent.click(strip()[0]); expect(root.hasAttribute('data-phone-extra')).toBe(false); }
};

const onPhone = (children: React.ReactNode) => render(<PhoneSectionTabs enabled>{children}</PhoneSectionTabs>).container;

describe('one section per tab on a phone', () => {
  it('names each tab after its section and keeps a card without a title with the card before it', () => {
    const root = onPhone(
      <div className="synth-controls-flow">
        <ParamSection title="Oscillator"><button>Wave</button></ParamSection>
        <ParamSection title="Filter"><button>Cutoff</button></ParamSection>
        <ParamSection><button>Level</button></ParamSection>
      </div>,
    );
    expect(walkTabs(root)).toEqual(['Oscillator', 'Filter']);
    expect(screen.getByText('Level').closest('[hidden]'), 'Level is on the Filter tab').toBeNull();
    fireEvent.click(screen.getByRole('tab', { name: 'Oscillator' }));
    expect(screen.getByText('Level').closest('[hidden]')).not.toBeNull();
  });

  it('puts a first card without a title on the first tab, and leaves a status text visible on every tab', () => {
    const root = onPhone(
      <div className="synth-controls-flow">
        <p role="status">The values are not read yet</p>
        <div><button>Name</button></div>
        <ParamSection title="Oscillator"><button>Wave</button></ParamSection>
        <ParamSection title="Filter"><button>Cutoff</button></ParamSection>
      </div>,
    );
    expect(screen.getByText('Name').closest('[hidden]')).toBeNull();
    expect(walkTabs(root)).toEqual(['Oscillator', 'Filter']);
    expect(screen.getByText('Name').closest('[hidden]')).not.toBeNull();
    expect(screen.getByRole('status').closest('[hidden]')).toBeNull();
  });

  it('adds no second tab row to an editor with its own tabs, but does when only one card has tabs inside', () => {
    const cards = (inFilter?: React.ReactNode) => (
      <div className="synth-controls-flow">
        <ParamSection title="Oscillator"><button>Wave</button></ParamSection>
        <ParamSection title="Filter">{inFilter}<button>Cutoff</button></ParamSection>
      </div>
    );
    const own = onPhone(<><div><button role="tab">Page one</button></div>{cards()}</>);
    expect(screen.queryByRole('tablist', { name: 'Section' })).toBeNull();
    expect(drawn(own)).toEqual(['Oscillator', 'Filter']);
    cleanup();
    expect(walkTabs(onPhone(cards(<button role="tab">Low pass</button>)))).toEqual(['Oscillator', 'Filter']);
  });

  it('an editor with one card stays one page with no tabs', () => {
    const root = onPhone(<div className="synth-controls-flow"><ParamSection title="All"><button>Level</button></ParamSection></div>);
    expect(screen.queryByRole('tablist')).toBeNull();
    expect(root.querySelector('[hidden]')).toBeNull();
  });

  /** The real editor on an upright phone, with its knob panel in front. */
  const open = async (type: SynthType): Promise<HTMLElement> => {
    be(phone(390, 844));
    const instrument = make(type);
    let container!: HTMLElement;
    await act(async () => { ({ container } = render(<UnifiedInstrumentEditor instrument={instrument} onChange={() => {}} />)); });
    await act(async () => { await vi.dynamicImportSettled(); });
    expect(container.querySelector('.instrument-touch'), 'touch sizes are on').not.toBeNull();
    // On a phone the editor's own switches, Hardware UI among them, are in the Options sheet.
    const options = screen.queryByRole('button', { name: 'Options' });
    if (options) fireEvent.click(options);
    const hardware = screen.queryAllByRole('button', { name: /Hardware UI/, pressed: true })[0];
    if (hardware) {
      expect(container.querySelector('[data-faceplate-frame]'), 'the faceplate is in the fit frame').not.toBeNull();
      expect(screen.getByRole('button', { name: 'Fit width' })).toBeTruthy();
      fireEvent.click(hardware);
    }
    const closeSheet = screen.queryByRole('dialog', { name: 'Instrument options' });
    if (closeSheet) fireEvent.keyDown(document, { key: 'Escape' });
    return container.querySelector<HTMLElement>('[data-phone-sections-root]')!;
  };
  const slow = { timeout: 60_000 };
  const wait = { timeout: 40_000 };

  it('Synth: every section of the editor is reachable on a phone', slow, async () => {
    const body = await open('Synth');
    // The strip stands at once with "Sound"; the editor's own sections come when its panels are loaded.
    await waitFor(() => {
      const strip = within(screen.getByRole('tablist', { name: 'Section' })).getAllByRole('tab').map((t) => t.textContent);
      expect(strip).not.toContain('Sound');
      expect(strip.length).toBeGreaterThan(2);
    }, wait);
    const names = walkTabs(body);
    expect(names.length).toBeGreaterThan(2);
    expect(names.filter((n) => /^Section \d+$/.test(n)), 'no invented name').toEqual([]);
  });

  it('DX7: every section of the editor is reachable on a phone', slow, async () => {
    const body = await open('DX7');
    await waitFor(() => expect(within(screen.getByRole('tablist', { name: 'Section' })).getByRole('tab', { name: 'Operators' })).toBeTruthy(), wait);
    walkOwnTabs(body, ['Voice', 'Operators', 'Modulation', 'Library']);
  });

  it('TB303: every section of the editor is reachable on a phone', slow, async () => {
    const body = await open('TB303');
    await waitFor(() => expect(within(screen.getByRole('tablist', { name: 'Section' })).getByRole('tab', { name: 'Devil Fish' })).toBeTruthy(), wait);
    walkOwnTabs(body, ['Oscillator', 'Mojo', 'LFO', 'Devil Fish', 'Effects']);
    expect(body.querySelector('[data-section="classic"]'), 'the classic row stays').not.toBeNull();
  });

  it('Surge: every section of the editor is reachable on a phone', slow, async () => {
    const body = await open('Surge');
    await waitFor(() => expect(within(screen.getByRole('tablist', { name: 'Section' })).getByRole('tab', { name: 'Filters' })).toBeTruthy(), wait);
    walkOwnTabs(body, ownTabs(body).map((t) => t.textContent?.trim() ?? ''));
    expect(screen.getByRole('status')).toBeTruthy();
  });

  it('Sampler: every page of the sample editor opens, and shows its own controls', slow, async () => {
    const body = await open('Sampler');
    // The editor's own row: put away on a phone, its tabs are the section tabs.
    const strip = await waitFor(() => {
      const row = body.querySelector<HTMLElement>('[role="tablist"][aria-label="Sample editor pages"]');
      expect(row).not.toBeNull();
      return row!;
    }, wait);
    const names = [...strip.querySelectorAll('[role="tab"]')].map((t) => t.textContent ?? '');
    expect(names).toEqual(['Sample', 'Edit', 'Effects', 'Generate', 'Envelopes', 'Map', 'Slices']);
    walkOwnTabs(body, names);
    for (const [page, text] of [['Sample', 'Base Note'], ['Envelopes', 'Volume Envelope'], ['Map', 'Sample Map']]) {
      fireEvent.click(within(screen.getByRole('tablist', { name: 'Section' })).getByRole('tab', { name: page }));
      expect(within(body).getByText(text).closest('[hidden]'), `${text} is on ${page}`).toBeNull();
    }
    // The 44 px buttons of the Edit page do not fit in 390 px: their rows wrap.
    for (const title of ['Cut (Ctrl+X)', 'Fade the selection in']) expect([...within(body).getByTitle(title).parentElement!.classList]).toContain('flex-wrap');
  });

  it.each(['TB303', 'Surge'] as SynthType[])('%s: the desktop editor has no tabs, no hidden section and no touch class', { timeout: 60_000 }, async (type) => {
    const instrument = make(type);
    let container!: HTMLElement;
    await act(async () => { ({ container } = render(<UnifiedInstrumentEditor instrument={instrument} onChange={() => {}} />)); });
    await act(async () => { await vi.dynamicImportSettled(); });
    expect(screen.queryByRole('tablist', { name: 'Section' })).toBeNull();
    expect(container.querySelector('[data-phone-section], .instrument-touch')).toBeNull();
  });
});

/** happy-dom has no layout, so the rules of src/index.css are matched against real elements. */
describe('touch sizes and tablet columns', () => {
  const css = readFileSync('src/index.css', 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
  const selectors = (declaration: string) => [...css.matchAll(/([^{}]+)\{([^{}]*)\}/g)]
    .filter(([, selector, body]) => selector.includes('instrument-touch') && body.includes(declaration)).map((m) => m[1].trim());
  // happy-dom reads `:not(:is(a, b) *)` wrongly, so "not inside a or b" is asked with closest().
  // The :not() may list more after it (`, .toggle-switch`): those stay, as a :not() of their own.
  const outside = /:not\(:is\(([^)]*)\) \*(?:,([^)]*))?\)/;
  const hit = (el: Element, declaration: string) => selectors(declaration).some((selector) =>
    el.matches(selector.replace(outside, (_m, _in, rest?: string) => (rest ? `:not(${rest.trim()})` : ''))) && !(outside.test(selector) && el.parentElement!.closest(outside.exec(selector)![1])));
  const page = (rootClass: string) => {
    const { container } = render(
      <div className={rootClass}>
        <div data-testid="flow" className="synth-controls-flow"><div data-testid="card"><div className="grid grid-cols-8"><button>Wave 1</button></div><button>Plain</button></div></div>
        <div data-testid="wide" className="synth-controls-flow synth-controls-flow--wide" />
        <div data-faceplate-frame><button>Drawn</button></div>
        <div className="db303-editor"><button>Drawn 303</button></div>
        <button className="toggle-switch">Track</button>
      </div>,
    );
    return within(container);
  };

  it('a tablet flows the sections in two columns and never cuts a card; a wide panel keeps its own columns', () => {
    const p = page(instrumentTouchLayout(tablet(820, 1180)).className);
    expect(hit(p.getByTestId('flow'), 'columns: 2')).toBe(true);
    expect(hit(p.getByTestId('card'), 'break-inside: avoid')).toBe(true);
    expect(hit(p.getByTestId('wide'), 'columns: 2')).toBe(false);
    cleanup();
    for (const s of [phone(390, 844), DESKTOP]) {
      expect(hit(page(instrumentTouchLayout(s).className).getByTestId('flow'), 'columns: 2')).toBe(false);
      cleanup();
    }
  });

  it('a button is 44 px, a grid cell keeps to its column, and a drawn panel keeps its own sizes', () => {
    const p = page(instrumentTouchLayout(phone(390, 844)).className);
    expect(hit(p.getByText('Plain'), 'min-height: 44px')).toBe(true);
    expect(hit(p.getByText('Plain'), 'min(44px, 100%)')).toBe(false);
    expect(hit(p.getByText('Wave 1'), 'min(44px, 100%)')).toBe(true);
    for (const name of ['Drawn', 'Drawn 303']) for (const d of ['min-height: 44px', 'min-width: 44px']) expect(hit(p.getByText(name), d), name).toBe(false);
    for (const d of ['min-height: 44px', 'min-width: 44px']) expect(hit(p.getByText('Track'), d), 'the Toggle track keeps its own size').toBe(false);
    expect(hit(p.getByTestId('card'), 'overflow-x: auto'), 'a dense row scrolls in its card').toBe(true);
  });
});
