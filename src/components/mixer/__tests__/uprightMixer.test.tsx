/** The mixer of a phone held upright (owner 2026-12-29, "A: five channels and the master"). */
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';

const size = vi.hoisted(() => ({ width: 390, height: 660 }));
vi.mock('@/hooks/useChannelIsolation', () => ({ useChannelIsolation: () => ({ usable: true, reason: null }), useFaderReachesSamples: () => true }));
vi.mock('@/contexts/ResponsiveContext', async (importOriginal) => {
  const real = await importOriginal<typeof import('@/contexts/ResponsiveContext')>();
  return { ...real, useResponsiveSafe: () => ({ ...real.useResponsiveSafe(), isPhone: true, isMobile: true, ...size }) };
});

import { MixerDock } from '../MixerPanel';
import { BottomSheet } from '@components/ui/BottomSheet';
import { useAudioStore } from '@stores/useAudioStore';
import { useMixerStore } from '@stores/useMixerStore';
import { useUIStore } from '@stores/useUIStore';

globalThis.ResizeObserver ??= class { observe() {} unobserve() {} disconnect() {} } as unknown as typeof ResizeObserver;

beforeEach(() => {
  Object.assign(size, { width: 390, height: 660 });
  useMixerStore.getState().loadMixerState({ channels: [] });
  useUIStore.setState({ bottomPanel: 'mixer' });
});
afterEach(cleanup);

const view = () => document.querySelector('[data-upright-mixer-view]') as HTMLElement;
const columns = () => within(screen.getByTestId('sideways-channels')).getAllByRole('region');

it('lies over the tracker and ends above the tab bar', () => {
  render(<MixerDock />);
  expect(view().className).toMatch(/\bfixed\b/);
  expect(view().className).toContain('bottom-[calc(var(--mobile-tab-bar-height)');
  expect(document.querySelector('[data-sideways-mixer-view]')).toBeNull();
});

it('shows five channels to a page and the master as wide as one of them', () => {
  render(<MixerDock />);
  for (const c of columns()) expect(c.style.width).toBe('calc(100% / 5)');
  const master = within(view()).getByRole('region', { name: 'Master' });
  expect(master.style.width).toBe('calc(100% / 6)');
  expect(master.querySelector('[data-ui="fader-track"]')).not.toBeNull();
  expect(master.textContent).toContain(`${useAudioStore.getState().masterVolume.toFixed(1)}dB`);
  expect(within(master).getByRole('button', { name: /^Effects of the master/ })).toBeTruthy();
});

it('each channel has a fader, and mute, solo and effects under each other at 44 px', () => {
  render(<MixerDock />);
  const first = within(columns()[0]);
  const mute = first.getByRole('button', { name: /^Mute / }), solo = first.getByRole('button', { name: /^Solo / });
  expect(mute.parentElement!.className).toContain('flex-col');
  for (const b of first.getAllByRole('button')) expect(b.className).toMatch(/\bh-11\b/);
  fireEvent.click(mute);
  expect(useMixerStore.getState().channels[0].muted).toBe(true);
  fireEvent.click(solo);
  expect(useMixerStore.getState().channels[0].soloed).toBe(true);
  expect(columns()[0].querySelector('[data-ui="fader-track"]')).not.toBeNull();
});

it('the top row has "Whole mixer" and Close; a name opens pan, dub send, output and the sends', () => {
  render(<MixerDock />);
  fireEvent.click(within(columns()[0]).getByRole('button', { name: /pan, sends and output$/ }));
  for (const label of ['Pan', 'Dub send', 'Output', 'Sends']) expect(screen.getByText(label)).toBeTruthy();
  // That sheet is as high as what is in it.
  expect(document.querySelector('[data-ui="bottom-sheet"]')!.getAttribute('data-fit-content')).toBe('true');
  cleanup();
  render(<MixerDock />);
  fireEvent.click(screen.getByRole('button', { name: 'Whole mixer' }));
  expect(screen.getByText('Add Group')).toBeTruthy();
  expect(screen.getByRole('region', { name: 'Send Returns' })).toBeTruthy();
  cleanup();
  render(<MixerDock />);
  fireEvent.click(screen.getByRole('button', { name: 'Close the mixer' }));
  expect(useUIStore.getState().bottomPanel).toBeNull();
  expect(view()).toBeNull();
});

it('groups follow the channels', () => {
  useMixerStore.getState().addGroup();
  const name = useMixerStore.getState().groups[0].name;
  render(<MixerDock />);
  expect(columns().at(-1)!.getAttribute('aria-label')).toBe(name);
});

it('a sheet that fits its content has no fixed height and closes on a clear pull down', () => {
  const onClose = vi.fn();
  render(<BottomSheet isOpen onClose={onClose} title="Small" fitContent><p>one line</p></BottomSheet>);
  const sheet = document.querySelector('[data-ui="bottom-sheet"]') as HTMLElement;
  expect(sheet.style.height).toBe('auto');
  expect(sheet.style.maxHeight).toBe('92%');
  Object.defineProperty(sheet, 'offsetHeight', { value: 200 });
  fireEvent.pointerDown(sheet.querySelector('[data-sheet-drag]')!, { clientY: 100 });
  fireEvent.pointerMove(window, { clientY: 220 });
  fireEvent.pointerUp(window);
  expect(onClose).toHaveBeenCalledTimes(1);
});
