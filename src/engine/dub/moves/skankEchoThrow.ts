/**
 * skankEchoThrow — catch one skank stab and throw it into the echo.
 *
 * This is the defining offbeat dub gesture. The producer is not putting the
 * skank channel through a delay; he is performing on the send. He hears a
 * particular chord stab coming, opens the send for that one hit, lets the
 * feedback throw repeats into the spaces after it, and gets out before the
 * next stab. The dry skank keeps playing clean.
 *
 *   SKANK:  CHACK        CHACK        CHACK        CHACK
 *              │
 *           [THROW]
 *              ↓
 *   ECHO:         chak    chuk    chk   ...
 *
 * The repeats land 0.75 beats apart — a dotted eighth, the classic reggae
 * delay — so they fall between the subsequent stabs instead of on top of
 * them. The bus's in-feedback HPF/LPF darken each pass, so the tail reads as
 * a decaying echo rather than four identical copies.
 *
 * Mechanic (same shape as `echoThrow`, which is the general form of this
 * gesture):
 *   1. Snapshot the echo rate, set it to a dotted eighth of the current tempo
 *   2. Wait for the channel's next note onset (read from the pattern), then
 *      open the tap for `captureBeats` — ONE stab, not a phrase
 *   3. Boost feedback for the capture plus a `tailBeats` ring-out
 *   4. Close the tap; when the tail has spoken, restore the prior echo rate
 *
 * History (2026-09-17): this move used to be `kind: 'hold'` with no close
 * timer, an 8000 ms fixed feedback window, and an echo-rate change that
 * lasted as long as the hold. AutoDub fires it with `holdBars: 2`, so at
 * 120 BPM the tap sat open for 4 seconds — roughly eight offbeat stabs
 * thrown at once, each spawning repeats, over the top of the dry channel.
 * That is a wash, not a throw, and it is why the skanks never sounded like
 * a dub record. See `skankFloatThrow` for the 3:2 polyrhythmic variant that
 * the old 1.5-beat timing actually produced.
 */

import type { DubMove } from './_types';
import { onsetThrow, throwRests } from './onsetThrow';

/**
 * Feedback added for a skank throw. 0.12 (madProfessor 0.38 -> 0.50) lost
 * about 6 dB a repeat: repeat 4 was 24 dB under the stab. 0.20 (-> 0.58)
 * loses about 4.5 dB a repeat, so four to six repeats stay audible.
 */
export const SKANK_THROW_FEEDBACK_BOOST = 0.2;

const beatMs = (bpm: number) => 60000 / Math.max(30, Math.min(300, bpm));

/** Shared implementation — `division` is the echo time as a fraction of a beat. */
export function makeSkankThrow(id: string, division: number): DubMove {
  return {
    id,
    kind: 'trigger',
    // tailBeats defaults to six repeats of the echo time (see execute).
    defaults: { captureBeats: 0.5, feedbackBoost: SKANK_THROW_FEEDBACK_BOOST },

    execute({ bus, channelId, deckId, params, bpm, part = 'skank' }) {
      if (channelId === undefined) return null;
      // Aimed at the chop, not the lane (see onsetThrow): a pad press with no
      // part still means the skank. Nothing coming = no throw, and no borrowed
      // echo rate re-pitching the repeats already in the air.
      if (throwRests({ channelId, deckId, bpm, part })) return null;

      const beat = beatMs(bpm);
      const captureMs = beat * (params.captureBeats ?? 0.5);
      // Six repeats ring out at the throw's feedback before the bus settings
      // come back. Two beats (the old figure) was under three dotted-eighth
      // repeats: the boost dropped and the rate restore re-pitched the tail
      // while it was still the loudest thing in the mix.
      const tailMs = beat * (params.tailBeats ?? division * 6);
      // Start the capture ON the chop, not at fire time: AutoDub fires on a
      // 250 ms tick and its phrase rules on the bar line, where an offbeat
      // skank is silent (2026-12-05). onsetThrow opens 10 ms ahead of the
      // onset and times capture + tail from the onset; the DJ deck path keeps
      // the fire-time capture.
      const feedbackBoost = params.feedbackBoost ?? SKANK_THROW_FEEDBACK_BOOST;

      // Delay time is set for the duration of the gesture only. The bus-wide
      // `echoSyncDivision` setting is the user's; we borrow the rate and give
      // it back once the repeats have rung out. Restoring it mid-tail would
      // re-pitch the repeats still in flight, so the restore waits for them.
      const priorRate = bus.getEchoRateMs();
      // Hold the rate against BPM-sync for the life of the gesture, or the
      // sync effect re-derives echoRateMs ~100 ms in and discards ours.
      const releaseRate = bus.beginRateOverride();
      bus.setEchoRate(Math.round(beat * division));

      const throwHandle = onsetThrow({ bus, channelId, deckId, bpm, part }, {
        attack: 0.005, holdMs: captureMs, feedbackBoost, feedbackMs: captureMs + tailMs, tape: true,
      });

      let done = false;
      const restoreTimer = setTimeout(() => {
        done = true;
        bus.setEchoRate(priorRate);
        releaseRate();
      }, throwHandle.onsetMs + captureMs + tailMs);

      return {
        dispose() {
          clearTimeout(restoreTimer);
          throwHandle.dispose();
          if (!done) {
            done = true;
            bus.setEchoRate(priorRate);
          }
          releaseRate();
        },
      };
    },
  };
}

/** Dotted eighth (0.75 beat) — the classic reggae/dub skank delay. */
export const skankEchoThrow: DubMove = makeSkankThrow('skankEchoThrow', 0.75);
