/**
 * The agent link runs only while AppLayout, and with it the sign and its Disconnect, is on screen, and the sign
 * stays above every overlay (security review 2026-12-22, F1 and F2).
 *
 * AI-PANEL-MERGE (2026-12-23): Disconnect lives in the AI side panel's line. Exactly one of the two is on screen
 * while an agent is connected: the panel's line, or the top bar's small sign that opens the panel. In fullscreen
 * no panel can open, so the sign holds Disconnect itself.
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
vi.mock('@/services/aiChatService', () => ({
  sendMessage: vi.fn(),
  stopStreaming: vi.fn(),
  checkAIStatus: vi.fn().mockResolvedValue({ available: true }),
  refreshVendorModels: vi.fn(),
}));
vi.mock('@/bridge/MCPBridge', () => ({ dispatchBridgeCall: vi.fn() }));

import { AppLayout } from '../AppLayout';
import { AGENT_CONTROL_KEY, useAgentControlStore as store } from '@stores/useAgentControlStore';
import { useUIStore } from '@stores/useUIStore';
import { useAIStore } from '@stores/useAIStore';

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
  useAIStore.setState({ isOpen: false, panelTab: 'chat' });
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

/** The sign or the panel's line; the Agent Control part has a status text of its own. */
const signs = (): HTMLElement[] => screen.queryAllByRole('status').filter((el) => el.className.includes('fixed'));
const theSign = (): HTMLElement => {
  expect(signs(), 'exactly one sign while an agent is connected').toHaveLength(1);
  return signs()[0];
};
const expectOnTop = (sign: HTMLElement): void => {
  // Straight under <body>: no parent's stacking order can hold it below an overlay.
  expect(sign.parentElement).toBe(document.body);
  // ConfirmDialog and HeadphoneSetupDialog, the highest overlays, use 999999.
  expect(Number(/z-\[(\d+)\]/.exec(sign.className)?.[1])).toBeGreaterThan(999999);
  expect(sign.className).toMatch(/\bbg-accent-warning(?!\/)/);
};

describe('the sign', { timeout: 60000 }, () => {
  it.each([
    ['wide window', false, 'tracker'], ['narrow window', true, 'tracker'], ['VJ view', false, 'vj'], ['DJ view', false, 'dj'],
  ] as const)('is small while the panel is closed, and Disconnect is one click away, above the overlays: %s', (_name, isMobile, activeView) => {
    size.isMobile = isMobile;
    useUIStore.setState({ activeView });
    render(<AppLayout><div /></AppLayout>);
    expect(signs(), 'no agent, no sign').toHaveLength(0);
    connected();
    const small = theSign();
    expectOnTop(small);
    expect(small.textContent).toBe('Agent');
    expect(screen.queryByRole('button', { name: 'Disconnect' })).toBeNull();
    const open = screen.getByRole('button', { name: 'Agent' });
    expect(open.title).toContain('Claude');
    fireEvent.click(open);
    expect(useAIStore.getState()).toMatchObject({ isOpen: true, panelTab: 'agent' });
    expect(screen.getByRole('tab', { name: 'Agent Control' }).getAttribute('aria-selected')).toBe('true');

    // Panel open: the top bar's sign is gone, the panel's line took its place, on top as well.
    const line = theSign();
    expectOnTop(line);
    expect(line.textContent).toContain('Agent in control: Claude');
    expect(screen.queryByRole('button', { name: 'Agent' })).toBeNull();
    // The line is above both parts.
    fireEvent.click(screen.getByRole('tab', { name: 'Chat' }));
    expect(theSign().textContent).toContain('Agent in control: Claude');
    fireEvent.click(screen.getByRole('button', { name: 'Disconnect' }));
    expect(store.getState().paused).toBe(true);
  });

  it('comes back to the top bar when the panel collapses, never none and never two', () => {
    useAIStore.setState({ isOpen: true });
    render(<AppLayout><div /></AppLayout>);
    connected();
    expect(theSign().textContent).toContain('Agent in control: Claude');
    act(() => { useAIStore.getState().close(); });
    expect(theSign().textContent).toBe('Agent');
    act(() => { useAIStore.getState().open(); });
    expect(theSign().textContent).toContain('Agent in control: Claude');
  });

  it('on a phone, where the closed panel has no strip, the small sign opens the panel', () => {
    Object.assign(size, { isPhone: true, isMobile: true });
    render(<AppLayout><div /></AppLayout>);
    connected();
    expectOnTop(theSign());
    fireEvent.click(screen.getByRole('button', { name: 'Agent' }));
    expectOnTop(theSign());
    expect(screen.getByRole('button', { name: 'Disconnect' })).toBeTruthy();
  });

  it('moves into the element that is fullscreen and holds Disconnect there, and back', () => {
    useUIStore.setState({ activeView: 'vj' });
    render(<AppLayout><div data-testid="vj" /></AppLayout>);
    connected();
    setFullscreen(screen.getByTestId('vj'));
    expect(screen.getByTestId('vj').contains(theSign())).toBe(true);
    // No panel can open over a fullscreen view: the sign itself ends the agent's control.
    expect(screen.queryByRole('button', { name: 'Agent' })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Disconnect' }));
    expect(store.getState().paused).toBe(true);
    setFullscreen(document.documentElement);
    expect(theSign().parentElement).toBe(document.body);
    setFullscreen(null);
    expect(theSign().parentElement).toBe(document.body);
  });

  it('with the panel open, its line moves into the fullscreen element', () => {
    useUIStore.setState({ activeView: 'vj' });
    useAIStore.setState({ isOpen: true });
    render(<AppLayout><div data-testid="vj" /></AppLayout>);
    connected();
    setFullscreen(screen.getByTestId('vj'));
    expect(screen.getByTestId('vj').contains(theSign())).toBe(true);
    expect(screen.getByRole('button', { name: 'Disconnect' })).toBeTruthy();
  });
});
