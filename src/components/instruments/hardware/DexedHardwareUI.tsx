/**
 * DexedHardwareUI — Full JUCE DX7 editor rendered from WASM framebuffer
 *
 * Loads the Dexed UI WASM module (compiled from the original JUCE plugin
 * editor with operator panels, algorithm display, global controls, and
 * bitmap-based look and feel), renders to a pixel buffer, and blits
 * to an HTML canvas each frame. Same pattern as AMSynth/Monique hardware UIs.
 *
 * On open the UI takes over the instrument's voice. Every later change of the
 * UI's voice is stored in `instrument.dx7.vced`; the store hands it to the synth.
 *
 * Pixel format: JUCE ARGB little-endian [B,G,R,A] → Canvas [R,G,B,A]
 */

import React, { useRef, useEffect, useState, useCallback } from 'react';
import { getToneEngine } from '../../../engine/ToneEngine';
import type { DX7Synth } from '../../../engine/dx7/DX7Synth';
import { mergeVced, vcedDelta, type VcedRecord } from '../../../engine/dx7/dx7VcedEdit';
import { useInstrumentStore } from '@stores/useInstrumentStore';
import { inspectDX7Sysex, dx7SysexFromBase64 } from '../../../engine/dx7/dx7sysex';
import { importPresetFiles } from '@/lib/presetImport';
import { consumePendingPresetData } from '../../../lib/pendingPresetData';
import { Button } from '@components/ui/Button';
import { usePatchPicker } from '@components/instruments/controls/usePatchPicker';

interface DexedUIModule {
  _dexed_ui_init: () => void;
  _dexed_ui_init_scaled: (scale: number) => void;
  _dexed_ui_tick: () => void;
  _dexed_ui_get_fb: () => number;
  _dexed_ui_get_width: () => number;
  _dexed_ui_get_height: () => number;
  _dexed_ui_on_mouse_down: (x: number, y: number, mods: number) => void;
  _dexed_ui_on_mouse_up: (x: number, y: number, mods: number) => void;
  _dexed_ui_on_mouse_move: (x: number, y: number, mods: number) => void;
  _dexed_ui_on_mouse_wheel: (x: number, y: number, deltaX: number, deltaY: number) => void;
  _dexed_ui_set_param: (paramId: number, value: number) => void;
  _dexed_ui_get_param: (paramId: number) => number;
  _dexed_ui_get_param_count: () => number;
  _dexed_ui_load_sysex: (ptr: number, len: number) => void;
  _dexed_ui_set_program: (program: number) => void;
  _dexed_ui_get_program: () => number;
  _dexed_ui_get_program_count: () => number;
  _dexed_ui_get_voice_data: () => number;
  _dexed_ui_shutdown: () => void;
  _malloc: (size: number) => number;
  _free: (ptr: number) => void;
  HEAPU8: Uint8Array;
}

const VCED_LENGTH = 155;

function vcedRecord(bytes: ArrayLike<number>): VcedRecord {
  return Object.fromEntries(Array.from({ length: VCED_LENGTH }, (_, i) => [String(i), bytes[i]]));
}

/** The voice the UI shows; null when the UI has none. */
function readUIVoice(m: DexedUIModule): VcedRecord | null {
  const ptr = m._dexed_ui_get_voice_data();
  return ptr ? vcedRecord(m.HEAPU8.subarray(ptr, ptr + VCED_LENGTH)) : null;
}

/** Shows a voice in the UI and returns it as the UI holds it. */
function showUIVoice(m: DexedUIModule, voice: ArrayLike<number>): VcedRecord | null {
  const ptr = m._malloc(VCED_LENGTH);
  m.HEAPU8.set(Array.from({ length: VCED_LENGTH }, (_, i) => voice[i]), ptr);
  m._dexed_ui_load_sysex(ptr, VCED_LENGTH);
  m._free(ptr);
  return readUIVoice(m);
}

