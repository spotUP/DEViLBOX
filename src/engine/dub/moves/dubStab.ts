/**
 * dubStab — short-and-sharp echo kiss on a tracker channel.
 *
 * Mechanic: same shape as echoThrow (open tap → feedback boost → close) but
 * with a much shorter hold window and a stronger feedback spike so the echo
 * produces a tight "stab" rather than a sustained throw. Used for rhythmic
 * punches that decorate a groove rather than taking it over.
 */

import type { DubMove } from './_types';
import { onsetThrow } from './onsetThrow';

const beatsToMs = (bpm: number, beats: number) =>
  (60000 / Math.max(30, Math.min(300, bpm))) * beats;

export const dubStab: DubMove = {
  id: 'dubStab',
  kind: 'trigger',
  defaults: { stabBeats: 0.25, feedbackBoost: 0.4 },

  execute({ bus, channelId, deckId, params, bpm, part }) {
    if (channelId === undefined) return null;

    const stabBeats = params.stabBeats ?? this.defaults.stabBeats;
    const feedbackBoost = params.feedbackBoost ?? this.defaults.feedbackBoost;
    const holdMs = beatsToMs(bpm, stabBeats);

    // Opens on the channel's next note, not at fire time (see onsetThrow).
    return onsetThrow({ bus, channelId, deckId, bpm, part }, {
      attack: 0.002, holdMs, feedbackBoost, feedbackMs: holdMs + 300,
    });
  },
};
