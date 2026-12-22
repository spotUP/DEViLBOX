import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';

const isolation = vi.hoisted(() => ({ usable: true, reason: null as string | null }));
vi.mock('@/hooks/useChannelIsolation', () => ({ useChannelIsolation: () => isolation }));

import { MixerDock } from '../MixerPanel';
import { useMixerStore } from '@stores/useMixerStore';

describe('mixer panel', () => {
  beforeEach(() => {
    isolation.usable = true;
    isolation.reason = null;
    useMixerStore.getState().loadMixerState({ channels: [] });
    useMixerStore.setState({ domPanelVisible: true });
  });
  afterEach(cleanup);

  const firstChannel = () => screen.getAllByRole('region')[0];

  it('stays closed until the Mixer button opens it', () => {
    useMixerStore.setState({ domPanelVisible: false });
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
    expect(screen.getByText('Send F effects')).toBeTruthy();
  });

  it('says why inserts are not available and disables them', () => {
    isolation.usable = false;
    isolation.reason = 'The engine gives out only the mix.';
    render(<MixerDock />);
    expect(screen.getByText(/The engine gives out only the mix\./)).toBeTruthy();
    for (const slot of within(firstChannel()).getAllByRole('button', { name: /, inserts \d/ })) {
      expect((slot as HTMLButtonElement).disabled).toBe(true);
    }
  });
});
