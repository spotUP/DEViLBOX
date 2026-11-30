/**
 * Silent keepalive for an AudioWorkletNode: a zero-gain GainNode from the node
 * to its context's destination, so the browser keeps calling process() before
 * (or without) a routed output.
 *
 * The keepalive is tied to the source node: a full `source.disconnect()` (the
 * call every engine's dispose already makes) disconnects the keepalive too.
 * Before this, each site built its own gain and never disconnected it, so every
 * disposed engine left a GainNode wired straight to the destination
 * (AUDIO-NODE-LEAKS, 2026-10-14 hunt).
 *
 * The keepalive's edge into the destination follows the master's idle cut
 * (masterIdle.ts): with the app silent, about 160 nodes were still pulled
 * every quantum through these zero-gain edges alone (IDLE-AUDIO-GRAPH,
 * 2026-11-30). wakeMaster() restores them before the first note.
 */
import { followMasterPlug } from './masterIdle';

export function connectKeepalive(source: AudioNode, ctx: BaseAudioContext = source.context): GainNode {
  const keepalive = ctx.createGain();
  keepalive.gain.value = 0;
  source.connect(keepalive);
  const unfollow = followMasterPlug(
    () => keepalive.connect(ctx.destination),
    () => keepalive.disconnect(ctx.destination),
  );
  const disconnect = source.disconnect;
  source.disconnect = function (this: AudioNode, ...args: unknown[]) {
    if (args.length === 0) {
      unfollow();
      try { keepalive.disconnect(); } catch { /* already disconnected */ }
    }
    return (disconnect as (...a: unknown[]) => void).apply(this, args);
  } as AudioNode['disconnect'];
  return keepalive;
}
