/**
 * SurgeHardwareUI — Full JUCE Surge XT editor rendered from WASM framebuffer
 *
 * Loads the Surge XT UI WASM module (compiled from the original JUCE plugin
 * editor with full DSP engine), renders to a pixel buffer, and blits what
 * changed to an HTML canvas each frame.
 *
 * Pixel format: JUCE ARGB little-endian [B,G,R,A] → Canvas [R,G,B,A]
 */

import React, { useRef, useEffect, useState, useCallback } from 'react';
import { useInstrumentStore } from '@stores/useInstrumentStore';
import { useSettingsStore } from '@stores/useSettingsStore';
import { notify } from '@stores/useNotificationStore';
import { unpackSurgeLook, unpackSurgePatches, type SurgeFiles } from '@engine/vstbridge/surgeLooks';
import type { PatchEdits } from '@engine/vstbridge/patchKnobs';
import { SURGE_KEPT_VALUES, SURGE_PATCH_PARAM_KEY, surgeAirwindowsType, surgeLoadOrder, surgeResetValues } from '@engine/vstbridge/surgePreset';
import { dx7SysexFromBase64 as base64ToBytes, dx7SysexToBase64 as bytesToBase64 } from '@engine/dx7/dx7sysex';
import { isTextEntryTarget } from '@/lib/keyboard/isTextEntryTarget';
import type { InstrumentConfig } from '@typedefs/instrument';

interface SurgeUIModule {
  _surge_ui_init: () => void;
  _surge_ui_init_scaled: (scale: number) => void;
  /** Draws what changed. Points at the box of it as four int32 (x, y, width, height); 0: nothing changed. */
  _surge_ui_tick: () => number;
  _surge_ui_get_fb: () => number;
  FS: SurgeFiles;
  _surge_ui_get_width: () => number;
  _surge_ui_get_height: () => number;
  _surge_ui_on_mouse_down: (x: number, y: number, mods: number) => void;
  _surge_ui_on_mouse_up: (x: number, y: number, mods: number) => void;
  _surge_ui_on_mouse_move: (x: number, y: number, mods: number) => void;
  _surge_ui_on_mouse_wheel: (x: number, y: number, deltaX: number, deltaY: number) => void;
  /** A text field or a menu of the editor is open. */
  _surge_ui_wants_keys: () => number;
  /** Length of the whole patch when more than parameter values changed since the last call, else 0. */
  _surge_ui_take_patch: () => number;
  _surge_ui_patch_data: () => number;
  ccall: (name: string, returns: string, types: string[], args: unknown[]) => number;
  _surge_ui_set_param: (paramId: number, value: number) => void;
  _surge_ui_load_patch: (ptr: number, length: number) => void;
  _surge_ui_get_param: (paramId: number) => number;
  _surge_ui_get_param_count: () => number;
  _surge_ui_get_program: () => number;
  _surge_ui_set_program: (p: number) => void;
  _surge_ui_get_program_count: () => number;
  _surge_ui_get_program_name: (p: number) => number;
  _surge_ui_shutdown: () => void;
  _malloc: (size: number) => number;
  _free: (ptr: number) => void;
  HEAPU8: Uint8Array;
  UTF8ToString: (ptr: number) => string;
}

/** Copies the box the last tick has drawn to the canvas. */
function blitFramebuffer(mod: SurgeUIModule, ctx: CanvasRenderingContext2D, imgData: ImageData, boxPtr: number) {
  const fbPtr = mod._surge_ui_get_fb();
  if (!fbPtr) return;

  const [x, y, width, height] = new Int32Array(mod.HEAPU8.buffer, boxPtr, 4);
  const rowBytes = imgData.width * 4;
  const src = mod.HEAPU8.subarray(fbPtr, fbPtr + rowBytes * imgData.height);
  const dst = imgData.data;

  for (let row = y; row < y + height; row++) {
    const end = row * rowBytes + (x + width) * 4;
    for (let off = row * rowBytes + x * 4; off < end; off += 4) {
      dst[off] = src[off + 2];     // R ← B
      dst[off + 1] = src[off + 1]; // G ← G
      dst[off + 2] = src[off];     // B ← R
      dst[off + 3] = 255;          // A
    }
  }
  ctx.putImageData(imgData, 0, 0, x, y, width, height);
}

