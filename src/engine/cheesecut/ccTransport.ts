/**
 * CheeseCutter transport: the original F1/F2/F3 starts (play from mark / start / cursor).
 *
 * Same start sequence as playFromCursor (stop, then init + play), with the start
 * position queued in useCheeseCutterStore. NativeEngineRouting takes it when it starts
 * the CheeseCutter engine and applies it with ccPlayOffsetWrites.
 */

import * as Tone from 'tone';
import { useTransportStore } from '@stores/useTransportStore';
import { getToneEngine } from '@engine/ToneEngine';
import { unlockIOSAudio } from '@utils/ios-audio-unlock';
import { useCheeseCutterStore, type CCPlayStart } from '@stores/useCheeseCutterStore';

export function ccPlayFrom(start: CCPlayStart): void {
  unlockIOSAudio();
  Tone.start(); // must run synchronously inside the key gesture (iOS)
  const { isPlaying, stop, play } = useTransportStore.getState();
  if (isPlaying) stop();
  useCheeseCutterStore.getState().requestPlayStart(start);
  getToneEngine()
    .init()
    .then(() => play())
    .catch((error) => {
      console.error('[ccPlayFrom] Failed to initialize audio engine:', error);
    });
}

/** Original start positions. */
export const ccStartFromMark = (): CCPlayStart => ({ trk: [...useCheeseCutterStore.getState().playbackMark], seq: [0, 0, 0] });
export const ccStartFromBeginning = (): CCPlayStart => ({ trk: [0, 0, 0], seq: [0, 0, 0] });
/** shortcut: single order cursor, so all voices start at the same track position; upgrade when the editor keeps per-voice positions. */
export const ccStartFromCursor = (): CCPlayStart => {
  const { orderCursor, cursor } = useCheeseCutterStore.getState();
  return { trk: [orderCursor, orderCursor, orderCursor], seq: [cursor.row, cursor.row, cursor.row] };
};
