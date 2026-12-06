/**
 * A song with no separate channel outputs feeds every dub send through the
 * whole mix; the channel menu's Dub Send item says so.
 */
import { describe, it, expect, vi } from 'vitest';
import { renderHook } from '@testing-library/react';
import type { MenuItemType } from '@components/common/ContextMenu';

let wholeMix = false;
vi.mock('@engine/dub/DubBus', () => ({
  getActiveDubBus: () => ({ hasUsableWholeMixFallback: () => wholeMix }),
}));

import { useChannelMenuItems, type ChannelMenuHandlers } from '../useChannelMenuItems';
import { useTrackerStore } from '@stores/useTrackerStore';

const noop = () => {};
const handlers: ChannelMenuHandlers = {
  onFillPattern: noop, onClearChannel: noop, onCopyChannel: noop, onCutChannel: noop,
  onPasteChannel: noop, onTranspose: noop, onHumanize: noop, onInterpolate: noop,
  onAcidGenerator: noop, onRandomize: noop,
};

function dubSendLabel(): string | undefined {
  const st = useTrackerStore.getState();
  const pattern = st.patterns[st.currentPatternIndex];
  const { result } = renderHook(() => useChannelMenuItems(0, pattern.channels[0], pattern.id, handlers));
  const item = (result.current() as MenuItemType[]).find((i) => 'id' in i && i.id === 'dub-send');
  return item && 'label' in item ? String(item.label) : undefined;
}

describe('Dub Send whole-mix mark', () => {
  it('marks the send only when the bus falls back to the whole mix', () => {
    wholeMix = false;
    expect(dubSendLabel()).not.toMatch(/Whole Mix/);
    wholeMix = true;
    expect(dubSendLabel()).toMatch(/- Whole Mix$/);
  });
});
