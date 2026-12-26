/**
 * useFirmwareScreen - the shared loop of a hardware UI that runs a synth's own firmware as a silent screen module
 * (DUB-1, K-WASUB): load and boot the module, tick it every animation frame, draw its screen when it changes, read
 * its lights, mirror its parameters both ways with the instrument store, and hold / latch its buttons and keys.
 * The sound stays on the synth's engine; the component around this draws the panel (VibePanel) and its extras.
 */
import { useCallback, useEffect, useRef, useState } from 'react';

/** what a screen module offers: Fm1DubUi and KWasubUi both have this shape */
export interface FirmwareScreenUi {
  numParams: number;
  tick(ms: number): void;
  parGet(k: number): number;
  parSet(k: number, v: number): void;
  /** params the firmware changed since the last call, with their new values */
  changed(): Array<[index: number, value: number]>;
  /** the held buttons, one bit a button */
  buttons(mask: number): void;
  /** the held keys, bit 0 the lowest */
  keys(mask: number): void;
  enc(role: number, detents: number): void;
  /** frames drawn so far: redraw the canvas only when it moves */
  blits(): number;
  /** the screen as RGBA, size*size*4 bytes */
  screenRGBA(out: Uint8ClampedArray): void;
  litButtons(): number;
  litKeys(): number;
}

export interface FirmwareScreenOptions<U extends FirmwareScreenUi> {
  /** fetch the module and boot it; called once a mount */
  start: () => Promise<U>;
  /** the screen's width and height in pixels */
  size: number;
  /** the store's parameter values (sparse: undefined, or null from a saved song = not set) */
  params: ReadonlyArray<number | undefined> | undefined;
  /** write the firmware's own changes to the store */
  writeParams: (changes: Array<[number, number]>) => void;
  /** after the module booted and the store's values went in: sync anything else (a preset) */
  onReady?: (ui: U) => void;
  /** once a frame, after the tick */
  onFrame?: (ui: U) => void;
}

export function useFirmwareScreen<U extends FirmwareScreenUi>({ start, size, params, writeParams, onReady, onFrame }: FirmwareScreenOptions<U>) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const uiRef = useRef<U | null>(null);
  const heldRef = useRef(0);
  const latchedRef = useRef(0);
  const keysRef = useRef(0);
  const [shift, setShift] = useState(false);   // SHIFT armed: the next button press latches
  const [lit, setLit] = useState({ buttons: 0, keys: 0 });
  const [held, setHeld] = useState({ buttons: 0, latched: 0 });
  const [error, setError] = useState<string | null>(null);
  // the callbacks change every render; the loop reads them from refs so it starts once a mount
  const opts = useRef({ start, writeParams, onReady, onFrame, params });
  opts.current = { start, writeParams, onReady, onFrame, params };

  // store -> firmware: any value the firmware does not hold yet (knob panel, MIDI, undo)
  const pushStore = useCallback((values: ReadonlyArray<number | undefined> | undefined) => {
    const ui = uiRef.current;
    if (!ui || !values) return;
    values.forEach((v, k) => { if (v != null && k < ui.numParams && ui.parGet(k) !== Math.round(v)) ui.parSet(k, v); });
  }, []);

  useEffect(() => { pushStore(params); }, [params, pushStore]);

  useEffect(() => {
    let raf = 0, alive = true, lastT = performance.now(), lastBlits = -1;
    let img: ImageData | null = null;   // made from the context: jsdom has no ImageData
    opts.current.start().then(ui => {
      if (!alive) return;
      uiRef.current = ui;
      opts.current.onReady?.(ui);
      pushStore(opts.current.params);
      ui.changed();
      const frame = (t: number) => {
        if (!alive) return;
        ui.tick(Math.min(50, Math.max(1, Math.round(t - lastT))));
        lastT = t;
        const changes = ui.changed();
        if (changes.length) opts.current.writeParams(changes);
        const b = ui.blits();
        const ctx = canvasRef.current?.getContext('2d');
        if (b !== lastBlits && ctx) { lastBlits = b; img ??= ctx.createImageData(size, size); ui.screenRGBA(img.data); ctx.putImageData(img, 0, 0); }
        const buttons = ui.litButtons(), keys = ui.litKeys();
        setLit(l => (l.buttons === buttons && l.keys === keys ? l : { buttons, keys }));
        opts.current.onFrame?.(ui);
        raf = requestAnimationFrame(frame);
      };
      raf = requestAnimationFrame(frame);
    }).catch((e: unknown) => setError(e instanceof Error ? e.message : String(e)));
    return () => { alive = false; cancelAnimationFrame(raf); uiRef.current = null; };
  }, [pushStore, size]);

  const sendButtons = () => {
    uiRef.current?.buttons(heldRef.current | latchedRef.current);
    setHeld({ buttons: heldRef.current, latched: latchedRef.current });
  };
  /** a button by its bit: SHIFT, shift- or right-click latches it, else it is held until buttonUp */
  const buttonDown = (bit: number, latch: boolean) => {
    if (shift || latch) { latchedRef.current ^= bit; setShift(false); }
    else heldRef.current |= bit;
    sendButtons();
  };
  const buttonUp = (bit: number) => { if (heldRef.current & bit) { heldRef.current &= ~bit; sendButtons(); } };
  const onKey = (k: number, on: boolean) => {
    keysRef.current = on ? keysRef.current | (1 << k) : keysRef.current & ~(1 << k);
    uiRef.current?.keys(keysRef.current);
  };

  return { canvasRef, uiRef, pushStore, lit, held, shift, setShift, buttonDown, buttonUp, onKey, error };
}
