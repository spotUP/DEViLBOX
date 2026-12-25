/**
 * SurgeHardwareUI — Full JUCE Surge XT editor rendered from WASM framebuffer
 *
 * Loads the Surge XT UI WASM module (compiled from the original JUCE plugin
 * editor with full DSP engine), renders to a pixel buffer, and blits to an
 * HTML canvas each frame.
 *
 * Pixel format: JUCE ARGB little-endian [B,G,R,A] → Canvas [R,G,B,A]
 */

import React, { useRef, useEffect, useState, useCallback } from 'react';
import { useInstrumentStore } from '@stores/useInstrumentStore';
import type { PatchEdits } from '@engine/vstbridge/patchKnobs';
import { SURGE_PATCH_PARAM_KEY } from '@engine/vstbridge/surgePreset';
import { dx7SysexFromBase64 as base64ToBytes } from '@engine/dx7/dx7sysex';

interface SurgeUIModule {
  _surge_ui_init: () => void;
  _surge_ui_init_scaled: (scale: number) => void;
  _surge_ui_tick: () => void;
  _surge_ui_get_fb: () => number;
  _surge_ui_get_width: () => number;
  _surge_ui_get_height: () => number;
  _surge_ui_on_mouse_down: (x: number, y: number, mods: number) => void;
  _surge_ui_on_mouse_up: (x: number, y: number, mods: number) => void;
  _surge_ui_on_mouse_move: (x: number, y: number, mods: number) => void;
  _surge_ui_on_mouse_wheel: (x: number, y: number, deltaX: number, deltaY: number) => void;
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

function blitFramebuffer(
  mod: SurgeUIModule,
  ctx: CanvasRenderingContext2D,
  imgData: ImageData,
  fbWidth: number,
  fbHeight: number
) {
  const fbPtr = mod._surge_ui_get_fb();
  if (!fbPtr) return;

  const totalPixels = fbWidth * fbHeight;
  const src = mod.HEAPU8.subarray(fbPtr, fbPtr + totalPixels * 4);
  const dst = imgData.data;

  for (let i = 0; i < totalPixels; i++) {
    const off = i * 4;
    dst[off] = src[off + 2];     // R ← B
    dst[off + 1] = src[off + 1]; // G ← G
    dst[off + 2] = src[off];     // B ← R
    dst[off + 3] = 255;          // A
  }
  ctx.putImageData(imgData, 0, 0);
}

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

  const readValues = useCallback((m: SurgeUIModule) => {
    startValues.current = Object.fromEntries(paramIds.current.map((id, index) => [id, m._surge_ui_get_param(index)]));
    held.current = { ...startValues.current };
  }, []);

  /** Hands the editor the patch and every value it does not show yet; a knob no longer stored goes back to the patch. */
  const showWanted = useCallback(() => {
    const m = moduleRef.current;
    if (!m) return;
    if (heldPatch.current !== wantedPatch.current) {
      heldPatch.current = wantedPatch.current;
      const bytes = base64ToBytes(wantedPatch.current ?? '');
      const ptr = m._malloc(bytes.length);
      m.HEAPU8.set(bytes, ptr);
      m._surge_ui_load_patch(ptr, bytes.length);
      m._free(ptr);
      readValues(m);
    }
    paramIds.current.forEach((id, index) => {
      if (id < 0) return;
      const value = wanted.current[id] ?? startValues.current[id];
      if (held.current[id] === value) return;
      held.current[id] = value;
      m._surge_ui_set_param(index, value);
    });
  }, [readValues]);

  useEffect(() => { if (loaded) showWanted(); }, [loaded, knobs, patch, showWanted]);

  /** The store hands the value to the running synth. */
  const storeTurn = useCallback((id: number, value: number) => {
    held.current[id] = value;
    wanted.current = { ...wanted.current, [id]: value }; // an effect of the render before this turn must not take it back
    const store = useInstrumentStore.getState();
    const instrument = store.instruments.find((i) => i.id === instrumentId);
    if (!instrument) {
      onParamChangeRef.current?.(String(id), value);
      return;
    }
    const stored = (instrument.parameters ?? {}) as PatchEdits;
    store.updateInstrument(instrument.id, { parameters: { knobs: { ...stored.knobs, [id]: value } } });
  }, [instrumentId]);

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

  const getModifiers = useCallback((e: MouseEvent | React.MouseEvent): number => {
    let mods = 0;
    if (e.shiftKey) mods |= 1;
    if (e.ctrlKey) mods |= 2;
    if (e.altKey) mods |= 4;
    if (e.metaKey) mods |= 8;
    if (e.buttons & 1) mods |= 16;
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
        m._surge_ui_init();
        paramIds.current = (window as unknown as { _surgeParamIds?: number[] })._surgeParamIds ?? [];
        heldPatch.current = undefined;
        readValues(m);
        showWanted();

        const w = m._surge_ui_get_width();
        const h = m._surge_ui_get_height();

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
        const imgData = ctx.createImageData(w, h);

        const onPointerDown = (e: PointerEvent) => {
          e.preventDefault();
          canvas.focus();
          const [cx, cy] = canvasCoords(canvas, e);
          m._surge_ui_on_mouse_down(cx, cy, getModifiers(e));
        };
        const onPointerUp = (e: PointerEvent) => {
          const [cx, cy] = canvasCoords(canvas, e);
          m._surge_ui_on_mouse_up(cx, cy, getModifiers(e));
        };
        const onPointerMove = (e: PointerEvent) => {
          const [cx, cy] = canvasCoords(canvas, e);
          m._surge_ui_on_mouse_move(cx, cy, getModifiers(e));
        };
        const onWheel = (e: WheelEvent) => {
          e.preventDefault();
          const [cx, cy] = canvasCoords(canvas, e);
          m._surge_ui_on_mouse_wheel(cx, cy, e.deltaX, e.deltaY);
        };

        canvas.style.touchAction = 'none';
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

        // Parameter callback: WASM UI knob -> the instrument. A macro has no engine id: the engine cannot take it.
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        (window as any)._surgeUIParamCallback = (paramIndex: number, normalizedValue: number) => {
          const id = paramIds.current[paramIndex] ?? -1;
          if (id >= 0) storeTurn(id, normalizedValue);
        };
        eventCleanups.push(() => {
          // eslint-disable-next-line @typescript-eslint/no-explicit-any
          delete (window as any)._surgeUIParamCallback;
        });

        setLoaded(true);

        let lastFrameTime = 0;
        const FRAME_INTERVAL = 1000 / 30;
        const renderLoop = (now: number) => {
          if (cancelled) return;
          rafId = requestAnimationFrame(renderLoop);
          if (now - lastFrameTime < FRAME_INTERVAL) return;
          lastFrameTime = now;
          if (m._surge_ui_tick) m._surge_ui_tick();
          blitFramebuffer(m, ctx, imgData, w, h);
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
  }, [canvasCoords, getModifiers, instrumentId, readValues, showWanted, storeTurn]);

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
