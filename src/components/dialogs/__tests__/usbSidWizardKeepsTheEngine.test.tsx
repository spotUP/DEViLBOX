/** The USB SID wizard goes from connected to done: it never asks for jsSID and never calls an engine unable to use hardware. */
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const board = vi.hoisted(() => ({ paired: true, transport: 'webusb' as string | null }));
vi.mock('@lib/sid/SIDHardwareManager', () => ({
  getSIDHardwareManager: () => ({
    setMode: async () => board.paired,
    connectWebUSB: async () => true,
    getStatus: () => ({ connected: true, heldByPlayer: false, transport: board.transport, deviceName: 'USBSID-Pico', firmwareVersion: null, detectedChips: null }),
  }),
}));

import { useSettingsStore } from '@stores/useSettingsStore';
import { useUIStore } from '@stores/useUIStore';
import { USBSIDWizard } from '../USBSIDWizard';

let root: ReturnType<typeof createRoot>;
let host: HTMLDivElement;
const seen: string[] = [];
const settle = async (): Promise<void> => {
  await act(async () => { await new Promise((r) => setTimeout(r, 30)); });
  seen.push(document.body.textContent ?? '');
};
const click = async (label: string): Promise<void> => {
  const button = [...document.querySelectorAll('button')].find((b) => b.textContent?.includes(label));
  if (!button) throw new Error(`no button "${label}" in: ${document.body.textContent}`);
  await act(async () => { button.click(); });
  await settle();
};

beforeEach(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  seen.length = 0;
  host = document.createElement('div');
  document.body.appendChild(host);
  root = createRoot(host);
  useSettingsStore.getState().setSidHardwareMode('off');
});
afterEach(() => {
  act(() => root.unmount());
  host.remove();
  useUIStore.getState().closeModal();
});

describe('USB SID wizard', () => {
  for (const engine of ['usplayer', 'websid'] as const) {
    it(`keeps ${engine} and names USBSID-Player on the last page`, async () => {
      board.paired = true;
      board.transport = 'webserial';
      useSettingsStore.getState().setSidEngine(engine);
      useUIStore.getState().openModal('usb-sid-wizard');
      act(() => root.render(<USBSIDWizard />));
      await settle();
      await click('Set Up Hardware Output');
      const last = seen[seen.length - 1];
      expect(last).toContain('USBSID-Player (usPlayer)');
      expect(last).toContain('Web Serial');
      expect(seen.join(' ')).not.toMatch(/does not support hardware|jsSID|simultaneously/);
      expect(useSettingsStore.getState().sidEngine).toBe(engine);
      expect(useSettingsStore.getState().sidHardwareMode).toBe('webusb');
    });
  }

  it('reaches the last page through the browser picker too', async () => {
    board.paired = false;
    board.transport = 'webusb';
    useSettingsStore.getState().setSidEngine('websid');
    useUIStore.getState().openModal('usb-sid-wizard');
    act(() => root.render(<USBSIDWizard />));
    await settle();
    await click('Set Up Hardware Output');
    await click('Pair USB-SID-Pico');
    expect(seen[seen.length - 1]).toContain('USBSID-Player (usPlayer)');
    expect(useSettingsStore.getState().sidEngine).toBe('websid');
  });
});
