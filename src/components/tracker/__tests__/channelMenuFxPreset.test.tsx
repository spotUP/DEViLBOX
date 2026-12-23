/** "FX Presets" in the channel menu loads the preset on the channel's insert chain, with or without a channel instrument. */
import { describe, it, expect, vi, afterEach } from 'vitest';
import { renderHook } from '@testing-library/react';
import type { MenuItemType } from '@components/common/ContextMenu';
import { MASTER_FX_PRESETS } from '@constants/fxPresets';
import { MAX_INSERT_EFFECTS } from '@/lib/mixer/mixerRouting';
import type { EffectConfig } from '@typedefs/instrument';
import { useMixerStore } from '@stores/useMixerStore';
import { useTrackerStore } from '@stores/useTrackerStore';
import { useChannelMenuItems, type ChannelMenuHandlers } from '../useChannelMenuItems';

// The live chain needs an audio device; what it is asked to build is what counts here.
const addEffect = vi.hoisted(() => vi.fn(async () => {}));
vi.mock('@engine/ChannelEffectsManager', async (orig) => ({
  ...(await orig<typeof import('@engine/ChannelEffectsManager')>()),
  getChannelEffectsManager: () => ({ addEffect, getEffects: () => [], removeEffect: () => {} }),
}));

const noop = () => {};
const handlers: ChannelMenuHandlers = {
  onFillPattern: noop, onClearChannel: noop, onCopyChannel: noop, onCutChannel: noop,
  onPasteChannel: noop, onTranspose: noop, onHumanize: noop, onInterpolate: noop,
  onAcidGenerator: noop, onRandomize: noop,
};
type Item = { id?: string; label?: string; submenu?: MenuItemType[]; onClick?: () => void };
const find = (items: MenuItemType[], match: (i: Item) => boolean): Item | undefined => {
  for (const raw of items) {
    const i = raw as Item;
    const hit = match(i) ? i : i.submenu && find(i.submenu, match);
    if (hit) return hit;
  }
};

afterEach(() => vi.restoreAllMocks());

describe('channel menu FX Presets', () => {
  it('loads the preset on the insert chain of that channel when the channel has no instrument', () => {
    const load = vi.fn();
    vi.spyOn(useMixerStore, 'getState').mockReturnValue({ ...useMixerStore.getState(), loadChannelInsertPreset: load });
    const pattern = useTrackerStore.getState().patterns[0];
    const channel = { ...pattern.channels[1], instrumentId: null };
    const { result } = renderHook(() => useChannelMenuItems(1, channel, pattern.id, handlers));
    const preset = MASTER_FX_PRESETS[0];
    find(result.current(), (i) => !!i.id?.startsWith('fx-preset-') && i.label === preset.name)!.onClick!();
    expect(load).toHaveBeenCalledTimes(1);
    expect(load.mock.calls[0][0]).toBe(1);
    expect(load.mock.calls[0][1].map((e: { type: string }) => e.type)).toEqual(preset.effects.map((e) => e.type));
  });

  it('keeps every effect of a preset longer than the slots shown', () => {
    const longest = [...MASTER_FX_PRESETS].sort((a, b) => b.effects.length - a.effects.length)[0];
    expect(longest.effects.length).toBeGreaterThan(MAX_INSERT_EFFECTS);
    useMixerStore.getState().loadChannelInsertPreset(1, longest.effects.map((e, i) => ({ ...e, id: `fx-${i}` })) as EffectConfig[]);
    expect(useMixerStore.getState().channels[1].insertEffects.map((e) => e.type)).toEqual(longest.effects.map((e) => e.type));
    expect(addEffect).toHaveBeenCalledTimes(longest.effects.length);
  });
});
