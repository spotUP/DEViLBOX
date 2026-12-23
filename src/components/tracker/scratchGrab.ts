/**
 * Follows the pointer that holds the record (a press on the pattern while the song plays).
 *
 * While it is held still the song is silent, so the grab must end on every way a press can end:
 * a system window switch or a cancelled touch sends no pointerup, and the song stayed silent until
 * the next click.
 */
export interface GrabTarget {
  onGrabMove(clientY: number, timestamp: number): void;
  onGrabEnd(timestamp: number): void;
}

/** Listens until the returned function is called; that ends a grab that is still held. */
export function followScratchGrab(held: { current: boolean }, target: () => GrabTarget): () => void {
  const end = (): void => {
    if (!held.current) return;
    held.current = false;
    target().onGrabEnd(performance.now());
  };
  const move = (e: PointerEvent): void => {
    if (!held.current) return;
    // No button down: the release was lost.
    if (e.buttons === 0) end(); else target().onGrabMove(e.clientY, performance.now());
  };
  document.addEventListener('pointermove', move);
  document.addEventListener('pointerup', end);
  document.addEventListener('pointercancel', end);
  window.addEventListener('blur', end);
  return () => {
    document.removeEventListener('pointermove', move);
    document.removeEventListener('pointerup', end);
    document.removeEventListener('pointercancel', end);
    window.removeEventListener('blur', end);
    end();
  };
}
