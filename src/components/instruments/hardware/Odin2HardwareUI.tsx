/**
 * Odin2HardwareUI — Full JUCE Odin2 editor rendered from WASM framebuffer
 *
 * Loads the Odin2 UI WASM module (compiled from the original JUCE plugin
 * editor with knob/slider controls, oscillator panels, filter section,
 * mod matrix, patch browser, and arpeggiator),
 * renders to a pixel buffer, and blits to an HTML canvas each frame.
 *
 * The WASM UI reports a turned knob as 0..1 through window._odin2UIParamCallback. It is stored in real units in
 * parameters.knobs, where the drawn panel (Odin2Controls) keeps it too; the store hands it to the running synth.
 * A changed type, wave or routing comes through window._odin2UISelectorCallback and is stored in parameters.selectors.
 *
 * Pixel format: JUCE ARGB little-endian [B,G,R,A] → Canvas [R,G,B,A]
 */

import React, { useRef, useEffect, useState, useCallback } from 'react';
import { getToneEngine } from '../../../engine/ToneEngine';
import { useInstrumentStore } from '@stores/useInstrumentStore';
import { PATCH_KEYS, patchFileValues, storedPatchBytes, type PatchEdits, type PatchValues } from '@engine/vstbridge/patchKnobs';
import { ODIN2_PARAM_TABLE } from '@engine/vstbridge/odin2ParamTable';
import { odin2ShownValues, odin2ToNormalized, odin2ToUnits } from '@engine/vstbridge/odin2Units';

interface Odin2UIModule {
  _odin2_ui_init: () => void;
  _odin2_ui_init_scaled: (scale: number) => void;
  _odin2_ui_tick: () => void;
  _odin2_ui_get_fb: () => number;
  _odin2_ui_get_width: () => number;
  _odin2_ui_get_height: () => number;
  _odin2_ui_on_mouse_down: (x: number, y: number, mods: number) => void;
  _odin2_ui_on_mouse_up: (x: number, y: number, mods: number) => void;
  _odin2_ui_on_mouse_move: (x: number, y: number, mods: number) => void;
  _odin2_ui_on_mouse_wheel: (x: number, y: number, deltaX: number, deltaY: number) => void;
  _odin2_ui_set_param: (paramId: number, value: number) => void;
  _odin2_ui_get_param: (paramId: number) => number;
  _odin2_ui_get_param_count: () => number;
  _odin2_ui_shutdown: () => void;
  ccall: (name: string, returns: string, types: string[], args: (string | number)[]) => number;
  _malloc: (size: number) => number;
  _free: (ptr: number) => void;
  HEAPU8: Uint8Array;
}

