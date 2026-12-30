/**
 * The X/Y effect pad's bar: four slots in series, Hold, target and saved sets, under the tracker,
 * the clip launcher and the DJ view. While the pad key is held (or "Touch pad" is on) a layer over
 * the whole window is the pad: left to right is X, bottom to top is Y. It dims the view and shows,
 * as pictures (padDrawings.ts), what every switched-on slot does at each place.
 * State is useXyPadStore; the sound follows it in src/engine/xypad/padSession.ts.
 */
import React, { useCallback, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Circle, GripVertical, Hourglass, Lock, Play, Repeat, Square, Trash2, X } from 'lucide-react';
import { Button } from '@components/ui/Button';
import { CustomSelect } from '@components/common/CustomSelect';
import { Knob } from '@components/controls/Knob';
import { Toggle } from '@components/controls/Toggle';
import { notify } from '@stores/useNotificationStore';
import { useXyPadStore } from '@stores/useXyPadStore';
import { useMixerStore } from '@stores/useMixerStore';
import { useTransportStore } from '@stores/useTransportStore';
import { useChannelIsolation } from '@hooks/useChannelIsolation';
import { useResponsiveSafe } from '@/contexts/ResponsiveContext';
import { clearBank, pressBank, startPadSession } from '@/engine/xypad/padSession';
import { BANKS_NOT_SAVED, PAD_AXES, PAD_GROUPS, PAD_PROGRAMS, formatAxis, getPadProgram, padReadout, padReadings, type PadAxes, type PadBankState, type PadSlot } from '@/lib/xypad/padPrograms';
import { PAD_SLOT_COLOURS, drawPadField, drawPadProgram, type FieldSlot } from './padDrawings';

const SELECT_CLASS = 'h-6 bg-dark-bgTertiary text-text-primary text-[11px] border border-dark-borderLight rounded hover:bg-dark-bgHover';
const INPUT_CLASS = 'h-6 w-28 px-1.5 bg-dark-bgTertiary border border-dark-borderLight rounded text-text-primary text-[11px] focus:outline-none focus:ring-1 focus:ring-accent-primary';

const PROGRAM_OPTIONS = PAD_GROUPS.map((group) => ({
  label: group.label,
  options: PAD_PROGRAMS.filter((p) => p.group === group.id).map((p) => ({ value: p.id, label: p.label })),
}));

const targetLabel = (target: string): string =>
  target === 'master' ? 'Master' : target.startsWith('deck:') ? `Deck ${target.slice(5)}` : `Channel ${Number(target.slice(8)) + 1}`;

/** Window position to pad position: x left to right, y bottom to top, both 0..1. */
const padPosition = (clientX: number, clientY: number): { x: number; y: number } => ({
  x: clientX / Math.max(1, window.innerWidth),
  y: 1 - clientY / Math.max(1, window.innerHeight),
});

const isTextField = (target: EventTarget | null): boolean =>
  target instanceof HTMLElement && (target.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(target.tagName));

/**
 * The pad key: down starts the effect where the pointer is, up ends it. Typed in a text field the
 * key stays text. Losing the window (or a key release that never arrives with it) ends the touch.
 * A Mac sends no key release while Command is down, so Command ends it, and so does pressing the key
 * again. Losing the window ends a touch on the "Touch pad" layer too. Escape and the returned `close` always end the pad, Hold and the touch layer included.
 */
