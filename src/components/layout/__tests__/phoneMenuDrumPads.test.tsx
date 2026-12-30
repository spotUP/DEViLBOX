/**
 * Phone, 30 December 2026: Menu > Drum Pads opened the desktop's Drum Pads dialog, with 32 px program buttons and its
 * pads under the bar of the views, although the phone has a Pads view of its own. On a phone the row opens that view.
 */
import { afterEach, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';

vi.mock('@engine/ToneEngine', () => {
  const engine: unknown = new Proxy({}, { get: () => () => undefined });
  return { getToneEngine: () => engine, ToneEngine: { getInstance: () => engine } };
});
vi.mock('@components/midi/MIDIToolbarDropdown', () => ({ MIDIToolbarDropdown: () => null }));
const size = vi.hoisted(() => ({ isPhone: true, isCoarsePointer: true, width: 390, height: 660 }));
vi.mock('@/contexts/ResponsiveContext', () => ({ useResponsiveSafe: () => size, useResponsive: () => size }));

import { MobileMenu } from '../MobileMenu';
import { useUIStore } from '@stores/useUIStore';

afterEach(() => { cleanup(); size.isPhone = true; useUIStore.getState().setActiveView('tracker'); });

const noop = () => undefined;

it('on a phone Drum Pads opens the Pads view and not the desktop dialog', () => {
  const onShowDrumpads = vi.fn();
  const onOpenChange = vi.fn();
  render(<MobileMenu open onOpenChange={onOpenChange} onLoad={noop} onShowDrumpads={onShowDrumpads} />);
  fireEvent.click(screen.getByText('Drum Pads'));
  expect(onShowDrumpads).not.toHaveBeenCalled();
  expect(useUIStore.getState().activeView).toBe('drumpad');
  expect(onOpenChange).toHaveBeenCalledWith(false);
});

it('a narrow desktop window still opens the dialog', () => {
  size.isPhone = false;
  const onShowDrumpads = vi.fn();
  render(<MobileMenu open onOpenChange={noop} onLoad={noop} onShowDrumpads={onShowDrumpads} />);
  fireEvent.click(screen.getByText('Drum Pads'));
  expect(onShowDrumpads).toHaveBeenCalledTimes(1);
  expect(useUIStore.getState().activeView).toBe('tracker');
});
