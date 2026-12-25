/**
 * HelmHardwareUI — Full JUCE Helm editor rendered from WASM framebuffer
 *
 * Loads the Helm UI WASM module (compiled from the original JUCE plugin
 * editor with OpenGL visualizers stubbed out), renders to a pixel buffer,
 * and blits to an HTML canvas each frame.
 *
 * Pixel format: JUCE ARGB little-endian [B,G,R,A] → Canvas [R,G,B,A]
 */

import React, { useRef, useEffect, useState, useCallback } from 'react';
import { saveAs } from 'file-saver';
import { useInstrumentStore } from '@stores/useInstrumentStore';
import { HELM_PARAM_RANGES, HELM_UI_PARAM_NAMES } from '@/lib/presetImport/tables/helmParams';
import { buildHelmParameterUpdates, HELM_PARAMETER_ORDER, type HelmPresetFile } from '../../../lib/helmPresetLoader';
import { consumePendingPresetData } from '../../../lib/pendingPresetData';

interface HelmUIModule {
  _helm_ui_init: () => void;
  _helm_ui_init_scaled: (scale: number) => void;
  _helm_ui_tick: () => void;
  _helm_ui_get_fb: () => number;
  _helm_ui_get_width: () => number;
  _helm_ui_get_height: () => number;
  _helm_ui_on_mouse_down: (x: number, y: number, mods: number) => void;
  _helm_ui_on_mouse_up: (x: number, y: number, mods: number) => void;
  _helm_ui_on_mouse_move: (x: number, y: number, mods: number) => void;
  _helm_ui_on_mouse_wheel: (x: number, y: number, deltaX: number, deltaY: number) => void;
  _helm_ui_set_param: (paramId: number, value: number) => void;
  _helm_ui_get_param: (paramId: number) => number;
  _helm_ui_get_param_count: () => number;
  _helm_ui_get_program: () => number;
  _helm_ui_set_program: (p: number) => void;
  _helm_ui_get_program_count: () => number;
  _helm_ui_get_program_name: (p: number) => number;
  _helm_ui_take_bank: (bytes: number, length: number) => void;
  _helm_ui_shutdown: () => void;
  _malloc: (size: number) => number;
  _free: (ptr: number) => void;
  HEAPU8: Uint8Array;
  UTF8ToString: (ptr: number) => string;
}