function usePadKey(): { down: boolean; close: () => void } {
  const [down, setDown] = useState(false);
  const code = useRef<string | null>(null);
  const pointer = useRef({ x: window.innerWidth / 2, y: window.innerHeight / 2 });
  const close = useCallback(() => {
    code.current = null;
    setDown(false);
    useXyPadStore.getState().endTouch();
  }, []);
  useEffect(() => {
    const end = () => {
      if (code.current === null) return;
      code.current = null;
      setDown(false);
      useXyPadStore.getState().letGo();
    };
    const onKeyDown = (e: KeyboardEvent) => {
      const pad = useXyPadStore.getState();
      if (e.key === 'Escape' && (code.current !== null || pad.layer || pad.touch || pad.hold)) {
        e.preventDefault();
        e.stopPropagation();
        close();
        return;
      }
      if (e.key === 'Meta') { end(); return; }
      if (e.key !== pad.padKey || e.ctrlKey || e.metaKey || e.altKey) return;
      if (code.current === null && isTextField(e.target)) return;
      // The key belongs to the pad: no view sees it, and auto-repeat does nothing.
      e.preventDefault();
      e.stopPropagation();
      if (e.repeat) return;
      // A second press while the first still counts as down: its release was lost.
      if (code.current !== null) { end(); return; }
      code.current = e.code || e.key;
      const at = padPosition(pointer.current.x, pointer.current.y);
      useXyPadStore.getState().touchAt(at.x, at.y);
      setDown(true);
    };
    const onKeyUp = (e: KeyboardEvent) => {
      if (code.current !== null && (e.code || e.key) === code.current) { e.stopPropagation(); end(); }
    };
    const onPointer = (e: PointerEvent) => { pointer.current = { x: e.clientX, y: e.clientY }; };
    const onLost = () => {
      end();
      if (useXyPadStore.getState().layer) useXyPadStore.getState().letGo();
    };
    const onHidden = () => { if (document.hidden) onLost(); };
    window.addEventListener('keydown', onKeyDown, true);
    window.addEventListener('keyup', onKeyUp, true);
    window.addEventListener('pointermove', onPointer, { capture: true, passive: true });
    window.addEventListener('blur', onLost);
    document.addEventListener('visibilitychange', onHidden);
    return () => {
      window.removeEventListener('keydown', onKeyDown, true);
      window.removeEventListener('keyup', onKeyUp, true);
      window.removeEventListener('pointermove', onPointer, true);
      window.removeEventListener('blur', onLost);
      document.removeEventListener('visibilitychange', onHidden);
      end();
    };
  }, [close]);
  return { down, close };
}

const LENS_WIDTH = 224;
const LENS_GLYPH = 40;
const LENS_GAP = 16;
/** Canvas pixels per CSS pixel: sharp on a dense screen, never more than twice the work. */
const pixelRatio = (): number => Math.min(2, window.devicePixelRatio || 1);

/** A canvas of a CSS size, ready to draw in CSS pixels. Null where there is no canvas (tests). */
function sizedContext(canvas: HTMLCanvasElement | null, width: number, height: number): CanvasRenderingContext2D | null {
  const g = canvas?.getContext('2d') ?? null;
  if (!canvas || !g) return null;
  const ratio = pixelRatio();
  canvas.width = Math.round(width * ratio);
  canvas.height = Math.round(height * ratio);
  g.setTransform(ratio, 0, 0, ratio, 0, 0);
  return g;
}

/** The switched-on slots with their programs and their colours as the canvas needs them (resolved from the theme). */
function fieldSlots(slots: PadSlot[], probe: HTMLElement): (FieldSlot & { index: number })[] {
  return slots.flatMap((slot, index) => {
    const program = getPadProgram(slot.program);
    if (!slot.on || !program) return [];
    probe.style.color = PAD_SLOT_COLOURS[index % PAD_SLOT_COLOURS.length];
    return [{ slot, program, index, colour: getComputedStyle(probe).color }];
  });
}

/**
 * The layer over the whole window while the pad is on. Takes all pointer input.
 * The field of pictures is drawn once per slot or window change; a pointer move only moves the
 * cross and the lens and redraws the lens, once per frame, without a React render.
 */
