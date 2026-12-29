/**
 * LemusHardwareUI.tsx - a lemus machine shown with its own panel: the upstream JUCE view, compiled to wasm by
 * juce-wasm/lemus-ui and blitted to a canvas. One component for every machine, synth or effect; what the panel shows and
 * where a moved control goes is passed in (LemusPanelSource): the synths through LemusSynthPanel at the end (the MS-20 here,
 * the Pro-One in src/packages/lemus-proone/Panel.tsx), the effects in LemusEffectPanel.tsx.
 *
 * The view works in the units of the machine's table (LEMUS_MACHINES, LEMUS_EFFECTS), so nothing is converted here.
 * Framebuffer: JUCE ARGB little-endian [B,G,R,A], see blitDirtyBox.
 */
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { useInstrumentStore } from '@stores/useInstrumentStore';
import { LEMUS_CONFIG_KEY, LEMUS_MACHINES, lemusValues, type LemusConfig } from '@engine/lemus/lemusMachines';
import type { LemusMachine } from '@/packages/lemus-shared/machine';
import { blitDirtyBox } from '../blitDirtyBox';
import { usePanelRoomWidth } from '../usePanelRoom';
import { usePluginKeys } from '../usePanelKeys';
import { useLemusLive } from '@/packages/lemus-shared/useLemusLive';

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
  /** Not in the MS-20's build, which has no meters */
  _lemus_ui_set_level?: (index: number, level: number) => void;
  /** Only in the builds of this session and later */
  _lemus_ui_set_rom?: (loaded: number) => void;
  _lemus_ui_shutdown: () => void;
  HEAPU8: Uint8Array;
}
type Factory = (options: Record<string, unknown>) => Promise<LemusUIModule>;

export interface LemusPanel {
  /** The build in public/lemus-ui */
  id: string;
  /** What the panel is called to a screen reader */
  name: string;
  /** The Emscripten factory of public/lemus-ui/<id>.js */
  factory: string;
  /** Size of the upstream view, in its own pixels */
  width: number;
  height: number;
  /** The widest a tall panel is shown, in CSS pixels */
  maxWidth?: number;
}

/** Everything in the order and units of the machine's table */
export interface LemusPanelSource {
  /** A new array when a value changed, else the same one */
  values: readonly number[];
  /** A control moved in the panel; `values` as they stand with it */
  write: (index: number, value: number, values: readonly number[]) => void;
  /** Lamp bits of the worklet */
  lamps?: number;
  /** Brightness 0-1 of each lamp of the meters; for a synth, readings the page has for it (the SH-101: the song's tempo) */
  levels?: readonly number[];
  /** A machine with a CPU: whether its ROM is in the engine. Without it the panel says so. */
  rom?: boolean;
}

const page = window as unknown as Record<string, unknown>;

function loadFactory({ id, factory }: LemusPanel): Promise<Factory> {
  if (typeof page[factory] === 'function') return Promise.resolve(page[factory] as Factory);
  return new Promise((resolve, reject) => {
    const script = document.createElement('script');
    script.src = `/lemus-ui/${id}.js`;
    script.onload = () => (typeof page[factory] === 'function' ? resolve(page[factory] as Factory) : reject(new Error(`${factory} not found`)));
    script.onerror = () => reject(new Error(`Failed to load ${script.src}`));
    document.head.appendChild(script);
  });
}

/** Modifier bits of the bridge */
const modsOf = (e: MouseEvent): number =>
  (e.shiftKey ? 1 : 0) | (e.ctrlKey ? 2 : 0) | (e.altKey ? 4 : 0) | (e.metaKey ? 8 : 0) | (e.buttons & 1 ? 16 : 0) | (e.buttons & 2 ? 32 : 0);

/**
 * `instrumentId`: where the panel's own keyboard plays; an effect has none. For another instrument or effect give the
 * component another `key`: what the hand holds is then let go in the one that was shown.
 */
