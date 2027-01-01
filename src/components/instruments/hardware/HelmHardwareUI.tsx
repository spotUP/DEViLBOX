/**
 * HelmHardwareUI — Full JUCE Helm editor rendered from WASM framebuffer
 *
 * Loads the Helm UI WASM module (compiled from the original JUCE plugin
 * editor with OpenGL visualizers stubbed out), renders to a pixel buffer,
 * and blits to an HTML canvas each frame.
 *
 * Pixel format: JUCE ARGB little-endian [B,G,R,A] → Canvas [R,G,B,A]
 */

import { wirePicturePointers } from './picturePointers';
import { hardwareCanvasScale, pictureDensity } from './hardwareCanvasScale';
import React, { useRef, useEffect, useState, useCallback } from 'react';
import { heldCanvasCoords } from './heldCanvasCoords';
import { saveAs } from 'file-saver';
import { useInstrumentStore } from '@stores/useInstrumentStore';
import type { InstrumentConfig } from '@typedefs/instrument';
import { HELM_PARAM_RANGES, HELM_UI_PARAM_NAMES } from '@/lib/presetImport/tables/helmParams';
import { helmPatchParameters } from '@/lib/presetImport/parsers/helm';
import { helmModulationAmounts, helmModulationLines } from '@/lib/helmPresetLoader';
import { asPresetStep, instrumentStep, wholePatchParameters } from '@/lib/presets/replacePreset';
import { applyLibraryPatch, parseLibraryPatch, patchLibraryFormat } from '@/lib/presetImport';
import { lastPickWins } from '@/lib/presets/patchLibrary';
import { notify } from '@stores/useNotificationStore';
import { FACTORY_PRESETS } from '@constants/factoryPresets';
import { consumePendingPresetData } from '../../../lib/pendingPresetData';
import { blitDirtyBox } from './blitDirtyBox';
import { usePluginKeys } from './usePanelKeys';

interface HelmUIModule {
  _helm_ui_init: () => void;
  _helm_ui_init_scaled: (scale: number) => void;
  /** Draws what changed. Points at the box of it as four int32 (x, y, width, height); 0: nothing changed. */
  _helm_ui_tick: () => number;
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
  ccall: (name: string, returns: null, types: string[], args: unknown[]) => void;
  HEAPU8: Uint8Array;
  UTF8ToString: (ptr: number) => string;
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
  usePluginKeys(instrumentId, '_helmUIMidiCallback');
  const containerRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const moduleRef = useRef<HelmUIModule | null>(null);
  const [loaded, setLoaded] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const onParamChangeRef = useRef(onParamChange);
  onParamChangeRef.current = onParamChange;
  const storedParameters = useInstrumentStore((s) => s.instruments.find((i) => i.id === instrumentId)?.parameters);
  const shownParameters = (storedParameters ?? parameters) as Record<string, unknown> | undefined;

  const shownName = useInstrumentStore((s) => s.instruments.find((i) => i.id === instrumentId)?.name);
  const shownRef = useRef(shownParameters);
  useEffect(() => { shownRef.current = shownParameters; }, [shownParameters]);
  /** From press to release the editor is ahead of the instrument: it is told the modulations again at the release. */
  const pressRef = useRef<{ endStep: () => void; modulated: boolean } | null>(null);

  /** The editor marks the modulations the instrument holds, and no other. */
  const showModulations = useCallback(() => {
    moduleRef.current?.ccall('helm_ui_set_modulations', null, ['string'], [helmModulationLines(shownRef.current)]);
  }, []);

  // The UI shows what the instrument holds. It takes 0..1; the instrument and the engine hold Helm's own units.
  useEffect(() => {
    const m = moduleRef.current;
    if (!loaded || !m) return;
    HELM_UI_PARAM_NAMES.forEach((name, index) => {
      const [min, max, def] = HELM_PARAM_RANGES[name];
      const value = shownParameters?.[name];
      m._helm_ui_set_param(index, ((typeof value === 'number' ? value : def) - min) / (max - min));
    });
    if (!pressRef.current) showModulations();
  }, [loaded, shownParameters, showModulations]);

  // The box of the patch name shows the name of the instrument's sound, after the values above are in
  useEffect(() => {
    if (loaded && shownName !== undefined) moduleRef.current?.ccall('helm_ui_set_patch_name', null, ['string'], [shownName]);
  }, [loaded, shownName]);

  /** Values in Helm's own units, by parameter name. The store saves them and hands them to the running synths. */
  const storeValues = useCallback((values: Record<string, number>) => {
    const store = useInstrumentStore.getState();
    if (instrumentId !== undefined && store.instruments.some((i) => i.id === instrumentId)) {
      store.updateInstrument(instrumentId, { parameters: values });
    } else {
      for (const [name, value] of Object.entries(values)) onParamChangeRef.current?.(name, value);
    }
  }, [instrumentId]);

  // The place of the canvas is kept from press to release: see heldCanvasCoords.ts.
  const [pointer] = useState(heldCanvasCoords);
  const canvasCoords = pointer.coords;

