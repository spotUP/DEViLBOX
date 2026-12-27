/** Hold pressed on channel 5, then a 4 channel pattern on screen: the release must still give channel 5 its send back. */
import { expect, it, vi } from 'vitest';
import { holdChannelSend } from '../dubChannelTransient';
import { useMixerStore } from '@/stores/useMixerStore';
import { useTrackerStore } from '@/stores/useTrackerStore';

it('a held send comes back after the view changed to a pattern with fewer channels', async () => {
  const pattern = (n: number) => ({ channels: Array.from({ length: n }, () => ({ rows: [] })) });
  useTrackerStore.setState({ patterns: [pattern(8), pattern(4)] as never, currentPatternIndex: 0 });
  const send = () => useMixerStore.getState().channels[4].dubSend;
  useMixerStore.getState().setChannelDubSend(4, 0.3);
  await vi.waitFor(() => expect(send()).toBeCloseTo(0.3));

  const release = holdChannelSend(4);
  await vi.waitFor(() => expect(send()).toBe(1));
  useTrackerStore.setState({ currentPatternIndex: 1 });
  release();
  await vi.waitFor(() => expect(send()).toBeCloseTo(0.3));
});
