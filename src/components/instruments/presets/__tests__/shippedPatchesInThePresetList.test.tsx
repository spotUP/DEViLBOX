/**
 * Owner on the iPhone, 31 December 2026: "Surge works with big knobs but i see no presets browser". The preset row
 * held "Surge Init" only; the 639 factory patches were in the browser of the drawn editor alone.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import type { InstrumentConfig } from '@typedefs/instrument';

const loaded: Uint8Array[] = [];
let takes = true;
const synth = { sendCommand: vi.fn(async (_command: string, data?: Uint8Array) => { if (takes && data) loaded.push(data); return takes; }) };
vi.mock('@engine/ToneEngine', () => ({
  getToneEngine: () => ({ instancesOf: () => [synth], ensureInstrumentReady: async () => undefined }),
}));
const errors: string[] = [];
vi.mock('@stores/useNotificationStore', () => ({ notify: { error: (m: string) => { errors.push(m); }, success: () => {}, warning: () => {}, info: () => {} } }));

import { PresetDropdown } from '../PresetDropdown';
import { SURGE_PATCH_PARAM_KEY } from '@engine/vstbridge/surgePreset';
import { withPatchReplaced } from '@engine/vstbridge/patchKnobs';

/** The page server: a missing file is answered with the page itself. */
let missing: string[] = [];
let delays: Record<string, number> = {};
const server = vi.fn(async (url: string) => {
  const path = resolve(process.cwd(), 'public', `.${decodeURIComponent(url)}`);
  if (delays[url]) await new Promise((done) => { setTimeout(done, delays[url]); });
  return missing.includes(url) || !existsSync(path)
    ? new Response('<!doctype html>', { headers: { 'content-type': 'text/html' } })
    : new Response(new Uint8Array(readFileSync(path)), { headers: { 'content-type': 'application/octet-stream' } });
});

beforeEach(() => { vi.stubGlobal('fetch', server); });
afterEach(() => { cleanup(); vi.unstubAllGlobals(); server.mockClear(); synth.sendCommand.mockClear(); loaded.length = 0; errors.length = 0; missing = []; delays = {}; takes = true; });

const src = (p: string) => readFileSync(resolve(process.cwd(), 'src', p), 'utf8');
const open = async (onChange: (u: Partial<InstrumentConfig>) => void, phone = false) => {
  render(<PresetDropdown synthType="Surge" instrumentId={7} currentPresetName="Surge" onChange={onChange} phone={phone} />);
  fireEvent.click(screen.getByRole('button', { name: /Surge|Preset/ }));
  // The index is read once a session; the rows come when it has arrived
  await waitFor(() => expect(group('Basses')).toBeTruthy());
};
const archivesFetched = () => server.mock.calls.map(([url]) => url).filter((url) => url.endsWith('.zip'));
function group(name: string) { return screen.getAllByRole('button').find((b) => b.getAttribute('aria-expanded') !== null && b !== document.querySelector('[data-phone-preset]') && b.textContent?.startsWith(name))!; }

