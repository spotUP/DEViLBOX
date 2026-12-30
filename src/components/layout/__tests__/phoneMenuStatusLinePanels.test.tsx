/**
 * The Launcher on a phone held upright has no status line (StatusBar, PHONE_VIEWS_WITHOUT_LINE), and no Panels box
 * as the tracker's bar has. The line's two buttons, Knobs and the loudness meter, could not be reached there.
 * The status line registers them as panels while it is away; the menu offers every such panel.
 */
import { afterEach, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

vi.mock('@engine/ToneEngine', () => {
  const engine: unknown = new Proxy({}, { get: () => () => undefined });
  return { getToneEngine: () => engine, ToneEngine: { getInstance: () => engine } };
});
vi.mock('@components/midi/MIDIToolbarDropdown', () => ({ MIDIToolbarDropdown: () => null }));
const size = vi.hoisted(() => ({ isPhone: true, isCoarsePointer: true, width: 390, height: 660 }));
vi.mock('@/contexts/ResponsiveContext', () => ({ useResponsiveSafe: () => size, useResponsive: () => size }));

import { MobileMenu } from '../MobileMenu';
import { useUIStore } from '@stores/useUIStore';
import { useMobilePanelStore } from '@stores/useMobilePanelStore';

afterEach(() => { cleanup(); useMobilePanelStore.setState({ panels: [], openPanelId: null }); useUIStore.getState().setActiveView('tracker'); });
const noop = () => undefined;

it('the menu has Knobs and Loudness meter while the status line is away, and each does what the line did', () => {
  const knobs = vi.fn(); const loudness = vi.fn(); const close = vi.fn();
  useUIStore.getState().setActiveView('launcher');
  useMobilePanelStore.getState().registerPanel({ id: 'knob-bank', title: 'Knobs', order: 80, onPress: knobs });
  useMobilePanelStore.getState().registerPanel({ id: 'loudness', title: 'Loudness meter', order: 90, onPress: loudness });
  useMobilePanelStore.getState().registerPanel({ id: 'mixer', title: 'Mixer', order: 80, onPress: noop });
  render(<MobileMenu open onOpenChange={close} onLoad={noop} />);
  expect([...document.querySelectorAll('[data-menu-status-panel]')].map((row) => row.textContent)).toEqual(['Knobs', 'Loudness meter']);
  fireEvent.click(screen.getByText('Loudness meter'));
  expect(loudness).toHaveBeenCalledTimes(1);
  expect(close).toHaveBeenCalledWith(false);
  fireEvent.click(screen.getByText('Knobs'));
  expect(knobs).toHaveBeenCalledTimes(1);
});

it('with the status line on screen the menu does not repeat its buttons', () => {
  render(<MobileMenu open onOpenChange={noop} onLoad={noop} />);
  expect(document.querySelector('[data-menu-status-panel]')).toBeNull();
});

it('the status line registers both under these names when it is away, and the Launcher is one of those views', () => {
  const bar = readFileSync(join(process.cwd(), 'src/components/layout/StatusBar.tsx'), 'utf-8');
  expect(/PHONE_VIEWS_WITHOUT_LINE: readonly string\[\] = \[([^\]]*)\]/.exec(bar)?.[1]).toContain("'launcher'");
  expect(bar).toMatch(/registerPanel\(\{ id: 'knob-bank', title: 'Knobs'/);
  expect(bar).toMatch(/registerPanel\(\{ id: 'loudness', title: 'Loudness meter'/);
  const menu = readFileSync(join(process.cwd(), 'src/components/layout/MobileMenu.tsx'), 'utf-8');
  expect(menu).toMatch(/STATUS_LINE_PANELS = \['knob-bank', 'loudness'\]/);
});
