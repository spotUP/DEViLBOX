/**
 * The pointer of a plugin's drawn window: one place for the five views (Helm, OB-Xf, Surge, DX7, Odin2).
 *
 * A mouse is handed on as it comes. A finger is different on a phone, where two fingers on the picture zoom and
 * move it (FaceplateTouchFrame): the plugin must not turn a knob with the first of them.
 *
 *  - A finger's press is held back until it moves, lifts (a tap: press and release together) or has rested for
 *    HOLD_MS. A second finger that lands in that time means the plugin never hears of the first.
 *  - A second finger that lands later, while the first already drags: the plugin is told the first went back to
 *    where it pressed and was lifted there. A knob is back at the value it had (the plugins count a drag from the
 *    press), and nothing jumps.
 *  - While two fingers are down, and until all are lifted, the plugin hears nothing.
 *  - Only the finger that pressed moves the plugin's pointer. Before, every finger's move was handed on and the
 *    knob jumped between them.
 */
export interface PicturePointerHandlers {
  down(e: PointerEvent): void;
  move(e: PointerEvent): void;
  up(e: PointerEvent): void;
}

/** A resting finger's press is handed on after this long, in ms: time enough for the second of two fingers to land. */
export const HOLD_MS = 120;
/** A finger that has moved this far, in CSS px, is turning something. */
export const MOVE_PX = 3;

export function wirePicturePointers(canvas: HTMLCanvasElement, handlers: PicturePointerHandlers, doc: Document = canvas.ownerDocument): () => void {
  /** The finger the plugin follows. */
  let first: { id: number; press: PointerEvent; told: boolean; dragged: boolean; timer: ReturnType<typeof setTimeout> | null } | null = null;
  /** Every finger down on the picture or its frame. */
  const fingers = new Set<number>();
  /** Two fingers were down: nothing reaches the plugin until all are lifted. */
  let gesture = false;

  const onPicture = (target: EventTarget | null): boolean => {
    if (!(target instanceof Node)) return false;
    const frame = canvas.closest('[data-faceplate-frame]');
    return canvas.contains(target) || !!frame?.contains(target);
  };
  const tell = () => {
    if (!first || first.told) return;
    if (first.timer) clearTimeout(first.timer);
    first.timer = null;
    first.told = true;
    handlers.down(first.press);
  };
  const drop = () => {
    if (!first) return;
    if (first.timer) clearTimeout(first.timer);
    if (first.told) {
      // back to the place of the press, and lifted there
      if (first.dragged) handlers.move(first.press);
      handlers.up(first.press);
    }
    first = null;
  };

  const onDown = (e: PointerEvent) => {
    if (e.pointerType !== 'touch' || !onPicture(e.target)) return;
    fingers.add(e.pointerId);
    if (fingers.size > 1) { gesture = true; drop(); return; }
    if (gesture || e.target !== canvas) return;
    e.preventDefault();
    first = { id: e.pointerId, press: e, told: false, dragged: false, timer: setTimeout(tell, HOLD_MS) };
  };
  const onMove = (e: PointerEvent) => {
    if (e.pointerType !== 'touch' || !first || e.pointerId !== first.id) return;
    if (!first.told) {
      if (Math.hypot(e.clientX - first.press.clientX, e.clientY - first.press.clientY) < MOVE_PX) return;
      tell();
    }
    first.dragged = true;
    handlers.move(e);
  };
  const onUp = (e: PointerEvent) => {
    if (e.pointerType !== 'touch') return;
    fingers.delete(e.pointerId);
    if (first && e.pointerId === first.id) {
      tell();
      handlers.up(e);
      first = null;
    }
    if (fingers.size === 0) gesture = false;
  };

  // A mouse or pen, as before: the press on the canvas, moves and the release wherever they happen.
  const mouse = (fn: (e: PointerEvent) => void) => (e: PointerEvent) => { if (e.pointerType !== 'touch') fn(e); };
  const mouseDown = mouse(handlers.down), mouseMove = mouse(handlers.move), mouseUp = mouse(handlers.up);
  canvas.addEventListener('pointerdown', mouseDown);
  doc.addEventListener('pointermove', mouseMove);
  doc.addEventListener('pointerup', mouseUp);
  doc.addEventListener('pointercancel', mouseUp);
  // Fingers in the capture phase on the document: one on the frame beside the canvas counts as well, and the
  // Move layer over the picture stops its events on their way up.
  doc.addEventListener('pointerdown', onDown, true);
  doc.addEventListener('pointermove', onMove, true);
  doc.addEventListener('pointerup', onUp, true);
  doc.addEventListener('pointercancel', onUp, true);
  return () => {
    if (first?.timer) clearTimeout(first.timer);
    first = null;
    canvas.removeEventListener('pointerdown', mouseDown);
    doc.removeEventListener('pointermove', mouseMove);
    doc.removeEventListener('pointerup', mouseUp);
    doc.removeEventListener('pointercancel', mouseUp);
    doc.removeEventListener('pointerdown', onDown, true);
    doc.removeEventListener('pointermove', onMove, true);
    doc.removeEventListener('pointerup', onUp, true);
    doc.removeEventListener('pointercancel', onUp, true);
  };
}
