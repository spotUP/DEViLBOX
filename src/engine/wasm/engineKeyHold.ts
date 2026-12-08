/**
 * One instrument synth "holds" a shared replayer engine's output so keys of an instrument reach the master when no
 * song routes the engine (an empty song, or a song that is stopped). While a song plays, NativeEngineRouting routes
 * the same engine output to the master through its dry gain; a hold left connected then summed the engine twice
 * (Steve Turner offroad.jpo measured 2026-12-08: rms 0.11 routed alone, 0.20-0.26 with the hold). So the hold is
 * cut while the song routing is live and restored when it is torn down: the engine reaches the master exactly once.
 */

interface Hold { owner: GainNode; songRouted: boolean }

/** Engine output -> the synth output holding it (at most one per engine). */
const holds = new Map<AudioNode, Hold>();
/** Engine outputs the song currently routes, recorded even before any synth holds them. */
const songRouted = new Set<AudioNode>();

/** A synth asks to hold the engine output. True when it became the holder (the first synth of that engine). */
export function holdEngineOutput(engineOut: AudioNode, synthOut: GainNode): boolean {
  if (holds.has(engineOut)) return false;
  const routed = songRouted.has(engineOut);
  if (!routed) engineOut.connect(synthOut);
  holds.set(engineOut, { owner: synthOut, songRouted: routed });
  return true;
}

/** The holder lets go (dispose). A later synth of that engine may hold it again. */
export function releaseEngineOutput(engineOut: AudioNode, synthOut: GainNode): void {
  const hold = holds.get(engineOut);
  if (!hold || hold.owner !== synthOut) return;
  if (!hold.songRouted) { try { engineOut.disconnect(synthOut); } catch { /* already disconnected */ } }
  holds.delete(engineOut);
}

/** NativeEngineRouting: the song routes this engine output to the master (true) or no longer does (false). */
export function setEngineSongRouted(engineOut: AudioNode, routed: boolean): void {
  if (routed) songRouted.add(engineOut); else songRouted.delete(engineOut);
  const hold = holds.get(engineOut);
  if (!hold || hold.songRouted === routed) return;
  if (routed) { try { engineOut.disconnect(hold.owner); } catch { /* already disconnected */ } }
  else engineOut.connect(hold.owner);
  hold.songRouted = routed;
}
