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
 *
 * With a `part` (2026-12-05) the throw is aimed at the instrument, not the
 * lane: a channel is shared (rumors riddim channel 1 is snare, chord stab and
 * skank chop), so it waits for the PART's next note and closes when that note
 * stops owning the channel (the channel's next note). A tracker channel is
 * monophonic, so that window sends the one instrument with no per-instrument
 * tap. When the part plays on this channel here but has no note coming, there
 * is nothing to throw and the move is skipped; a part the song does not have
 * on this channel falls back to the channel's next note.
 */

import type { DubMoveContext, DubMoveHandle } from './_types';
import { msToNextChannelOnset, nextPartOnset, partChannelsNow, type PartOnset } from '../dubGrid';

export const ONSET_PREROLL_MS = 10;

/** One bar: the window Auto Dub's look-ahead promised the part a note in. */
const PART_LOOKAHEAD_BEATS = 4;

type ThrowTarget = Pick<DubMoveContext, 'deckId' | 'bpm' | 'part'> & { channelId: number };

/** The part's next note on the channel; 'rest' when the part is on this channel here with none coming; null = aim at the channel. */
function aimAt({ channelId, deckId, bpm, part }: ThrowTarget): PartOnset | 'rest' | null {
  if (deckId || !part) return null;
  return nextPartOnset(part, bpm, channelId, PART_LOOKAHEAD_BEATS)
    ?? (partChannelsNow(part).includes(channelId) ? 'rest' : null);
}

/** True when onsetThrow would skip: lets a move check before it borrows bus settings. */
export const throwRests = (target: ThrowTarget): boolean => aimAt(target) === 'rest';

export function onsetThrow(
  { bus, channelId, deckId, bpm, part }: Pick<DubMoveContext, 'bus'> & ThrowTarget,
  opts: { attack: number; holdMs: number; feedbackBoost: number; feedbackMs: number; tape?: boolean },
): DubMoveHandle & { onsetMs: number } {
  const aimed = aimAt({ channelId, deckId, bpm, part });
  if (aimed === 'rest') return { onsetMs: 0, dispose() {} };
  const onsetMs = deckId ? 0 : (aimed?.onsetMs ?? msToNextChannelOnset(channelId, bpm) ?? 0);
  // The note owns the lane for lengthMs; let go before the channel's next note.
  const holdMs = aimed ? Math.min(opts.holdMs, Math.max(30, aimed.lengthMs - ONSET_PREROLL_MS)) : opts.holdMs;
  const waitMs = Math.max(0, onsetMs - ONSET_PREROLL_MS);

  let close = () => {};
  const open = () => {
    // 3-arg tracker-view shape vs 4-arg DJ-context shape; move tests assert it.
    close = deckId
      ? bus.openChannelTap(channelId, 1.0, opts.attack, { deckId })
      : bus.openChannelTap(channelId, 1.0, opts.attack);
    bus.modulateFeedback(opts.feedbackBoost, opts.feedbackMs);
    // Distinct repeats: spring held back, echo fully wet (DubBus.voiceTapeThrow).
    if (opts.tape) bus.voiceTapeThrow?.(opts.feedbackMs);
  };
  const openTimer = waitMs > 0 ? setTimeout(open, waitMs) : null;
  if (!openTimer) open();
  const closeTimer = setTimeout(() => close(), onsetMs + holdMs);

  return {
    onsetMs,
    dispose() {
      if (openTimer) clearTimeout(openTimer);
      clearTimeout(closeTimer);
      close();
    },
  };
}
