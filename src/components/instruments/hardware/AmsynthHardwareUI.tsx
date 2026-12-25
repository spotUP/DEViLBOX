/**
 * AmsynthHardwareUI — Skin-based JUCE UI rendered from WASM framebuffer
 *
 * Loads the amsynth UI WASM module (compiled from the original JUCE
 * ControlPanel with bitmap skins), renders to a pixel buffer, and blits
 * to an HTML canvas each frame. Same pattern as Monique/PT2/FT2 hardware UIs.
 *
 * Parameter changes in the WASM UI are stored in `instrument.amsynth`
 * via window._amsynthUIParamCallback; the store hands them to the synth.
 *
 * Pixel format: JUCE ARGB little-endian [B,G,R,A] → Canvas [R,G,B,A]
 */

import React, { useRef, useEffect, useState, useCallback } from 'react';
import { useInstrumentStore } from '@stores/useInstrumentStore';
import { DEFAULT_AMSYNTH } from '@engine/amsynth/AMSynthSynth';
import { AMSYNTH_PARAMS } from '@/lib/presetImport/tables/amsynthParams';

interface AmsynthUIModule {
  _amsynth_ui_init: () => void;
  _amsynth_ui_init_scaled: (scale: number) => void;
  _amsynth_ui_tick: () => void;
  _amsynth_ui_get_fb: () => number;
  _amsynth_ui_get_width: () => number;
  _amsynth_ui_get_height: () => number;
  _amsynth_ui_on_mouse_down: (x: number, y: number, mods: number) => void;
  _amsynth_ui_on_mouse_up: (x: number, y: number, mods: number) => void;
  _amsynth_ui_on_mouse_move: (x: number, y: number, mods: number) => void;
  _amsynth_ui_on_mouse_wheel: (x: number, y: number, deltaX: number, deltaY: number) => void;
  _amsynth_ui_set_param: (paramId: number, value: number) => void;
  _amsynth_ui_get_param: (paramId: number) => number;
  _amsynth_ui_get_param_count: () => number;
  _amsynth_ui_shutdown: () => void;
  _malloc: (size: number) => number;
  _free: (ptr: number) => void;
  HEAPU8: Uint8Array;
}

/** The stored amsynth values over the defaults, by config key. */
function amsynthValues(instrumentId: number | undefined): Record<string, number> {
  const stored = useInstrumentStore.getState().instruments.find((i) => i.id === instrumentId)?.amsynth;
  return { ...DEFAULT_AMSYNTH, ...stored } as unknown as Record<string, number>;
}

function blitFramebuffer(
  mod: AmsynthUIModule,
  ctx: CanvasRenderingContext2D,
  imgData: ImageData,
  fbWidth: number,
  fbHeight: number
) {
  const fbPtr = mod._amsynth_ui_get_fb();
  if (!fbPtr) return;

  const totalPixels = fbWidth * fbHeight;
  const src = mod.HEAPU8.subarray(fbPtr, fbPtr + totalPixels * 4);
  const dst = imgData.data;

  // BGRA → RGBA byte swap
  for (let i = 0; i < totalPixels; i++) {
    const off = i * 4;
    dst[off] = src[off + 2];     // R ← src[2]
    dst[off + 1] = src[off + 1]; // G ← src[1]
    dst[off + 2] = src[off];     // B ← src[0]
    dst[off + 3] = 255;          // A (always opaque)
  }
  ctx.putImageData(imgData, 0, 0);
}

interface AmsynthHardwareUIProps {
  parameters?: Record<string, number>;
  onParamChange?: (key: string, value: number) => void;
  instrumentId?: number;
}

