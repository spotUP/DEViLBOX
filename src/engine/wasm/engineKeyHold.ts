/**
 * One instrument synth "holds" a shared replayer engine's output so keys of an instrument reach the master when no
 * song routes the engine (an empty song, or a song that is stopped). While a song plays, NativeEngineRouting routes
 * the same engine output to the master through its dry gain; a hold left connected then summed the engine twice
 * (Steve Turner offroad.jpo measured 2026-12-08: rms 0.11 routed alone, 0.20-0.26 with the hold). So the hold is
 * cut while the song routing is live and restored when it is torn down: the engine reaches the master exactly once.
 * When the holder is disposed (an instrument edit rebuilds its synth), the next living synth of the engine takes over.
 */

interface Hold { owner: GainNode; waiting: Set<GainNode>; songRouted: boolean }

/** Engine output -> the synth output holding it (at most one per engine). */
const holds = new Map<AudioNode, Hold>();
/** Engine outputs the song currently routes, recorded even before any synth holds them. */
const songRouted = new Set<AudioNode>();

/** A synth asks to hold the engine output. True when it became the holder; otherwise it waits to take over. Every caller must release. */
export function holdEngineOutput(engineOut: AudioNode, synthOut: GainNode): boolean {
  const hold = holds.get(engineOut);
  if (hold) {
    if (hold.owner !== synthOut) hold.waiting.add(synthOut);
    return false;
  }
  const routed = songRouted.has(engineOut);
  if (!routed) engineOut.connect(synthOut);
  holds.set(engineOut, { owner: synthOut, waiting: new Set(), songRouted: routed });
  return true;
}

/** A synth lets go (dispose). When it was the holder, the longest waiting synth of that engine holds it from now on. */
export function releaseEngineOutput(engineOut: AudioNode, synthOut: GainNode): void {
  const hold = holds.get(engineOut);
  if (!hold) return;
  if (hold.owner !== synthOut) { hold.waiting.delete(synthOut); return; }
  if (!hold.songRouted) { try { engineOut.disconnect(synthOut); } catch { /* already disconnected */ } }
  const [next] = hold.waiting;
  if (!next) { holds.delete(engineOut); return; }
  hold.waiting.delete(next);
  hold.owner = next;
  if (!hold.songRouted) engineOut.connect(next);
}

/** A key is pressed: its synth takes over the hold, so the key runs through that instrument's own effects and meters. */
export function claimEngineOutput(synthOut: GainNode): void {
  for (const [engineOut, hold] of holds) {
    if (!hold.waiting.delete(synthOut)) continue;
    if (!hold.songRouted) {
      try { engineOut.disconnect(hold.owner); } catch { /* already disconnected */ }
      engineOut.connect(synthOut);
    }
    hold.waiting.add(hold.owner);
    hold.owner = synthOut;
  }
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