/** The value of every parameter the engine knows, by engine id. */
const readAll = (m: SurgeUIModule, ids: number[]): Record<string, number> =>
  Object.fromEntries(ids.flatMap((id, index) => (id < 0 ? [] : [[id, m._surge_ui_get_param(index)]])));

interface SurgeHardwareUIProps {
  parameters?: Record<string, number>;
  onParamChange?: (key: string, value: number) => void;
  instrumentId?: number;
}

export const SurgeHardwareUI: React.FC<SurgeHardwareUIProps> = ({
  parameters,
  onParamChange,
  instrumentId,
}) => {
  const containerRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const moduleRef = useRef<SurgeUIModule | null>(null);
  const [loaded, setLoaded] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const onParamChangeRef = useRef(onParamChange);
  onParamChangeRef.current = onParamChange;
  const storedParameters = useInstrumentStore((s) => s.instruments.find((i) => i.id === instrumentId)?.parameters);
  const { knobs, [SURGE_PATCH_PARAM_KEY]: patch } = (storedParameters ?? parameters ?? {}) as PatchEdits & { [SURGE_PATCH_PARAM_KEY]?: string };
  /** The imported .fxp file, base64; undefined: the patch of a new Surge. */
  const wantedPatch = useRef(patch);
  wantedPatch.current = patch;
  const heldPatch = useRef<string | undefined>(undefined);
  /** Turned knobs, 0-1, by the engine's parameter id. */
  const wanted = useRef<Record<string, number>>({});
  wanted.current = knobs ?? {};
  /** What the editor shows: the values handed to it plus the turns made on it. */
  const held = useRef<Record<string, number>>({});
  /** Read from the module at init: engine id by index (-1: none), and the values of the patch by engine id. */
  const paramIds = useRef<number[]>([]);
  const startValues = useRef<Record<string, number>>({});
  /** What a knob that is not stored stands on: the value of the patch, or the start value of a type picked since. */
  const resting = useRef<Record<string, number>>({});
  /** Every value as last read back from the editor, to see what an edit moved besides the reported knob. */
  const seen = useRef<Record<string, number>>({});

  const readValues = useCallback((m: SurgeUIModule) => {
    startValues.current = readAll(m, paramIds.current);
    held.current = { ...startValues.current };
    resting.current = { ...startValues.current };
  }, []);

  /** Hands the editor the patch and every value it does not show yet; a knob no longer stored goes back to the patch. */
  const showWanted = useCallback(() => {
    const m = moduleRef.current;
    if (!m) return;
    let handed = false;
    if (heldPatch.current !== wantedPatch.current) {
      handed = true;
      heldPatch.current = wantedPatch.current;
      const bytes = base64ToBytes(wantedPatch.current ?? '');
      const ptr = m._malloc(bytes.length);
      m.HEAPU8.set(bytes, ptr);
      m._surge_ui_load_patch(ptr, bytes.length);
      m._free(ptr);
      readValues(m);
    }
    const indexById = Object.fromEntries(paramIds.current.flatMap((id, index) => (id < 0 ? [] : [[id, index]])));
    const read = (id: number) => m._surge_ui_get_param(indexById[id]);
    for (const [id, index] of surgeLoadOrder(indexById)) {
      const value = wanted.current[id] ?? resting.current[id];
      if (held.current[id] === value) continue;
      handed = true;
      m._surge_ui_set_param(index, value);
      held.current[id] = value;
      // The editor moved these: they are due again
      for (const moved of SURGE_KEPT_VALUES[Number(id)] ?? []) held.current[moved] = read(moved);
      const reset = surgeResetValues(Number(id), read);
      const type = surgeAirwindowsType(Number(id), read) ?? Number(id);
      const asInPatch = [Number(id), type].every((key) => read(key) === startValues.current[key]);
      for (const moved of reset) {
        held.current[moved] = read(moved);
        resting.current[moved] = asInPatch ? startValues.current[moved] : held.current[moved];
      }
    }
    seen.current = readAll(m, paramIds.current);
    if (handed) m._surge_ui_take_patch(); // what the song handed in is not an edit
  }, [readValues]);

  const look = useSettingsStore((s) => s.surgeLook);
  const shownLook = useRef('');
  /** Puts the chosen look on the editor. One that fails is given up: the look on screen stays, also as the choice. */
  const showLook = useCallback(async () => {
    const m = moduleRef.current;
    const chosen = useSettingsStore.getState().surgeLook;
    if (!m || shownLook.current === chosen) return;
    const overtaken = () => moduleRef.current !== m || useSettingsStore.getState().surgeLook !== chosen;
    try {
      const folder = chosen && await unpackSurgeLook(m.FS, chosen);
      if (overtaken()) return;
      if (!m.ccall('surge_ui_set_skin', 'number', ['string'], [folder])) throw new Error('Surge refused the skin');
      shownLook.current = chosen;
    } catch (err) {
      console.error('[SurgeHardwareUI] Look failed:', chosen, err);
      if (overtaken()) return;
      notify.error('This look of the Surge editor could not be loaded. The look before it stays.');
      useSettingsStore.getState().setSurgeLook(shownLook.current);
    }
  }, []);

  useEffect(() => { void showLook(); }, [look, showLook]);

  /** Fills Surge's own patch browser. The editor works without it, so it opens first. */
  const fillPatchBrowser = useCallback(async (m: SurgeUIModule) => {
    try {
      const folder = await unpackSurgePatches(m.FS);
      if (moduleRef.current !== m) return;
      if (!m.ccall('surge_ui_set_patches', 'number', ['string'], [folder])) throw new Error('Surge found no patches');
    } catch (err) {
      console.error('[SurgeHardwareUI] Factory patches failed:', err);
      if (moduleRef.current === m) notify.error('The factory patches of Surge could not be loaded. The editor works without them.');
    }
  }, []);

  useEffect(() => { if (loaded) showWanted(); }, [loaded, knobs, patch, showWanted]);

  /** Stores turned knobs, by engine id. The store hands the values to the running synth. */
  const storeTurns = useCallback((turns: Record<string, number>) => {
    const m = moduleRef.current;
    const turned = { ...turns };
    // A switch, a type or a preset of the effect menu moves other values: the song must hold where they stand now
    if (m) {
      const read = (key: number) => m._surge_ui_get_param(paramIds.current.indexOf(key));
      const ids = Object.keys(turns).map(Number);
      // Another Airwindows effect gets its values at the next frame; handing the choice in again gives them now
      for (const id of ids) if (surgeAirwindowsType(id, read) !== undefined) m._surge_ui_set_param(paramIds.current.indexOf(id), read(id));
      const now = readAll(m, paramIds.current);
      const moved = ids.flatMap((id) => [...surgeResetValues(id, read), ...(SURGE_KEPT_VALUES[id] ?? [])]);
      for (const key of paramIds.current) if (key >= 0 && !(key in turns) && (now[key] !== seen.current[key] || moved.includes(key))) turned[key] = now[key];
      seen.current = now;
    }
    Object.assign(held.current, turned);
    wanted.current = { ...wanted.current, ...turned }; // an effect of the render before this turn must not take it back
    const store = useInstrumentStore.getState();
    const instrument = store.instruments.find((i) => i.id === instrumentId);
    if (!instrument) {
      for (const [id, value] of Object.entries(turns)) onParamChangeRef.current?.(id, value);
      return;
    }
    const stored = (instrument.parameters ?? {}) as PatchEdits;
    store.updateInstrument(instrument.id, { parameters: { knobs: { ...stored.knobs, ...turned } } });
  }, [instrumentId]);

  /** After an input: stores what the editor changed without reporting it. A modulation, a macro, tempo sync, a step
   *  sequence, a wavetable and the undo of those are no parameters: the song then holds the whole patch of the editor. */
  const storeRest = useCallback((m: SurgeUIModule) => {
    const store = useInstrumentStore.getState();
    const instrument = store.instruments.find((i) => i.id === instrumentId);
    if (!instrument) return;
    const length = m._surge_ui_take_patch();
    if (length) {
      const start = m._surge_ui_patch_data();
      const file = bytesToBase64(m.HEAPU8.slice(start, start + length));
      heldPatch.current = wantedPatch.current = file; // the editor holds it already
      wanted.current = {};
      readValues(m);
      seen.current = { ...held.current };
      store.updateInstrument(instrument.id, { parameters: { [SURGE_PATCH_PARAM_KEY]: file } as unknown as InstrumentConfig['parameters'] });
      return;
    }
    const now = readAll(m, paramIds.current);
    const unreported = paramIds.current.find((id) => id >= 0 && now[id] !== seen.current[id]);
    if (unreported !== undefined) storeTurns({ [unreported]: now[unreported] });
  }, [instrumentId, readValues, storeTurns]);

  const canvasCoords = useCallback(
    (canvas: HTMLCanvasElement, e: MouseEvent | React.MouseEvent): [number, number] => {
      const rect = canvas.getBoundingClientRect();
      const scaleX = canvas.width / rect.width;
      const scaleY = canvas.height / rect.height;
      return [
        Math.floor((e.clientX - rect.left) * scaleX),
        Math.floor((e.clientY - rect.top) * scaleY),
      ];
    },
    []
  );

  const getModifiers = useCallback((e: MouseEvent | KeyboardEvent): number => {
    const buttons = 'buttons' in e ? e.buttons : 0;
    let mods = 0;
    if (e.shiftKey) mods |= 1;
    if (e.ctrlKey) mods |= 2;
    if (e.altKey) mods |= 4;
    if (e.metaKey) mods |= 8;
    if (buttons & 1) mods |= 16;
    if (buttons & 2) mods |= 32; // right button: opens the menu of the control under the pointer
    return mods;
  }, []);

  useEffect(() => {
    let cancelled = false;
    let rafId = 0;
    const eventCleanups: (() => void)[] = [];

    const init = async () => {
      try {
        const factory = await new Promise<
          (opts: Record<string, unknown>) => Promise<SurgeUIModule>
        >((resolve, reject) => {
          // eslint-disable-next-line @typescript-eslint/no-explicit-any
          const existing = (window as any).createSurgeUI;
          if (typeof existing === 'function') {
            resolve(existing);
            return;
          }

          const script = document.createElement('script');
          script.src = '/surge/SurgeUI.js';
          script.onload = () => {
            // eslint-disable-next-line @typescript-eslint/no-explicit-any
            const fn = (window as any).createSurgeUI;
            if (typeof fn === 'function') {
              resolve(fn);
            } else {
              reject(new Error('createSurgeUI not found on window'));
            }
          };
          script.onerror = () => reject(new Error('Failed to load SurgeUI.js'));
          document.head.appendChild(script);
        });

        if (cancelled) return;

        const m = await factory({
          onAbort: (what: string) => {
            console.error('[SurgeHardwareUI] WASM abort:', what);
          },
        });
        if (cancelled) {
          m._surge_ui_shutdown();
          return;
        }

        moduleRef.current = m;
        shownLook.current = '';
        m._surge_ui_init();
        paramIds.current = (window as unknown as { _surgeParamIds?: number[] })._surgeParamIds ?? [];
        heldPatch.current = undefined;
        readValues(m);
        showWanted();
        m._surge_ui_take_patch(); // the state later edits are compared with

        let w = m._surge_ui_get_width();
        let h = m._surge_ui_get_height();

        const canvas = canvasRef.current;
        if (!canvas) return;

        canvas.width = w;
        canvas.height = h;

        const updateCanvasCSS = () => {
          const container = containerRef.current;
          if (!container || !canvas) return;
          const cw = container.clientWidth;
          const ch = container.clientHeight;
          const s = Math.min(cw / w, ch / h);
          canvas.style.width = `${Math.floor(w * s)}px`;
          canvas.style.height = `${Math.floor(h * s)}px`;
        };
        updateCanvasCSS();

        const ro = new ResizeObserver(updateCanvasCSS);
        if (containerRef.current) ro.observe(containerRef.current);
        eventCleanups.push(() => ro.disconnect());

        const ctx = canvas.getContext('2d');
        if (!ctx) return;
        let imgData = ctx.createImageData(w, h);
        // Only changes are drawn, so a picture the graphics card lost has to be put back whole
        const onRestored = () => ctx.putImageData(imgData, 0, 0);
        canvas.addEventListener('contextrestored', onRestored);
        eventCleanups.push(() => canvas.removeEventListener('contextrestored', onRestored));

        // The mouse and the knobs report more often than the screen shows: one move and one store write per frame.
        let move: PointerEvent | null = null;
        const flushMove = () => {
          if (!move) return;
          const [cx, cy] = canvasCoords(canvas, move);
          m._surge_ui_on_mouse_move(cx, cy, getModifiers(move));
          move = null;
        };
        let turns: Record<string, number> = {};
        const flushTurns = () => {
          const due = turns;
          turns = {};
          if (Object.keys(due).length) storeTurns(due);
        };

        // An edit is complete a moment after the last input: Surge finishes some of it in its next frames.
        let pressed = false;
        let settling = 0;
        const settle = () => { settling = 0; flushTurns(); storeRest(m); };
        const settleSoon = () => {
          clearTimeout(settling);
          settling = window.setTimeout(settle, 250);
        };
        eventCleanups.push(() => {
          flushMove();
          if (!settling && !pressed) return flushTurns();
          clearTimeout(settling);
          settle();
        });

        // Keys go to the editor only while one of its text fields or menus is open; the mark keeps the tracker's
        // window handlers off them. Every other key stays a note or a command of the app.
        const markKeys = () => canvas.toggleAttribute('data-captures-typing', !!m._surge_ui_wants_keys());
        const onKeyDown = (e: KeyboardEvent) => {
          if (!m._surge_ui_wants_keys()) return;
          e.stopPropagation();
          flushMove();
          const used = m.ccall('surge_ui_on_key', 'number', ['string', 'number'], [e.key, getModifiers(e)]);
          flushTurns();
          if (!used) return;
          e.preventDefault();
          settleSoon();
        };
        const onPointerEnter = () => {
          if (m._surge_ui_wants_keys() && !isTextEntryTarget(canvas.ownerDocument.activeElement)) canvas.focus({ preventScroll: true });
        };
        canvas.addEventListener('keydown', onKeyDown);
        canvas.addEventListener('pointerenter', onPointerEnter);
        eventCleanups.push(
          () => canvas.removeEventListener('keydown', onKeyDown),
          () => canvas.removeEventListener('pointerenter', onPointerEnter)
        );

        const onPointerDown = (e: PointerEvent) => {
          e.preventDefault();
          pressed = true;
          canvas.focus();
          flushMove();
          const [cx, cy] = canvasCoords(canvas, e);
          m._surge_ui_on_mouse_down(cx, cy, getModifiers(e));
          flushTurns();
        };
        const onPointerUp = (e: PointerEvent) => {
          flushMove();
          const [cx, cy] = canvasCoords(canvas, e);
          m._surge_ui_on_mouse_up(cx, cy, getModifiers(e));
          flushTurns();
          if (pressed) settleSoon();
          pressed = false;
        };
        const onPointerMove = (e: PointerEvent) => { move = e; };
        const onWheel = (e: WheelEvent) => {
          e.preventDefault();
          flushMove();
          const [cx, cy] = canvasCoords(canvas, e);
          m._surge_ui_on_mouse_wheel(cx, cy, e.deltaX, e.deltaY);
          flushTurns();
          settleSoon();
        };

        canvas.style.touchAction = 'none';
        // The right button belongs to Surge's own menus, not to the browser's.
        const noBrowserMenu = (e: Event) => e.preventDefault();
        canvas.addEventListener('contextmenu', noBrowserMenu);
        eventCleanups.push(() => canvas.removeEventListener('contextmenu', noBrowserMenu));
        canvas.addEventListener('pointerdown', onPointerDown);
        document.addEventListener('pointerup', onPointerUp);
        document.addEventListener('pointercancel', onPointerUp);
        document.addEventListener('pointermove', onPointerMove);
        canvas.addEventListener('wheel', onWheel, { passive: false });

        eventCleanups.push(
          () => canvas.removeEventListener('pointerdown', onPointerDown),
          () => document.removeEventListener('pointerup', onPointerUp),
          () => document.removeEventListener('pointercancel', onPointerUp),
          () => document.removeEventListener('pointermove', onPointerMove),
          () => canvas.removeEventListener('wheel', onWheel)
        );

        // Parameter callback: WASM UI knob -> the instrument. A macro has no engine id: storeRest puts it in the patch.
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        (window as any)._surgeUIParamCallback = (paramIndex: number, normalizedValue: number) => {
          const id = paramIds.current[paramIndex] ?? -1;
          if (id >= 0) turns[id] = normalizedValue;
        };
        eventCleanups.push(() => {
          // eslint-disable-next-line @typescript-eslint/no-explicit-any
          delete (window as any)._surgeUIParamCallback;
        });

        setLoaded(true);
        void showLook();
        void fillPatchBrowser(m);

        const renderLoop = () => {
          if (cancelled) return;
          rafId = requestAnimationFrame(renderLoop);
          flushMove();
          const box = m._surge_ui_tick();
          markKeys();
          // A look has a window size of its own
          if (m._surge_ui_get_width() !== w || m._surge_ui_get_height() !== h) {
            canvas.width = w = m._surge_ui_get_width();
            canvas.height = h = m._surge_ui_get_height();
            imgData = ctx.createImageData(w, h);
            updateCanvasCSS();
          }
          if (box) blitFramebuffer(m, ctx, imgData, box);
          flushTurns();
        };
        rafId = requestAnimationFrame(renderLoop);
      } catch (err) {
        if (!cancelled) {
          console.error('[SurgeHardwareUI] Init failed:', err);
          setError(err instanceof Error ? err.message : String(err));
        }
      }
    };

    init();

    return () => {
      cancelled = true;
      if (rafId) cancelAnimationFrame(rafId);
      eventCleanups.forEach((fn) => fn());

      if (moduleRef.current) {
        moduleRef.current._surge_ui_shutdown();
        moduleRef.current = null;
      }
    };
  }, [canvasCoords, fillPatchBrowser, getModifiers, instrumentId, readValues, showLook, showWanted, storeRest, storeTurns]);

  if (error) {
    return (
      <div style={{ padding: 16, color: '#ff6666', fontFamily: 'monospace' }}>
        [SurgeHardwareUI] Error: {error}
      </div>
    );
  }

  return (
    <div
      ref={containerRef}
      style={{
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        background: '#1a1a1a',
        width: '100%',
        height: '100%',
        overflow: 'hidden',
      }}
    >
      {!loaded && (
        <div style={{ padding: 16, color: '#888', fontFamily: 'monospace' }}>
          Loading Surge XT hardware UI...
        </div>
      )}
      <canvas
        ref={canvasRef}
        tabIndex={0}
        style={{
          display: loaded ? 'block' : 'none',
          cursor: 'default',
        }}
      />
    </div>
  );
};

export default SurgeHardwareUI;
