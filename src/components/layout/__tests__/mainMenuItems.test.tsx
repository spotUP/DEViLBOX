/**
 * MAIN-MENU-FIXED-BAR: the one Menu of the fixed top bar keeps every item the FT2 toolbar's hamburger had,
 * and outside the tracker view no item is a dead click: tracker-only items are disabled, the others act.
 */
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';

vi.mock('@engine/ToneEngine', () => {
  const engine: unknown = new Proxy({}, { get: () => () => undefined });
  return { getToneEngine: () => engine, ToneEngine: { getInstance: () => engine } };
});
vi.mock('@stores/useInstrumentTypeStore', () => {
  const state = { results: {}, resetClassified: () => undefined, classifyInstruments: () => undefined };
  const hook = (sel: (s: typeof state) => unknown) => sel(state);
  return { useInstrumentTypeStore: Object.assign(hook, { getState: () => state }) };
});
import { MainMenu } from '../MainMenu';
import { useUIStore } from '@stores/useUIStore';

/** The hamburger list, in its order (the File entries stand together, as in the tracker panel's File button). Conditional rows (waiting replies, Register View) are not listed. */
const BEFORE = [
  'Play Song', 'Play Pattern', 'Load', 'Save', 'Save As...', 'Export', 'Share', 'Send Changes Back', 'Copy Author Link', 'Collab', 'Undo', 'Redo',
  'New Song', 'Revisions', 'Song Info', 'Song Metadata...', 'Song Cleanup...', 'Clear All Patterns',
  'Generate Up Rough Song...', 'Generate Dub Techno Song...', 'Import Up Rough Song...', 'Export Up Rough Song...', 'Preview Up Rough Song',
  'Panels', 'Log Viewer', 'AI Assistant', 'Help & Shortcuts', 'About DEViLBOX', 'Nibbles',
];
/** The names of the groups, in order, each standing right above its first entry (owner 2026-12-26 could not find things in the flat list). */
const GROUPS = [['Song', 'New Song'], ['Generate and Up Rough', 'Generate Up Rough Song...'], ['View', 'Panels'], ['Help and About', 'Help & Shortcuts']] as const;
const TRACKER_ONLY = ['Play Song', 'Play Pattern', 'Undo', 'Redo', 'Song Cleanup...', 'Clear All Patterns'];

const open = async (view: 'tracker' | 'dj' | 'vj' | 'drumpad' | 'launcher'): Promise<void> => {
  useUIStore.setState({ activeView: view });
  const { container } = render(<MainMenu />);
  const button = container.querySelector<HTMLElement>('[data-menu="main-menu"]');
  if (!button) throw new Error('no Menu button');
  expect(button.textContent).toContain('Menu');
  expect(button.querySelector('svg.lucide-menu')).not.toBeNull();
  fireEvent.click(button);
  await screen.findByText('Load');
};
const row = (label: string): HTMLElement => {
  const el = screen.getByText(label).closest<HTMLElement>('[role="menuitem"], button, [aria-disabled]');
  if (!el) throw new Error(`no row for ${label}`);
  return el;
};
const disabled = (label: string): boolean => row(label).getAttribute('aria-disabled') === 'true' || (row(label) as HTMLButtonElement).disabled === true;

afterEach(() => { cleanup(); useUIStore.setState({ activeView: 'tracker', showFileBrowser: false }); useUIStore.getState().closeModal(); });

describe('the Menu of the fixed top bar', () => {
  it('has every item the hamburger had, in the same order', async () => {
    await open('tracker');
    const at = BEFORE.map((label) => {
      const el = screen.getByText(label);
      return [...document.querySelectorAll('*')].indexOf(el);
    });
    expect([...at].sort((a, b) => a - b)).toEqual(at);
  });

  it('names its groups: each heading is a separator right above its first entry, and every entry is in the list itself, none in a submenu but the panels', async () => {
    await open('tracker');
    for (const [group, first] of GROUPS) {
      const heading = screen.getByText(group);
      expect(heading.getAttribute('role'), group).toBe('separator');
      expect(heading.nextElementSibling?.textContent, group).toContain(first);
    }
  });

  it('Render Pattern to Sample has its one entry in the right-click menu of the pattern, where the owner looked for it, and none here', async () => {
    await open('tracker');
    expect(screen.queryByText('Render Pattern to Sample...')).toBeNull();
    const source = (file: string): string => readFileSync(resolve(__dirname, '../..', file), 'utf8');
    const entries = (file: string): number => source(file).split("id: 'render-to-sample'").length - 1;
    expect([entries('tracker/CellContextMenu.tsx'), entries('layout/MainMenu.tsx'), entries('tracker/useChannelMenuItems.tsx')]).toEqual([1, 0, 0]);
    // A top-level entry of that menu, not inside a submenu: it stands between two dividers after Clear.
    expect(source('tracker/CellContextMenu.tsx')).toMatch(/onClick: handleClear,\n\s+\},\n\s+\{ type: 'divider' \},\n.*\n\s+\{ id: 'render-to-sample', label: 'Render Pattern to Sample\.\.\.'.*openDialogCommand\('render-to-sample'\)/);
  });

  it.each(['dj', 'vj', 'drumpad', 'launcher'] as const)('in the %s view: every item is there, tracker-only items are disabled, never a dead click', async (view) => {
    await open(view);
    for (const label of BEFORE) expect(screen.getByText(label)).toBeTruthy();
    for (const label of TRACKER_ONLY) expect(disabled(label), label).toBe(true);
    for (const label of ['Load', 'Save', 'Save As...', 'Export', 'New Song', 'Revisions', 'Help & Shortcuts', 'Song Info']) expect(disabled(label), label).toBe(false);
    fireEvent.click(screen.getByText('Load'));
    expect(useUIStore.getState().showFileBrowser).toBe(true);
  });

  it.each([['Export', 'export'], ['Collab', 'collab'], ['Help & Shortcuts', 'help'], ['Revisions', 'revisions'], ['Song Metadata...', 'songMetadata']] as const)(
    'opens the App-level dialog from the DJ view: %s', async (label, modal) => {
      await open('dj');
      fireEvent.click(screen.getByText(label));
      expect(useUIStore.getState().modalOpen).toBe(modal);
    });
});
