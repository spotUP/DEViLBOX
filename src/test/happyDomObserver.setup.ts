/**
 * Vitest setup: happy-dom keeps the callback of a MutationObserver only in a WeakRef, so an observer goes silent at
 * the first garbage collection; in a browser it lives as long as the node it watches. Slow tests then missed every
 * later change (the phone section tabs of the DX7 never appeared). Hold the callback as long as the node.
 */
interface Listener { callback: WeakRef<(record: MutationRecord) => void> }
const held = new WeakMap<Node, Set<unknown>>();
const proto = globalThis.MutationObserver?.prototype;
if (proto) {
  const observe = proto.observe;
  proto.observe = function (this: MutationObserver, target: Node, options?: MutationObserverInit): void {
    observe.call(this, target, options);
    const key = Object.getOwnPropertySymbols(target).find((s) => s.description === 'mutationListeners');
    if (!key) return;
    const callbacks = held.get(target) ?? new Set<unknown>();
    for (const l of (target as unknown as Record<symbol, Listener[]>)[key]) callbacks.add(l.callback.deref());
    held.set(target, callbacks);
  };
}
