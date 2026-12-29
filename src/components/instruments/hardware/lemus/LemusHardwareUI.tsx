/**
 * LemusHardwareUI.tsx - a lemus machine shown with its own panel: the upstream JUCE view, compiled to wasm by
 * juce-wasm/lemus-ui and blitted to a canvas. One component for every machine; a machine is one line at the end.
 *
 * The view works in the units of the machine's table (LEMUS_MACHINES), so nothing is converted here. A control moved
 * in the panel lands in `instrument.lemus`; the store hands it to the voice, the editor and the song.
 * Framebuffer: JUCE ARGB little-endian [B,G,R,A], see blitDirtyBox.
 */
import React, { useEffect, useRef, useState } from 'react';
import { useInstrumentStore } from '@stores/useInstrumentStore';
import { LEMUS_MACHINES, lemusValues, type LemusMachine } from '@engine/lemus/lemusMachines';
import { blitDirtyBox } from '../blitDirtyBox';
import { usePanelRoomWidth } from '../usePanelRoom';
import { usePluginKeys } from '../usePanelKeys';
import { useLemusLive } from './useLemusLive';

interface LemusUIModule {
  _lemus_ui_init_scaled: (scale: number) => void;
  _lemus_ui_set_scale: (scale: number) => void;
  /** Draws what changed. Points at the box of it as four int32 (x, y, width, height); 0: nothing changed. */
  _lemus_ui_tick: () => number;
  _lemus_ui_get_fb: () => number;
  _lemus_ui_get_width: () => number;
  _lemus_ui_get_height: () => number;
  _lemus_ui_on_mouse_down: (x: number, y: number, mods: number) => void;
  _lemus_ui_on_mouse_up: (x: number, y: number, mods: number) => void;
  _lemus_ui_on_mouse_move: (x: number, y: number, mods: number) => void;
  _lemus_ui_on_mouse_wheel: (x: number, y: number, deltaX: number, deltaY: number) => void;
  _lemus_ui_on_escape: () => void;
  _lemus_ui_set_param: (index: number, value: number) => void;
  _lemus_ui_set_lamps: (bits: number) => void;
  _lemus_ui_shutdown: () => void;
  HEAPU8: Uint8Array;
}
type Factory = (options: Record<string, unknown>) => Promise<LemusUIModule>;

interface LemusPanel {
  machine: LemusMachine;
  /** What the panel is called to a screen reader */
  name: string;
  /** The Emscripten factory of public/lemus-ui/<machine id>.js */
  factory: string;
  /** Size of the upstream view, in its own pixels */
  width: number;
  height: number;
}

const page = window as unknown as Record<string, unknown>;

function loadFactory({ machine, factory }: LemusPanel): Promise<Factory> {
  if (typeof page[factory] === 'function') return Promise.resolve(page[factory] as Factory);
  return new Promise((resolve, reject) => {
    const script = document.createElement('script');
    script.src = `/lemus-ui/${machine.id}.js`;
    script.onload = () => (typeof page[factory] === 'function' ? resolve(page[factory] as Factory) : reject(new Error(`${factory} not found`)));
    script.onerror = () => reject(new Error(`Failed to load ${script.src}`));
    document.head.appendChild(script);
  });
}

/** Modifier bits of the bridge */
const modsOf = (e: MouseEvent): number =>
  (e.shiftKey ? 1 : 0) | (e.ctrlKey ? 2 : 0) | (e.altKey ? 4 : 0) | (e.metaKey ? 8 : 0) | (e.buttons & 1 ? 16 : 0) | (e.buttons & 2 ? 32 : 0);

