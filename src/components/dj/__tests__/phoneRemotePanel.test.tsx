// The phone remote opens a port on the network, so nothing but the switch may turn it on.
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import type { PhoneRemoteStatus } from '@/lib/dj/phoneRemote';

const remote = vi.hoisted(() => ({ open: vi.fn(), send: vi.fn(), close: vi.fn(), local: true }));
vi.mock('@/bridge/phoneRemoteHost', () => ({ openPhoneRemote: remote.open }));
vi.mock('@/bridge/relayEndpoint', () => ({ isLocalPage: () => remote.local }));
vi.mock('../QRCode', () => ({ QRCode: ({ url }: { url: string }) => <span data-testid="code">{url}</span> }));
import { DJRemoteControlButton } from '../DJRemoteControlButton';

let report: (s: PhoneRemoteStatus) => void;
let end: (problem: string) => void;
const URL_WITH_CODE = 'http://192.168.1.20:5174/controller.html#ABCD2345';

beforeEach(() => {
  vi.useFakeTimers();
  vi.clearAllMocks();
  remote.local = true;
  remote.open.mockImplementation((_run: unknown, onStatus: typeof report, onEnd: typeof end) => {
    report = onStatus;
    end = onEnd;
    return { send: remote.send, close: remote.close };
  });
});
afterEach(() => { cleanup(); vi.useRealTimers(); });

const openPanel = (): void => { fireEvent.click(screen.getByRole('button', { name: 'Remote' })); };
const flip = (): void => { fireEvent.click(screen.getByLabelText('Phone remote', { selector: 'button, input, [role=switch]' })); };
const code = (): HTMLElement | null => screen.queryByTestId('code');

it('stays off until the switch is used, and goes off with the switch and with the view', () => {
  const { unmount } = render(<DJRemoteControlButton />);
  openPanel();
  expect(remote.open).not.toHaveBeenCalled();
  flip();
  expect(remote.open).toHaveBeenCalledTimes(1);
  flip();
  expect(remote.close).toHaveBeenCalledTimes(1);
  flip();
  unmount();
  expect(remote.close).toHaveBeenCalledTimes(2);
});

it('shows the code until it is used or too old, then the paired phone, and removes it', () => {
  render(<DJRemoteControlButton />);
  openPanel();
  flip();
  act(() => report({ t: 'status', phones: 0, connected: false, url: URL_WITH_CODE, expires: Date.now() + 1000 }));
  expect(code()?.textContent).toBe(URL_WITH_CODE);
  act(() => { vi.advanceTimersByTime(1001); });
  expect(code()).toBeNull();
  fireEvent.click(screen.getByRole('button', { name: 'New Code' }));
  expect(remote.send).toHaveBeenLastCalledWith({ t: 'pair' });
  act(() => report({ t: 'status', phones: 1, connected: true, url: null, expires: 0 }));
  expect(screen.getByRole('status').textContent).toBe('1 phone paired, connected');
  fireEvent.click(screen.getByRole('button', { name: 'Remove Phone' }));
  expect(remote.send).toHaveBeenLastCalledWith({ t: 'forget' });
});

it('says why it went off by itself', () => {
  render(<DJRemoteControlButton />);
  openPanel();
  flip();
  act(() => end('No local network.'));
  expect(screen.getByRole('alert').textContent).toBe('No local network.');
  expect(screen.getByRole('button', { name: 'Remote' }).className).not.toContain('btn-on');
});

it('is not offered on the hosted page, which has no local server', () => {
  remote.local = false;
  render(<DJRemoteControlButton />);
  expect(screen.queryByRole('button', { name: 'Remote' })).toBeNull();
});
