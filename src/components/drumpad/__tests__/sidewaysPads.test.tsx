/** The Pads page on a phone held sideways (owner 2026-12-29, "B: eight big pads plus the eight knobs beside them"). */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';

const stopAll = vi.hoisted(() => vi.fn());
vi.mock('@/hooks/drumpad/useMIDIPadRouting', async (original) => ({
  ...(await original<object>()), getDrumPadEngine: () => ({ stopAll }),
}));
vi.mock('../../dub/DubBusPanel', () => ({ DubBusPanel: () => <div>dub bus controls</div> }));

import { useAudioStore } from '@/stores/useAudioStore';
import { useDrumPadStore } from '@/stores/useDrumPadStore';
import { useMIDIStore } from '@/stores/useMIDIStore';
import { useUIStore } from '@/stores/useUIStore';
import { getKnobBankFromNKS2 } from '@/midi/knobBanks';
import type { DrumPad } from '@/types/drumpad';
import { KnobColumn } from '../../layout/KnobRow';
import { PadButton } from '../PadButton';
import { SidewaysPadsBar } from '../SidewaysPadsBar';

const noop = () => {};
const pad = { id: 1, name: 'Kick', sample: null, synthConfig: {}, muteGroup: 0 } as unknown as DrumPad;
const touch = (el: Element) => {
  // What a finger sends: pointer events and touch events, both.
  fireEvent.pointerDown(el, { pointerType: 'touch', button: 0 });
  fireEvent.touchStart(el, { changedTouches: [{ clientX: 1, clientY: 1 }] });
  fireEvent.pointerUp(el, { pointerType: 'touch', button: 0 });
  fireEvent.touchEnd(el, { changedTouches: [{ clientX: 1, clientY: 1 }] });
};

beforeEach(() => { stopAll.mockClear(); useDrumPadStore.getState().setBank('A'); });
afterEach(cleanup);

describe('a pad under a finger', () => {
  it('plays once and is let go once', () => {
    const onTrigger = vi.fn(), onRelease = vi.fn();
    render(<PadButton pad={pad} isSelected={false} velocity={0} onTrigger={onTrigger} onRelease={onRelease} onSelect={noop} />);
    touch(screen.getByRole('gridcell'));
    expect(onTrigger).toHaveBeenCalledTimes(1);
    expect(onRelease).toHaveBeenCalledTimes(1);
  });

  it('opens its menu and stays silent while pads are edited', () => {
    const onTrigger = vi.fn(), onQuickAssign = vi.fn();
    render(<PadButton pad={pad} editing isSelected={false} velocity={0} onTrigger={onTrigger} onSelect={noop} onQuickAssign={onQuickAssign} />);
    touch(screen.getByRole('gridcell'));
    expect(onTrigger).not.toHaveBeenCalled();
    expect(onQuickAssign).toHaveBeenCalledTimes(1);
  });
});

describe('the row above the pads', () => {
  const bar = (more = {}) => render(<SidewaysPadsBar volume={0.25} onVolume={noop} formatVolume={String} onKillEffects={noop}
    onLoadPreset={noop} editing={false} onEditing={noop} {...more} />);
  const tap = (name: string) => fireEvent.click(screen.getByRole('button', { name }));

  it('has the banks, the program and Stop all at 44 px', () => {
    bar();
    tap('Bank B');
    expect(useDrumPadStore.getState().currentBank).toBe('B');
    tap('Stop all');
    expect(stopAll).toHaveBeenCalledTimes(1);
    for (const b of screen.getAllByRole('button')) expect(b.className).toMatch(/\bh-11\b/);
  });

  it('keeps every other function of the page under More', () => {
    const onEditing = vi.fn(), onKillEffects = vi.fn();
    bar({ onEditing, onKillEffects });
    tap('More'); tap('Edit pads');
    expect(onEditing).toHaveBeenCalledWith(true);
    tap('More'); tap('Kill effects');
    expect(onKillEffects).toHaveBeenCalledTimes(1);
    tap('More');
    for (const name of ['Learn pads', 'Export', 'Import']) expect(screen.getByRole('button', { name })).toBeTruthy();
    expect(screen.getByText('Load a preset')).toBeTruthy();
    tap('Dub Bus');
    expect(screen.getByText('dub bus controls')).toBeTruthy();
  });
});

describe('the knobs beside the pads', () => {
  it('are named in full', () => {
    expect(getKnobBankFromNKS2('WobbleBass').map((k) => k.label)).toEqual(expect.arrayContaining(['Wobble Rate', 'Wobble Depth']));
  });

  it('are the knob bank of the instrument, and take no room when there is nothing to turn', () => {
    useUIStore.setState({ activeView: 'drumpad' });
    useAudioStore.setState({ masterEffects: [] });
    useMIDIStore.setState({ nksKnobAssignments: [], nksActiveSynthType: null } as never);
    const { container, unmount } = render(<KnobColumn />);
    expect(container.innerHTML).toBe('');
    unmount();
    useMIDIStore.setState({ nksActiveSynthType: 'Sampler', nksKnobAssignments: [{ cc: 70, param: 'sampler.attack', label: 'Attack' }] } as never);
    expect(render(<KnobColumn />).container.textContent).toContain('Attack');
  });
});