const LemusHardwareUI: React.FC<{ panel: LemusPanel; instrumentId?: number }> = ({ panel, instrumentId }) => {
  const { machine } = panel;
  const containerRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const moduleRef = useRef<LemusUIModule | null>(null);
  const [loaded, setLoaded] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const roomWidth = usePanelRoomWidth(containerRef, panel.width / panel.height);

  const stored = useInstrumentStore((s) => s.instruments.find((i) => i.id === instrumentId)?.lemus);
  const lamps = useLemusLive(instrumentId);
  // The store writes once per frame and keeps the last write only: each write carries the whole config as it stands here.
  const configRef = useRef({ ...stored, params: lemusValues(machine, stored?.params) });

  // Before the effects that follow the instrument: its cleanup still belongs to the instrument that was shown.
  useEffect(() => {
    const canvas = canvasRef.current;
    const ctx = canvas?.getContext('2d');
    if (!canvas || !ctx) return undefined;
    const stop = new AbortController();
    const { signal } = stop;
    let frame = 0;
    let observers: Array<{ disconnect: () => void }> = [];
    let module: LemusUIModule | null = null;

    const onParam = (index: number, value: number) => {
      if (instrumentId === undefined || Math.fround(configRef.current.params[index]) === value) return;
      const params = [...configRef.current.params];
      params[index] = value;
      configRef.current = { ...configRef.current, params };
      useInstrumentStore.getState().updateInstrumentRealtime(instrumentId, { lemus: configRef.current });
    };

    const start = async () => {
      const create = await loadFactory(panel);
      if (signal.aborted) return;
      const m = await create({});
      if (signal.aborted) return;
      module = m;
      page._lemusUIParamCallback = onParam;

      const wantedScale = () => ((canvas.getBoundingClientRect().width || panel.width) * (window.devicePixelRatio || 1)) / panel.width;
      let image: ImageData;
      const fitCanvas = () => {
        canvas.width = m._lemus_ui_get_width();
        canvas.height = m._lemus_ui_get_height();
        image = ctx.createImageData(canvas.width, canvas.height);
      };
      m._lemus_ui_init_scaled(wantedScale());
      fitCanvas();

      const draw = () => {
        const box = m._lemus_ui_tick();
        if (box) blitDirtyBox(m.HEAPU8, m._lemus_ui_get_fb(), box, ctx, image);
        frame = requestAnimationFrame(draw);
      };
      const run = (visible: boolean) => {
        cancelAnimationFrame(frame);
        if (visible) frame = requestAnimationFrame(draw);
      };
      run(true);
      if (typeof IntersectionObserver !== 'undefined') {
        const seen = new IntersectionObserver((entries) => run(entries[entries.length - 1].isIntersecting));
        seen.observe(canvas);
        observers.push(seen);
      }
      if (typeof ResizeObserver !== 'undefined') {
        let scale = wantedScale();
        const sized = new ResizeObserver(() => {
          if (canvas.getBoundingClientRect().width === 0 || Math.abs(wantedScale() - scale) < 0.001) return;
          scale = wantedScale();
          m._lemus_ui_set_scale(scale);
          fitCanvas();
        });
        sized.observe(canvas);
        observers.push(sized);
      }

      const at = (e: MouseEvent): [number, number] => {
        const rect = canvas.getBoundingClientRect();
        return [((e.clientX - rect.left) * canvas.width) / rect.width, ((e.clientY - rect.top) * canvas.height) / rect.height];
      };
      let dragging = false;
      let over = false;
      canvas.addEventListener('pointerdown', (e) => {
        dragging = true;
        canvas.focus({ preventScroll: true });
        m._lemus_ui_on_mouse_down(...at(e), modsOf(e));
      }, { signal });
      document.addEventListener('pointermove', (e) => {
        const wasOver = over;
        over = e.target === canvas;
        // A move elsewhere on the page would keep the view awake; the one that leaves ends its hover.
        if (dragging || over || wasOver) m._lemus_ui_on_mouse_move(...at(e), modsOf(e));
      }, { signal });
      const release = (e: MouseEvent) => {
        if (!dragging) return;
        dragging = false;
        m._lemus_ui_on_mouse_up(...at(e), modsOf(e));
      };
      document.addEventListener('pointerup', release, { signal });
      document.addEventListener('pointercancel', release, { signal });
      canvas.addEventListener('contextmenu', (e) => e.preventDefault(), { signal });
      canvas.addEventListener('wheel', (e) => {
        e.preventDefault();
        m._lemus_ui_on_mouse_wheel(...at(e), (-e.deltaX * 0.5) / 256, (-e.deltaY * 0.5) / 256);
      }, { signal, passive: false });
      canvas.addEventListener('keydown', (e) => { if (e.key === 'Escape') m._lemus_ui_on_escape(); }, { signal });

      moduleRef.current = m;
      setLoaded(true);
    };
    start().catch((e: unknown) => {
      console.error(`[${panel.name}] panel failed to load:`, e);
      if (!signal.aborted) setError(e instanceof Error ? e.message : String(e));
    });

    return () => {
      stop.abort();
      cancelAnimationFrame(frame);
      observers.forEach((o) => o.disconnect());
      observers = [];
      moduleRef.current = null;
      setLoaded(false);
      if (!module) return;
      // The view lets its held button and keys go here, so the callbacks must still be there.
      module._lemus_ui_shutdown();
      if (page._lemusUIParamCallback === onParam) delete page._lemusUIParamCallback;
    };
  }, [panel, instrumentId]);

  // The panel shows what the instrument holds. The bridge leaves a control alone that the pointer holds.
  useEffect(() => {
    configRef.current = { ...stored, params: lemusValues(machine, stored?.params) };
    const m = moduleRef.current;
    if (loaded && m) configRef.current.params.forEach((value, index) => m._lemus_ui_set_param(index, value));
  }, [loaded, stored, machine, instrumentId]);
  useEffect(() => { if (loaded) moduleRef.current?._lemus_ui_set_lamps(lamps); }, [loaded, lamps]);

  usePluginKeys(instrumentId, '_lemusUIMidiCallback');

  return (
    <div
      ref={containerRef}
      className="[column-span:all]"
      style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', width: '100%', flex: 1, minHeight: 0, overflow: 'auto', position: 'relative' }}
    >
      {!loaded && (
        <span role="status" className="text-xs text-text-muted">
          {error ? `The ${panel.name} panel could not be loaded: ${error}` : `Loading the ${panel.name} panel...`}
        </span>
      )}
      <canvas
        ref={canvasRef}
        role="group"
        aria-label={`${panel.name} front panel`}
        tabIndex={0}
        style={{ display: loaded ? 'block' : 'none', width: '100%', height: 'auto', maxWidth: roomWidth && Math.max(300, roomWidth), touchAction: 'none' }}
      />
    </div>
  );
};

const MS20: LemusPanel = { machine: LEMUS_MACHINES.LemusMs20, name: 'MS-20', factory: 'createLemusMs20UI', width: 1366, height: 713 };
export const Ms20HardwareUI: React.FC<{ instrumentId?: number }> = ({ instrumentId }) => <LemusHardwareUI panel={MS20} instrumentId={instrumentId} />;