  const getModifiers = useCallback((e: MouseEvent | React.MouseEvent): number => {
    let mods = 0;
    if (e.shiftKey) mods |= 1;
    if (e.ctrlKey) mods |= 2;
    if (e.altKey) mods |= 4;
    if (e.metaKey) mods |= 8;
    if (e.buttons & 1) mods |= 16;
    if (e.buttons & 2) mods |= 32; // right button: "Clear Modulation" on a knob, "Disconnect" on a source button
    return mods;
  }, []);


  const applyHelmPreset = useCallback((preset: Record<string, unknown>) => {
    const { parameters: patch } = helmPatchParameters(preset);
    storeValues((instrumentId === undefined ? patch : wholePatchParameters(instrumentId, patch)) as Record<string, number>);
  }, [storeValues, instrumentId]);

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
        // Drawn finer where the picture is shown enlarged (pictureDensity)
        const density = pictureDensity(containerRef.current);
        m._helm_ui_init_scaled(density);

        // Check for pending preset data from Library browser
        const pendingData = consumePendingPresetData('helm');
        if (pendingData) {
          applyHelmPreset(pendingData as Record<string, unknown>);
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
          const nativeW = w / density, nativeH = h / density;
          const s = hardwareCanvasScale(container, nativeW, nativeH);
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

        const onPointerDown = (e: PointerEvent) => {
          e.preventDefault();
          canvas.focus({ preventScroll: true }); // a press must not scroll the editor away from under the finger
          pointer.hold(canvas);
          const [cx, cy] = canvasCoords(canvas, e);
          // A modulation set from this press to its release is one step of undo
          pressRef.current = { endStep: instrumentStep(instrumentId, (name) => `Modulation ${name}`), modulated: false };
          m._helm_ui_on_mouse_down(cx, cy, getModifiers(e));
        };
        const onPointerUp = (e: PointerEvent) => {
          const [cx, cy] = canvasCoords(canvas, e);
          pointer.letGo();
          m._helm_ui_on_mouse_up(cx, cy, getModifiers(e));
          const press = pressRef.current;
          pressRef.current = null;
          if (!press) return;
          if (press.modulated) press.endStep();
          showModulations();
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
        // The right button belongs to Helm's own menus, not to the browser's.
        const noBrowserMenu = (e: Event) => e.preventDefault();
        canvas.addEventListener('contextmenu', noBrowserMenu);
        eventCleanups.push(() => canvas.removeEventListener('contextmenu', noBrowserMenu));
        // One finger for the plugin, two for the frame around it (picturePointers)
        const unwirePointers = wirePicturePointers(canvas, { down: onPointerDown, move: onPointerMove, up: onPointerUp });
        canvas.addEventListener('wheel', onWheel, { passive: false });

        eventCleanups.push(
          unwirePointers,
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

        // Modulations set in the editor -> the instrument. A pick in a menu arrives after its click: a step of its own.
        const mods = window as Window & { _helmUIModulationCallback?: (lines: string) => void };
        mods._helmUIModulationCallback = (lines) => {
          const amounts = helmModulationAmounts(lines);
          if (!Object.keys(amounts).length) return;
          const press = pressRef.current;
          const endStep = press ? undefined : instrumentStep(instrumentId, (name) => `Modulation ${name}`);
          if (press) press.modulated = true;
          storeValues(amounts);
          endStep?.();
        };
        eventCleanups.push(() => { delete mods._helmUIModulationCallback; });

        // A patch picked in Helm's own browser (the arrows, the list behind BROWSE, "Load Init Patch") becomes the
        // sound of the instrument the way a pick in the preset list does: read by the Helm format, loaded into the
        // running synth, stored in place of the sound before, one step of undo. `text` is the .helm file; none: Init.
        const patches = window as Window & { _helmUIPatchCallback?: (name: string, text: string) => void };
        const pick = lastPickWins();
        const synthType = useInstrumentStore.getState().instruments.find((i) => i.id === instrumentId)?.synthType;
        const initName = FACTORY_PRESETS.find((preset) => preset.synthType === synthType && !preset.parameters)?.name;
        patches._helmUIPatchCallback = (name, text) => {
          const format = synthType && patchLibraryFormat(synthType);
          if (instrumentId === undefined || !format) return;
          const update = (updates: Partial<InstrumentConfig>) =>
            asPresetStep(instrumentId, () => useInstrumentStore.getState().updateInstrument(instrumentId, updates));
          pick(
            async () => text ? parseLibraryPatch(format, new TextEncoder().encode(text), name) : undefined,
            async (parsed) => {
              if (cancelled) return;
              if (parsed) await applyLibraryPatch(format, parsed, { instrumentId, update });
              // Helm's init patch is where the engine starts: the app's own Init preset of Helm, by its name there
              else update({ ...(initName ? { name: initName } : {}), parameters: wholePatchParameters(instrumentId, {}) });
            },
          ).catch((err: unknown) => {
            notify.error(`${name || 'The patch'} could not be loaded: ${err instanceof Error ? err.message : String(err)}`);
          });
        };
        eventCleanups.push(() => { delete patches._helmUIPatchCallback; });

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
          const box = m._helm_ui_tick();
          if (box) blitDirtyBox(m.HEAPU8, m._helm_ui_get_fb(), box, ctx, imgData);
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
        setLoaded(false); // the next editor takes the values of its instrument once it is there
      }
    };
  }, [pointer, canvasCoords, getModifiers, instrumentId, applyHelmPreset, storeValues, showModulations]);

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
