/**
 * The X/Y effect pad's bar: four slots in series, Hold, target and saved sets, under the tracker,
 * the clip launcher and the DJ view. While the pad key is held (or "Touch pad" is on) a clear layer
 * over the whole window is the pad: left to right is X, bottom to top is Y.
 * State is useXyPadStore; the sound follows it in src/engine/xypad/padSession.ts.
 */
import React, { useCallback, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { GripVertical, X } from 'lucide-react';
import { Button } from '@components/ui/Button';
import { CustomSelect } from '@components/common/CustomSelect';
import { Knob } from '@components/controls/Knob';
import { Toggle } from '@components/controls/Toggle';
import { notify } from '@stores/useNotificationStore';
import { useXyPadStore } from '@stores/useXyPadStore';
import { useMixerStore } from '@stores/useMixerStore';
import { useTransportStore } from '@stores/useTransportStore';
import { useChannelIsolation } from '@hooks/useChannelIsolation';
import { startPadSession } from '@/engine/xypad/padSession';
import { PAD_AXES, PAD_GROUPS, PAD_PROGRAMS, getPadProgram, padReadout, padZoneText, type PadAxes, type PadSlot } from '@/lib/xypad/padPrograms';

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
 * again. Escape and the returned `close` always end the pad, Hold and the touch layer included.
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
    const onHidden = () => { if (document.hidden) end(); };
    window.addEventListener('keydown', onKeyDown, true);
    window.addEventListener('keyup', onKeyUp, true);
    window.addEventListener('pointermove', onPointer, { capture: true, passive: true });
    window.addEventListener('blur', end);
    document.addEventListener('visibilitychange', onHidden);
    return () => {
      window.removeEventListener('keydown', onKeyDown, true);
      window.removeEventListener('keyup', onKeyUp, true);
      window.removeEventListener('pointermove', onPointer, true);
      window.removeEventListener('blur', end);
      document.removeEventListener('visibilitychange', onHidden);
      end();
    };
  }, [close]);
  return { down, close };
}

const ZONES = 4;
const ZONE_LABEL = 'absolute rounded border bg-dark-bgSecondary px-2 py-1 text-[11px]';

/** Four columns and four rows over the window, each saying what every switched-on slot does there. */
const PadZones: React.FC<{ slots: { slot: PadSlot; index: number }[]; at: { x: number; y: number } | null }> = ({ slots, at }) => {
  const label = (along: 'x' | 'y', zone: number): React.ReactNode => slots.map(({ slot, index }) => (
    <div key={index}>
      <span className="text-text-secondary">{index + 1} {getPadProgram(slot.program)?.label}: </span>{padZoneText(slot, along, (zone + 0.5) / ZONES)}
    </div>
  ));
  const border = (t: number | undefined, zone: number): string =>
    t !== undefined && Math.min(ZONES - 1, Math.floor(t * ZONES)) === zone ? 'border-accent-primary' : 'border-dark-borderLight';
  return (
    <div data-testid="pad-zones" className="absolute inset-0 bg-dark-bg/50 pointer-events-none">
      {Array.from({ length: ZONES }, (_, zone) => (
        <React.Fragment key={zone}>
          <div className="absolute top-0 bottom-0 border-r border-dark-borderLight" style={{ left: `${(zone * 100) / ZONES}%`, width: `${100 / ZONES}%` }}>
            <div data-testid={`pad-column-${zone}`} className={`${ZONE_LABEL} ${border(at?.x, zone)} bottom-2 left-1/2 -translate-x-1/2 w-max max-w-[95%]`}>{label('x', zone)}</div>
          </div>
          <div className="absolute left-0 right-0 border-t border-dark-borderLight" style={{ bottom: `${(zone * 100) / ZONES}%`, height: `${100 / ZONES}%` }}>
            <div data-testid={`pad-row-${zone}`} className={`${ZONE_LABEL} ${border(at?.y, zone)} top-2 left-2 max-w-[45%]`}>{label('y', zone)}</div>
          </div>
        </React.Fragment>
      ))}
    </div>
  );
};

