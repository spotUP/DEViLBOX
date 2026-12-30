/**
 * Phone, 30 December 2026: the Pattern Library sheet had 20 to 24 px fields and buttons, and Menu > Patterns did
 * nothing at all on a phone: it flipped the desktop's side panel switch, while the phone's library is a sheet.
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

import { MobileMenu } from '@components/layout/MobileMenu';
import { useMobilePanelStore } from '@stores/useMobilePanelStore';

afterEach(() => { cleanup(); size.isPhone = true; useMobilePanelStore.setState({ openPanelId: null }); });
const noop = () => undefined;

it('Menu > Patterns opens the library sheet on a phone', () => {
  const onShowPatterns = vi.fn();
  render(<MobileMenu open onOpenChange={noop} onLoad={noop} onShowPatterns={onShowPatterns} />);
  fireEvent.click(screen.getByText('Patterns'));
  expect(useMobilePanelStore.getState().openPanelId).toBe('pattern-library');
  expect(onShowPatterns).not.toHaveBeenCalled();
});

it('a narrow desktop window keeps the side panel switch', () => {
  size.isPhone = false;
  const onShowPatterns = vi.fn();
  render(<MobileMenu open onOpenChange={noop} onLoad={noop} onShowPatterns={onShowPatterns} />);
  fireEvent.click(screen.getByText('Patterns'));
  expect(onShowPatterns).toHaveBeenCalledTimes(1);
  expect(useMobilePanelStore.getState().openPanelId).toBeNull();
});

it('the library takes the finger size of the dialogs on a phone, and a row of its list is 44 px', () => {
  const panel = readFileSync(join(process.cwd(), 'src/components/tracker/PatternLibraryPanel.tsx'), 'utf-8');
  expect(panel).toMatch(/<aside className=\{`\$\{isPhone \? 'phone-touch w-full'/);
  expect(panel).toMatch(/role="option"[\s\S]{0,400}isPhone \? 'min-h-\[44px\]/);
});
