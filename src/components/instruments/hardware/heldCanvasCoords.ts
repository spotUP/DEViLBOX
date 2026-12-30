/**
 * Where a pointer is on a drawn editor's canvas, in canvas pixels.
 *
 * While a button or finger is held, the canvas counts as standing where it stood at the press. A
 * turn of a knob can move the page under the pointer: the first value a new Odin2 stores makes the
 * Modulators panel appear above the editor, the canvas slid 55 px down in the middle of the drag,
 * and the knob leapt from 0.04 to 0.75 and on to its end (2026-12-30). Measured against the place
 * of the press, the drag goes on as the hand moves, whatever the page does meanwhile.
 */
interface PointerPlace { clientX: number; clientY: number }

export interface HeldCanvasCoords {
  /** Call at the press, before reading its place. */
  hold(canvas: HTMLCanvasElement): void;
  /** Call at the release, after reading its place. */
  letGo(): void;
  coords(canvas: HTMLCanvasElement, e: PointerPlace): [number, number];
}

export function heldCanvasCoords(): HeldCanvasCoords {
  let held: DOMRect | null = null;
  return {
    hold(canvas) { held = canvas.getBoundingClientRect(); },
    letGo() { held = null; },
    coords(canvas, e) {
      const rect = held ?? canvas.getBoundingClientRect();
      // CSS pixels to canvas backing pixels; the editors divide by their own scale.
      return [
        Math.floor((e.clientX - rect.left) * (canvas.width / rect.width)),
        Math.floor((e.clientY - rect.top) * (canvas.height / rect.height)),
      ];
    },
  };
}
