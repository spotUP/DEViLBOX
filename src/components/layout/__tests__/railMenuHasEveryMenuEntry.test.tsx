/**
 * TABLET-ONE-MENU: a tablet showed a Menu button in the tracker toolbar beside the Menu of the side rail. Only the
 * rail's Menu is left, so it must reach everything the toolbar's Menu reached, dialogs included.
 */
import { useState } from 'react';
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
vi.mock('@components/midi/MIDIToolbarDropdown', () => ({ MIDIToolbarDropdown: () => null }));

import { MainMenu } from '../MainMenu';
import { MobileMenu } from '../MobileMenu';
import { useFT2ToolbarActions } from '@stores/useFT2ToolbarActions';

/** Entries the rail's Menu names differently. */
const RAIL_NAME: Record<string, string> = { Export: 'Export / Import', 'Help & Shortcuts': 'Help' };
const nothing = () => undefined;
const Rail = () => {
  const [open, setOpen] = useState(true);
  return <MobileMenu onLoad={nothing} onShowExport={nothing} onShowHelp={nothing} open={open} onOpenChange={setOpen} />;
};

/** The rare groups start closed (owner 2026-12-28): one tap each opens them. */
const openGroups = () => { for (const fold of document.querySelectorAll('[data-menu-fold][aria-expanded="false"]')) fireEvent.click(fold); };

afterEach(() => { cleanup(); useFT2ToolbarActions.setState({ playSong: null, playPattern: null }); });

describe('the Menu of the side rail', () => {
  it('has every entry of the toolbar Menu, once', async () => {
    useFT2ToolbarActions.setState({ playSong: nothing, playPattern: nothing });
    const { container } = render(<MainMenu />);
    fireEvent.click(container.querySelector('[data-menu="main-menu"]')!);
    await screen.findByText('Load');
    const entries = [...document.querySelectorAll('[role="menuitem"]')].map((row) => row.querySelector('span.flex-1')?.textContent ?? '');
    cleanup();
    expect(entries.length).toBeGreaterThanOrEqual(29);

    render(<Rail />);
    openGroups();
    const missing = entries.filter((label) => screen.queryAllByText(RAIL_NAME[label] ?? label).length !== 1);
    expect(missing).toEqual([]);
    expect(screen.getByText('Reset Layout')).toBeTruthy(); // the Panels submenu, open
  });

  it('keeps the dialog of an entry open after the Menu closes', () => {
    render(<Rail />);
    openGroups();
    fireEvent.click(screen.getByText('Clear All Patterns'));
    expect(screen.queryByText('Generate and Up Rough')).toBeNull();
    expect(screen.getByText('Clear Project')).toBeTruthy();
  });
});