function blitFramebuffer(
  mod: HelmUIModule,
  ctx: CanvasRenderingContext2D,
  imgData: ImageData,
  fbWidth: number,
  fbHeight: number
) {
  const fbPtr = mod._helm_ui_get_fb();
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

interface HelmHardwareUIProps {
  parameters?: Record<string, number>;
  onParamChange?: (key: string, value: number) => void;
  instrumentId?: number;
}

export const HelmHardwareUI: React.FC<HelmHardwareUIProps> = ({
  parameters,
  onParamChange,
  instrumentId,
}) => {
  const containerRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const moduleRef = useRef<HelmUIModule | null>(null);
  const [loaded, setLoaded] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const onParamChangeRef = useRef(onParamChange);
  onParamChangeRef.current = onParamChange;
  const storedParameters = useInstrumentStore((s) => s.instruments.find((i) => i.id === instrumentId)?.parameters);
  const shownParameters = (storedParameters ?? parameters) as Record<string, unknown> | undefined;

  // The UI shows what the instrument holds. It takes 0..1; the instrument and the engine hold Helm's own units.
  useEffect(() => {
    const m = moduleRef.current;
    if (!loaded || !m) return;
    HELM_UI_PARAM_NAMES.forEach((name, index) => {
      const [min, max, def] = HELM_PARAM_RANGES[name];
      const value = shownParameters?.[name];
      m._helm_ui_set_param(index, ((typeof value === 'number' ? value : def) - min) / (max - min));
    });
  }, [loaded, shownParameters]);

  /** Values in Helm's own units, by parameter name. The store saves them and hands them to the running synths. */
  const storeValues = useCallback((values: Record<string, number>) => {
    const store = useInstrumentStore.getState();
    if (instrumentId !== undefined && store.instruments.some((i) => i.id === instrumentId)) {
      store.updateInstrument(instrumentId, { parameters: values });
    } else {
      for (const [name, value] of Object.entries(values)) onParamChangeRef.current?.(name, value);
    }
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


  const applyHelmPreset = useCallback((preset: HelmPresetFile) => {
    storeValues(Object.fromEntries(
      buildHelmParameterUpdates(preset).map(({ paramId, value }) => [HELM_PARAMETER_ORDER[paramId], value]),
    ));
  }, [storeValues]);

  useEffect(() => {
    const handlePresetLoad = (event: Event) => {
      const presetEvent = event as CustomEvent<{ data?: HelmPresetFile }>;
      if (presetEvent.detail?.data) {
        applyHelmPreset(presetEvent.detail.data);
      }
    };

    window.addEventListener('devilbox:load-helm-preset', handlePresetLoad as EventListener);
    return () => {
      window.removeEventListener('devilbox:load-helm-preset', handlePresetLoad as EventListener);
    };
  }, [applyHelmPreset]);

  useEffect(() => {
    let cancelled = false;
    let rafId = 0;
    const eventCleanups: (() => void)[] = [];

    const init = async () => {
      try {
        const factory = await new Promise<
          (opts: Record<string, unknown>) => Promise<HelmUIModule>
        >((resolve, reject) => {
          // eslint-disable-next-line @typescript-eslint/no-explicit-any
          const existing = (window as any).createHelmUIModule;
          if (typeof existing === 'function') {
            resolve(existing);
            return;
          }

          const script = document.createElement('script');
          script.src = '/helm/HelmUI.js';
          script.onload = () => {
            // eslint-disable-next-line @typescript-eslint/no-explicit-any
            const fn = (window as any).createHelmUIModule;
            if (typeof fn === 'function') {
              resolve(fn);
            } else {
              reject(new Error('createHelmUIModule not found on window'));
            }
          };
          script.onerror = () => reject(new Error('Failed to load HelmUI.js'));
          document.head.appendChild(script);
        });

        if (cancelled) return;

        const m = await factory({
          onAbort: (what: string) => {
            console.error('[HelmHardwareUI] WASM abort:', what);
          },
        });
        if (cancelled) {
          m._helm_ui_shutdown();
          return;
        }

        moduleRef.current = m;
        m._helm_ui_init();

        // Check for pending preset data from Library browser
        const pendingData = consumePendingPresetData('helm');
        if (pendingData) {
          applyHelmPreset(pendingData as HelmPresetFile);
        }

        const w = m._helm_ui_get_width();
        const h = m._helm_ui_get_height();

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
          m._helm_ui_on_mouse_down(cx, cy, getModifiers(e));
        };
        const onPointerUp = (e: PointerEvent) => {
          const [cx, cy] = canvasCoords(canvas, e);
          m._helm_ui_on_mouse_up(cx, cy, getModifiers(e));
        };
        const onPointerMove = (e: PointerEvent) => {
          const [cx, cy] = canvasCoords(canvas, e);
          m._helm_ui_on_mouse_move(cx, cy, getModifiers(e));
        };
        const onWheel = (e: WheelEvent) => {
          e.preventDefault();
          const [cx, cy] = canvasCoords(canvas, e);
          m._helm_ui_on_mouse_wheel(cx, cy, e.deltaX, e.deltaY);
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

        // Parameter callback: WASM UI knob -> the instrument
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        (window as any)._helmUIParamCallback = (paramIndex: number, normalizedValue: number) => {
          const name = HELM_UI_PARAM_NAMES[paramIndex];
          if (!name) return;
          const [min, max] = HELM_PARAM_RANGES[name];
          // The UI hands over a 32-bit float: without the rounding a switch position arrives as 2.9999999.
          storeValues({ [name]: Number((min + normalizedValue * (max - min)).toFixed(5)) });
        };
        eventCleanups.push(() => {
          // eslint-disable-next-line @typescript-eslint/no-explicit-any
          delete (window as any)._helmUIParamCallback;
        });

        // Export and Import buttons: a download, and the file picker of the page.
        const files = window as Window & {
          _helmUIExportCallback?: (name: string, bytes: Uint8Array<ArrayBuffer>) => void;
          _helmUIImportCallback?: () => void;
        };
        const giveBank = (bytes: Uint8Array) => {
          if (cancelled) return;
          const ptr = m._malloc(bytes.length);
          m.HEAPU8.set(bytes, ptr);
          m._helm_ui_take_bank(ptr, bytes.length);
          m._free(ptr);
        };
        files._helmUIExportCallback = (name, bytes) => saveAs(new Blob([bytes]), name);
        files._helmUIImportCallback = () => {
          const input = document.createElement('input');
          input.type = 'file';
          input.accept = '.helmbank';
          const none = new Uint8Array(0);
          input.onchange = () => {
            const file = input.files?.[0];
            if (!file) return giveBank(none);
            file.arrayBuffer().then((data) => giveBank(new Uint8Array(data)), () => giveBank(none));
          };
          input.oncancel = () => giveBank(none);
          input.click();
        };
        eventCleanups.push(() => {
          delete files._helmUIExportCallback;
          delete files._helmUIImportCallback;
        });

        setLoaded(true);

        let lastFrameTime = 0;
        const FRAME_INTERVAL = 1000 / 30;
        const renderLoop = (now: number) => {
          if (cancelled) return;
          rafId = requestAnimationFrame(renderLoop);
          if (now - lastFrameTime < FRAME_INTERVAL) return;
          lastFrameTime = now;
          if (m._helm_ui_tick) m._helm_ui_tick();
          blitFramebuffer(m, ctx, imgData, w, h);
        };
        rafId = requestAnimationFrame(renderLoop);
      } catch (err) {
        if (!cancelled) {
          console.error('[HelmHardwareUI] Init failed:', err);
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
        moduleRef.current._helm_ui_shutdown();
        moduleRef.current = null;
      }
    };
  }, [canvasCoords, getModifiers, instrumentId, applyHelmPreset, storeValues]);

  if (error) {
    return (
      <div style={{ padding: 16, color: '#ff6666', fontFamily: 'monospace' }}>
        [HelmHardwareUI] Error: {error}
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
          Loading Helm hardware UI...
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

export default HelmHardwareUI;
