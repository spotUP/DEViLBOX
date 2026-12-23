/** A channel with effects of its own shows a chip in its header; the x takes them off that channel, out of the audio too. */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import type { EffectConfig } from '@typedefs/instrument';
import { MASTER_FX_PRESETS } from '@constants/fxPresets';
import { useMixerStore } from '@stores/useMixerStore';
import { useTrackerStore } from '@stores/useTrackerStore';
import { ChannelFxChip } from '../ChannelFxChip';
import { ChannelHeaderButtons, type ChannelHeaderButtonsProps } from '../ChannelHeaderButtons';

// The live chain needs an audio device; which effects it still holds is what counts here.
const live = vi.hoisted(() => new Map<unknown, unknown[]>());
vi.mock('@engine/ChannelEffectsManager', async (orig) => ({
  ...(await orig<typeof import('@engine/ChannelEffectsManager')>()),
  getChannelEffectsManager: () => ({
    addEffect: async (key: unknown, fx: unknown) => { live.set(key, [...(live.get(key) ?? []), fx]); },
    getEffects: (key: unknown) => live.get(key) ?? [],
    removeEffect: (key: unknown, index: number) => { live.set(key, (live.get(key) ?? []).filter((_, i) => i !== index)); },
  }),
}));

const chain = (prefix: string) => MASTER_FX_PRESETS[0].effects.map((e, i) => ({ ...e, id: `${prefix}-${i}` })) as EffectConfig[];
const liveCount = () => [...live.values()].reduce((n, l) => n + l.length, 0);

describe('ChannelFxChip', () => {
  afterEach(cleanup);
  beforeEach(() => {
    live.clear();
    useMixerStore.getState().loadChannelInsertPreset(1, []);
    useMixerStore.getState().loadChannelInsertPreset(2, []);
  });

  it('is absent on a channel without effects', () => {
    render(<ChannelFxChip channelIndex={1} />);
    expect(screen.queryByRole('button')).toBeNull();
  });

  it('removes every effect of its own channel only, then goes away', () => {
    useMixerStore.getState().loadChannelInsertPreset(1, chain('a'));
    useMixerStore.getState().loadChannelInsertPreset(2, chain('b'));
    const perChannel = chain('a').length;
    expect(liveCount()).toBe(2 * perChannel);
    render(<ChannelFxChip channelIndex={1} />);
    fireEvent.click(screen.getByRole('button', { name: 'Remove effects of channel 2' }));
    expect(useMixerStore.getState().channels[1].insertEffects).toEqual([]);
    expect(useMixerStore.getState().channels[2].insertEffects).toHaveLength(perChannel);
    expect(liveCount()).toBe(perChannel);
    expect(screen.queryByRole('button')).toBeNull();
  });

  // Every channel header, pattern or format, wide or folded, draws this button row.
  it.each([400, 100])('is in the button row of a header %i px wide', (headerWidth) => {
    useMixerStore.getState().loadChannelInsertPreset(1, chain('a'));
    const pattern = useTrackerStore.getState().patterns[0];
    const noop = () => {};
    render(
      <ChannelHeaderButtons channelIndex={1} channel={pattern.channels[1]} patternId={pattern.id} patternLength={pattern.length}
        headerWidth={headerWidth} labelMinPx={48} automationChannelIndex={null}
        menuHandlers={{} as ChannelHeaderButtonsProps['menuHandlers']} onColor={noop} onMute={noop} onSolo={noop} onCollapse={noop} />,
    );
    expect(screen.getByRole('button', { name: 'Remove effects of channel 2' })).toBeTruthy();
  });
});
