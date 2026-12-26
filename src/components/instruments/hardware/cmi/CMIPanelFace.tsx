/**
 * CMIPanelFace: the drawn front of the Fairlight CMI. Presentation and pointer handling only; the state comes from
 * CMIHardware (useCMIPanel). All materials are in CMIPanel.css.
 *
 * The pointer on the monitor is the light pen: a press on a word in reverse video runs its command, a drag on a field
 * draws. The pen maps from the canvas rectangle, so it is right at every panel scale. Typed commands are taken only
 * while the pointer is over the monitor; elsewhere the computer keyboard plays notes as usual.
 * Nothing here runs at rest: the monitor is drawn again only when its state changes. While the instrument sounds, the
 * pages with a waveform draw its output every frame, straight on the canvas; the loop ends with the sound, when the
 * panel is hidden and on unmount.
 */
import { cmiTriggeredWindow } from '@engine/cmi/cmi-dsp-utils';
import { isTextEntryTarget } from '@/lib/keyboard/isTextEntryTarget';
import React, { useContext, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { KnobChooserContext } from '../../../controls/knobChoice';
import { faderDragValue } from '../../../controls/faderDrag';
import { useHiDpiCanvas } from '../../../../hooks/useHiDpiCanvas';
import {
  CMI_GRID_HEIGHT, CMI_GRID_WIDTH, CMI_PAGES, CMI_PHOSPHOR, cmiFade, cmiPagePicture, cmiPageShowsOutput, cmiPenInTarget, cmiPenPoint, cmiScreenSize, cmiTargetAt, paintCmiPicture,
  type CmiDrag, type CmiMonitorState, type CmiPenTarget,
} from './cmiMonitorPages';
import './CMIPanel.css';

/**
 * The panel in its own units at its narrowest, per layout. A wider panel only stretches the control strip.
 * stacked: the monitor on top, the controls under it (a narrow editor).
 * tall: the monitor left, the controls right in one row of groups under each other.
 * wide: the monitor left, the controls right with the faders beside the keys; lower than tall, so it wins in a wide, low room.
 */
export const CMI_LAYOUTS = {
  stacked: { width: 768, height: 1024 },
  tall: { width: 1160, height: 750 },
  wide: { width: 1510, height: 600 },
} as const;
export type CmiLayout = keyof typeof CMI_LAYOUTS;
/** The monitor housing with the case edge above and below it (CMIPanel.css .cmi-monitor, .cmi-case padding) */
export const CMI_MONITOR_HEIGHT = 600;
/** The picture behind the glass: 92 percent of the 624 x 468 tube (CMIPanel.css .cmi-screen). */
/** The glass of the tube, in panel units (CMIPanel.css .cmi-tube) */
const TUBE = { width: 624, height: 468 } as const;

export interface CmiFaderSpec { key: string; label: string; value: number; max: number; readout: string }
export type CmiVoiceLamp = 'off' | 'on' | 'releasing';
export type CmiPenPhase = 'start' | 'move' | 'end';

export interface CMIPanelFaceProps {
  /** Width in panel units, the width of the layout in CMI_LAYOUTS or more. */
  width: number;
  /** A fixed grid chosen from the room alone (cmiPanelFit), never from the content. Default stacked. */
  layout?: CmiLayout;
  /** Shown size divided by the design size. */
  scale: number;
  monitor: Omit<CmiMonitorState, 'entry'>;
  faders: readonly CmiFaderSpec[];
  voices: readonly CmiVoiceLamp[];
  /** A voice of the instrument is on: the monitor starts to follow `signal`, and goes on until the output is silent. */
  sounding?: boolean;
  /** The latest output of the instrument, or null. Called once per frame, and only while it sounds. */
  signal?: () => Float32Array | null;
  onCommand: (command: string) => void;
  onPenDrag: (drag: CmiDrag, fx: number, fy: number, phase: CmiPenPhase) => void;
  onFader: (key: string, value: number) => void;
  onFile: (file: File) => void;
}

/** A drawn fader with the route of the knob it replaces: lane `parameters.<key>`, so an LFO or a MIDI lane can be put on it. */
const CmiFader: React.FC<{ spec: CmiFaderSpec; onChange: (key: string, value: number) => void }> = ({ spec, onChange }) => {
  const chooser = useContext(KnobChooserContext);
  const lane = `parameters.${spec.key}`;
  const choice = chooser?.find(lane) ?? null;
  const choose = choice?.choose ?? null;
  useLayoutEffect(() => chooser?.onPage(lane), [chooser, lane]);
  const trackRef = useRef<HTMLDivElement>(null);
  const drag = useRef<{ y: number; value: number } | null>(null);
  const set = (value: number): void => onChange(spec.key, Math.round(Math.max(0, Math.min(spec.max, value))));
  return (
    <div
      className="cmi-fader" role="slider" tabIndex={0} data-lane={lane} data-choosable={choose ? '' : undefined}
      aria-label={choose && choice ? choice.label : spec.label} title={choose && choice ? choice.label : undefined}
      aria-valuemin={0} aria-valuemax={spec.max} aria-valuenow={spec.value} aria-valuetext={spec.readout}
      onPointerDown={(e) => {
        if (choose) { choose(); return; }
        e.currentTarget.setPointerCapture?.(e.pointerId);
        drag.current = { y: e.clientY, value: spec.value };
      }}
      onPointerMove={(e) => {
        const from = drag.current, track = trackRef.current;
        if (from && track) set(faderDragValue(from.value, from.y - e.clientY, track.getBoundingClientRect().height || 1, 0, spec.max));
      }}
      onPointerUp={() => { drag.current = null; }}
      onPointerCancel={() => { drag.current = null; }}
      onKeyDown={(e) => {
        const step = e.shiftKey ? 10 : 1;
        if (e.key === 'ArrowUp' || e.key === 'ArrowRight') { e.preventDefault(); set(spec.value + step); }
        if (e.key === 'ArrowDown' || e.key === 'ArrowLeft') { e.preventDefault(); set(spec.value - step); }
      }}
    >
      <div className="cmi-fader-track" ref={trackRef}>
        <div className="cmi-fader-slot" />
        <div className="cmi-fader-cap" style={{ top: `${(1 - spec.value / (spec.max || 1)) * 100}%` }} />
      </div>
      <span className="cmi-fader-name">{spec.label}</span>
      <span className="cmi-fader-value">{spec.readout}</span>
    </div>
  );
};

export const CMIPanelFace: React.FC<CMIPanelFaceProps> = ({ width, scale, layout = 'stacked', monitor, faders, voices, sounding = false, signal, onCommand, onPenDrag, onFader, onFile }) => {
  const size = { width: Math.max(CMI_LAYOUTS[layout].width, width), height: CMI_LAYOUTS[layout].height };
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const penRef = useRef<HTMLDivElement>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const targets = useRef<CmiPenTarget[]>([]);
  const dragTarget = useRef<CmiPenTarget | null>(null);
  const hovered = useRef(false);
  const entryRef = useRef('');
  const [entry, setEntryState] = useState('');
  const setEntry = (value: string): void => { entryRef.current = value; setEntryState(value); };

  const { dpr } = useHiDpiCanvas(canvasRef, TUBE.width, TUBE.height);
  const screen = cmiScreenSize(scale * dpr);
  const { pixelWidth, pixelHeight } = screen;
  const levels = useRef<Float32Array | null>(null);
  const frame = useRef(0);
  const signalRef = useRef(signal);
  signalRef.current = signal;
  /** The last frame showed output: the loop follows the tail after the voices are off. */
  const tail = useRef(false);

  // Drawn when the page changes, for the few frames an afterglow fades, and every frame while the output sounds. At rest nothing runs.
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    if (canvas.width !== pixelWidth) canvas.width = pixelWidth;
    if (canvas.height !== pixelHeight) canvas.height = pixelHeight;
    const picture = cmiPagePicture({ ...monitor, entry });
    targets.current = picture.targets;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    const ink = getComputedStyle(canvas).getPropertyValue('--cmi-phosphor').trim() || CMI_PHOSPHOR;
    const still = typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;
    const glow = (levels.current ??= new Float32Array(CMI_GRID_WIDTH * CMI_GRID_HEIGHT));
    const showsOutput = !still && cmiPageShowsOutput(monitor.page);
    let seen = true;
    const paint = (): void => {
      const listening = showsOutput && seen && (sounding || tail.current);
      const output = listening ? signalRef.current?.() ?? null : null;
      const live = output ? cmiTriggeredWindow(output) : null;
      tail.current = !!live;
      const fading = cmiFade(glow, live ? cmiPagePicture({ ...monitor, entry }, true, live).bits : picture.bits, still);
      paintCmiPicture(ctx, pixelWidth, pixelHeight, glow, ink);
      frame.current = fading || live || (listening && sounding) ? requestAnimationFrame(paint) : 0;
    };
    paint();
    // A hidden panel (closed tab of the editor, scrolled away) stops listening; it starts again when it shows.
    const watcher = typeof IntersectionObserver === 'undefined' ? null : new IntersectionObserver((entries) => {
      const shows = entries[entries.length - 1]?.isIntersecting ?? true;
      if (shows === seen) return;
      seen = shows;
      if (seen && !frame.current) paint();
    });
    watcher?.observe(canvas);
    return () => { watcher?.disconnect(); cancelAnimationFrame(frame.current); frame.current = 0; };
  }, [monitor, entry, pixelWidth, pixelHeight, sounding]);

  const run = (command: string): void => {
    if (command === 'LOAD') fileRef.current?.click();
    else onCommand(command);
  };
  const runRef = useRef(run);
  runRef.current = run;

  // Typed commands: only while the pointer is over the monitor, and never while a text field has the focus.
  useEffect(() => {
    const onKey = (e: KeyboardEvent): void => {
      if (!hovered.current || e.metaKey || e.ctrlKey || e.altKey) return;
      const at = e.target;
      if (at instanceof HTMLElement && (at.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(at.tagName))) return;
      if (e.key === 'Enter') {
        const command = entryRef.current.trim();
        setEntry('');
        if (command) runRef.current(command);
      } else if (e.key === 'Backspace') setEntry(entryRef.current.slice(0, -1));
      else if (e.key === 'Escape') setEntry('');
      else if (e.key.length === 1) setEntry((entryRef.current + e.key.toUpperCase()).slice(0, 30));
      else return;
      e.preventDefault();
      e.stopPropagation();
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, []);

  const penAt = (e: React.PointerEvent): { x: number; y: number } | null => {
    const canvas = canvasRef.current;
    return canvas ? cmiPenPoint(canvas.getBoundingClientRect(), e.clientX, e.clientY) : null;
  };
  const dragTo = (e: React.PointerEvent, phase: CmiPenPhase): void => {
    const target = dragTarget.current, at = penAt(e);
    if (!target?.drag || !at) return;
    const { fx, fy } = cmiPenInTarget(target, at.x, at.y);
    onPenDrag(target.drag, fx, fy, phase);
  };
  const markPen = (e: React.PointerEvent<HTMLDivElement>): void => {
    const pen = penRef.current, tube = e.currentTarget.getBoundingClientRect();
    if (!pen || !tube.width || !tube.height) return;
    pen.style.display = 'block';
    pen.style.left = `${((e.clientX - tube.left) / tube.width) * 100}%`;
    pen.style.top = `${((e.clientY - tube.top) / tube.height) * 100}%`;
  };
  const endDrag = (e: React.PointerEvent): void => { dragTo(e, 'end'); dragTarget.current = null; };

  const page = CMI_PAGES.find((p) => p.id === monitor.page) ?? CMI_PAGES[0];
  const waveCount = monitor.waveNames.length;
  return (
    <div style={{ position: 'relative', width: size.width * scale, height: size.height * scale }}>
      <div className="cmi-case" data-layout={layout} style={{ width: size.width, height: size.height, transform: `scale(${scale})` }}>
        <div className="cmi-monitor">
          <div className="cmi-bezel">
            <div
              className="cmi-tube" data-testid="cmi-monitor" tabIndex={-1} data-captures-typing
              onPointerEnter={(e) => {
                hovered.current = true;
                // Focus tells the note keyboard that these keys are typed text; a text field in use keeps its focus.
                if (!isTextEntryTarget(document.activeElement)) e.currentTarget.focus({ preventScroll: true });
              }}
              onPointerLeave={(e) => { hovered.current = false; e.currentTarget.blur(); if (penRef.current) penRef.current.style.display = 'none'; }}
              onPointerDown={(e) => {
                const at = penAt(e);
                if (!at) return;
                e.currentTarget.setPointerCapture?.(e.pointerId);
                markPen(e);
                const target = cmiTargetAt(targets.current, at.x, at.y);
                if (target?.command) run(target.command);
                else if (target?.drag) { dragTarget.current = target; dragTo(e, 'start'); }
              }}
              onPointerMove={(e) => { markPen(e); dragTo(e, 'move'); }}
              onPointerUp={endDrag}
              onPointerCancel={endDrag}
            >
              <canvas
                ref={canvasRef} className="cmi-screen" role="img"
                style={{ left: (TUBE.width - screen.width) / 2, top: (TUBE.height - screen.height) / 2, width: screen.width, height: screen.height }} aria-label={`Fairlight monitor, page ${page.id}: ${page.label}`} />
              <div className="cmi-pen" ref={penRef} />
              <div className="cmi-glass" />
            </div>
          </div>
          <span className="cmi-badge">Fairlight CMI</span>
          <div className="cmi-vents" />
        </div>

        <div className="cmi-strip">
          <span className="cmi-screw" data-at="tl" /><span className="cmi-screw" data-at="tr" />
          <span className="cmi-screw" data-at="bl" /><span className="cmi-screw" data-at="br" />

          <div className="cmi-group">
            <div className="cmi-legend"><span>Page</span><span>{page.label}</span></div>
            <div className="cmi-key-well cmi-row">
              {CMI_PAGES.map((p) => (
                <button key={p.id} type="button" className="cmi-key" aria-pressed={p.id === monitor.page} aria-label={`Page ${p.id}: ${p.label}`} title={`Page ${p.id}: ${p.label}`} onClick={() => run(`P${p.id}`)}>
                  {p.id}
                </button>
              ))}
            </div>
          </div>

          <div className="cmi-group cmi-group--faders">
            <div className="cmi-legend"><span>Channel</span></div>
            <div className="cmi-faders">
              {faders.map((spec) => <CmiFader key={spec.key} spec={spec} onChange={onFader} />)}
            </div>
          </div>

          <div className="cmi-group">
            <div className="cmi-legend"><span>Envelope Mode</span></div>
            <div className="cmi-key-well cmi-row">
              {monitor.modes.map((name, i) => (
                <button key={name} type="button" className="cmi-key" aria-pressed={i === monitor.mode} onClick={() => run(`MODE ${i}`)}>{name}</button>
              ))}
            </div>
          </div>

          <div className="cmi-group">
            <div className="cmi-legend"><span>Wave</span><span>{monitor.wave + 1} of {waveCount}</span></div>
            <div className="cmi-key-well cmi-row">
              <button type="button" className="cmi-key" onClick={() => run('PREVIOUS')}>Previous</button>
              <span className="cmi-readout" data-testid="cmi-wave-name">{monitor.waveNames[monitor.wave] ?? ''}</span>
              <button type="button" className="cmi-key" onClick={() => run('NEXT')}>Next</button>
            </div>
          </div>

          <div className="cmi-group">
            <div className="cmi-legend"><span>Voices</span></div>
            <div className="cmi-lamps">
              {voices.map((lamp, i) => <span key={i} className="cmi-lamp" role="img" aria-label={`Voice ${i + 1} ${lamp}`} data-lit={lamp === 'off' ? undefined : lamp} />)}
            </div>
          </div>
        </div>
        <input
          ref={fileRef} className="cmi-file" type="file" accept="audio/*,.wav,.vc" aria-label="Sample file"
          onChange={(e) => { const file = e.target.files?.[0]; if (file) onFile(file); e.target.value = ''; }}
        />
      </div>
    </div>
  );
};