describe('the factory patches of Surge in the preset list', () => {
  it('are listed by folder, closed at first, beside "Surge Init", from the index alone', async () => {
    await open(() => undefined);
    expect(screen.getByText(/Presets \(64\d\)/)).toBeTruthy(); // 639 and the bundled ones
    expect(screen.getByText('Surge Init')).toBeTruthy();
    expect(group('Basses').textContent).toBe('Basses59');
    expect(group('Basses').getAttribute('aria-expanded')).toBe('false');
    expect(screen.queryByText('Attacky')).toBeNull();
    expect(group('Tutorials').textContent).toBe('Tutorials13');
    expect(server.mock.calls.map(([url]) => url)).toEqual(['/surge/patches/index.json']);
    expect(archivesFetched()).toEqual([]);
  });

  it('a pick loads the file into the running synth and stores it with its name, in place of patch and knob turns', async () => {
    const onChange = vi.fn();
    await open(onChange);
    fireEvent.click(group('Basses'));
    fireEvent.click(screen.getByText('Attacky'));
    await waitFor(() => expect([onChange.mock.calls.length, errors]).toEqual([1, []]), { timeout: 20000 });
    const update = onChange.mock.calls[0][0] as { name: string; parameters: Record<string, unknown> };
    expect(update.name).toBe('Attacky');
    const stored = update.parameters[SURGE_PATCH_PARAM_KEY] as string;
    expect(atob(stored).slice(0, 4)).toBe('CcnK');
    expect(synth.sendCommand).toHaveBeenCalledWith('loadPatch', expect.any(Uint8Array));
    expect(loaded[0].length).toBe(atob(stored).length);
    // The store writes this update with the old edits cleared
    expect(withPatchReplaced(update.parameters)).toMatchObject({ knobs: undefined, selectors: undefined });
    expect(archivesFetched()).toEqual(['/surge/patches/Basses.zip']);
    expect(errors).toEqual([]);
  }, 30000);

  it('two quick picks: the last one wins, also when its download is the faster one', async () => {
    const onChange = vi.fn();
    await open(onChange);
    delays = { '/surge/patches/Basses.zip': 120 };
    fireEvent.click(group('Basses'));
    fireEvent.click(screen.getByText('Attacky'));
    fireEvent.click(screen.getByRole('button', { name: /Surge|Preset/ }));
    fireEvent.click(group('Winds'));
    fireEvent.click(screen.getByText('Clarinet'));
    await waitFor(() => expect(onChange).toHaveBeenCalled(), { timeout: 20000 });
    await act(async () => { await new Promise((done) => { setTimeout(done, 200); }); });
    expect(onChange.mock.calls.map(([u]) => (u as { name: string }).name)).toEqual(['Clarinet']);
    expect(synth.sendCommand).toHaveBeenCalledTimes(1);
  }, 30000);

  it('the editor goes to another instrument during the download: the patch goes to the one it was picked for', async () => {
    const first = vi.fn(), second = vi.fn();
    const list = (id: number, name: string, onChange: (u: Partial<InstrumentConfig>) => void) =>
      <PresetDropdown synthType="Surge" instrumentId={id} currentPresetName={name} onChange={onChange} />;
    const { rerender } = render(list(7, 'Surge', first));
    fireEvent.click(screen.getByRole('button', { name: /Surge|Preset/ }));
    await waitFor(() => expect(group('Leads')).toBeTruthy());
    fireEvent.click(group('Chords'));
    const row = group('Chords');
    delays = { '/surge/patches/Chords.zip': 80 };
    fireEvent.click([...document.querySelectorAll<HTMLElement>('[data-selected]')].find((b) => row.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING)!);
    rerender(list(8, 'Other', second));
    await waitFor(() => expect(first).toHaveBeenCalledTimes(1), { timeout: 20000 });
    expect(second).not.toHaveBeenCalled();
    expect(screen.getByRole('button', { name: /Other/ })).toBeTruthy();
  }, 30000);

  it('an ordinary preset picked during a download stays: the late patch is dropped', async () => {
    const onChange = vi.fn();
    await open(onChange);
    delays = { '/surge/patches/Splits.zip': 80 };
    fireEvent.click(group('Splits'));
    const row = group('Splits');
    fireEvent.click([...document.querySelectorAll<HTMLElement>('[data-selected]')].find((b) => row.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING)!);
    fireEvent.click(screen.getByRole('button', { name: /Surge|Preset/ }));
    fireEvent.click(screen.getByText('Surge Init'));
    await act(async () => { await new Promise((done) => { setTimeout(done, 400); }); });
    expect(onChange).toHaveBeenCalledTimes(1);
    expect(onChange.mock.calls[0][0]).not.toHaveProperty(`parameters.${SURGE_PATCH_PARAM_KEY}`);
    expect(synth.sendCommand).not.toHaveBeenCalled();
  }, 30000);

  it('a failed download says so and changes nothing', async () => {
    const onChange = vi.fn();
    await open(onChange);
    missing = ['/surge/patches/Brass.zip'];
    fireEvent.click(group('Brass'));
    fireEvent.click(screen.getByText('Brassy'));
    await waitFor(() => expect(errors).toHaveLength(1), { timeout: 20000 });
    expect(errors[0]).toMatch(/^Brassy could not be loaded: .*Brass\.zip: not found/);
    expect(onChange).not.toHaveBeenCalled();
    expect(synth.sendCommand).not.toHaveBeenCalled();
  });

  it('a patch the synth does not take says so and is not stored', async () => {
    const onChange = vi.fn();
    takes = false;
    await open(onChange);
    fireEvent.click(group('Brass'));
    fireEvent.click(screen.getByText('Brassy'));
    await waitFor(() => expect(errors).toHaveLength(1), { timeout: 20000 });
    expect(onChange).not.toHaveBeenCalled();
  });

  it('is in every preset list of an instrument: the editor header twice, the tracker panel, the popped-out panel', () => {
    expect(src('components/instruments/shared/EditorHeader.tsx').match(/<PresetDropdown[^>]*instrumentId=\{instrument\.id\}/g)).toHaveLength(2);
    expect(src('components/instruments/HardwareUIPopout.tsx')).toMatch(/<PresetDropdown[^>]*instrumentId=\{currentInstrument\.id\}/);
    expect(src('components/tracker/InstrumentKnobPanel.tsx')).toMatch(/<PresetDropdown[^>]*instrumentId=\{targetInstrument\.id\}/);
  });
});

describe('a long preset list on a phone', () => {
  it('has a search field that is not focused on opening, and finds by name across the groups', async () => {
    await open(() => undefined, true);
    const search = screen.getByRole('textbox', { name: 'Search presets' });
    expect(document.activeElement).not.toBe(search);
    expect(search.hasAttribute('autofocus')).toBe(false);
    expect(search.className).toContain('h-11');
    fireEvent.change(search, { target: { value: 'bell 1' } });
    const rows = [...document.querySelectorAll('[data-phone-preset-list] button')].map((b) => b.textContent);
    expect(rows).toEqual(['Bell 1Plucks']);
    fireEvent.change(search, { target: { value: 'zzzz' } });
    expect(screen.getByText(/No preset has "zzzz"/)).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Clear the search' }));
    expect(group('Basses')).toBeTruthy();
    expect(document.querySelector('[data-phone-preset-list]')!.className).toContain('[&_button]:min-h-[44px]');
  });

  it('a short list has none', () => {
    render(<PresetDropdown synthType="TB303" instrumentId={7} currentPresetName="x" onChange={() => undefined} phone />);
    fireEvent.click(screen.getByRole('button', { name: /Preset/ }));
    expect(document.querySelectorAll('[data-phone-preset-list] button').length).toBeGreaterThan(0);
    expect(document.querySelectorAll('[data-phone-preset-list] button').length).toBeLessThan(100);
    expect(screen.queryByRole('textbox', { name: 'Search presets' })).toBeNull();
  });
});
