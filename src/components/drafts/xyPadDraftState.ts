/**
 * Fake state of the X/Y effect pad draft (plan: thoughts/shared/plans/2026-12-22-xy-effect-pad.md,
 * section "no visible pad"). Hold the pad key and the whole window is the pad.
 * Draft code: no audio, no store. Pointer moves write to the page directly, never through React state.
 */
import { useEffect, useRef, useState, type KeyboardEvent as ReactKeyboardEvent, type PointerEvent as ReactPointerEvent } from 'react';
import type { SelectOptions } from '@components/common/CustomSelect';
import { DEMO_CHANNELS } from './draftParts';

/**
 * The proposed pad key, matched by the character it types: the key under Escape on a Swedish Mac keyboard.
 * Checked 2026-12-22: no '§' in public/keyboard-schemes/*.json, src/engine/keyboard, useGlobalKeyboardHandler,
 * DJKeyboardHandler, originalFormatKeys or the clip launcher. Taken and so not proposed: Backquote (FastTracker 2
 * edit step, OctaMED auto space, DJ), '<' (CheeseCutter octave, Impulse Tracker instrument), right Shift and
 * right Option (restart keys), right Command (play pattern), Caps Lock (record), Tab, Space.
 */
export const PAD_KEY = '§';

export interface PadEffect { label: string; group: string; x: string; y: string; /** X is a beat division. */ sync?: boolean }

const LOOP = 'Stutter and loop', DIRT = 'Filter and dirt', ECHO = 'Echo and dub', GRAIN = 'Grain clouds and vocoder';
export const PAD_EFFECTS: Record<string, PadEffect> = {
  stutter: { label: 'Stutter', group: LOOP, x: 'Slice length', y: 'Pitch drop', sync: true },
  beatLoop: { label: 'Beat loop', group: LOOP, x: 'Loop length', y: 'High cut', sync: true },
  reverse: { label: 'Reverse', group: LOOP, x: 'Slice length', y: 'Mix', sync: true },
  tapeStop: { label: 'Tape stop', group: LOOP, x: 'Stop time', y: 'Wobble' },
  lowPass: { label: 'Low pass filter', group: DIRT, x: 'Cutoff', y: 'Resonance' },
  highPass: { label: 'High pass filter', group: DIRT, x: 'Cutoff', y: 'Resonance' },
  bitCrusher: { label: 'Bit crusher', group: DIRT, x: 'Sample rate', y: 'Bit depth' },
  ringModulator: { label: 'Ring modulator', group: DIRT, x: 'Frequency', y: 'Mix' },
  tapeEcho: { label: 'Tape echo', group: ECHO, x: 'Delay time', y: 'Feedback', sync: true },
  dubEcho: { label: 'Dub echo', group: ECHO, x: 'Delay time', y: 'Feedback and tone', sync: true },
  springReverb: { label: 'Spring reverb', group: ECHO, x: 'Decay', y: 'Mix' },
  grainCloud: { label: 'Grain cloud', group: GRAIN, x: 'Position', y: 'Grain size' },
  timeStretch: { label: 'Time stretch', group: GRAIN, x: 'Stretch', y: 'Pitch' },
  vocoder: { label: 'Vocoder', group: GRAIN, x: 'Carrier pitch', y: 'Bands' },
  frequencyShifter: { label: 'Frequency shifter', group: GRAIN, x: 'Shift', y: 'Feedback' },
};

export const EFFECT_OPTIONS: SelectOptions = [LOOP, DIRT, ECHO, GRAIN].map((group) => ({
  label: group,
  options: Object.entries(PAD_EFFECTS).filter(([, e]) => e.group === group).map(([value, e]) => ({ value, label: e.label })),
}));

export type Axes = 'normal' | 'flipX' | 'flipY' | 'flipBoth' | 'swap';
export const AXES_OPTIONS: { value: Axes; label: string }[] = [
  { value: 'normal', label: 'X right, Y up' },
  { value: 'flipX', label: 'X left, Y up' },
  { value: 'flipY', label: 'X right, Y down' },
  { value: 'flipBoth', label: 'X left, Y down' },
  { value: 'swap', label: 'X and Y swapped' },
];

