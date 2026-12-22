/**
 * End an AudioWorkletNode for good: call this where its owner drops it.
 *
 * Disconnecting is not enough. Chrome keeps calling process() on a dropped node
 * for as long as process() returns true, so every song opened left its 303s
 * running: 12 alive for a song that uses 2, 352 ms of each second, then silence
 * (WORKLET-LEAK, 2026-12-22). The idle gate (public/worklets/idle-gate.js) makes
 * process() return false after this message, whatever the processor itself does.
 *
 * The handler goes too: a live port keeps its onmessage closure, and with it the
 * disposed owner and every gain it made (485 of 485 EQ8 gains after 14 songs).
 *
 * Not for a node that is connected again later: it cannot be woken.
 */
export function endWorklet(node: AudioNode | null | undefined): void {
  if (!node) return;
  const { port } = node as AudioWorkletNode;
  try { port.postMessage({ type: 'dispose' }); } catch { /* port closed */ }
  if (port) port.onmessage = null;
  try { node.disconnect(); } catch { /* already disconnected */ }
}
