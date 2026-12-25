/** Settings never offered Disconnect for a connected USBSID-Pico: nothing told the dialog about the board. */
import { act, renderHook } from '@testing-library/react';
import { expect, it, vi } from 'vitest';

const board = vi.hoisted(() => ({
  status: { mode: 'off', connected: false, heldByPlayer: false, deviceName: null as string | null },
  listeners: new Set<(s: unknown) => void>(),
}));
vi.mock('@lib/sid/SIDHardwareManager', () => ({ getSIDHardwareManager: () => ({
  getStatus: () => board.status,
  onStatusChange: (l: (s: unknown) => void) => { board.listeners.add(l); return () => board.listeners.delete(l); },
}) }));

import { useSettingsDialog } from '../useSettingsDialog';

const tell = (status: Partial<typeof board.status>) => act(() => {
  board.status = { ...board.status, ...status };
  for (const l of board.listeners) l(board.status);
});

it('shows the board as connected for our driver and for a playing .sid, and as gone after Disconnect', () => {
  const { result, unmount } = renderHook(() => useSettingsDialog({ isOpen: true }));
  expect(result.current.webusbConnected).toBe(false);
  tell({ mode: 'webusb', connected: true, deviceName: 'USBSID-Pico' });
  expect(result.current).toMatchObject({ webusbConnected: true, webusbDeviceName: 'USBSID-Pico' });
  tell({ connected: false, heldByPlayer: true });
  expect(result.current.webusbConnected).toBe(true);
  tell({ mode: 'off', heldByPlayer: false, deviceName: null });
  expect(result.current.webusbConnected).toBe(false);
  unmount();
  expect(board.listeners.size).toBe(0);
});