const PadLayer: React.FC<{ byKey: boolean; onClose: () => void }> = ({ byKey, onClose }) => {
  const slots = useXyPadStore((s) => s.slots);
  const hold = useXyPadStore((s) => s.hold);
  const { touchAt, letGo, setHold } = useXyPadStore.getState();
  /** The pointer that plays the pad (the newest finger), while it is down. */
  const pointer = useRef<number | null>(null);
  const [size, setSize] = useState({ w: window.innerWidth, h: window.innerHeight });
  const field = useRef<HTMLCanvasElement>(null);
  const lens = useRef<HTMLDivElement>(null);
  const lensCanvas = useRef<HTMLCanvasElement>(null);
  const lineX = useRef<HTMLDivElement>(null);
  const lineY = useRef<HTMLDivElement>(null);
  const values = useRef<(HTMLSpanElement | null)[]>([]);
  const onSlots = slots.map((slot, index) => ({ slot, index })).filter(({ slot }) => slot.on && getPadProgram(slot.program));
  const lane = LENS_GLYPH + LENS_GAP;
  const lensHeight = Math.max(1, onSlots.length) * lane;

  const steer = (e: React.PointerEvent) => { const p = padPosition(e.clientX, e.clientY); touchAt(p.x, p.y); };
  const release = (e: React.PointerEvent) => { if (e.pointerId === pointer.current) { pointer.current = null; letGo(); } };
  const move = (e: React.PointerEvent) => {
    // The store says whether the key is down: this layer is still here for a moment after the release.
    if (byKey) { if (useXyPadStore.getState().pressed) steer(e); return; }
    if (e.pointerId !== pointer.current) return;
    // No button down: the release was lost.
    if (e.buttons === 0) release(e); else steer(e);
  };

  useEffect(() => {
    const onResize = () => setSize({ w: window.innerWidth, h: window.innerHeight });
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, []);

  useEffect(() => {
    const probe = lens.current;
    if (!probe) return;
    const drawn = fieldSlots(slots, probe);
    const fieldPen = sizedContext(field.current, size.w, size.h);
    if (fieldPen) drawPadField(fieldPen, size.w, size.h, drawn);
    const lensPen = sizedContext(lensCanvas.current, LENS_WIDTH, lensHeight);
    if (lensPen) lensPen.lineWidth = 1.75;

    const paint = () => {
      const at = useXyPadStore.getState().touch;
      const show = at ? '' : 'none';
      probe.style.display = show;
      if (lineX.current) lineX.current.style.display = show;
      if (lineY.current) lineY.current.style.display = show;
      if (!at) return;
      const px = at.x * size.w;
      const py = (1 - at.y) * size.h;
      if (lineX.current) lineX.current.style.transform = `translate3d(${px}px,0,0)`;
      if (lineY.current) lineY.current.style.transform = `translate3d(0,${py}px,0)`;
      // Beside and above the pointer, so a finger does not cover it; the other side near an edge.
      const left = Math.min(Math.max(4, at.x > 0.6 ? px - LENS_WIDTH - 28 : px + 20), Math.max(4, size.w - LENS_WIDTH - 12));
      const top = Math.max(4, at.y > 0.6 ? py + 20 : py - lensHeight - 28);
      probe.style.transform = `translate3d(${left}px,${top}px,0)`;
      lensPen?.clearRect(0, 0, LENS_WIDTH, lensHeight);
      drawn.forEach(({ slot, program, colour }, i) => {
        const shown = padReadings(program, slot.axes, at.x, at.y);
        const text = `${formatAxis(program.x, shown[program.x.param])}  ${formatAxis(program.y, shown[program.y.param])}`;
        const span = values.current[i];
        if (span && span.textContent !== text) span.textContent = text;
        if (!lensPen) return;
        lensPen.save();
        lensPen.translate(0, i * lane);
        lensPen.fillStyle = colour;
        lensPen.strokeStyle = colour;
        lensPen.fillRect(0, 0, 3, LENS_GLYPH);
        lensPen.translate(9, 0);
        drawPadProgram(lensPen, program, slot.axes, at.x, at.y, LENS_WIDTH - 9, LENS_GLYPH);
        lensPen.restore();
      });
    };

    let frame = 0;
    paint();
    const unsubscribe = useXyPadStore.subscribe((now, before) => {
      if (now.touch !== before.touch && !frame) frame = requestAnimationFrame(() => { frame = 0; paint(); });
    });
    return () => { unsubscribe(); cancelAnimationFrame(frame); };
  }, [slots, size, lensHeight, lane]);

  const line = `absolute top-0 left-0 pointer-events-none ${hold ? 'bg-accent-warning' : 'bg-accent-primary'}`;
  return createPortal(
    <div
      data-testid="pad-layer"
      aria-label="Effect pad"
      className="fixed inset-0 z-[9999] touch-none select-none cursor-crosshair font-sans text-text-primary bg-dark-bg/85"
      onContextMenu={(e) => e.preventDefault()}
      onPointerMove={move}
      onPointerDown={(e) => {
        if (byKey) return; // the key plays the pad; only the Hold button locks an effect
        e.currentTarget.setPointerCapture?.(e.pointerId);
        pointer.current = e.pointerId;
        steer(e);
      }}
      onPointerUp={release}
      onPointerCancel={release}
      onLostPointerCapture={release}
    >
      <canvas ref={field} data-testid="pad-field" aria-hidden className="absolute inset-0 w-full h-full pointer-events-none" />
      <div ref={lineX} className={`${line} bottom-0 w-px`} />
      <div ref={lineY} className={`${line} right-0 h-px`} />
      {/* Hold is the frame: thick and in the warning colour, with a lock on the lens. */}
      <div className={`absolute inset-0 pointer-events-none ${hold ? 'border-4 border-accent-warning' : 'border-2 border-accent-primary'}`} />
      <div
        ref={lens}
        data-testid="pad-readout"
        className={`absolute top-0 left-0 pointer-events-none rounded border bg-dark-bgSecondary p-2 shadow-lg ${hold ? 'border-accent-warning' : 'border-dark-borderLight'}`}
      >
        <div className="relative" style={{ width: LENS_WIDTH, height: lensHeight }}>
          <canvas ref={lensCanvas} aria-hidden className="absolute inset-0 w-full h-full" />
          {onSlots.map(({ index }, i) => (
            <span
              key={index}
              ref={(el) => { values.current[i] = el; }}
              data-testid={`pad-lens-value-${index}`}
              className="absolute left-[9px] right-0 font-mono text-[10px] leading-[12px] text-text-primary whitespace-nowrap overflow-hidden"
              style={{ top: i * lane + LENS_GLYPH + 1 }}
            />
          ))}
        </div>
        {hold && (
          <div data-testid="pad-hold-mark" className="absolute -top-2.5 -right-2.5 rounded bg-accent-warning text-text-inverse p-0.5">
            <Lock size={12} />
          </div>
        )}
      </div>
      <div className="absolute top-2 left-1/2 -translate-x-1/2 flex items-center gap-2 rounded border border-dark-borderLight bg-dark-bgSecondary px-2 py-1" onPointerDown={(e) => e.stopPropagation()}>
        <Button size="sm" variant={hold ? 'primary' : 'default'} aria-pressed={hold} className="font-normal" icon={<Lock size={12} />} onClick={() => setHold(!hold)}>Hold</Button>
        <Button size="sm" className="font-normal" title="Escape closes the pad too" onClick={onClose}>Close pad</Button>
      </div>
    </div>,
    document.body,
  );
};

const Slot: React.FC<{ index: number }> = ({ index }) => {
  const slot = useXyPadStore((s) => s.slots[index]);
  const touch = useXyPadStore((s) => s.touch);
  const { setSlot, moveSlot } = useXyPadStore.getState();
  // The slot being dragged, by its place now: it changes as the slot moves.
  const dragging = useRef<number | null>(null);
  const number = index + 1;
  return (
    <div data-pad-slot={index} className={`min-w-0 rounded border bg-dark-bgTertiary p-1.5 flex flex-col gap-1 ${slot.on ? 'border-accent-primary' : 'border-dark-border'}`}>
      <div className="flex items-center gap-1.5">
        <Button
          variant="icon" size="icon" aria-label={`Move slot ${number}`} title="Drag to reorder, or use the left and right arrow keys"
          className="cursor-grab touch-none shrink-0"
          onPointerDown={(e) => { e.currentTarget.setPointerCapture?.(e.pointerId); dragging.current = index; }}
          onPointerMove={(e) => {
            if (dragging.current === null) return;
            const over = document.elementFromPoint?.(e.clientX, e.clientY)?.closest('[data-pad-slot]');
            const to = over ? Number(over.getAttribute('data-pad-slot')) : dragging.current;
            if (to !== dragging.current) { moveSlot(dragging.current, to); dragging.current = to; }
          }}
          onPointerUp={() => { dragging.current = null; }}
          onPointerCancel={() => { dragging.current = null; }}
          onKeyDown={(e) => {
            const step = e.key === 'ArrowLeft' ? -1 : e.key === 'ArrowRight' ? 1 : 0;
            if (step) { e.preventDefault(); moveSlot(index, index + step); }
          }}
        >
          <GripVertical size={14} />
        </Button>
        {/* The slot's colour on the pad; an empty box while the slot is off. */}
        <span aria-hidden data-testid={`pad-slot-mark-${index}`} className="w-2 h-3 rounded-sm shrink-0 border border-dark-borderLight" style={slot.on ? { background: PAD_SLOT_COLOURS[index % PAD_SLOT_COLOURS.length], borderColor: 'transparent' } : undefined} />
        <span className="text-[10px] text-text-secondary">{number}</span>
        <Toggle label={`Slot ${number} on`} hideLabel size="sm" value={slot.on} onChange={(on) => setSlot(index, { on })} />
        <CustomSelect value={slot.program} onChange={(program) => setSlot(index, { program })} options={PROGRAM_OPTIONS} title={`Slot ${number} effect`} className={`${SELECT_CLASS} flex-1 min-w-0`} />
      </div>
      <div className="flex items-center gap-1.5">
        <Knob size="xs" label="Depth" unit="%" step={1} min={0} max={100} value={Math.round(slot.depth * 100)} onChange={(depth) => setSlot(index, { depth: depth / 100 })} />
        <CustomSelect value={slot.axes} onChange={(axes) => setSlot(index, { axes: axes as PadAxes })} options={PAD_AXES} title={`Slot ${number} X and Y direction`} className={`${SELECT_CLASS} flex-1 min-w-0`} />
      </div>
      <span data-testid={`pad-slot-readout-${index}`} className="text-[10px] text-text-secondary truncate min-h-[14px]">
        {slot.on && touch ? padReadout(slot, touch.x, touch.y) : ''}
      </span>
    </div>
  );
};

/** The bar itself. Shows nothing while the pad is closed. */
export const XyPadBar: React.FC = () => {
  const open = useXyPadStore((s) => s.open);
  useEffect(() => { startPadSession(); }, []);
  return open ? <OpenBar /> : null;
};

/** Why the pad does nothing on its channel target, in one sentence; null when it reaches the target. */
function useChannelProblem(target: string): string | null {
  const { usable } = useChannelIsolation();
  const isPlaying = useTransportStore((s) => s.isPlaying);
  const channel = target.startsWith('channel:') ? Number(target.slice(8)) : null;
  const noSlot = useMixerStore((s) => channel !== null && s.channelsWithoutSlot.includes(channel));
  if (channel === null) return null;
  const name = targetLabel(target);
  if (!usable) {
    return isPlaying
      ? `This song's player has no separate output for ${name}, so the pad does nothing there. Choose Master.`
      : `Play the song to see whether the pad reaches ${name}. Some players have no separate output for a channel.`;
  }
  return noSlot ? `All separate outputs are in use, so the pad does nothing on ${name}. Choose Master.` : null;
}

/** The word on a bank's button: what a press does (Record, Play) or what happens now. `next` is the press, for the tooltip. */
const BANK_FACE: Record<PadBankState, { word: string; next: string; Icon: typeof Circle; variant: 'default' | 'primary' | 'danger' }> = {
  empty: { word: 'Record', next: 'Record what the pad plays', Icon: Circle, variant: 'default' },
  waiting: { word: 'Waiting', next: 'Starts with the song. Press to call it off', Icon: Hourglass, variant: 'primary' },
  recording: { word: 'Recording', next: 'End the recording on the beat', Icon: Square, variant: 'danger' },
  stopped: { word: 'Play', next: 'Play', Icon: Play, variant: 'default' },
  playing: { word: 'Playing', next: 'Stop', Icon: Square, variant: 'primary' },
};

/** The four sample banks: one button each for record, play and stop, then loop, level and clear. Fixed widths, so a change of state moves nothing. */
const BankStrip: React.FC = () => {
  const banks = useXyPadStore((s) => s.banks);
  const setBank = useXyPadStore((s) => s.setBank);
  const filled = banks.some((b) => b.state !== 'empty');
  const note = filled ? BANKS_NOT_SAVED : 'A bank records what the pad plays, up to 16 beats. While the song plays it starts on the next beat, and a bank plays from the next bar.';
  return (
    <div data-testid="pad-banks" className="flex flex-wrap items-center gap-x-3 gap-y-1">
      {banks.map((bank, i) => {
        const face = BANK_FACE[bank.state];
        const name = `Bank ${i + 1}`;
        return (
          <div key={i} className="flex items-center gap-1">
            <Button size="sm" variant={face.variant} className="font-normal w-[136px] justify-start gap-1.5" title={`${name}: ${face.next}`} aria-label={`${name}, ${face.word}. ${face.next}`} onClick={() => pressBank(i)}>
              <face.Icon size={12} />
              <span>{name}</span>
              <span data-testid={`pad-bank-state-${i}`} className="ml-auto">{face.word}</span>
            </Button>
            <Button size="sm" variant={bank.loop ? 'primary' : 'default'} aria-pressed={bank.loop} aria-label={`${name} loop`} title={bank.loop ? 'Plays round and round' : 'Plays once'} className="font-normal" onClick={() => setBank(i, { loop: !bank.loop })}><Repeat size={12} /></Button>
            <Knob size="xs" label="Level" unit="%" step={1} min={0} max={100} value={Math.round(bank.level * 100)} onChange={(v) => setBank(i, { level: v / 100 })} title={`${name} level`} />
            <Button variant="icon" size="icon" aria-label={`Clear ${name.toLowerCase()}`} title={`Clear ${name.toLowerCase()}`} disabled={bank.state === 'empty'} onClick={() => clearBank(i)}><Trash2 size={13} /></Button>
          </div>
        );
      })}
      {/* Takes what is left of the row and is cut there (the whole text is its title): it never wraps to a line of its own. */}
      <span data-testid="pad-banks-note" title={note} className="flex-1 min-w-[120px] truncate text-[10px] text-text-secondary min-h-[14px]">{note}</span>
    </div>
  );
};

const OpenBar: React.FC = () => {
  const { slots, space, target, hold, touch, layer, padKey, sets, error, setTarget, setHold, setLayer, saveSet, loadSet, setOpen, setError, setSpace } = useXyPadStore();
  const channelCount = useMixerStore((s) => s.channels.length);
  const { down: keyDown, close } = usePadKey();
  const [setName, setSetName] = useState('');
  const [newName, setNewName] = useState('');

  // The bar leaves (closed, or a view without it): a held effect must not play on with no way to end it.
  useEffect(() => () => useXyPadStore.getState().endTouch(), []);

  useEffect(() => {
    if (!error) return;
    notify.error(`Effect pad: ${error}`);
    setError(null);
  }, [error, setError]);

  const targets = [
    { value: 'master', label: 'Master' },
    ...Array.from({ length: channelCount }, (_, i) => ({ value: `channel:${i}`, label: `Channel ${i + 1}` })),
    { value: 'deck:A', label: 'Deck A' },
    { value: 'deck:B', label: 'Deck B' },
  ];
  const problem = useChannelProblem(target);
  const status = !slots.some((s) => s.on) ? 'Nothing switched on' : !touch || problem ? 'Dry' : hold && !keyDown ? 'Held' : 'Playing';
  const select = `${SELECT_CLASS} w-40`;
  // A touch screen has no key to hold and no Escape: the pad is the "Touch pad" layer there.
  const { isPhone, isCoarsePointer } = useResponsiveSafe();
  const touchScreen = isPhone || isCoarsePointer;
  const hint = touchScreen
    ? 'Tap Touch pad and move a finger on it. Hold keeps the effect on after you let go. Limiter after slot 4.'
    : `Hold ${padKey} and move the pointer. Escape ends it, Hold included. Limiter after slot 4.`;

  return (
    <div data-testid="pad-bar" className="phone-touch shrink-0 max-h-[60%] overflow-y-auto p-1.5 flex flex-col gap-1.5 bg-dark-bgSecondary border-t border-dark-border font-sans">
      <div className="flex flex-wrap items-center gap-1.5">
        <CustomSelect prefix="Target" value={target} onChange={setTarget} options={targets} title="What the pad acts on" className={select} />
        <CustomSelect prefix="Set" value={setName} onChange={(name) => { setSetName(name); loadSet(name); }} options={sets.map((s) => ({ value: s.name, label: s.name }))} placeholder="Choose" title="Saved sets of four" className={select} />
        <input type="text" aria-label="Name for a new set" placeholder="Name for a new set" value={newName} onChange={(e) => setNewName(e.target.value)} className={INPUT_CLASS} />
        <Button size="sm" className="font-normal" disabled={!newName.trim()} onClick={() => { saveSet(newName); setSetName(newName.trim()); setNewName(''); }}>Save set</Button>
        <Button size="sm" variant={hold ? 'primary' : 'default'} aria-pressed={hold} className="font-normal" onClick={() => setHold(!hold)}>Hold</Button>
        <Button size="sm" className="font-normal" title="For touch screens: the same pad without the key" onClick={() => setLayer(true)}>Touch pad</Button>
        <Knob size="xs" label="Space" unit="%" step={1} min={0} max={100} value={Math.round(space * 100)} onChange={(v) => setSpace(v / 100)} title="Echo and reverb behind the effects. 0 is the bare effects." />
        <span data-testid="pad-status" className="text-[11px] text-text-primary">{status}</span>
        {problem && <span role="status" data-testid="pad-problem" className="text-[11px] text-accent-warning">{problem}</span>}
        <span data-testid="pad-hint" title={hint} className={`flex-1 min-w-[120px] text-[10px] text-text-secondary ${touchScreen ? 'basis-full' : 'truncate'}`}>{hint}</span>
        <Button variant="icon" size="icon" aria-label="Close effect pad" className="ml-auto" onClick={() => setOpen(false)}><X size={14} /></Button>
      </div>
      <div className="flex gap-1.5 overflow-x-auto [&>*]:w-[210px] [&>*]:shrink-0 md:grid md:grid-cols-2 md:overflow-visible md:[&>*]:w-auto lg:grid-cols-4">
        {slots.map((_, i) => <Slot key={i} index={i} />)}
      </div>
      <BankStrip />
      {(keyDown || layer) && <PadLayer byKey={keyDown} onClose={close} />}
    </div>
  );
};

/** The one way in: shown in the navigation of the tracker, the clip launcher and the DJ view. */
export const XyPadButton: React.FC<{ size?: 'sm' | 'md' }> = ({ size = 'md' }) => {
  const open = useXyPadStore((s) => s.open);
  return (
    <Button variant={open ? 'primary' : 'ghost'} size={size} aria-pressed={open} className="font-normal" title="X/Y effect pad: four effects played with the pointer" onClick={() => useXyPadStore.getState().setOpen(!open)}>
      Effect pad
    </Button>
  );
};
