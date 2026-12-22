/**
 * The agent link runs only while AppLayout, and with it the sign and its Disconnect, is on screen, and the sign
 * stays above every overlay (security review 2026-12-22, F1 and F2).
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';

const size = vi.hoisted(() => ({ isPhone: false, isMobile: false }));
vi.mock('@contexts/ResponsiveContext', () => ({ useResponsiveSafe: () => size }));
vi.mock('../NavBar', async () => {
  const { AgentControlSign } = await import('../AgentControlSign');
  return { NavBar: ({ showAgentSign }: { showAgentSign: boolean }) => (showAgentSign ? <AgentControlSign /> : null) };
});
vi.mock('../MobileMenu', () => ({ MobileMenu: () => null }));
vi.mock('../MobileTabBar', () => ({ MobileTabBar: () => null }));
vi.mock('@components/ai/AIPanel', () => ({ AIPanel: () => null }));
vi.mock('@/bridge/MCPBridge', () => ({ dispatchBridgeCall: vi.fn() }));

import { AppLayout } from '../AppLayout';
import { AGENT_CONTROL_KEY, useAgentControlStore as store } from '@stores/useAgentControlStore';
import { useUIStore } from '@stores/useUIStore';

class FakeSocket {
  static made: FakeSocket[] = [];
  closed = false;
  constructor() { FakeSocket.made.push(this); }
  send(): void { /* not read */ }
  close(): void { this.closed = true; }
}

const paired = { id: 'x', secret: 'ab'.repeat(32), name: 'Claude', pairedAt: 1, lastUsedAt: 1 };
const connected = (): void => act(() => { store.setState({ enabled: true, pairings: [paired], status: 'connected', connectedId: 'x' }); });
const setFullscreen = (el: Element | null): void => act(() => {
  Object.defineProperty(document, 'fullscreenElement', { configurable: true, value: el });
  document.dispatchEvent(new Event('fullscreenchange'));
});

beforeEach(() => {
  FakeSocket.made = [];
  vi.stubGlobal('WebSocket', FakeSocket);
  Object.assign(size, { isPhone: false, isMobile: false });
});
afterEach(() => {
  setFullscreen(null);
  cleanup();
  store.setState({ enabled: false, paused: false, pairings: [], status: 'idle', connectedId: null });
  useUIStore.setState({ activeView: 'tracker' });
  vi.unstubAllGlobals();
});

describe('the agent link', () => {
  it('starts with the layout and ends when the layout goes away', async () => {
    store.setState({ enabled: true, pairings: [paired] });
    const { unmount } = render(<AppLayout><div /></AppLayout>);
    await waitFor(() => expect(FakeSocket.made).toHaveLength(1));
    unmount();
    expect(FakeSocket.made[0].closed).toBe(true);
    act(() => { store.setState({ pairings: [{ ...paired }] }); });
    expect(FakeSocket.made, 'dialled without a sign').toHaveLength(1);
  });

  it('follows a switch that another tab turned on', async () => {
    render(<AppLayout><div /></AppLayout>);
    localStorage.setItem(AGENT_CONTROL_KEY, JSON.stringify({ state: { enabled: true, paused: false, pairings: [paired] }, version: 1 }));
    act(() => { window.dispatchEvent(new StorageEvent('storage', { key: AGENT_CONTROL_KEY })); });
    await waitFor(() => expect(FakeSocket.made).toHaveLength(1));
  });
});

describe('the sign', () => {
  it.each([
    ['wide window', false, 'tracker'], ['narrow window', true, 'tracker'], ['VJ view', false, 'vj'], ['DJ view', false, 'dj'],
  ] as const)('shows once and works above the overlays: %s', (_name, isMobile, activeView) => {
    size.isMobile = isMobile;
    useUIStore.setState({ activeView });
    render(<AppLayout><div /></AppLayout>);
    connected();
    const sign = screen.getByRole('status');
    // Straight under <body>: no parent's stacking order can hold it below an overlay.
    expect(sign.parentElement).toBe(document.body);
    expect(sign.className).toContain('fixed');
    // ConfirmDialog and HeadphoneSetupDialog, the highest overlays, use 999999.
    expect(Number(/z-\[(\d+)\]/.exec(sign.className)?.[1])).toBeGreaterThan(999999);
    expect(sign.className).toMatch(/\bbg-accent-warning(?!\/)/);
    fireEvent.click(screen.getByRole('button', { name: 'Disconnect' }));
    expect(store.getState().paused).toBe(true);
  });

  it('moves into the element that is fullscreen, and back', () => {
    useUIStore.setState({ activeView: 'vj' });
    render(<AppLayout><div data-testid="vj" /></AppLayout>);
    connected();
    setFullscreen(screen.getByTestId('vj'));
    expect(screen.getByTestId('vj').contains(screen.getByRole('status'))).toBe(true);
    setFullscreen(document.documentElement);
    expect(screen.getByRole('status').parentElement).toBe(document.body);
    setFullscreen(null);
    expect(screen.getByRole('status').parentElement).toBe(document.body);
  });
});