export const TARGET_OPTIONS: SelectOptions = [
  { value: 'master', label: 'Master' },
  { label: 'Channel', options: DEMO_CHANNELS.map((c) => ({ value: `channel:${c.name}`, label: c.name })) },
  { label: 'Deck', options: ['A', 'B'].map((d) => ({ value: `deck:${d}`, label: `Deck ${d}` })) },
];

export const DIVISIONS = ['1/32', '1/16', '1/8', '1/4', '1/2', '1 bar'];

export interface PadSlot { effect: string; on: boolean; depth: number; axes: Axes }
/** idle = dry; touched = the pointer steers; held = left where Hold caught it. */
export type PadTouch = 'idle' | 'touched' | 'held';
/** Who turned the whole-window layer on: the pad key, or the strip button for touch screens. */
export type PadLayerMode = 'off' | 'key' | 'button';

const slot = (effect: string, on: boolean, depth = 70, axes: Axes = 'normal'): PadSlot => ({ effect, on, depth, axes });
const FIRST_SETS: Record<string, PadSlot[]> = {
  'Dub wreck': [slot('lowPass', true), slot('stutter', true, 100), slot('dubEcho', false, 55), slot('grainCloud', false, 60)],
  'Glitch break': [slot('beatLoop', true, 100), slot('bitCrusher', true, 45), slot('reverse', true, 80, 'swap'), slot('tapeEcho', false, 40)],
  'Cloud wash': [slot('grainCloud', true, 80), slot('frequencyShifter', true, 35, 'flipY'), slot('springReverb', true, 60), slot('highPass', false, 50)],
};

const percent = (v: number) => `${Math.round(v * 100)}%`;
const clamp01 = (v: number) => Math.min(1, Math.max(0, v || 0));

/** Window pixels to pad position: x left to right, y bottom to top, both 0..1. */
export const padPosition = (clientX: number, clientY: number) => ({
  x: clamp01(clientX / (window.innerWidth || 1)),
  y: clamp01(1 - clientY / (window.innerHeight || 1)),
});

/** What one slot does at pad position x, y: its two parameters with their values. */
export function slotReadout(s: PadSlot, x: number, y: number): string {
  const effect = PAD_EFFECTS[s.effect];
  const [ex, ey] = s.axes === 'swap' ? [y, x] : [s.axes === 'flipX' || s.axes === 'flipBoth' ? 1 - x : x, s.axes === 'flipY' || s.axes === 'flipBoth' ? 1 - y : y];
  const xValue = effect.sync ? DIVISIONS[Math.min(DIVISIONS.length - 1, Math.floor(ex * DIVISIONS.length))] : percent(ex);
  return `${effect.x} ${xValue}, ${effect.y} ${percent(ey)}`;
}

/** Whether the window's X or Y is a beat grid now. */
export function padGrid(slots: PadSlot[]) {
  const synced = slots.filter((s) => s.on && PAD_EFFECTS[s.effect].sync);
  return { x: synced.some((s) => s.axes !== 'swap'), y: synced.some((s) => s.axes === 'swap') };
}

