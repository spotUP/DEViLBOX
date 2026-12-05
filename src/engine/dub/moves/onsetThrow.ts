/**
 * onsetThrow — the shared "open the send ON the note" timeline for channel
 * throws (echoThrow, dubStab, channelThrow, skankEchoThrow).
 *
 * These moves used to open their send at fire time. AutoDub fires on a 250 ms
 * tick and its phrase rules fire on the bar line, so the capture window caught
 * whatever happened to be sounding then: silence, or the tail of a note. A
 * throw is a performance on ONE note, so the send waits for the channel's next
 * onset in the pattern, opens 10 ms ahead of it (fade-in pre-roll), and the
 * close is timed from the onset so the pre-roll does not eat the capture.
 * skankEchoThrow uses it too, adding its echo-rate borrow on top. The DJ deck path has no tracker pattern and
 * keeps the fire-time open; no onset within the look-ahead also opens at once.
 */

import type { DubMoveContext, DubMoveHandle } from './_types';
import { msToNextChannelOnset } from '../dubGrid';

export const ONSET_PREROLL_MS = 10;

export function onsetThrow(
  { bus, channelId, deckId, bpm }: Pick<DubMoveContext, 'bus' | 'deckId' | 'bpm'> & { channelId: number },
  opts: { attack: number; holdMs: number; feedbackBoost: number; feedbackMs: number },
): DubMoveHandle & { onsetMs: number } {
  const onsetMs = deckId ? 0 : (msToNextChannelOnset(channelId, bpm) ?? 0);
  const waitMs = Math.max(0, onsetMs - ONSET_PREROLL_MS);

  let close = () => {};
  const open = () => {
    // 3-arg tracker-view shape vs 4-arg DJ-context shape; move tests assert it.
    close = deckId
      ? bus.openChannelTap(channelId, 1.0, opts.attack, { deckId })
      : bus.openChannelTap(channelId, 1.0, opts.attack);
    bus.modulateFeedback(opts.feedbackBoost, opts.feedbackMs);
  };
  const openTimer = waitMs > 0 ? setTimeout(open, waitMs) : null;
  if (!openTimer) open();
  const closeTimer = setTimeout(() => close(), onsetMs + opts.holdMs);

  return {
    onsetMs,
    dispose() {
      if (openTimer) clearTimeout(openTimer);
      clearTimeout(closeTimer);
      close();
    },
  };
}
