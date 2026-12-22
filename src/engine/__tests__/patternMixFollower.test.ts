/** The pattern's pan and send columns while the song plays: right row, held, looked back for, restored on stop, refused. */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const h = vi.hoisted(() => ({
  pan: vi.fn(), send: vi.fn(), slotPan: vi.fn(), warning: vi.fn(), rebuild: vi.fn(),
  patterns: [] as unknown[], engine: null as unknown, without: [] as number[],
}));
vi.mock('../ToneEngine', () => ({ getToneEngine: () => ({ setMixerChannelPan: h.pan }) }));
vi.mock('../SendBusManager', () => ({ getSendBusManager: () => ({ setSendLevel: h.send }) }));
vi.mock('../tone/ChannelRoutedEffects', () => ({
  getChannelRoutedEffectsManager: () => ({ setSlotPan: h.slotPan }),
  refreshChannelIsolation: async () => ({ engine: h.engine }),
}));
vi.mock('@/stores/useTrackerStore', () => ({ useTrackerStore: { getState: () => ({ patterns: h.patterns }) } }));
vi.mock('@/stores/useMixerStore', () => ({
  useMixerStore: { getState: () => ({ channels: [{ pan: 0.25, sendLevels: [0.5, 0.1] }], channelsWithoutSlot: h.without }) },
}));
vi.mock('@/stores/useNotificationStore', () => ({ notify: { warning: h.warning } }));
vi.mock('@/stores/storeAccess', () => ({ scheduleWasmEffectRebuild: h.rebuild }));

import { patternMixFollower as follower } from '../patternMixFollower';

/** One channel, four rows, the given cells. */
const pattern = (cells: Record<number, object>) => ({ length: 4, channels: [{ rows: [0, 1, 2, 3].map((r) => cells[r] ?? {}) }] });

beforeEach(() => {
  vi.useFakeTimers();
  follower.reset();
  vi.clearAllMocks();
  h.engine = null;
  h.without = [];
});
afterEach(() => { follower.reset(); vi.useRealTimers(); });

describe('pattern mix follower', () => {
  it('a value sounds at its row, holds over empty rows and patterns, and changes at the next', () => {
    h.patterns = [pattern({ 1: { sendA: 255 } }), pattern({ 2: { sendA: 0 } })];
    follower.begin(() => false);
    follower.follow([0, 1], 0, 0);
    expect(h.send).not.toHaveBeenCalled();
    follower.follow([0, 1], 0, 1);
    expect(h.send.mock.calls).toEqual([[0, 0, 1]]);
    for (const [p, r] of [[0, 2], [0, 3], [1, 0], [1, 1]]) follower.follow([0, 1], p, r);
    expect(h.send).toHaveBeenCalledTimes(1);
    follower.follow([0, 1], 1, 2);
    expect(h.send).toHaveBeenLastCalledWith(0, 0, 0);
  });

  it('a start in the middle takes the value that holds there; a jump back lets it go', () => {
    h.patterns = [pattern({ 2: { mixPan: 0, sendB: 255 } }), pattern({})];
    follower.begin(() => false);
    follower.follow([0, 1], 1, 3);
    expect(h.pan).toHaveBeenLastCalledWith(0, -1);
    expect(h.slotPan).toHaveBeenLastCalledWith(0, -1);
    expect(h.send).toHaveBeenLastCalledWith(0, 1, 1);
    follower.follow([0, 1], 0, 0);
    expect(h.pan).toHaveBeenLastCalledWith(0, 0.25);
    expect(h.send).toHaveBeenLastCalledWith(0, 1, 0.1);
  });

  it('stop gives the channel back its mixer settings', () => {
    h.patterns = [pattern({ 0: { mixPan: 255, sendA: 255 } })];
    follower.begin(() => false);
    follower.follow([0], 0, 0);
    follower.reset();
    expect(h.pan).toHaveBeenLastCalledWith(0, 0.25);
    expect(h.slotPan).toHaveBeenLastCalledWith(0, 0);
    expect(h.send).toHaveBeenLastCalledWith(0, 0, 0.5);
  });

  it('a song without values touches nothing', async () => {
    h.patterns = [pattern({})];
    follower.begin(() => true);
    expect(follower.needed()).toBe(false);
    for (let r = 0; r < 4; r++) follower.follow([0], 0, r);
    await vi.advanceTimersByTimeAsync(5000);
    follower.reset();
    for (const f of [h.pan, h.send, h.slotPan, h.warning, h.rebuild]) expect(f).not.toHaveBeenCalled();
  });

  it('says so when the native player has no channel outputs, or none free for a channel', async () => {
    h.patterns = [pattern({ 0: { sendA: 9 } })];
    follower.begin(() => true);
    await vi.advanceTimersByTimeAsync(1000);
    expect(h.warning).toHaveBeenCalledTimes(1);
    expect(h.warning.mock.calls[0][0]).toContain('are not heard');

    h.engine = {};
    follower.begin(() => true);
    await vi.advanceTimersByTimeAsync(1000);
    expect(h.warning).toHaveBeenCalledTimes(1);
    h.without = [0];
    follower.begin(() => true);
    await vi.advanceTimersByTimeAsync(1000);
    expect(h.warning).toHaveBeenLastCalledWith(expect.stringContaining('of channel 1.'));
  });

  it('a first value typed during native play asks for a slot', () => {
    h.patterns = [pattern({})];
    follower.begin(() => true);
    h.patterns = [pattern({ 1: { sendA: 9 } })];
    follower.follow([0], 0, 0);
    expect(h.rebuild).toHaveBeenCalledTimes(1);
  });
});