function blitFramebuffer(
  mod: Odin2UIModule,
  ctx: CanvasRenderingContext2D,
  imgData: ImageData,
  fbWidth: number,
  fbHeight: number
) {
  const fbPtr = mod._odin2_ui_get_fb();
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

const NO_PATCH: PatchValues = { params: {}, selectors: {} };

interface Odin2HardwareUIProps {
  parameters?: Record<string, number>;
  onParamChange?: (key: string, value: number) => void;
  instrumentId?: number;
}

export const Odin2HardwareUI: React.FC<Odin2HardwareUIProps> = ({
  parameters,
  onParamChange,
  instrumentId,
}) => {
  const containerRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const moduleRef = useRef<Odin2UIModule | null>(null);
  const [loaded, setLoaded] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const onParamChangeRef = useRef(onParamChange);
  onParamChangeRef.current = onParamChange;
  const storedParameters = useInstrumentStore((s) => s.instruments.find((i) => i.id === instrumentId)?.parameters);
  const shownParameters = (storedParameters ?? parameters ?? {}) as Record<string, unknown> & PatchEdits;

  // The patch file is read once per patch, not per knob turn. Null: not read yet.
  const [patch, setPatch] = useState<PatchValues | null>(null);
  useEffect(() => {
    let cancelled = false;
    storedPatchBytes('Odin2', shownParameters)
      .then((bytes) => (bytes ? patchFileValues('Odin2', bytes) : NO_PATCH))
      .catch((err: unknown) => { console.warn('[Odin2HardwareUI] patch values not read:', err); return NO_PATCH; })
      .then((values) => { if (!cancelled) setPatch(values); });
    return () => { cancelled = true; };
  }, [instrumentId, ...PATCH_KEYS.map((key) => shownParameters[key])]); // eslint-disable-line react-hooks/exhaustive-deps

  const patchRead = patch !== null;
  const { knobs, selectors } = shownParameters;
  const wanted = useRef<Record<string, number>>({});
  wanted.current = odin2ShownValues(knobs, patch?.params ?? {});
  const wantedSelectors = useRef<Record<string, number>>({});
  wantedSelectors.current = { ...patch?.selectors, ...selectors };
  /** What the editor shows: the values handed to it plus the turns made on it. */
  const held = useRef<Record<string, number>>({});
  const heldSelectors = useRef<Record<string, number>>({});
  /** Read from the module at init: its parameter names by index, and the selectors of a new Odin2. */
  const paramNames = useRef<string[]>([]);
  const startSelectors = useRef<Record<string, number>>({});

  /** Hands the editor every value it does not show yet. */
  const showWanted = useCallback(() => {
    const m = moduleRef.current;
    if (!m) return;
    paramNames.current.forEach((name, index) => {
      if (!(name in ODIN2_PARAM_TABLE) || held.current[name] === wanted.current[name]) return;
      held.current[name] = wanted.current[name];
      m._odin2_ui_set_param(index, odin2ToNormalized(name, wanted.current[name]));
    });
    for (const [key, value] of Object.entries({ ...startSelectors.current, ...wantedSelectors.current })) {
      if (key.endsWith('_selected') || heldSelectors.current[key] === value) continue;
      heldSelectors.current[key] = value;
      const taken = m.ccall('odin2_ui_set_selector', 'number', ['string', 'string', 'number'], [...key.split('.'), value]);
      if (!taken) console.warn(`[Odin2HardwareUI] the editor has no selector ${key}`);
    }
  }, []);

  useEffect(() => { if (loaded) showWanted(); }, [loaded, knobs, selectors, patch, showWanted]);

  /** A knob in real units by engine parameter name, or a selector by "tree.property". */
  const storeEdit = useCallback((group: 'knobs' | 'selectors', name: string, value: number) => {
    (group === 'knobs' ? held : heldSelectors).current[name] = value;
    const shown = group === 'knobs' ? wanted : wantedSelectors;
    shown.current = { ...shown.current, [name]: value }; // an effect of the render before this turn must not take it back
    const store = useInstrumentStore.getState();
    const instrument = store.instruments.find((i) => i.id === instrumentId);
    if (!instrument) {
      onParamChangeRef.current?.(name, value);
      return;
    }
    const stored = (instrument.parameters ?? {}) as PatchEdits;
    store.updateInstrument(instrument.id, { parameters: { [group]: { ...stored[group], [name]: value } } });
  }, [instrumentId]);

  const fbWidthRef = useRef(1200);
  const fbHeightRef = useRef(924);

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
    if (!patchRead) return;
    let cancelled = false;
    let rafId = 0;
    const eventCleanups: (() => void)[] = [];

    const init = async () => {
      try {
        const factory = await new Promise<
          (opts: Record<string, unknown>) => Promise<Odin2UIModule>
        >((resolve, reject) => {
          // eslint-disable-next-line @typescript-eslint/no-explicit-any
          const existing = (window as any).createOdin2UIModule;
          if (typeof existing === 'function') {
            resolve(existing);
            return;
          }

          const script = document.createElement('script');
          script.src = '/odin2/Odin2UI.js';
          script.onload = () => {
            // eslint-disable-next-line @typescript-eslint/no-explicit-any
            const fn = (window as any).createOdin2UIModule;
            if (typeof fn === 'function') {
              resolve(fn);
            } else {
              reject(new Error('createOdin2UIModule not found on window'));
            }
          };
          script.onerror = () => reject(new Error('Failed to load Odin2UI.js'));
          document.head.appendChild(script);
        });

        if (cancelled) return;

        const m = await factory({
          onAbort: (what: string) => {
            console.error('[Odin2HardwareUI] WASM abort:', what);
          },
        });
        if (cancelled) {
          m._odin2_ui_shutdown();
          return;
        }

        moduleRef.current = m;

        // Yield to browser before heavy WASM init (Odin2 loads/scales 1248 PNG assets)
        await new Promise(resolve => setTimeout(resolve, 50));
        if (cancelled) {
          m._odin2_ui_shutdown();
          return;
        }

        m._odin2_ui_init();
        const published = window as unknown as { _odin2ParamIds?: string[]; _odin2UISelectors?: Record<string, number> };
        paramNames.current = published._odin2ParamIds ?? [];
        startSelectors.current = published._odin2UISelectors ?? {};
        held.current = {};
        heldSelectors.current = {};
        showWanted();

        const w = m._odin2_ui_get_width();
        const h = m._odin2_ui_get_height();
        fbWidthRef.current = w;
        fbHeightRef.current = h;

        const canvas = canvasRef.current;
        if (!canvas) return;

        canvas.width = w;
        canvas.height = h;
        const nativeW = w;
        const nativeH = h;

        const updateCanvasCSS = () => {
          const container = containerRef.current;
          if (!container) return;
          const cw = container.clientWidth;
          const ch = container.clientHeight;
          const s = Math.min(cw / nativeW, ch / nativeH);
          canvas.style.width = `${Math.floor(nativeW * s)}px`;
          canvas.style.height = `${Math.floor(nativeH * s)}px`;
        };
        updateCanvasCSS();

        const ro = new ResizeObserver(updateCanvasCSS);
        if (containerRef.current) ro.observe(containerRef.current);
        eventCleanups.push(() => ro.disconnect());

        const ctx = canvas.getContext('2d');
        if (!ctx) return;
        const imgData = ctx.createImageData(w, h);

        // Mouse event handlers
        const onPointerDown = (e: PointerEvent) => {
          e.preventDefault();
          canvas.focus();
          const [cx, cy] = canvasCoords(canvas, e);
          m._odin2_ui_on_mouse_down(cx, cy, getModifiers(e));
        };

        const onPointerUp = (e: PointerEvent) => {
          const [cx, cy] = canvasCoords(canvas, e);
          m._odin2_ui_on_mouse_up(cx, cy, getModifiers(e));
        };

        const onPointerMove = (e: PointerEvent) => {
          const [cx, cy] = canvasCoords(canvas, e);
          m._odin2_ui_on_mouse_move(cx, cy, getModifiers(e));
        };

        const onWheel = (e: WheelEvent) => {
          e.preventDefault();
          const [cx, cy] = canvasCoords(canvas, e);
          m._odin2_ui_on_mouse_wheel(cx, cy, e.deltaX, e.deltaY);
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
        (window as any)._odin2UIParamCallback = (paramIndex: number, normalizedValue: number) => {
          const name = paramNames.current[paramIndex];
          if (name in ODIN2_PARAM_TABLE) storeEdit('knobs', name, odin2ToUnits(name, normalizedValue));
        };
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        (window as any)._odin2UISelectorCallback = (tree: string, property: string, value: number) => {
          // "..._selected" is the open tab of the editor, not a part of the sound.
          if (!property.endsWith('_selected')) storeEdit('selectors', `${tree}.${property}`, value);
        };

        eventCleanups.push(() => {
          // eslint-disable-next-line @typescript-eslint/no-explicit-any
          delete (window as any)._odin2UIParamCallback;
          // eslint-disable-next-line @typescript-eslint/no-explicit-any
          delete (window as any)._odin2UISelectorCallback;
        });

        setLoaded(true);

        // rAF render loop — throttled to 30fps
        let lastFrameTime = 0;
        const FRAME_INTERVAL = 1000 / 30;
        const renderLoop = (now: number) => {
          if (cancelled) return;
          rafId = requestAnimationFrame(renderLoop);
          if (now - lastFrameTime < FRAME_INTERVAL) return;
          lastFrameTime = now;
          if (m._odin2_ui_tick) m._odin2_ui_tick();
          blitFramebuffer(m, ctx, imgData, w, h);
        };
        rafId = requestAnimationFrame(renderLoop);
      } catch (err) {
        if (!cancelled) {
          console.error('[Odin2HardwareUI] Init failed:', err);
          setError(err instanceof Error ? err.message : String(err));
        }
      }
    };

    init();

    return () => {
      cancelled = true;
      if (rafId) cancelAnimationFrame(rafId);
      eventCleanups.forEach((fn) => fn());

      if (instrumentId) {
        try {
          const engine = getToneEngine();
          // eslint-disable-next-line @typescript-eslint/no-explicit-any
          const instruments = (engine as any).instruments as Map<number, any>;
          const key = (instrumentId << 16) | 0xFFFF;
          const synth = instruments?.get(key);
          if (synth?._worklet) {
            synth._worklet.port.postMessage({ type: 'allNotesOff' });
          }
        } catch { /* engine not ready */ }
      }

      if (moduleRef.current) {
        moduleRef.current._odin2_ui_shutdown();
        moduleRef.current = null;
      }
    };
  }, [canvasCoords, getModifiers, instrumentId, patchRead, showWanted, storeEdit]);

  if (error) {
    return (
      <div style={{ padding: 16, color: '#ff6666', fontFamily: 'monospace' }}>
        [Odin2HardwareUI] Error: {error}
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
          Loading Odin2 hardware UI...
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

export default Odin2HardwareUI;
