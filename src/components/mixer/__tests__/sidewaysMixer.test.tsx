/** The mixer of a phone held sideways (owner 2026-12-29, "A: eight channels in sight"). */
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';

const size = vi.hoisted(() => ({ width: 844, height: 390 }));
vi.mock('@/hooks/useChannelIsolation', () => ({ useChannelIsolation: () => ({ usable: true, reason: null }), useFaderReachesSamples: () => true }));
vi.mock('@/contexts/ResponsiveContext', async (importOriginal) => {
  const real = await importOriginal<typeof import('@/contexts/ResponsiveContext')>();
  return { ...real, useResponsiveSafe: () => ({ ...real.useResponsiveSafe(), isPhone: true, isMobile: true, ...size }) };
});

import { MixerDock } from '../MixerPanel';
import { useMixerStore } from '@stores/useMixerStore';
import { useUIStore } from '@stores/useUIStore';
import { useMobilePanelStore } from '@stores/useMobilePanelStore';

globalThis.ResizeObserver ??= class { observe() {} unobserve() {} disconnect() {} } as unknown as typeof ResizeObserver;

beforeEach(() => {
  Object.assign(size, { width: 844, height: 390 });
  useMixerStore.getState().loadMixerState({ channels: [] });
  useUIStore.setState({ bottomPanel: 'mixer' });
});
afterEach(cleanup);

const columns = () => within(screen.getByTestId('sideways-channels')).getAllByRole('region');

it('shows eight channels to a page, each with fader, mute, solo and effects', () => {
  render(<MixerDock />);
  for (const c of columns()) expect(c.style.width).toBe('calc(100% / 8)');
  const first = within(columns()[0]);
  fireEvent.click(first.getByRole('button', { name: /^Mute / }));
  expect(useMixerStore.getState().channels[0].muted).toBe(true);
  fireEvent.click(first.getByRole('button', { name: /^Solo / }));
  expect(useMixerStore.getState().channels[0].soloed).toBe(true);
  expect(columns()[0].querySelector('[data-ui="fader-track"]')).not.toBeNull();
  expect(first.getByRole('button', { name: /^Effects of / }).textContent).toContain('0');
});

it('a tap on a name opens pan, dub send, output and the six sends; a tap on Master the whole mixer', () => {
  render(<MixerDock />);
  fireEvent.click(within(columns()[0]).getByRole('button', { name: /pan, sends and output$/ }));
  for (const label of ['Pan', 'Dub send', 'Output', 'Sends']) expect(screen.getByText(label)).toBeTruthy();
  cleanup();
  render(<MixerDock />);
  fireEvent.click(screen.getByRole('button', { name: 'Master: the whole mixer' }));
  expect(screen.getByText('Add Group')).toBeTruthy();
  expect(screen.getByRole('region', { name: 'Send Returns' })).toBeTruthy();
});

it('groups follow the channels', () => {
  useMixerStore.getState().addGroup();
  const name = useMixerStore.getState().groups[0].name;
  render(<MixerDock />);
  expect(columns().at(-1)!.getAttribute('aria-label')).toBe(name);
});

it('closes on its own button', () => {
  render(<MixerDock />);
  fireEvent.click(screen.getByRole('button', { name: 'Close the mixer' }));
  expect(useUIStore.getState().bottomPanel).toBeNull();
});

it('its button stands with the panels of a phone, so the Panels box can open it', () => {
  useUIStore.setState({ bottomPanel: null });
  render(<MixerDock />);
  expect(screen.queryByTestId('sideways-channels')).toBeNull();
  const entry = useMobilePanelStore.getState().panels.find((p) => p.id === 'mixer');
  act(() => entry?.onPress?.());
  expect(useUIStore.getState().bottomPanel).toBe('mixer');
  expect(columns().length).toBeGreaterThan(0);
});
