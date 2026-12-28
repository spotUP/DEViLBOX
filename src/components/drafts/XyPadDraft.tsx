/**
 * Draft: X/Y effect pad without a visible pad (plan: thoughts/shared/plans/2026-12-22-xy-effect-pad.md).
 * Hold the pad key and the whole window is the pad; let go, or lose window focus, and it ends.
 * Three layouts of the small strip (four slots, Hold, target, saved sets) over a mock tracker,
 * clip launcher and DJ view, plus the readout near the pointer. Fake state, no sound.
 */
import React, { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { GripVertical, X } from 'lucide-react';
import { Button } from '@components/ui/Button';
import { TabStrip } from '@components/ui/TabStrip';
import { Knob } from '@components/controls/Knob';
import { Toggle } from '@components/controls/Toggle';
import { CustomSelect } from '@components/common/CustomSelect';
import { DEMO_CHANNELS, DraftNotes, DraftSection, MiniPattern, SELECT_CLASS, noise } from './draftParts';
import { AXES_OPTIONS, DIVISIONS, EFFECT_OPTIONS, PAD_EFFECTS, PAD_KEY, TARGET_OPTIONS, padGrid, padPosition, type Axes, type PadDemo, usePadDemo } from './xyPadDraftState';

type Layout = 'bar' | 'rail' | 'palette';
type Host = 'tracker' | 'clips' | 'dj';
type Size = 'desktop' | 'tablet' | 'phone';

const LAYOUTS: Record<Layout, { tab: string; title: string; tradeOff: string }> = {
  bar: { tab: 'A. Bottom bar', title: 'A. Bar under the view', tradeOff: 'Same place in all three views and the view keeps its full width. Costs about five pattern rows of height.' },
  rail: { tab: 'B. Side rail', title: 'B. Rail at the right edge', tradeOff: 'The view keeps its full height. Costs about two channel columns, or a deck gets narrower.' },
  palette: { tab: 'C. Floating palette', title: 'C. Palette you move around', tradeOff: 'Costs no layout space and goes where you want it. Always covers something until moved.' },
};
const HOSTS: { id: Host; label: string }[] = [{ id: 'tracker', label: 'Tracker' }, { id: 'clips', label: 'Clip launcher' }, { id: 'dj', label: 'DJ view' }];
const SIZES: { id: Size; label: string; width: number; height: number }[] = [
  { id: 'desktop', label: 'Desktop', width: 940, height: 600 },
  { id: 'tablet', label: 'Tablet', width: 768, height: 600 },
  { id: 'phone', label: 'Phone', width: 390, height: 720 },
];
const TRAIL_MS = 500;

const targetLabel = (target: string) => (target === 'master' ? 'Master' : target.startsWith('deck:') ? `Deck ${target.slice(5)}` : target.slice(8));
const statusText = (pad: PadDemo) => (!pad.anyOn ? 'Nothing switched on' : pad.touch === 'touched' ? 'Playing' : pad.touch === 'held' ? 'Held' : 'Dry');

/** The see-through layer over the whole window while the pad is on. Takes all pointer input. */
const PadLayer: React.FC<{ pad: PadDemo }> = ({ pad }) => {
  const vertical = useRef<HTMLDivElement>(null);
  const horizontal = useRef<HTMLDivElement>(null);
  const box = useRef<HTMLDivElement>(null);
  const line = useRef<SVGPolylineElement>(null);
  const trail = useRef<{ x: number; y: number; t: number }[]>([]);
  const frame = useRef(0);
  const pressed = useRef(false);
  const grid = padGrid(pad.slots);
  const byKey = pad.layer === 'key';

  const place = (x: number, y: number) => {
    const left = `${x * 100}%`, top = `${(1 - y) * 100}%`;
    if (vertical.current) vertical.current.style.left = left;
    if (horizontal.current) horizontal.current.style.top = top;
    if (box.current) {
      box.current.style.left = left;
      box.current.style.top = top;
      // Stays inside the window: flips to the other side of the pointer near the right and bottom edges.
      box.current.style.transform = `translate(${x > 0.6 ? 'calc(-100% - 16px)' : '16px'}, ${y < 0.4 ? 'calc(-100% - 16px)' : '16px'})`;
    }
  };
  // `now` is the frame time: the same clock as a pointer event's timeStamp.
  const drawTrail = (now: number) => {
    trail.current = trail.current.filter((p) => now - p.t < TRAIL_MS);
    line.current?.setAttribute('points', trail.current.map((p) => `${(p.x * 100).toFixed(2)},${((1 - p.y) * 100).toFixed(2)}`).join(' '));
    frame.current = trail.current.length ? requestAnimationFrame(drawTrail) : 0;
  };
  const steer = (e: React.PointerEvent) => {
    const p = padPosition(e.clientX, e.clientY);
    pad.moveTo(p.x, p.y);
    place(p.x, p.y);
    trail.current.push({ ...p, t: e.timeStamp });
    if (!frame.current) frame.current = requestAnimationFrame(drawTrail);
  };
  useEffect(() => { place(pad.position.current.x, pad.position.current.y); });
  useEffect(() => () => cancelAnimationFrame(frame.current), []);

  const onSlots = pad.slots.map((s, index) => ({ s, index })).filter(({ s }) => s.on);
  return createPortal(
    <div
      data-testid="pad-layer"
      aria-label="Effect pad"
      className="fixed inset-0 z-[9999] touch-none select-none cursor-crosshair font-sans text-text-primary"
      onContextMenu={(e) => e.preventDefault()}
      onPointerMove={(e) => { if (byKey || pressed.current) steer(e); }}
      onPointerDown={(e) => {
        if (byKey) { pad.toggleHold(); return; }
        e.currentTarget.setPointerCapture?.(e.pointerId);
        pressed.current = true;
        const p = padPosition(e.clientX, e.clientY);
        pad.down(p.x, p.y);
        steer(e);
      }}
      onPointerUp={() => { if (pressed.current) { pressed.current = false; pad.up(); } }}
      onPointerCancel={() => { if (pressed.current) { pressed.current = false; pad.up(); } }}
    >
      {grid.x && (
        <div className="absolute inset-0 flex pointer-events-none">
          {DIVISIONS.map((d) => <div key={d} className="flex-1 pt-1 border-r border-dark-borderLight last:border-r-0 text-center text-[10px] text-text-secondary">{d}</div>)}
        </div>
      )}
      {grid.y && (
        <div className="absolute inset-0 flex flex-col-reverse pointer-events-none">
          {DIVISIONS.map((d) => <div key={d} className="flex-1 pl-1 border-t border-dark-borderLight text-[10px] text-text-secondary">{d}</div>)}
        </div>
      )}
      <svg viewBox="0 0 100 100" preserveAspectRatio="none" className="absolute inset-0 w-full h-full pointer-events-none">
        <polyline ref={line} fill="none" stroke="var(--color-accent)" strokeWidth={3} strokeLinecap="round" strokeLinejoin="round" opacity={0.6} vectorEffect="non-scaling-stroke" />
      </svg>
      <div ref={vertical} className="absolute top-0 bottom-0 w-px bg-accent-primary pointer-events-none" />
      <div ref={horizontal} className="absolute left-0 right-0 h-px bg-accent-primary pointer-events-none" />
      <div className={`absolute inset-0 border-2 pointer-events-none ${pad.hold ? 'border-accent-warning' : 'border-accent-primary'}`} />
      <div ref={box} className="absolute pointer-events-none rounded border border-dark-borderLight bg-dark-bgSecondary px-2 py-1 shadow-lg whitespace-nowrap text-[11px]">
        <div className="text-text-secondary">{targetLabel(pad.target)}{pad.hold ? ', Hold on' : ''}</div>
        {onSlots.length === 0 && <div>Nothing switched on</div>}
        {onSlots.map(({ s, index }) => (
          <div key={index}>
            <span className="text-text-secondary">{index + 1} </span>{PAD_EFFECTS[s.effect].label}: <span ref={pad.readoutRef('pointer', index)} />
          </div>
        ))}
      </div>
      <div className="absolute top-2 left-1/2 -translate-x-1/2 flex items-center gap-2 rounded border border-dark-borderLight bg-dark-bgSecondary px-2 py-1 text-[11px]" onPointerDown={(e) => e.stopPropagation()}>
        {byKey ? (
          <span>Pad on. Click to switch Hold. Let go of {PAD_KEY} to end.</span>
        ) : (
          <>
            <span>Pad on. Press and drag.</span>
            <Button size="sm" variant={pad.hold ? 'primary' : 'default'} aria-pressed={pad.hold} className="font-normal" onClick={pad.toggleHold}>Hold</Button>
            <Button size="sm" className="font-normal" onClick={() => pad.setButtonLayer(false)}>Close pad</Button>
          </>
        )}
      </div>
    </div>,
    document.body,
  );
};

const Slot: React.FC<{ pad: PadDemo; index: number }> = ({ pad, index }) => {
  const s = pad.slots[index];
  return (
    <div data-slot={index} className={`min-w-0 rounded border bg-dark-bgTertiary p-1.5 flex flex-col gap-1 ${s.on ? 'border-accent-primary' : 'border-dark-border'}`}>
      <div className="flex items-center gap-1.5">
        <Button variant="icon" size="icon" aria-label={`Move slot ${index + 1}`} title="Drag to reorder" className="cursor-grab touch-none shrink-0" {...pad.moveHandle(index)}>
          <GripVertical size={14} />
        </Button>
        <span className="text-[10px] text-text-secondary">{index + 1}</span>
        <Toggle label={`Slot ${index + 1} on`} hideLabel size="sm" value={s.on} onChange={(on) => pad.setSlot(index, { on })} />
        <CustomSelect value={s.effect} onChange={(effect) => pad.setSlot(index, { effect })} options={EFFECT_OPTIONS} title={`Slot ${index + 1} effect`} className={`${SELECT_CLASS} flex-1 min-w-0`} />
      </div>
      <div className="flex items-center gap-1.5">
        <Knob size="xs" label="Depth" unit="%" step={1} min={0} max={100} value={s.depth} onChange={(depth) => pad.setSlot(index, { depth })} />
        <CustomSelect value={s.axes} onChange={(axes) => pad.setSlot(index, { axes: axes as Axes })} options={AXES_OPTIONS} title={`Slot ${index + 1} X and Y direction`} className={`${SELECT_CLASS} flex-1 min-w-0`} />
      </div>
      <span ref={pad.readoutRef('strip', index)} className="text-[10px] text-text-secondary truncate" />
    </div>
  );
};

/** The visible part of the pad: target, saved sets, Hold and the four slots in series. */
const Strip: React.FC<{ pad: PadDemo; layout: Layout; size: Size }> = ({ pad, layout, size }) => {
  const phone = size === 'phone';
  const column = layout === 'rail' && !phone;
  const scrollRow = 'flex overflow-x-auto [&>*]:w-[210px] [&>*]:shrink-0';
  const slotsClass = layout === 'rail' ? (phone ? 'grid grid-cols-2' : 'grid grid-cols-1')
    : phone ? scrollRow
    : layout === 'palette' || size === 'tablet' ? 'grid grid-cols-2' : 'grid grid-cols-4';
  const select = `${SELECT_CLASS} ${column ? 'w-full' : 'w-40'}`;
  return (
    <>
      <div className={`flex gap-1.5 ${column ? 'flex-col items-stretch' : 'flex-wrap items-center'}`}>
        <CustomSelect prefix="Target" value={pad.target} onChange={pad.setTarget} options={TARGET_OPTIONS} title="What the pad acts on" className={select} />
        <CustomSelect prefix="Set" value={pad.setName} onChange={pad.loadSet} options={pad.setNames.map((n) => ({ value: n, label: n }))} title="Saved sets of four" className={select} />
        <Button size="sm" className="font-normal" onClick={pad.saveSet}>Save set</Button>
        <Button size="sm" variant={pad.hold ? 'primary' : 'default'} aria-pressed={pad.hold} className="font-normal" onClick={pad.toggleHold}>Hold</Button>
        <Button size="sm" className="font-normal" title="For touch screens: the same pad without the key" onClick={() => pad.setButtonLayer(true)}>Touch pad</Button>
        <span data-testid="pad-status" className="text-[11px] text-text-primary">{statusText(pad)}</span>
        <span className="text-[10px] text-text-secondary">Hold {PAD_KEY} and move the pointer. Limiter after slot 4.</span>
      </div>
      <div className={`${slotsClass} gap-1.5`}>
        {pad.slots.map((_, i) => <Slot key={i} pad={pad} index={i} />)}
      </div>
    </>
  );
};

/** Moves with its title bar; the position never goes through React state. */
const Palette: React.FC<{ narrow: boolean; onClose: () => void; children: React.ReactNode }> = ({ narrow, onClose, children }) => {
  const win = useRef<HTMLDivElement>(null);
  const drag = useRef({ x: 0, y: 0, startX: 0, startY: 0, on: false });
  return (
    <div ref={win} className={`absolute top-10 right-2 ${narrow ? 'w-[350px]' : 'w-[430px]'} rounded border border-dark-borderLight bg-dark-bgSecondary shadow-lg`}>
      <div
        className="h-7 pl-2 flex items-center gap-2 border-b border-dark-border cursor-move touch-none select-none"
        onPointerDown={(e) => {
          e.currentTarget.setPointerCapture?.(e.pointerId);
          drag.current = { ...drag.current, startX: e.clientX - drag.current.x, startY: e.clientY - drag.current.y, on: true };
        }}
        onPointerMove={(e) => {
          const d = drag.current;
          if (!d.on || !win.current) return;
          d.x = e.clientX - d.startX;
          d.y = e.clientY - d.startY;
          win.current.style.transform = `translate(${d.x}px, ${d.y}px)`;
        }}
        onPointerUp={() => { drag.current.on = false; }}
        onPointerCancel={() => { drag.current.on = false; }}
      >
        <span className="text-[11px] font-medium">Effect pad</span>
        <span className="text-[10px] text-text-secondary">Drag here to move</span>
        <Button variant="icon" size="icon" aria-label="Close effect pad" className="ml-auto" onPointerDown={(e) => e.stopPropagation()} onClick={onClose}><X size={14} /></Button>
      </div>
      <div className="p-1.5 flex flex-col gap-1.5">{children}</div>
    </div>
  );
};

const HOST_LINE: Record<Host, string> = {
  tracker: 'Position 04, row 06, 125 BPM',
  clips: 'Scene 2 playing, 125 BPM',
  dj: 'Deck A 124.0 BPM, Deck B 126.5 BPM',
};

/** What the player must keep seeing in each view, as plain mocks. */
const HostBody: React.FC<{ host: Host; phone: boolean }> = ({ host, phone }) => {
  if (host === 'tracker') return <MiniPattern seed={3} channels={phone ? [0, 1] : [0, 1, 3, 4]} rows={16} playRow={6} />;
  if (host === 'clips') {
    const columns = DEMO_CHANNELS.slice(0, phone ? 3 : 5);
    return (
      <div className="grid gap-1" style={{ gridTemplateColumns: `repeat(${columns.length}, minmax(0, 1fr))` }}>
        {columns.map((c) => <div key={c.name} className="text-[11px] text-text-secondary">{c.name}</div>)}
        {Array.from({ length: 5 * columns.length }, (_, i) => {
          const channel = columns[i % columns.length];
          const filled = noise(i + 7) > 0.35;
          return (
            <div key={i} className={`h-9 px-1.5 flex items-center rounded border border-dark-border text-[11px] ${filled ? 'bg-dark-bgTertiary text-text-primary' : 'bg-dark-bg text-text-muted'}`} style={filled ? { borderLeft: `3px solid ${channel.color ?? 'transparent'}` } : undefined}>
              {filled ? `Clip ${i + 1}` : 'Empty'}
            </div>
          );
        })}
      </div>
    );
  }
  return (
    <div className="flex flex-col gap-2">
      {['A', 'B'].map((deck, d) => (
        <div key={deck} className="rounded border border-dark-border bg-dark-bgSecondary p-2">
          <div className="text-[11px] text-text-secondary mb-1">Deck {deck}</div>
          <div className="h-14 flex items-center gap-px">
            {Array.from({ length: phone ? 60 : 140 }, (_, i) => <div key={i} className={`flex-1 ${i < 40 ? 'bg-accent-primary' : 'bg-text-muted'}`} style={{ height: `${15 + noise(i + d * 200) * 85}%` }} />)}
          </div>
        </div>
      ))}
      <div className="flex items-center gap-2 text-[11px] text-text-secondary">
        Crossfader
        <div className="relative flex-1 h-2 rounded bg-dark-bgTertiary"><div className="absolute -top-1 left-[42%] w-3 h-4 rounded-sm bg-text-primary" /></div>
      </div>
    </div>
  );
};

const XyPadDraft: React.FC = () => {
  const pad = usePadDemo();
  const [layout, setLayout] = useState<Layout>('bar');
  const [host, setHost] = useState<Host>('tracker');
  const [sizeId, setSizeId] = useState<Size>('desktop');
  const [open, setOpen] = useState(true);
  const size = SIZES.find((s) => s.id === sizeId) ?? SIZES[0];
  const phone = sizeId === 'phone';
  const railBeside = layout === 'rail' && !phone;
  const strip = <Strip pad={pad} layout={layout} size={sizeId} />;

  return (
    <>
      <div className="flex flex-wrap items-center gap-2">
        <TabStrip tabs={(Object.keys(LAYOUTS) as Layout[]).map((id) => ({ id, label: LAYOUTS[id].tab }))} active={layout} onChange={setLayout} ariaLabel="Strip layout" />
        <TabStrip tabs={HOSTS} active={host} onChange={setHost} ariaLabel="View" />
        <TabStrip tabs={SIZES.map(({ id, label }) => ({ id, label }))} active={sizeId} onChange={setSizeId} ariaLabel="Width" />
      </div>
      <p className="text-[11px] text-text-secondary">
        Try it: hold {PAD_KEY} (the key under Escape) and move the pointer anywhere in the window. The window is the pad: left to right is X, bottom to top is Y.
        Let go for dry. Click while holding the key to switch Hold. Switching to another window ends it. The strip below is all that stays on screen.
      </p>
      <DraftSection title={LAYOUTS[layout].title} tradeOff={LAYOUTS[layout].tradeOff} recommended={layout === 'bar'}>
        <div data-layout={layout} className="relative flex flex-col rounded border border-dark-border bg-dark-bg overflow-hidden" style={{ width: size.width, height: size.height }}>
          <div className="min-h-[32px] px-2 py-1 flex flex-wrap items-center gap-2 border-b border-dark-border bg-dark-bgSecondary">
            <span className="text-[11px] font-medium">{HOSTS.find((h) => h.id === host)?.label}</span>
            <span className="text-[11px] text-text-secondary">{HOST_LINE[host]}</span>
            <Button size="sm" variant={open ? 'primary' : 'default'} aria-pressed={open} className="ml-auto font-normal" onClick={() => setOpen(!open)}>Effect pad</Button>
          </div>
          <div className={`flex-1 min-h-0 flex ${railBeside ? 'flex-row' : 'flex-col'}`}>
            <div className="flex-1 min-w-0 min-h-0 overflow-hidden p-2"><HostBody host={host} phone={phone} /></div>
            {open && layout !== 'palette' && (
              <div className={`shrink-0 p-1.5 flex flex-col gap-1.5 bg-dark-bgSecondary border-dark-border overflow-y-auto ${railBeside ? 'w-[200px] border-l' : 'border-t max-h-[60%]'}`}>{strip}</div>
            )}
          </div>
          {open && layout === 'palette' && <Palette narrow={phone} onClose={() => setOpen(false)}>{strip}</Palette>}
        </div>
      </DraftSection>
      {pad.layer !== 'off' && <PadLayer pad={pad} />}
      <DraftNotes
        exists={[
          'About 80 hold-to-play effect actions for the DJ pads (DjFxActions). Fixed sweeps, no X and Y.',
          'Over 100 registry effects: filters, delays, reverbs, bit crusher, tape, vocoder, granular freeze, frequency shifter.',
          'Missing: a beat looper on live audio. Today\'s stutter only chops the volume.',
          `The key ${PAD_KEY} is not used by any keyboard scheme, note entry, the clip launcher or the DJ view.`,
        ]}
        questions={[
          'A, B or C for the strip?',
          `Is ${PAD_KEY} the right key? A keyboard without it needs a second choice: its top left key is taken by FastTracker 2, OctaMED and the DJ view.`,
          'Click while the key is down switches Hold. Good, or a second key?',
          'Readout by the pointer as drawn, or only in the strip?',
          'The Touch pad button gives the same layer on a touch screen. Keep it?',
          'With the strip closed the key still works. Good, or should closing switch the pad off?',
        ]}
      />
    </>
  );
};

export default XyPadDraft;