export function usePadDemo() {
  const [sets, setSets] = useState(FIRST_SETS);
  const [setName, setSetName] = useState('Dub wreck');
  const [slots, setSlots] = useState(FIRST_SETS['Dub wreck']);
  const [hold, setHold] = useState(false);
  const [touch, setTouch] = useState<PadTouch>('idle');
  const [layer, setLayer] = useState<PadLayerMode>('off');
  const [target, setTarget] = useState('master');
  const position = useRef({ x: 0.5, y: 0.5 });
  const live = useRef({ slots, touch, hold, layer });
  const readouts = useRef(new Map<string, HTMLElement>());
  const dragged = useRef<number | null>(null);

  const write = () => {
    const { slots: now, touch: state } = live.current;
    now.forEach((s, i) => {
      const text = !s.on ? 'Off' : state === 'idle' ? 'Dry' : slotReadout(s, position.current.x, position.current.y);
      for (const place of ['strip', 'pointer']) {
        const el = readouts.current.get(place + i);
        if (el) el.textContent = text;
      }
    });
  };
  useEffect(() => { live.current = { slots, touch, hold, layer }; write(); });

  // The pad key. Capture phase, so note entry and the view shortcuts never see it.
  useEffect(() => {
    let pointer = { x: window.innerWidth / 2, y: window.innerHeight / 2 };
    let heldCode: string | null = null;
    const end = () => {
      heldCode = null;
      if (live.current.layer === 'off') return;
      setLayer('off');
      setTouch(live.current.hold ? 'held' : 'idle');
    };
    const onPointer = (e: PointerEvent) => { pointer = { x: e.clientX, y: e.clientY }; };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key !== PAD_KEY && e.code !== heldCode) return;
      e.preventDefault();
      e.stopPropagation();
      if (e.repeat || heldCode) return;
      heldCode = e.code;
      position.current = padPosition(pointer.x, pointer.y);
      setLayer('key');
      setTouch('touched');
    };
    // By code: Shift pressed meanwhile changes the character the key gives on release.
    const onKeyUp = (e: KeyboardEvent) => { if (heldCode !== null && e.code === heldCode) end(); };
    const onHidden = () => { if (document.hidden) end(); };
    window.addEventListener('pointermove', onPointer, { capture: true, passive: true });
    window.addEventListener('keydown', onKeyDown, true);
    window.addEventListener('keyup', onKeyUp, true);
    window.addEventListener('blur', end); // a key release the window never saw must not leave the effect on
    document.addEventListener('visibilitychange', onHidden);
    return () => {
      window.removeEventListener('pointermove', onPointer, true);
      window.removeEventListener('keydown', onKeyDown, true);
      window.removeEventListener('keyup', onKeyUp, true);
      window.removeEventListener('blur', end);
      document.removeEventListener('visibilitychange', onHidden);
    };
  }, []);

  const move = (from: number, to: number) => {
    if (to < 0 || to >= slots.length || to === from) return;
    setSlots((list) => { const next = [...list]; next.splice(to, 0, next.splice(from, 1)[0]); return next; });
  };

  return {
    slots, hold, touch, layer, target, setTarget, setName, setNames: Object.keys(sets), position,
    anyOn: slots.some((s) => s.on),
    setSlot: (index: number, patch: Partial<PadSlot>) => setSlots((list) => list.map((s, i) => (i === index ? { ...s, ...patch } : s))),
    toggleHold: () => { setHold(!hold); if (hold && touch === 'held') setTouch('idle'); },
    loadSet: (name: string) => { setSetName(name); setSlots(sets[name]); },
    saveSet: () => {
      const name = `My set ${Object.keys(sets).length - 2}`;
      setSets({ ...sets, [name]: slots });
      setSetName(name);
    },
    /** The strip button for touch screens: the same layer, played with a finger down. */
    setButtonLayer: (on: boolean) => { setLayer(on ? 'button' : 'off'); if (!on) setTouch(hold ? 'held' : 'idle'); },
    down: (x: number, y: number) => { position.current = { x, y }; setTouch('touched'); },
    /** Causes no React render. */
    moveTo: (x: number, y: number) => { position.current = { x, y }; write(); },
    up: () => setTouch(live.current.hold ? 'held' : 'idle'),
    readoutRef: (place: 'strip' | 'pointer', index: number) => (el: HTMLElement | null) => {
      if (el) readouts.current.set(place + index, el); else readouts.current.delete(place + index);
    },
    /** Props of a slot's move handle: drag with mouse, finger or pen, or the arrow keys. */
    moveHandle: (index: number) => ({
      onPointerDown: (e: ReactPointerEvent<HTMLElement>) => { e.currentTarget.setPointerCapture?.(e.pointerId); dragged.current = index; },
      onPointerMove: (e: ReactPointerEvent<HTMLElement>) => {
        if (dragged.current === null) return;
        const over = document.elementFromPoint?.(e.clientX, e.clientY)?.closest<HTMLElement>('[data-slot]');
        const to = over ? Number(over.dataset.slot) : dragged.current;
        if (to !== dragged.current) { move(dragged.current, to); dragged.current = to; }
      },
      onPointerUp: () => { dragged.current = null; },
      onPointerCancel: () => { dragged.current = null; },
      onKeyDown: (e: ReactKeyboardEvent<HTMLElement>) => {
        const step = e.key === 'ArrowUp' || e.key === 'ArrowLeft' ? -1 : e.key === 'ArrowDown' || e.key === 'ArrowRight' ? 1 : 0;
        if (step) { e.preventDefault(); move(index, index + step); }
      },
    }),
  };
}

export type PadDemo = ReturnType<typeof usePadDemo>;
