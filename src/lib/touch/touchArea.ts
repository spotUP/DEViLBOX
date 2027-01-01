/**
 * A finger-sized area for the 24 px controls of the pixel looks.
 *
 * In the pixel looks every control is drawn 24 px high (owner 2026-12-13, "All to 24px"). The drawn size stays;
 * on a phone or tablet the area that takes the finger is 44 px: a tap that misses a control by up to
 * (44 - its size) / 2 is handed to that control.
 *
 * Why not a stylesheet: an invisible ::after with negative insets also covers the drawn box of the control
 * next to it (the later one in the document wins), is cut by every parent with overflow hidden, and does not
 * exist for inputs and selects. Here the rule is geometry at the moment of the tap: of all controls near the
 * point the one whose drawn box is nearest takes it, so two controls closer than 44 px share their gap in
 * halves and a tap never lands on a neighbour whose drawn box is further away. Nothing is drawn or laid out.
 *
 * What keeps its own area: the tap is only handed on when it fell on nothing that takes taps itself. A canvas
 * (pattern grid, piano keys, scopes), a knob or slider, a list row, a label, a text field and anything shown
 * with a pointer cursor keep every tap that lands on them.
 */

/** Height and width a finger needs, in CSS px. */
export const TOUCH_SIZE = 44;

/** What counts as a control. */
export const TOUCH_CONTROL = 'button, [role="button"], [data-ui="button"], [data-ui="select"], select, input:not([type="hidden"], [type="range"], [type="file"]), [role="tab"], [role="switch"], a[href]';

/** What takes taps itself and is never passed over. */
const OWN_AREA = 'canvas, textarea, label, input, select, [contenteditable="true"], [role="slider"], [role="option"], [role="menuitem"], [role="row"], [role="gridcell"], [role="treeitem"], [draggable="true"], .knob-container, [data-touch-own-area]';

/** A finger that travels further than this is scrolling or dragging, not tapping. */
const TAP_SLOP = 10;
/** The mouse events and the click a browser sends after a touch arrive within this time, in ms. */
const CLICK_WAIT = 800;

export interface TouchBox { left: number; top: number; right: number; bottom: number }

/** Distance from a point to a box, 0 inside. */
function away(x: number, y: number, b: TouchBox): { dx: number; dy: number; d: number } {
  const dx = Math.max(b.left - x, 0, x - b.right);
  const dy = Math.max(b.top - y, 0, y - b.bottom);
  return { dx, dy, d: Math.hypot(dx, dy) };
}

/**
 * Which of these drawn boxes takes a tap at (x, y): the index, or -1.
 *
 * The nearest box takes it, when the point lies within its finger area: the box grown evenly to 44 px in each
 * direction it is smaller. A box of 44 px or more has no area outside itself, and when such a box is the nearest
 * the tap belongs to nobody.
 */
export function touchBoxAt(x: number, y: number, boxes: readonly TouchBox[]): number {
  let best = -1;
  let bestD = Infinity;
  for (let i = 0; i < boxes.length; i++) {
    const { d } = away(x, y, boxes[i]);
    if (d < bestD) { bestD = d; best = i; }
  }
  if (best < 0) return -1;
  const b = boxes[best];
  const { dx, dy } = away(x, y, b);
  const reachX = Math.max(0, (TOUCH_SIZE - (b.right - b.left)) / 2);
  const reachY = Math.max(0, (TOUCH_SIZE - (b.bottom - b.top)) / 2);
  return dx <= reachX && dy <= reachY ? best : -1;
}

/** The looks with 24 px controls, on a device used with a finger. */
function extends44(doc: Document): boolean {
  const root = doc.documentElement;
  if (!root.matches('[data-format-treatments~="pixelGrid"]')) return false;
  if (root.hasAttribute('data-phone')) return true;
  const view = doc.defaultView;
  return !!view?.matchMedia && view.matchMedia('(pointer: coarse)').matches;
}

const clamp = (v: number, lo: number, hi: number) => (hi < lo ? (lo + hi) / 2 : Math.min(hi, Math.max(lo, v)));

/** True for what takes taps itself: a control, or a canvas, knob, list row, label, field, anything with a pointer cursor. */
export function keepsOwnArea(hit: Element, doc: Document = document): boolean {
  if (hit.closest(TOUCH_CONTROL) || hit.closest(OWN_AREA)) return true;
  const view = doc.defaultView;
  return !!view && view.getComputedStyle(hit).cursor === 'pointer';
}

/** The control that takes a tap which fell on `hit` at (x, y) beside it, or null. */
function controlBeside(doc: Document, x: number, y: number, hit: Element): Element | null {
  if (keepsOwnArea(hit, doc)) return null;
  const reach = TOUCH_SIZE / 2;
  const near: Element[] = [];
  const boxes: TouchBox[] = [];
  for (const el of doc.querySelectorAll(TOUCH_CONTROL)) {
    const r = el.getBoundingClientRect();
    if (r.width < 1 || r.height < 1) continue;
    if (x < r.left - reach || x > r.right + reach || y < r.top - reach || y > r.bottom + reach) continue;
    if ((el as HTMLButtonElement).disabled || el.getAttribute('aria-disabled') === 'true') continue;
    // Only what a finger could press there: not under a sheet or dialog, not scrolled out of its list.
    const at = doc.elementFromPoint(clamp(x, r.left + 1, r.right - 1), clamp(y, r.top + 1, r.bottom - 1));
    if (!at || !(at === el || el.contains(at))) continue;
    near.push(el);
    boxes.push(r);
  }
  const i = touchBoxAt(x, y, boxes);
  return i < 0 ? null : near[i];
}

