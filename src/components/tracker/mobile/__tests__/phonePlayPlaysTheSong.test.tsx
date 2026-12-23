import { afterEach, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { useTransportStore } from '@stores/useTransportStore';
import { MobileTransportBar } from '../MobileTransportBar';

/** Owner, 2026-12-23: "Mobile devilbox can only play pattern not song". The store loops the pattern until told otherwise. */
vi.mock('tone', async (original) => ({ ...(await original<object>()), start: vi.fn(async () => {}) }));

const bar = () => render(<MobileTransportBar mobileChannel={0} onChannelPrev={() => {}} onChannelNext={() => {}} maxChannels={4} />);

afterEach(cleanup);

it('Play on the phone plays the song, not the looped pattern', () => {
  const toggle = vi.fn(async () => {});
  useTransportStore.setState({ isPlaying: false, isLooping: true, togglePlayPause: toggle });
  bar();
  fireEvent.click(screen.getByRole('button', { name: 'Play Song' }));
  expect(useTransportStore.getState().isLooping).toBe(false);
  expect(toggle).toHaveBeenCalledOnce();
});

it('Stop leaves a running pattern loop as it is', () => {
  const toggle = vi.fn(async () => {});
  useTransportStore.setState({ isPlaying: true, isLooping: true, togglePlayPause: toggle });
  bar();
  fireEvent.click(screen.getByRole('button', { name: 'Stop' }));
  expect(useTransportStore.getState().isLooping).toBe(true);
  expect(toggle).toHaveBeenCalledOnce();
});
