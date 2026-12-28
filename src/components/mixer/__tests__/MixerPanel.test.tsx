import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';

const isolation = vi.hoisted(() => ({ usable: true, reason: null as string | null, fader: true }));
vi.mock('@/hooks/useChannelIsolation', () => ({ useChannelIsolation: () => isolation, useFaderReachesSamples: () => isolation.fader }));

import { MixerDock, STRIP_WIDTH } from '../MixerPanel';
import { useMixerStore } from '@stores/useMixerStore';
import { useTrackerStore } from '@stores/useTrackerStore';
import { useSettingsStore } from '@stores/useSettingsStore';
import { useUIStore } from '@stores/useUIStore';

// MixerDock glides open (HeightGlide), which measures with a ResizeObserver.
globalThis.ResizeObserver ??= class { observe() {} unobserve() {} disconnect() {} } as unknown as typeof ResizeObserver;

describe('mixer panel', () => {
  beforeEach(() => {
    isolation.usable = true;
    isolation.reason = null;
    useMixerStore.getState().loadMixerState({ channels: [] });
    useUIStore.setState({ bottomPanel: 'mixer' });
  });
  afterEach(cleanup);

  const firstChannel = () => screen.getAllByRole('region')[0];

  it('stays closed until the Mixer button opens it', () => {
    useUIStore.setState({ bottomPanel: null });
    render(<MixerDock />);
    expect(screen.queryByText('Add Group')).toBeNull();
  });

  it('shows 8 insert slots and 6 sends in a channel strip, and mutes the channel', () => {
    render(<MixerDock />);
    const strip = within(firstChannel());
    expect(strip.getAllByRole('button', { name: /, inserts \d: Empty$/ })).toHaveLength(8);
    for (const letter of 'ABCDEF') expect(strip.getByText(letter)).toBeTruthy();
    fireEvent.click(strip.getByRole('button', { name: /^Mute / }));
    expect(useMixerStore.getState().channels[0].muted).toBe(true);
  });

  it('gives channel, group, send and master strips the one shared width, wide enough for the Output box', () => {
    render(<MixerDock />);
    fireEvent.click(screen.getByText('Add Group'));
    const strips = screen.getAllByRole('region');
    for (const name of ['Group 1', 'Send A', 'Master']) expect(strips).toContain(screen.getByRole('region', { name }));
    for (const strip of strips) {
      for (const cls of STRIP_WIDTH.split(' ')) expect(strip.classList.contains(cls)).toBe(true);
      expect(strip.className).not.toMatch(/(^|\s)w-/);
    }
    // 12 letters of 8px, 32px of box inset and arrow, 14px of strip edge
    expect(Number(/basis-\[(\d+)px\]/.exec(STRIP_WIDTH)?.[1])).toBeGreaterThanOrEqual(12 * 8 + 32 + 14);
    // few strips fill the panel, many scroll sideways
    expect(strips[0].parentElement?.className).toMatch(/w-max min-w-full/);
  });

  it('adds a group with its own strip and removes it again', () => {
    render(<MixerDock />);
    fireEvent.click(screen.getByText('Add Group'));
    expect(screen.getByRole('region', { name: 'Group 1' })).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Remove Group 1' }));
    expect(useMixerStore.getState().groups).toHaveLength(0);
  });

  it('opens the effect window of the strip that was clicked', () => {
    render(<MixerDock />);
    fireEvent.click(screen.getAllByRole('button', { name: /^Send F, effects 1: Empty$/ })[0]);
    // the one effects editor, opened on that strip
    expect(screen.getByTitle(/^Choose the chain to edit/).textContent).toBe('Send F');
  });

  it('says why inserts are not available and disables them', () => {
    isolation.usable = false;
    render(<MixerDock />);
    expect(screen.getByText(/plays all its channels as one mix/)).toBeTruthy();
    for (const slot of within(firstChannel()).getAllByRole('button', { name: /, inserts \d/ })) {
      expect((slot as HTMLButtonElement).disabled).toBe(true);
    }
  });

  it('says that the fader misses the samples only for a song where it does', () => {
    render(<MixerDock />);
    expect(screen.queryByText(/synths only/)).toBeNull();
    cleanup();
    isolation.fader = false;
    render(<MixerDock />);
    expect(screen.getByText(/volume reaches its synths only/)).toBeTruthy();
    isolation.fader = true;
  });

  it('always draws a channel meter in the channel colour, and group and master meters in the theme colour', () => {
    const before = useTrackerStore.getState().patterns;
    useTrackerStore.setState({ patterns: before.map((p) => ({ ...p, channels: p.channels.map((c, i) => (i === 0 ? { ...c, color: '#ff8800' } : c)) })) });
    useSettingsStore.setState({ channelColorAccents: true });
    try {
      render(<MixerDock />);
      fireEvent.click(screen.getByText('Add Group'));
      const meter = (strip: HTMLElement) => within(strip).getByTestId('mixer-meter');
      expect(meter(firstChannel()).style.backgroundColor).toBe('#ff8800');
      expect(meter(firstChannel()).className).not.toContain('bg-accent-success');
      for (const name of ['Group 1', 'Master']) {
        expect(meter(screen.getByRole('region', { name })).style.backgroundColor).toBe('');
        expect(meter(screen.getByRole('region', { name })).className).toContain('bg-accent-success');
      }
      // Settings > Channel Colors on Meters and Labels off: the mixer meter keeps the channel colour (owner 2026-12-27)
      cleanup();
      useSettingsStore.setState({ channelColorAccents: false });
      render(<MixerDock />);
      expect(meter(firstChannel()).style.backgroundColor).toBe('#ff8800');
    } finally {
      useSettingsStore.setState({ channelColorAccents: false });
      useTrackerStore.setState({ patterns: before });
    }
  });
});