/** The layer over the whole window while the pad is on. Takes all pointer input. */
const PadLayer: React.FC<{ byKey: boolean; onClose: () => void }> = ({ byKey, onClose }) => {
  const { slots, touch, hold, target, padKey, touchAt, letGo, setHold } = useXyPadStore();
  const pressed = useRef(false);
  const steer = (e: React.PointerEvent) => { const p = padPosition(e.clientX, e.clientY); touchAt(p.x, p.y); };
  const release = () => { if (pressed.current) { pressed.current = false; letGo(); } };
  const onSlots = slots.map((slot, index) => ({ slot, index })).filter(({ slot }) => slot.on);
  const at = touch ?? { x: 0.5, y: 0.5 };
  const left = `${at.x * 100}%`;
  const top = `${(1 - at.y) * 100}%`;
  return createPortal(
    <div
      data-testid="pad-layer"
      aria-label="Effect pad"
      className="fixed inset-0 z-[9999] touch-none select-none cursor-crosshair font-sans text-text-primary"
      onContextMenu={(e) => e.preventDefault()}
      onPointerMove={(e) => { if (byKey || pressed.current) steer(e); }}
      onPointerDown={(e) => {
        if (byKey) { setHold(!hold); return; }
        e.currentTarget.setPointerCapture?.(e.pointerId);
        pressed.current = true;
        steer(e);
      }}
      onPointerUp={release}
      onPointerCancel={release}
    >
      {onSlots.length > 0 && <PadZones slots={onSlots} at={touch} />}
      {touch && (
        <>
          <div className="absolute top-0 bottom-0 w-px bg-accent-primary pointer-events-none" style={{ left }} />
          <div className="absolute left-0 right-0 h-px bg-accent-primary pointer-events-none" style={{ top }} />
        </>
      )}
      <div className={`absolute inset-0 border-2 pointer-events-none ${hold ? 'border-accent-warning' : 'border-accent-primary'}`} />
      {touch && (
        <div
          data-testid="pad-readout"
          className="absolute pointer-events-none rounded border border-dark-borderLight bg-dark-bgSecondary px-2 py-1 shadow-lg whitespace-nowrap text-[11px]"
          // Stays inside the window: flips to the other side of the pointer near the right and bottom edges.
          style={{ left, top, transform: `translate(${at.x > 0.6 ? 'calc(-100% - 16px)' : '16px'}, ${at.y < 0.4 ? 'calc(-100% - 16px)' : '16px'})` }}
        >
          <div className="text-text-secondary">{targetLabel(target)}{hold ? ', Hold on' : ''}</div>
          {onSlots.length === 0 && <div>Nothing switched on</div>}
          {onSlots.map(({ slot, index }) => (
            <div key={index}>
              <span className="text-text-secondary">{index + 1} </span>{getPadProgram(slot.program)?.label}: <span className="font-mono">{padReadout(slot, at.x, at.y)}</span>
            </div>
          ))}
        </div>
      )}
      <div className="absolute top-2 left-1/2 -translate-x-1/2 flex items-center gap-2 rounded border border-dark-borderLight bg-dark-bgSecondary px-2 py-1 text-[11px]" onPointerDown={(e) => e.stopPropagation()}>
        <span>{byKey ? `Pad on. Click to switch Hold. Let go of ${padKey} to end, or press Escape.` : 'Pad on. Press and drag. Escape ends it.'}</span>
        {!byKey && <Button size="sm" variant={hold ? 'primary' : 'default'} aria-pressed={hold} className="font-normal" onClick={() => setHold(!hold)}>Hold</Button>}
        <Button size="sm" className="font-normal" onClick={onClose}>Close pad</Button>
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

const OpenBar: React.FC = () => {
  const { slots, target, hold, touch, layer, padKey, sets, error, setTarget, setHold, setLayer, saveSet, loadSet, setOpen, setError } = useXyPadStore();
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

  return (
    <div data-testid="pad-bar" className="shrink-0 max-h-[60%] overflow-y-auto p-1.5 flex flex-col gap-1.5 bg-dark-bgSecondary border-t border-dark-border font-sans">
      <div className="flex flex-wrap items-center gap-1.5">
        <CustomSelect prefix="Target" value={target} onChange={setTarget} options={targets} title="What the pad acts on" className={select} />
        <CustomSelect prefix="Set" value={setName} onChange={(name) => { setSetName(name); loadSet(name); }} options={sets.map((s) => ({ value: s.name, label: s.name }))} placeholder="Choose" title="Saved sets of four" className={select} />
        <input type="text" aria-label="Name for a new set" placeholder="Name for a new set" value={newName} onChange={(e) => setNewName(e.target.value)} className={INPUT_CLASS} />
        <Button size="sm" className="font-normal" disabled={!newName.trim()} onClick={() => { saveSet(newName); setSetName(newName.trim()); setNewName(''); }}>Save set</Button>
        <Button size="sm" variant={hold ? 'primary' : 'default'} aria-pressed={hold} className="font-normal" onClick={() => setHold(!hold)}>Hold</Button>
        <Button size="sm" className="font-normal" title="For touch screens: the same pad without the key" onClick={() => setLayer(true)}>Touch pad</Button>
        <span data-testid="pad-status" className="text-[11px] text-text-primary">{status}</span>
        {problem && <span role="status" data-testid="pad-problem" className="text-[11px] text-accent-warning">{problem}</span>}
        <span className="text-[10px] text-text-secondary">Hold {padKey} and move the pointer. Escape ends it, Hold included. Limiter after slot 4.</span>
        <Button variant="icon" size="icon" aria-label="Close effect pad" className="ml-auto" onClick={() => setOpen(false)}><X size={14} /></Button>
      </div>
      <div className="flex gap-1.5 overflow-x-auto [&>*]:w-[210px] [&>*]:shrink-0 md:grid md:grid-cols-2 md:overflow-visible md:[&>*]:w-auto lg:grid-cols-4">
        {slots.map((_, i) => <Slot key={i} index={i} />)}
      </div>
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