/**
 * What a finger at (x, y) presses: the control under it, the control whose finger area it is in, or whatever
 * else lies there. For measuring and tests.
 */
export function touchTargetAt(x: number, y: number, doc: Document = document): Element | null {
  const hit = doc.elementFromPoint(x, y);
  if (!hit) return null;
  const own = hit.closest(TOUCH_CONTROL);
  if (own) return own;
  return (extends44(doc) ? controlBeside(doc, x, y, hit) : null) ?? hit;
}

/**
 * Hands a finger's tap beside a small control to that control: pointerdown, pointerup, the mouse events that
 * follow and the click, at a point inside its drawn box. What lay under the finger gets none of them (a sheet
 * must not close because a tap fell 5 px under its button). Returns the function that takes it out again.
 */
export function installTouchArea(win: Window & typeof globalThis = window): () => void {
  const doc = win.document;
  let held: { control: Element; id: number; x: number; y: number } | null = null;
  let tapped: { control: Element; until: number } | null = null;
  const awaited = () => (tapped && win.performance.now() <= tapped.until ? tapped : (tapped = null));

  const pass = (control: Element, type: string, from: MouseEvent, more: MouseEventInit = {}) => {
    const r = control.getBoundingClientRect();
    const init: PointerEventInit = {
      bubbles: true, cancelable: true, composed: true, view: win,
      clientX: clamp(from.clientX, r.left + 1, r.right - 1), clientY: clamp(from.clientY, r.top + 1, r.bottom - 1),
      screenX: from.screenX, screenY: from.screenY, button: from.button, buttons: from.buttons, detail: from.detail,
      ctrlKey: from.ctrlKey, shiftKey: from.shiftKey, altKey: from.altKey, metaKey: from.metaKey, ...more,
    };
    const p = from as PointerEvent;
    if (type.startsWith('pointer') && typeof win.PointerEvent === 'function') {
      control.dispatchEvent(new win.PointerEvent(type, { ...init, pointerId: p.pointerId, pointerType: p.pointerType, isPrimary: p.isPrimary, width: p.width, height: p.height, pressure: p.pressure }));
    } else {
      control.dispatchEvent(new win.MouseEvent(type, init));
    }
  };

  const onDown = (e: PointerEvent) => {
    if (!e.isTrusted || e.pointerType === 'mouse' || e.isPrimary === false) return;
    held = null;
    tapped = null;
    if (!extends44(doc) || !(e.target instanceof win.Element)) return;
    const control = controlBeside(doc, e.clientX, e.clientY, e.target);
    if (!control) return;
    held = { control, id: e.pointerId, x: e.clientX, y: e.clientY };
    e.stopImmediatePropagation();
    pass(control, 'pointerdown', e);
  };
  const onMove = (e: PointerEvent) => {
    if (!e.isTrusted || !held || e.pointerId !== held.id) return;
    if (Math.hypot(e.clientX - held.x, e.clientY - held.y) <= TAP_SLOP) return;
    pass(held.control, 'pointercancel', e);
    held = null;
  };
  const onUp = (e: PointerEvent) => {
    if (!e.isTrusted || !held || e.pointerId !== held.id) return;
    const { control } = held;
    held = null;
    e.stopImmediatePropagation();
    if (e.type === 'pointercancel') { pass(control, 'pointercancel', e); return; }
    tapped = { control, until: win.performance.now() + CLICK_WAIT };
    pass(control, 'pointerup', e);
  };
  const onMouse = (e: MouseEvent) => {
    if (!e.isTrusted) return;
    const t = awaited();
    if (!t) return;
    e.stopImmediatePropagation();
    if (t.control.isConnected) pass(t.control, e.type, e);
  };
  const onTouch = (e: Event) => {
    if (e.isTrusted && (held || awaited())) e.stopImmediatePropagation();
  };
  const onClick = (e: MouseEvent) => {
    if (!e.isTrusted) return;
    const t = awaited();
    if (!t) return;
    tapped = null;
    e.stopImmediatePropagation();
    e.preventDefault();
    const control = t.control as HTMLElement;
    if (!control.isConnected || (control as HTMLButtonElement).disabled) return;
    if (control.matches('input, select, textarea')) control.focus();
    // detail 1: a click with detail 0 reads as the keyboard, and a held stepper would step a second time.
    pass(control, 'click', e, { detail: 1, button: 0, buttons: 0 });
  };

  const on: [string, EventListener][] = [
    ['pointerdown', onDown as EventListener], ['pointermove', onMove as EventListener],
    ['pointerup', onUp as EventListener], ['pointercancel', onUp as EventListener],
    ['mousedown', onMouse as EventListener], ['mouseup', onMouse as EventListener],
    ['touchstart', onTouch], ['touchend', onTouch], ['touchcancel', onTouch],
    ['click', onClick as EventListener],
  ];
  for (const [type, fn] of on) win.addEventListener(type, fn, true);
  return () => { for (const [type, fn] of on) win.removeEventListener(type, fn, true); };
}
