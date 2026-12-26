/**
 * PHONE303-HOSTS: the tracker's synth panel, the ProTrekkr 303 units and the SID 303 panel drew the wide desktop
 * DB303 panel on a phone in portrait. Each host shows the phone panel there now, with every control it had.
 */
import React from 'react';
import { describe, it, expect, afterEach, beforeEach, vi } from 'vitest';
import { render, cleanup, fireEvent, waitFor } from '@testing-library/react';

vi.mock('@engine/ToneEngine', () => import('@/test/mocks/silentToneEngine'));
vi.mock('@/engine/protrekkr/protrekkrGridWasm', () => ({ openProTrekkrSong: () => Promise.resolve({}), readProTrekkrField: () => 1 }));
vi.mock('@components/effects/InstrumentEffectsPanel', () => ({ InstrumentEffectsPanel: () => <div>instrument effects</div> }));
vi.mock('@components/effects/MasterEffectsPanel', () => ({ MasterEffectsPanel: () => <div>master effects</div> }));

import { DEFAULT_TB303, type InstrumentConfig } from '@typedefs/instrument';
import { useInstrumentStore } from '@stores/useInstrumentStore';
import { useUIStore } from '@stores/useUIStore';
import { useFormatStore } from '@stores/useFormatStore';
import { useGTUltraStore, type GTInstrumentView } from '@stores/useGTUltraStore';
import { createSid303, DEFAULT_SID303 } from '@/lib/gtultra/sid303';
import { InstrumentKnobPanel } from '@components/tracker/InstrumentKnobPanel';
import { Sid303VoicePanel } from '@components/gtultra/Sid303VoicePanel';
import { ProTrekkr303Editor } from '../ProTrekkr303Editor';

const PANEL = '[data-db303-phone], .db303-editor';
const realMatchMedia = window.matchMedia;
const realSize = { w: window.innerWidth, h: window.innerHeight };
function setScreen(width: number, height: number, coarse: boolean): void {
  Object.defineProperty(window, 'innerWidth', { configurable: true, writable: true, value: width });
  Object.defineProperty(window, 'innerHeight', { configurable: true, writable: true, value: height });
  window.matchMedia = ((query: string) => ({
    media: query, matches: query.includes('pointer: coarse') ? coarse : false, onchange: null,
    addEventListener: () => {}, removeEventListener: () => {}, addListener: () => {}, removeListener: () => {}, dispatchEvent: () => false,
  })) as unknown as typeof window.matchMedia;
}
const sorted = (root: Element, selector: string, read: (el: Element) => string | null) => [...root.querySelectorAll(selector)].map((el) => read(el) ?? '').sort();

/** What the host shows: which panel, the panel's controls on each tab, and the host's own buttons around the panel. */
async function inventory(Host: React.FC) {
  const { container } = render(<Host />);
  await waitFor(() => expect(container.querySelector(PANEL)).not.toBeNull());
  const panel = container.querySelector(PANEL)!;
  const tabs = panel.querySelectorAll('[role="tab"]').length;
  const pages = [];
  for (let i = 0; i < tabs; i++) {
    fireEvent.click(panel.querySelectorAll('[role="tab"]')[i]);
    pages.push({
      params: sorted(panel, '[data-param]', (el) => el.getAttribute('data-param')),
      sliders: panel.querySelectorAll('[role="slider"]').length,
      // a switch is the silver chrome switch on the drawn unit and the Toggle on the phone panel
      switches: sorted(panel, '[role="switch"], .toggle-container button', (el) => el.getAttribute('aria-label')),
    });
  }
  // the step keys stand in the drawn unit on the desktop and under the panel on a phone: not a control of the host
  const own = [...container.querySelectorAll('button')].filter((b) => !panel.contains(b) && !b.closest('[data-acid-steps]')).map((b) => b.textContent);
  const tune = [...container.querySelectorAll('button')].some((b) => b.textContent === 'Tune To Other Unit');
  const result = { phone: panel.matches('[data-db303-phone]'), tabs, pages, own, tune };
  cleanup();
  return result;
}

const empty = (): GTInstrumentView => ({ ad: 0, sr: 0, vibdelay: 0, gatetimer: 0, firstwave: 0, name: '', wavePtr: 0, pulsePtr: 0, filterPtr: 0, speedPtr: 0 });
const table = () => ({ left: new Uint8Array(255), right: new Uint8Array(255) });
const engine = new Proxy({}, { get: (_, key) => (key === 'then' ? undefined : () => undefined) });

beforeEach(() => {
  useUIStore.setState({ knobPanelCollapsed: false });
  useInstrumentStore.setState({
    instruments: [{ id: 1, name: 'Bass', type: 'synth', synthType: 'TB303', tb303: { ...DEFAULT_TB303 }, effects: [], volume: -6, pan: 0 } as unknown as InstrumentConfig],
    currentInstrumentId: 1,
  });
  useFormatStore.setState({ protrekkrFileData: new ArrayBuffer(8) });
  useGTUltraStore.setState({
    engine: engine as ReturnType<typeof useGTUltraStore.getState>['engine'], chipEngine: 'sid', sidModel: 1, sidCount: 2, currentInstrument: 1,
    instrumentData: Array.from({ length: 64 }, empty), tableData: { wave: table(), pulse: table(), filter: table(), speed: table() }, patternData: new Map(),
  });
});
afterEach(() => {
  cleanup();
  useFormatStore.setState({ protrekkrFileData: null });
  window.matchMedia = realMatchMedia;
  Object.defineProperty(window, 'innerWidth', { configurable: true, writable: true, value: realSize.w });
  Object.defineProperty(window, 'innerHeight', { configurable: true, writable: true, value: realSize.h });
});

const HOSTS: [string, React.FC][] = [
  ['the tracker synth panel', InstrumentKnobPanel],
  ['the ProTrekkr 303 editor', () => <ProTrekkr303Editor unit={0} />],
  ['the SID 303 panel', Sid303VoicePanel],
];

describe('the DB303 panel on a phone in portrait', () => {
  it.each(HOSTS)('%s shows the phone panel and keeps every control of the desktop', async (name, Host) => {
    if (name === 'the SID 303 panel') createSid303(DEFAULT_SID303, 0);
    setScreen(1280, 900, false);
    const desktop = await inventory(Host);
    setScreen(390, 844, true);
    const phone = await inventory(Host);
    expect(desktop.phone).toBe(false);
    expect(desktop.tabs).toBeGreaterThan(0);
    expect(phone.phone).toBe(true);
    expect({ tabs: phone.tabs, own: phone.own, tune: phone.tune }).toEqual({ tabs: desktop.tabs, own: desktop.own, tune: desktop.tune });
    // The drawn desktop unit keeps the controls of a real unit on its case on every page, and the phone panel keeps
    // them on its first page, so the two are compared over all pages: the same controls, none missing on either.
    const all = (pages: typeof phone.pages, key: 'params' | 'switches') => [...new Set(pages.flatMap((page) => page[key]))].sort();
    expect(all(phone.pages, 'params'), 'parameters').toEqual(all(desktop.pages, 'params'));
    expect(all(phone.pages, 'switches'), 'switches').toEqual(all(desktop.pages, 'switches'));
    setScreen(844, 390, true);
    expect((await inventory(Host)).phone).toBe(false);
  });
});