export const LemusHardwareUI: React.FC<{ panel: LemusPanel; source: LemusPanelSource; instrumentId?: number }> = ({ panel, source, instrumentId }) => {
  const { values, lamps = 0, levels, rom } = source;
  const containerRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const moduleRef = useRef<LemusUIModule | null>(null);
  const [loaded, setLoaded] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const roomWidth = usePanelRoomWidth(containerRef, panel.width / panel.height);

  const writeRef = useRef(source.write);
  useEffect(() => { writeRef.current = source.write; });
  const valuesRef = useRef(values);

  // Before usePluginKeys: the keys held at the end are let go through its callback.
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
      if (Math.fround(valuesRef.current[index]) === value) return;
      const now = [...valuesRef.current];
      now[index] = value;
      valuesRef.current = now;
      writeRef.current(index, value, now);
    };
    // Every panel on the page reports to this one name, always from inside a call: the panel that is called takes it first.
    const listen = () => { page._lemusUIParamCallback = onParam; };

    const start = async () => {
      const create = await loadFactory(panel);
      if (signal.aborted) return;
      const m = await create({});
      if (signal.aborted) return;
      module = m;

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
        listen();
        m._lemus_ui_on_mouse_down(...at(e), modsOf(e));
      }, { signal });
      document.addEventListener('pointermove', (e) => {
        const wasOver = over;
        over = e.target === canvas;
        // A move elsewhere on the page would keep the view awake; the one that leaves ends its hover.
        if (!dragging && !over && !wasOver) return;
        listen();
        m._lemus_ui_on_mouse_move(...at(e), modsOf(e));
      }, { signal });
      const release = (e: MouseEvent) => {
        if (!dragging) return;
        dragging = false;
        listen();
        m._lemus_ui_on_mouse_up(...at(e), modsOf(e));
        // What was stored from elsewhere while the hand held the control was not shown: show it now.
        valuesRef.current.forEach((value, index) => m._lemus_ui_set_param(index, value));
      };
      document.addEventListener('pointerup', release, { signal });
      document.addEventListener('pointercancel', release, { signal });
      canvas.addEventListener('contextmenu', (e) => e.preventDefault(), { signal });
      canvas.addEventListener('wheel', (e) => {
        e.preventDefault();
        listen();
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
      listen();
      module._lemus_ui_shutdown();
      delete page._lemusUIParamCallback;
    };
  }, [panel]);

  // The panel shows what is stored. The bridge leaves a control alone that the pointer holds.
  useEffect(() => {
    valuesRef.current = values;
    if (loaded) values.forEach((value, index) => moduleRef.current?._lemus_ui_set_param(index, value));
  }, [loaded, values]);
  useEffect(() => { if (loaded) moduleRef.current?._lemus_ui_set_lamps(lamps); }, [loaded, lamps]);
  useEffect(() => { if (loaded && rom !== undefined) moduleRef.current?._lemus_ui_set_rom?.(rom ? 1 : 0); }, [loaded, rom]);
  // A stopped effect reports nothing: its lamps go dark.
  const lit = useRef(0);
  useEffect(() => {
    const count = levels?.length ?? 0;
    if (loaded) for (let i = 0; i < Math.max(count, lit.current); i++) moduleRef.current?._lemus_ui_set_level?.(i, levels?.[i] ?? 0);
    lit.current = count;
  }, [loaded, levels]);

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
        style={{ display: loaded ? 'block' : 'none', width: '100%', height: 'auto', maxWidth: roomWidth ? Math.min(panel.maxWidth ?? Infinity, Math.max(300, roomWidth)) : panel.maxWidth, touchAction: 'none' }}
      />
    </div>
  );
};

/** A lemus synth with its own panel: the values are `instrument.lemus.params`, the lamps come from its live voice. */
export const LemusSynthPanel: React.FC<{ panel: LemusPanel; machine: LemusMachine; instrumentId?: number }> = ({ panel, machine, instrumentId }) => {
  const stored = useInstrumentStore((s) => s.instruments.find((i) => i.id === instrumentId)?.[LEMUS_CONFIG_KEY] as LemusConfig | undefined);
  const lamps = useLemusLive(machine, instrumentId);
  const values = useMemo(() => lemusValues(machine, stored?.params), [machine, stored]);
  // The store writes once per frame and keeps the last write only: each write carries the whole config.
  const write: LemusPanelSource['write'] = (_index, _value, params) => {
    if (instrumentId !== undefined) useInstrumentStore.getState().updateInstrumentRealtime(instrumentId, { [LEMUS_CONFIG_KEY]: { ...stored, params: [...params] } });
  };
  return <LemusHardwareUI panel={panel} source={{ values, write, lamps }} instrumentId={instrumentId} />;
};

const MS20: LemusPanel = { id: LEMUS_MACHINES.LemusMs20.id, name: 'MS-20', factory: 'createLemusMs20UI', width: 1366, height: 713 };
export const Ms20HardwareUI: React.FC<{ instrumentId?: number }> = ({ instrumentId }) => (
  <LemusSynthPanel key={instrumentId} panel={MS20} machine={LEMUS_MACHINES.LemusMs20} instrumentId={instrumentId} />
);