export const AmsynthHardwareUI: React.FC<AmsynthHardwareUIProps> = ({
  onParamChange: _onParamChange,
  instrumentId,
}) => {
  const containerRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const moduleRef = useRef<AmsynthUIModule | null>(null);
  const [loaded, setLoaded] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const amsynthConfig = useInstrumentStore((s) => s.instruments.find((i) => i.id === instrumentId)?.amsynth);

  // The UI shows what the instrument holds. It takes 0..1; the instrument and the engine hold amsynth's own units.
  useEffect(() => {
    const m = moduleRef.current;
    if (!loaded || !m) return;
    const values = amsynthValues(instrumentId);
    AMSYNTH_PARAMS.forEach(([, key, min, max], index) => {
      m._amsynth_ui_set_param(index, (values[key] - min) / (max - min));
    });
  }, [loaded, amsynthConfig, instrumentId]);

  const fbWidthRef = useRef(600);
  const fbHeightRef = useRef(400);

  const canvasCoords = useCallback(
    (canvas: HTMLCanvasElement, e: MouseEvent | React.MouseEvent): [number, number] => {
      const rect = canvas.getBoundingClientRect();
      // Map CSS pixels → canvas backing pixels (DPR-scaled framebuffer coords)
      // WASM mouse handlers divide by g_scale internally to get component coords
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
        // Load factory via script tag (Emscripten MODULARIZE pattern, non-ES6)
        const factory = await new Promise<
          (opts: Record<string, unknown>) => Promise<AmsynthUIModule>
        >((resolve, reject) => {
          // eslint-disable-next-line @typescript-eslint/no-explicit-any
          const existing = (window as any).createAmsynthUIModule;
          if (typeof existing === 'function') {
            resolve(existing);
            return;
          }

          const script = document.createElement('script');
          script.src = '/amsynth/AmsynthUI.js';
          script.onload = () => {
            // eslint-disable-next-line @typescript-eslint/no-explicit-any
            const fn = (window as any).createAmsynthUIModule;
            if (typeof fn === 'function') {
              resolve(fn);
            } else {
              reject(new Error('createAmsynthUIModule not found on window'));
            }
          };
          script.onerror = () => reject(new Error('Failed to load AmsynthUI.js'));
          document.head.appendChild(script);
        });

        if (cancelled) return;

        const m = await factory({});
        if (cancelled) {
          m._amsynth_ui_shutdown();
          return;
        }

        moduleRef.current = m;

        // Initialize WASM at DPR scale for Retina-crisp rendering
        const dpr = window.devicePixelRatio || 1;
        if (m._amsynth_ui_init_scaled) {
          m._amsynth_ui_init_scaled(dpr);
        } else {
          m._amsynth_ui_init();
        }

        // WASM framebuffer is now at scaled resolution (e.g., 1200×800 at 2x)
        const w = m._amsynth_ui_get_width();
        const h = m._amsynth_ui_get_height();
        // Native skin size (before DPR scale) for coordinate mapping
        fbWidthRef.current = Math.round(w / dpr);
        fbHeightRef.current = Math.round(h / dpr);

        const canvas = canvasRef.current;
        if (!canvas) return;

        // Canvas backing = WASM framebuffer size (DPR-scaled)
        canvas.width = w;
        canvas.height = h;
        // CSS display = native skin size (logical pixels)
        const nativeW = fbWidthRef.current;
        const nativeH = fbHeightRef.current;

        // Display at native skin size (1:1 pixels) — no downscaling to avoid blur.
        // DPR backing ensures crispness on Retina; CSS size = logical native dimensions.
        canvas.style.width = `${nativeW}px`;
        canvas.style.height = `${nativeH}px`;
        canvas.style.imageRendering = 'auto';

        const ctx = canvas.getContext('2d');
        if (!ctx) return;
        const imgData = ctx.createImageData(w, h);

        // Mouse event handlers — track drag state to prevent parent scroll
        let isDragging = false;

        const onPointerDown = (e: PointerEvent) => {
          e.preventDefault();
          e.stopPropagation();
          isDragging = true;
          canvas.focus();
          const [cx, cy] = canvasCoords(canvas, e);
          m._amsynth_ui_on_mouse_down(cx, cy, getModifiers(e));
        };

        const onPointerUp = (e: PointerEvent) => {
          isDragging = false;
          const [cx, cy] = canvasCoords(canvas, e);
          m._amsynth_ui_on_mouse_up(cx, cy, getModifiers(e));
        };

        const onPointerMove = (e: PointerEvent) => {
          if (isDragging) {
            e.preventDefault();
            e.stopPropagation();
          }
          const [cx, cy] = canvasCoords(canvas, e);
          m._amsynth_ui_on_mouse_move(cx, cy, getModifiers(e));
        };

        const onWheel = (e: WheelEvent) => {
          e.preventDefault();
          const [cx, cy] = canvasCoords(canvas, e);
          m._amsynth_ui_on_mouse_wheel(cx, cy, e.deltaX, e.deltaY);
        };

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

        // Parameter callback: WASM UI knob -> the instrument
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        (window as any)._amsynthUIParamCallback = (paramId: number, normalizedValue: number) => {
          const param = AMSYNTH_PARAMS[paramId];
          if (!instrumentId || !param) return;
          const [, key, min, max, step] = param;
          const raw = min + normalizedValue * (max - min);
          const value = step ? min + Math.round((raw - min) / step) * step : raw;
          const values = amsynthValues(instrumentId);
          // Setting a value in the UI calls back with that value (as a 32-bit float): that is not a turn.
          if (Math.abs(value - values[key]) <= (max - min) * 1e-6) return;
          useInstrumentStore.getState().updateInstrument(instrumentId, { amsynth: { ...values, [key]: value } });
        };

        eventCleanups.push(() => {
          // eslint-disable-next-line @typescript-eslint/no-explicit-any
          delete (window as any)._amsynthUIParamCallback;
        });

        setLoaded(true);

        // rAF render loop
        const renderLoop = () => {
          if (cancelled) return;
          if (m._amsynth_ui_tick) m._amsynth_ui_tick();
          blitFramebuffer(m, ctx, imgData, w, h);
          rafId = requestAnimationFrame(renderLoop);
        };
        rafId = requestAnimationFrame(renderLoop);
      } catch (err) {
        if (!cancelled) {
          console.error('[AmsynthHardwareUI] Init failed:', err);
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
        moduleRef.current._amsynth_ui_shutdown();
        moduleRef.current = null;
      }
    };
  }, [canvasCoords, getModifiers, instrumentId]);

  if (error) {
    return (
      <div style={{ padding: 16, color: '#ff6666', fontFamily: 'monospace' }}>
        [AmsynthHardwareUI] Error: {error}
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
        flex: 1,
        minHeight: 0,
        overflow: 'auto',
        position: 'relative',
      }}
    >
      {!loaded && (
        <div style={{ padding: 16, color: '#888', fontFamily: 'monospace' }}>
          Loading amsynth hardware UI...
        </div>
      )}
      <canvas
        ref={canvasRef}
        tabIndex={0}
        style={{
          display: loaded ? 'block' : 'none',
          cursor: 'default',
          touchAction: 'none',
          userSelect: 'none',
        }}
      />
    </div>
  );
};

export default AmsynthHardwareUI;