function blitFramebuffer(
  mod: DexedUIModule,
  ctx: CanvasRenderingContext2D,
  imgData: ImageData,
  fbWidth: number,
  fbHeight: number
) {
  const fbPtr = mod._dexed_ui_get_fb();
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

interface DexedHardwareUIProps {
  parameters?: Record<string, number>;
  onParamChange?: (key: string, value: number) => void;
  instrumentId?: number;
}

export const DexedHardwareUI: React.FC<DexedHardwareUIProps> = ({
  onParamChange: _onParamChange,
  instrumentId,
}) => {
  const containerRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const moduleRef = useRef<DexedUIModule | null>(null);
  const [loaded, setLoaded] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [patchInfo, setPatchInfo] = useState<string | null>(null);
  const openPickerRef = useRef<() => void>(() => {});
  /** The voice the UI showed last. Null until the instrument's own voice is in the UI: before that nothing is an edit. */
  const shownVoiceRef = useRef<VcedRecord | null>(null);

  /** Load a .syx file: the shared importer sets the instrument (saved in config.dx7.sysex), then the UI WASM shows the first voice. */
  const loadSysexFile = useCallback(async (file: File) => {
    const result = await importPresetFiles([file], { synthType: 'DX7', instrumentId, save: false });
    const loaded = result.applied;
    if (!loaded) {
      setPatchInfo(result.errors.join('; ') || `Could not load ${file.name}`);
      return;
    }
    const sysex = loaded.config?.dx7?.sysex;
    const first = sysex ? inspectDX7Sysex(dx7SysexFromBase64(sysex)).patches[0]?.data : undefined;
    const m = moduleRef.current;
    if (m && first) {
      shownVoiceRef.current = showUIVoice(m, first);
    }
    setPatchInfo(`Loaded ${file.name} (${loaded.notes.join(', ')})`);
  }, [instrumentId]);

  const loadSysexData = useCallback((buffer: ArrayBuffer, sourceLabel: string) => {
    void loadSysexFile(new File([buffer], `${sourceLabel}.syx`));
  }, [loadSysexFile]);

  const handleFileDrop = useCallback((e: React.DragEvent) => {
    e.preventDefault();
    const file = e.dataTransfer.files[0];
    if (file && (file.name.endsWith('.syx') || file.name.endsWith('.SYX'))) {
      loadSysexFile(file);
    }
  }, [loadSysexFile]);

  const { openPicker, picker } = usePatchPicker('DX7', (buffer, name) => loadSysexFile(new File([buffer], name)));
  openPickerRef.current = openPicker;

  useEffect(() => {
    const handlePresetLoad = (event: Event) => {
      const presetEvent = event as CustomEvent<{ data?: ArrayBuffer }>;
      if (presetEvent.detail?.data) {
        loadSysexData(presetEvent.detail.data, 'browser preset');
      }
    };

    window.addEventListener('devilbox:load-dexed-preset', handlePresetLoad as EventListener);
    return () => {
      window.removeEventListener('devilbox:load-dexed-preset', handlePresetLoad as EventListener);
    };
  }, [loadSysexData]);

  const fbWidthRef = useRef(866);
  const fbHeightRef = useRef(674);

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
        // Load factory via script tag (Emscripten MODULARIZE pattern)
        const factory = await new Promise<
          (opts: Record<string, unknown>) => Promise<DexedUIModule>
        >((resolve, reject) => {
          // eslint-disable-next-line @typescript-eslint/no-explicit-any
          const existing = (window as any).createDexedUIModule;
          if (typeof existing === 'function') {
            resolve(existing);
            return;
          }

          const script = document.createElement('script');
          script.src = '/dexed/DexedUI.js';
          script.onload = () => {
            // eslint-disable-next-line @typescript-eslint/no-explicit-any
            const fn = (window as any).createDexedUIModule;
            if (typeof fn === 'function') {
              resolve(fn);
            } else {
              reject(new Error('createDexedUIModule not found on window'));
            }
          };
          script.onerror = () => reject(new Error('Failed to load DexedUI.js'));
          document.head.appendChild(script);
        });

        if (cancelled) return;

        const m = await factory({});
        if (cancelled) {
          m._dexed_ui_shutdown();
          return;
        }

        moduleRef.current = m;
        shownVoiceRef.current = null;

        // Check for pending preset data from Library browser
        const pendingData = consumePendingPresetData('dexed');
        if (pendingData) {
          loadSysexData(pendingData as ArrayBuffer, 'library preset');
        }

        // Initialize WASM at DPR scale for Retina-crisp rendering
        const dpr = window.devicePixelRatio || 1;
        if (m._dexed_ui_init_scaled) {
          m._dexed_ui_init_scaled(dpr);
        } else {
          m._dexed_ui_init();
        }

        const w = m._dexed_ui_get_width();
        const h = m._dexed_ui_get_height();
        fbWidthRef.current = Math.round(w / dpr);
        fbHeightRef.current = Math.round(h / dpr);

        const canvas = canvasRef.current;
        if (!canvas) return;

        canvas.width = w;
        canvas.height = h;
        const nativeW = fbWidthRef.current;
        const nativeH = fbHeightRef.current;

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
          m._dexed_ui_on_mouse_down(cx, cy, getModifiers(e));
        };

        const onPointerUp = (e: PointerEvent) => {
          const [cx, cy] = canvasCoords(canvas, e);
          m._dexed_ui_on_mouse_up(cx, cy, getModifiers(e));
        };

        const onPointerMove = (e: PointerEvent) => {
          const [cx, cy] = canvasCoords(canvas, e);
          m._dexed_ui_on_mouse_move(cx, cy, getModifiers(e));
        };

        const onWheel = (e: WheelEvent) => {
          e.preventDefault();
          const [cx, cy] = canvasCoords(canvas, e);
          m._dexed_ui_on_mouse_wheel(cx, cy, e.deltaX, e.deltaY);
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

        // MIDI callback: JUCE on-screen keyboard → JS → audio worklet
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        (window as any)._dexedUIMidiCallback = (type: string, note: number, vel: number) => {
          if (!instrumentId) return;
          try {
            const engine = getToneEngine();
            const key = (instrumentId << 16) | 0xFFFF;
            const synth = engine.instruments.get(key) as any;
            if (!synth) return;

            if (type === 'noteOn') {
              synth.triggerAttack(note, undefined, vel / 127);
            } else if (type === 'noteOff') {
              synth.triggerRelease(note);
            }
          } catch { /* engine not ready */ }
        };

        // Cart button callback: JUCE cart button -> the in-app browser at the DX7 sysex folder
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        (window as any)._dexedUICartCallback = () => {
          openPickerRef.current();
        };

        eventCleanups.push(() => {
          // eslint-disable-next-line @typescript-eslint/no-explicit-any
          delete (window as any)._dexedUIMidiCallback;
          // eslint-disable-next-line @typescript-eslint/no-explicit-any
          delete (window as any)._dexedUICartCallback;
        });

        setLoaded(true);

        let syncCounter = 0;
        let readingVoice = false;
        const takeOverInstrumentVoice = async () => {
          if (readingVoice || !instrumentId) return;
          readingVoice = true;
          try {
            const synth = getToneEngine().instruments.get((instrumentId << 16) | 0xFFFF) as unknown as DX7Synth | undefined;
            const sounding = synth && 'readVoice' in synth ? await synth.readVoice() : null;
            if (cancelled || !sounding || shownVoiceRef.current) return;
            const edits = useInstrumentStore.getState().instruments.find((i) => i.id === instrumentId)?.dx7?.vced;
            const voice = mergeVced(vcedRecord(sounding), edits);
            shownVoiceRef.current = showUIVoice(m, Array.from({ length: VCED_LENGTH }, (_, i) => voice[String(i)]));
          } catch { /* engine not ready: asked again at the next sync */ } finally {
            readingVoice = false;
          }
        };
        const syncVoice = () => {
          const before = shownVoiceRef.current;
          if (!before) { void takeOverInstrumentVoice(); return; }
          const now = readUIVoice(m);
          if (!now || !instrumentId) return;
          const changed = vcedDelta(before, now);
          if (Object.keys(changed).length === 0) return;
          shownVoiceRef.current = now;
          const store = useInstrumentStore.getState();
          const edits = store.instruments.find((i) => i.id === instrumentId)?.dx7?.vced;
          store.updateInstrument(instrumentId, { dx7: { vced: { ...edits, ...changed } } });
        };

        // rAF render loop — sync voice data at ~10Hz (every 6th frame)
        const renderLoop = () => {
          if (cancelled) return;
          if (m._dexed_ui_tick) m._dexed_ui_tick();
          blitFramebuffer(m, ctx, imgData, w, h);
          if (++syncCounter % 6 === 0) syncVoice();
          rafId = requestAnimationFrame(renderLoop);
        };
        rafId = requestAnimationFrame(renderLoop);
      } catch (err) {
        if (!cancelled) {
          console.error('[DexedHardwareUI] Init failed:', err);
          setError(err instanceof Error ? err.message : String(err));
        }
      }
    };

    init();

    return () => {
      cancelled = true;
      if (rafId) cancelAnimationFrame(rafId);
      eventCleanups.forEach((fn) => fn());

      // Prevent stuck notes when switching away from hardware UI
      if (instrumentId) {
        try {
          const engine = getToneEngine();
          const key = (instrumentId << 16) | 0xFFFF;
          const synth = engine.instruments.get(key) as any;
          if (synth?.triggerRelease) synth.triggerRelease();
        } catch { /* engine not ready */ }
      }

      if (moduleRef.current) {
        moduleRef.current._dexed_ui_shutdown();
        moduleRef.current = null;
      }
    };
  }, [canvasCoords, getModifiers, instrumentId]);

  if (error) {
    return (
      <div style={{ padding: 16, color: '#ff6666', fontFamily: 'monospace' }}>
        [DexedHardwareUI] Error: {error}
      </div>
    );
  }

  return (
    <div
      ref={containerRef}
      className="[column-span:all]"
      onDragOver={(e) => e.preventDefault()}
      onDrop={handleFileDrop}
      style={{
        display: 'flex',
        flexDirection: 'column',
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
          Loading Dexed DX7 hardware UI...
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
      {loaded && (
        <div style={{ display: 'flex', alignItems: 'center', gap: 8, padding: '4px 0' }}>
          <Button size="sm" onClick={openPicker}>Load .SYX</Button>
          {patchInfo && (
            <span style={{ color: '#8f8', fontSize: 11, fontFamily: 'monospace' }}>{patchInfo}</span>
          )}
          {picker}
        </div>
      )}
    </div>
  );
};

export default DexedHardwareUI;
