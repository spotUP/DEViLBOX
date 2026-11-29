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
 */
export function connectKeepalive(source: AudioNode, ctx: BaseAudioContext = source.context): GainNode {
  const keepalive = ctx.createGain();
  keepalive.gain.value = 0;
  source.connect(keepalive);
  keepalive.connect(ctx.destination);
  const disconnect = source.disconnect;
  source.disconnect = function (this: AudioNode, ...args: unknown[]) {
    if (args.length === 0) {
      try { keepalive.disconnect(); } catch { /* already disconnected */ }
    }
    return (disconnect as (...a: unknown[]) => void).apply(this, args);
  } as AudioNode['disconnect'];
  return keepalive;
}
