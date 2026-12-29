/**
 * GoatTracker playback has its own engine and store (useGTUltraStore); the
 * shared transport (play / stop / toggle) did not know it, so the Play button
 * in the toolbar started it while the jukebox, the MCP bridge and every other
 * caller of useTransportStore.play() left it silent ("Silent" on all four
 * Goat Tracker Ultra keys, 2026-10-05 broken-formats sweep, B1). The toolbar
 * and the transport store both call these.
 */
import * as Tone from 'tone';
import { useGTUltraStore } from '@/stores/useGTUltraStore';
import { startMainOutput } from '@engine/audio/mainOutputDevice';
import { setFormatPlaybackPlaying, resetFormatPlaybackState } from '@engine/FormatPlaybackState';

/** True when the GTUltra engine owns playback (editor mode goattracker and the engine is up). */
export function gtUltraOwnsTransport(editorMode: string | undefined): boolean {
  return editorMode === 'goattracker' && !!useGTUltraStore.getState().engine;
}

/** Start the current subsong at order position `fromPos` (0 = song start). The one start path: toolbar, transport, original GT keys. */
export async function gtUltraPlay(fromPos = 0): Promise<boolean> {
  const gtStore = useGTUltraStore.getState();
  const gtEngine = gtStore.engine;
  if (!gtEngine) return false;
  const ctx = Tone.getContext().rawContext as AudioContext;
  if (ctx.state !== 'running' && !await startMainOutput()) return false;
  resetFormatPlaybackState();
  // The engine isolates voices (master effects aimed at channels); lazy import keeps the store graph acyclic
  const { registerLoadedSongEngine } = await import('@engine/replayer/NativeEngineRouting');
  registerLoadedSongEngine(gtEngine);
  gtEngine.play(gtEngine.song, fromPos, 0);
  gtStore.setPlaying(true);
  setFormatPlaybackPlaying(true);
  return true;
}

export function gtUltraStop(): boolean {
  const gtStore = useGTUltraStore.getState();
  const gtEngine = gtStore.engine;
  if (!gtEngine) return false;
  gtEngine.stop();
  gtStore.setPlaying(false);
  setFormatPlaybackPlaying(false);
  return true;
}

export async function gtUltraTogglePlay(): Promise<boolean> {
  const gtStore = useGTUltraStore.getState();
  if (!gtStore.engine) return false;
  return gtStore.playing ? gtUltraStop() : gtUltraPlay();
}

/**
 * A user position change (order list, position counter, seek_to) while GoatTracker plays: restart
 * the song at that order position, as GoatTracker's own play-from-position does. The tracker store's
 * setCurrentPosition seeks TrackerReplayer, which never plays a GT song, so the jump was lost.
 */
export function gtUltraSeek(position: number): boolean {
  const gt = useGTUltraStore.getState();
  if (!gt.engine || !gt.playing) return false;
  gt.engine.play(gt.engine.song, position, 0);
  return true;
}
