/**
 * D50Hardware.tsx - drawn panel of the Roland D-50 (type D50, engine D50Synth), laid out after the owner's reference
 * picture (2026-12-25): joystick, volume, display and select buttons in the black band, two rows of sliders, the
 * structure chooser, the two printed diagrams and the keyboard. Vector drawing only; it scales with its panel.
 *
 * One state with the knob panel (useD50Editing), one table (engine/d50/d50Params.ts). The slider rows show the part
 * of the patch the select buttons choose: a tone as in the picture, a partial, the patch, or the playing controls.
 * A control the engine cannot serve is drawn dim and marked `data-inactive` with its reason.
 */
import React, { useEffect, useRef, useState } from 'react';
import * as Tone from 'tone';
import { getToneEngine } from '@engine/ToneEngine';
import { useInstrumentStore } from '@stores/useInstrumentStore';
import {
  D50_NAMES, D50_PAGES, D50_PARAMS, D50_PLAYING, d50NameOf, d50NameWrites, d50ValueAt,
  type D50Name, type D50Param, type D50Section,
} from '@/engine/d50/d50Params';
import { D50_VOLUME_DEFAULT, useD50Editing, useD50WavesMissing } from '../controls/useD50Patches';
import { usePanelRoomWidth } from './usePanelRoom';

interface D50HardwareProps {
  config: Record<string, unknown>;
  onChange: (updates: Record<string, unknown>) => void;
  instrumentId?: number;
}

/** The casing's own colours, read off the reference picture. */
const C = {
  casing: '#101114', grille: '#2a2c33', band: '#08090b', bandEdge: '#3a3d47', panel: '#3a3d4a', panelTop: '#454856',
  ink: '#e4e9f2', line: '#9dbbe8', chosen: '#4f9be8', lamp: '#ff3b30', lampOff: '#3d1512',
  button: '#1b1c21', buttonEdge: '#4a4d58', slot: '#2b2d37', tick: '#a4a9bb', cap: '#0b0b0d', capLine: '#ededed',
  screen: '#050806', screenInk: '#7dff8e', chip: '#e9edf3', chipInk: '#15161a',
  white: '#f4f4f1', whiteDown: '#b9c6da', black: '#121214', blackDown: '#3b5f8f',
} as const;
const FONT = 'Inter, Helvetica, Arial, sans-serif';
const MONO = 'ui-monospace, Menlo, monospace';
const WIDTH = 1000;
const PANEL_BOTTOM = 590;
const HEIGHT = 680;
/** A short room never shrinks the panel below this width (lettering about 4 px): from there the editor scrolls. */
const LEAST_FIT_WIDTH = 700;

export const D50WavesNotice: React.FC = () => (
  <div role="status" className="p-2 bg-dark-bgSecondary border border-accent-warning rounded text-xs text-text-primary">
    The PCM wave ROMs of the D-50 are not loaded. Synthesized partials play; partials that use a PCM wave are silent.
  </div>
);

// ── What the slider rows show ──
interface Item { param: D50Param; lines: string[]; x: number }
interface Group { title: string; items: Item[] }
type Rows = Group[][];
const SLOT = 40;
const FIRST = 58;
const PER_ROW = 23;
const ROW_Y = [190, 325, 460];
const TRACK = 88;
const CAP = 13;

const BY_ID = new Map(D50_PARAMS.map((p) => [p.id, p]));
const need = (id: string): D50Param => {
  const p = BY_ID.get(id);
  if (!p) throw new Error(`D-50 panel: no value "${id}"`);
  return p;
};
const PAGE_LABEL = new Map<string, string>([
  ...D50_PAGES.flatMap((page) => page.sections.flatMap((s) => s.params.map((p): [string, string] => [p.key, page.label]))),
  ...D50_PLAYING.map((p): [string, string] => [p.key, 'Playing']),
]);
const VOLUME: D50Param = {
  id: 'volume', key: 'volume', label: 'Volume', name: 'Volume', min: 0, max: 1, defaultValue: D50_VOLUME_DEFAULT,
  text: (v) => `${Math.round(v * 100)}%`,
};
const fullName = (p: D50Param): string => (PAGE_LABEL.has(p.key) && PAGE_LABEL.get(p.key) !== 'Playing' ? `${PAGE_LABEL.get(p.key)} ${p.name}` : p.name);

/** A table label as panel print: capitals, lines of nine characters at most (a slider is 40 wide). */
const wrap = (label: string): string[] => label.toUpperCase().split(' ').reduce<string[]>((lines, word) => {
  const last = lines[lines.length - 1];
  if (last !== undefined && `${last} ${word}`.length <= 9) lines[lines.length - 1] = `${last} ${word}`;
  else lines.push(word);
  return lines;
}, []);

/** Sections one after the other, a section never split over two rows. */
function flow(sections: D50Section[]): Rows {
  const rows: Rows = [[]];
  let column = 0;
  for (const s of sections) {
    if (column + s.params.length > PER_ROW) { rows.push([]); column = 0; }
    rows[rows.length - 1].push({
      title: s.title.toUpperCase(),
      items: s.params.map((param, i) => ({ param, lines: wrap(param.label), x: FIRST + (column + i) * SLOT })),
    });
    column += s.params.length;
  }
  return rows;
}

/** A tone as the picture prints it: [id in the tone, print, x when it leaves the 40 grid]. */
type Spot = [id: string, print: string, x?: number];
type ToneGroup = [title: string, x: number, spots: Spot[]];
const lfo = (n: number, x: number): ToneGroup => [`LFO ${n}`, x, [[`lfo${n}.wave`, 'WF'], [`lfo${n}.rate`, 'RATE'], [`lfo${n}.delay`, 'DELAY'], [`lfo${n}.sync`, 'SYNC']]];
const TONE_ROWS: ToneGroup[][] = [
  [
    ['', 58, [['structure', 'STRUC-|TURE'], ['partialBalance', 'PART|BALANCE']]],
    ['PITCH MOD', 138, [['pitch.lfoDepth', 'LFO D'], ['pitch.lever', 'LEVER'], ['pitch.after', 'AFTER']]],
    lfo(1, 258), lfo(2, 418), lfo(3, 578),
    ['PITCH ENV', 740, [['pitch.env.time1', 'T1'], ['pitch.env.time2', 'T2'], ['pitch.env.time3', 'T3'], ['pitch.env.time4', 'T4'], ['pitch.timeKf', 'TKF']]],
  ],
  [
    ['LOW EQ', 58, [['eq.lowFreq', 'FREQ'], ['eq.lowGain', 'GAIN']]],
    ['HIGH EQ', 138, [['eq.highFreq', 'FREQ'], ['eq.highQ', 'Q'], ['eq.highGain', 'GAIN']]],
    ['CHORUS', 258, [['chorus.type', 'TYPE'], ['chorus.rate', 'RATE', 393], ['chorus.depth', 'DEPTH', 433], ['chorus.balance', 'BAL', 473]]],
    ['PITCH ENV', 513, [
      ['pitch.env.level0', 'L0'], ['pitch.env.level1', 'L1'], ['pitch.env.level2', 'L2'],
      ['pitch.env.sustainlevel', 'SUS L'], ['pitch.env.endlevel', 'END L'], ['pitch.velo', 'VELO'],
    ]],
  ],
];
const toneRows = (tone: string): Rows => TONE_ROWS.map((row) => row.map(([title, x, spots]) => ({
  title,
  items: spots.map(([id, print, at], i) => ({ param: need(`${tone}.${id}`), lines: print.split('|'), x: at ?? x + i * SLOT })),
})));
const isTone = (page: string): boolean => page.endsWith('.common');
const OPTION = 'option';
const ROWS = new Map<string, Rows>([
  ...D50_PAGES.map((page): [string, Rows] => [page.id, isTone(page.id) ? toneRows(page.id.split('.')[0]) : flow(page.sections)]),
  [OPTION, flow([{ title: 'Playing', params: D50_PLAYING }])],
]);

/** The seven structures as the panel prints them: upper source, lower source, ring modulator. */
const STRUCTURES: Array<[string, string, boolean]> = [
  ['S', 'S', false], ['S', 'S', true], ['P', 'S', false], ['P', 'S', true], ['S', 'P', true], ['P', 'P', false], ['P', 'P', true],
];
const [PATCH_NAME, UPPER_NAME, LOWER_NAME] = D50_NAMES;
const KEY_NAMES = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];
const noteName = (midi: number): string => `${KEY_NAMES[midi % 12]}${Math.floor(midi / 12) - 1}`;
const FIRST_KEY = 36;
const LAST_KEY = 96;
const clamp01 = (v: number): number => Math.min(1, Math.max(0, v));

// ── Drawn parts ──
const Ink: React.FC<{ x: number; y: number; size?: number; anchor?: 'start' | 'middle' | 'end'; fill?: string; weight?: number; font?: string; children: React.ReactNode }> = ({
  x, y, size = 6.5, anchor = 'middle', fill = C.ink, weight = 700, font = FONT, children,
}) => (
  <text x={x} y={y} fontSize={size} textAnchor={anchor} fill={fill} fontWeight={weight} fontFamily={font} style={{ pointerEvents: 'none', userSelect: 'none' }}>
    {children}
  </text>
);

/** A line of the display; a text too long for its place is set narrower, never cut. */
const SCREEN_SIZE = 11;
const ScreenLine: React.FC<{ x: number; y: number; room: number; children: string }> = ({ x, y, room, children }) => (
  <text
    x={x} y={y} fontSize={SCREEN_SIZE} fill={C.screenInk} fontFamily={MONO} style={{ pointerEvents: 'none', userSelect: 'none' }}
    {...(children.length * SCREEN_SIZE * 0.6 > room ? { textLength: room, lengthAdjust: 'spacingAndGlyphs' } : {})}
  >
    {children}
  </text>
);

/** Pointer drag with one write per animation frame (docs/CONTROL_PATTERNS.md). */
function useFrameDrag(): (move: (ev: PointerEvent) => void) => void {
  const frame = useRef(0);
  const stop = useRef<(() => void) | null>(null);
  useEffect(() => () => { stop.current?.(); cancelAnimationFrame(frame.current); }, []);
  return (move) => {
    let last: PointerEvent | null = null;
    const onMove = (ev: PointerEvent) => {
      last = ev;
      if (!frame.current) frame.current = requestAnimationFrame(() => { frame.current = 0; if (last) move(last); });
    };
    const up = () => stop.current?.();
    stop.current = () => {
      document.removeEventListener('pointermove', onMove);
      document.removeEventListener('pointerup', up);
      stop.current = null;
    };
    document.addEventListener('pointermove', onMove);
    document.addEventListener('pointerup', up);
  };
}

interface SliderProps {
  x: number;
  top: number;
  height?: number;
  /** 0 to 1 */
  turn: number;
  value: number;
  min: number;
  max: number;
  /** One arrow key press, in turn. */
  step: number;
  name: string;
  text: string;
  defaultTurn: number;
  onTurn: (turn: number) => void;
  onShow?: () => void;
}
// shortcut: no MIDI fast path (useKnobImperative turns a knob, not a cap); a controller moves the cap through the store. Add one if that lags.
const Slider: React.FC<SliderProps> = ({ x, top, height = TRACK, turn, value, min, max, step, name, text, defaultTurn, onTurn, onShow }) => {
  const turnRef = useRef(turn);
  const onTurnRef = useRef(onTurn);
  useEffect(() => { turnRef.current = turn; onTurnRef.current = onTurn; });
  const drag = useFrameDrag();
  const write = (t: number) => { turnRef.current = clamp01(t); onTurnRef.current(turnRef.current); };
  const travel = height - CAP;
  const capY = top + (1 - clamp01(turn)) * travel;
  return (
    <g
      role="slider" tabIndex={0} aria-label={name} aria-orientation="vertical"
      aria-valuemin={min} aria-valuemax={max} aria-valuenow={value} aria-valuetext={text}
      className="group text-accent-primary focus:outline-none" style={{ cursor: 'ns-resize', touchAction: 'none' }}
      onFocus={onShow}
      onDoubleClick={() => write(defaultTurn)}
      onPointerDown={(e) => {
        e.preventDefault();
        e.currentTarget.focus();
        const pixels = (e.currentTarget.getBoundingClientRect().height || height) * (travel / height);
        const startY = e.clientY;
        const start = turnRef.current;
        drag((ev) => onTurnRef.current(clamp01(start + (startY - ev.clientY) / pixels)));
      }}
      onKeyDown={(e) => {
        if (e.key === 'ArrowUp' || e.key === 'ArrowRight') write(turnRef.current + step);
        else if (e.key === 'ArrowDown' || e.key === 'ArrowLeft') write(turnRef.current - step);
        else if (e.key === 'Home') write(0);
        else if (e.key === 'End') write(1);
        else return;
        e.preventDefault();
      }}
    >
      <title>{`${name}: ${text}`}</title>
      <rect x={x - 13} y={top} width={26} height={height} rx={1} fill={C.slot} />
      {Array.from({ length: 11 }, (_, i) => {
        const y = top + CAP / 2 + (i * travel) / 10;
        return <path key={i} d={`M${x - 12} ${y}h5M${x + 7} ${y}h5`} stroke={C.tick} strokeWidth={0.6} />;
      })}
      <rect x={x - 1.5} y={top + 3} width={3} height={height - 6} fill="#000" />
      <rect x={x - 9} y={capY + 3} width={22} height={CAP} rx={1.5} fill="#000" opacity={0.4} />
      <rect x={x - 11} y={capY} width={22} height={CAP} rx={1.5} fill={C.cap} stroke="#2c2d33" strokeWidth={0.6} />
      <rect x={x - 9} y={capY + CAP / 2 - 0.6} width={18} height={1.2} fill={C.capLine} />
      <rect x={x - 14} y={top - 1} width={28} height={height + 2} rx={2} fill="none" stroke="currentColor" strokeWidth={1} className="opacity-0 group-focus-visible:opacity-100" />
    </g>
  );
};

interface PanelButtonProps {
  x: number;
  y: number;
  w?: number;
  h?: number;
  name: string;
  /** With a lamp: lit or dark. */
  lit?: boolean;
  pressed?: boolean;
  /** Why it does nothing here; the button is then drawn dim. */
  inactive?: string;
  onClick?: () => void;
  children?: React.ReactNode;
}
const PanelButton: React.FC<PanelButtonProps> = ({ x, y, w = 36, h = 12, name, lit, pressed, inactive, onClick, children }) => (
  <g
    role="button" aria-label={name} aria-pressed={pressed ?? lit} tabIndex={inactive ? -1 : 0}
    {...(inactive ? { 'aria-disabled': true, 'data-inactive': inactive, opacity: 0.35 } : {})}
    className="group text-accent-primary focus:outline-none" style={{ cursor: inactive ? 'default' : 'pointer' }}
    onClick={inactive ? undefined : onClick}
    onKeyDown={(e) => { if (!inactive && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); onClick?.(); } }}
  >
    <title>{inactive ? `${name}: ${inactive}` : name}</title>
    <rect x={x - w / 2} y={y} width={w} height={h} rx={1.5} fill={C.button} stroke="#000" strokeWidth={0.8} />
    <path d={`M${x - w / 2 + 1} ${y + 1}h${w - 2}`} stroke={C.buttonEdge} strokeWidth={0.8} />
    {lit !== undefined && <rect x={x - 4} y={y + h / 2 - 1.5} width={8} height={3} rx={0.5} fill={lit ? C.lamp : C.lampOff} />}
    {children}
    <rect x={x - w / 2 - 1.5} y={y - 1.5} width={w + 3} height={h + 3} rx={2} fill="none" stroke="currentColor" strokeWidth={1} className="opacity-0 group-focus-visible:opacity-100" />
  </g>
);

/** A white label of the signal diagram; it chooses the part it names. */
const Chip: React.FC<{ x: number; y: number; w: number; h?: number; name: string; lines: string[]; chosen: boolean; onClick: () => void }> = ({ x, y, w, h = 9, name, lines, chosen, onClick }) => (
  <g role="button" aria-label={name} aria-pressed={chosen} tabIndex={-1} style={{ cursor: 'pointer' }} onClick={onClick}>
    <title>{name}</title>
    <rect x={x} y={y} width={w} height={h} rx={1} fill={chosen ? C.chosen : C.chip} />
    {lines.map((line, i) => (
      <Ink key={line} x={x + w / 2} y={y + h / 2 + 2.2 + (i - (lines.length - 1) / 2) * 6.5} size={5.8} fill={C.chipInk}>{line}</Ink>
    ))}
  </g>
);

/** A name typed over its place on the panel. A space typed at the end is kept until the field is left (the machine pads with spaces). */
const NameInput: React.FC<{ name: D50Name; text: string; x: number; y: number; w: number; h: number; onWrite: (bytes: Record<string, number>) => void; onDone: () => void }> = ({ name, text, x, y, w, h, onWrite, onDone }) => {
  const [draft, setDraft] = useState(text);
  return (
    <foreignObject x={x} y={y} width={w} height={h}>
      <input
        autoFocus aria-label={name.label} value={draft} maxLength={name.length}
        onChange={(e) => { setDraft(e.target.value); onWrite(d50NameWrites(name, e.target.value)); }}
        onBlur={onDone}
        onKeyDown={(e) => { if (e.key === 'Enter' || e.key === 'Escape') onDone(); }}
        style={{ width: '100%', height: '100%', boxSizing: 'border-box', background: C.screen, color: C.screenInk, border: `1px solid ${C.screenInk}`, font: `9px ${MONO}`, padding: '0 3px', outline: 'none' }}
      />
    </foreignObject>
  );
};

export const D50Hardware: React.FC<D50HardwareProps> = ({ config, onChange, instrumentId }) => {
  const { values, latest, write, patches, current, choose, load } = useD50Editing(config, onChange);
  const wavesMissing = useD50WavesMissing(instrumentId);
  const [page, setPage] = useState('upper.common');
  const [shown, setShown] = useState<D50Param | 'about' | null>(null);
  const [naming, setNaming] = useState<D50Name | null>(null);
  const [keyboard, setKeyboard] = useState(true);
  const [down, setDown] = useState<ReadonlySet<number>>(new Set());
  const fileRef = useRef<HTMLInputElement>(null);
  const held = useRef(new Set<number>());
  const drag = useFrameDrag();

  const turnOf = (p: D50Param): number => (values[p.key] - p.min) / (p.max - p.min);
  const set = (p: D50Param, turn: number) => {
    write({ [p.key]: p === VOLUME ? turn : d50ValueAt(p, turn) });
    setShown(p);
  };
  const slider = (p: D50Param, x: number, top: number, height?: number) => (
    <Slider
      key={p.key} x={x} top={top} height={height} turn={turnOf(p)} value={values[p.key]} min={p.min} max={p.max} step={p === VOLUME ? 0.01 : 1 / (p.max - p.min)}
      name={fullName(p)} text={p.text(values[p.key])} defaultTurn={(p.defaultValue - p.min) / (p.max - p.min)}
      onTurn={(turn) => set(p, turn)} onShow={() => setShown(p)}
    />
  );
  const toggle = (p: D50Param) => set(p, values[p.key] ? 0 : 1);
  const open = (next: string) => { setPage(next); setShown(null); setNaming(null); };
  const nameAt = (n: D50Name): string => d50NameOf(n, (position) => values[`b${position}`]);
  const step = (by: number) => { choose((current + by + patches.length) % patches.length); setShown(null); };
  const noPatches = patches.length < 2 ? 'load a patch file with the Patch button to step through its patches' : undefined;

  // ── Keys: through the engine, the way the instrument list and the other drawn panels play ──
  const play = (midi: number, on: boolean) => {
    if (on === held.current.has(midi)) return;
    if (on) held.current.add(midi); else held.current.delete(midi);
    setDown(new Set(held.current));
    const instrument = useInstrumentStore.getState().instruments.find((i) => i.id === instrumentId);
    if (!instrument) return;
    const engine = getToneEngine();
    if (!on) { engine.triggerNoteRelease(instrument.id, noteName(midi), Tone.now(), instrument); return; }
    void engine.ensureInstrumentReady(instrument).then(() => {
      if (held.current.has(midi)) engine.triggerNoteAttack(instrument.id, noteName(midi), Tone.now(), 0.8, instrument);
    });
  };
  const playRef = useRef(play);
  useEffect(() => { playRef.current = play; });
  useEffect(() => () => { for (const midi of [...held.current]) playRef.current(midi, false); }, []);

  // ── Joystick: left to right is the partial balance of the chosen tone (both when none is), up is the upper tone ──
  const tones = page.startsWith('upper') ? ['upper'] : page.startsWith('lower') ? ['lower'] : ['upper', 'lower'];
  const partialBalances = tones.map((tone) => need(`${tone}.partialBalance`));
  const toneBalance = need('patch.toneBalance');
  const stick = (x: number, y: number) => {
    write({ ...Object.fromEntries(partialBalances.map((p) => [p.key, Math.round(clamp01(x) * 100)])), [toneBalance.key]: Math.round(clamp01(y) * 100) });
    setShown(toneBalance);
  };
  const stickX = values[partialBalances[0].key] / 100;
  const stickY = values[toneBalance.key] / 100;

  // ── Display ──
  let screen: { left: [string, string]; right?: [string, string] };
  if (shown === 'about') screen = { left: ['PicoFaceD5 engine by Michi71', 'GPL-3.0-or-later'] };
  else if (shown) screen = { left: [PAGE_LABEL.get(shown.key) ?? 'Instrument', `${shown.name}: ${shown.text(values[shown.key])}`] };
  else {
    screen = {
      left: [current >= 0 ? `${(current >> 3) + 1}-${(current & 7) + 1}:` : 'Patch:', nameAt(PATCH_NAME)],
      right: [`U: ${nameAt(UPPER_NAME)}`, `L: ${nameAt(LOWER_NAME)}`],
    };
  }

  const rows = ROWS.get(page) ?? [];
  const tone = isTone(page) ? page.split('.')[0] : undefined;
  const toneName = tone === 'lower' ? LOWER_NAME : UPPER_NAME;
  const structure = tone ? need(`${tone}.structure`) : undefined;
  const chorusType = tone ? need(`${tone}.chorus.type`) : undefined;
  const partialsOn = (which: string) => need(`${which}.partialsOn`);
  const height = keyboard ? HEIGHT : PANEL_BOTTOM + 4;
  const svgRef = useRef<SVGSVGElement>(null);
  // Owner 2026-12-25: the whole panel shows without scrolling, so the room's height limits the width too
  const roomWidth = usePanelRoomWidth(svgRef, WIDTH / height);

  const selects: Array<[x: number, id: string, print: string]> = [[572, 'patch', 'PATCH'], [622, 'lower.common', 'LOWER'], [672, 'upper.common', 'UPPER']];
  const partials: Array<[x: number, toneId: string, n: number]> = [[572, 'lower', 1], [622, 'lower', 2], [672, 'upper', 1], [722, 'upper', 2]];
  const pageLabel = (id: string): string => D50_PAGES.find((p) => p.id === id)?.label ?? id;
  const whiteKeys = Array.from({ length: LAST_KEY - FIRST_KEY + 1 }, (_, i) => FIRST_KEY + i).filter((m) => !KEY_NAMES[m % 12].includes('#'));
  const keyWidth = 893 / whiteKeys.length;
  const keyProps = (midi: number) => ({
    role: 'button', 'aria-label': `Key ${noteName(midi)}`, 'aria-pressed': down.has(midi), style: { cursor: 'pointer', touchAction: 'none' as const },
    onPointerDown: (e: React.PointerEvent) => { e.preventDefault(); play(midi, true); },
    onPointerUp: () => play(midi, false),
    onPointerLeave: () => play(midi, false),
    // A pointer that is already down plays the keys it slides onto
    onPointerEnter: (e: React.PointerEvent) => { if (e.buttons === 1) play(midi, true); },
  });

  return (
    <div className="w-full p-2 flex flex-col gap-2 [column-span:all]">
      {wavesMissing && <D50WavesNotice />}
      <input
        ref={fileRef} type="file" accept=".syx" className="hidden" aria-label="D-50 patch file"
        onChange={(e) => { void load([...(e.target.files ?? [])]); setShown(null); e.target.value = ''; }}
      />
      <svg
        ref={svgRef} viewBox={`0 0 ${WIDTH} ${height}`} role="group" aria-label="D-50 front panel"
        style={{ width: '100%', height: 'auto', maxWidth: Math.min(1400, Math.max(LEAST_FIT_WIDTH, roomWidth ?? 1400)), display: 'block', margin: '0 auto' }}
      >
        <defs>
          <linearGradient id="d50-band" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0" stopColor="#1d1f25" /><stop offset="0.12" stopColor={C.band} /><stop offset="1" stopColor="#111216" />
          </linearGradient>
          <linearGradient id="d50-panel" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0" stopColor={C.panelTop} /><stop offset="1" stopColor={C.panel} />
          </linearGradient>
          <radialGradient id="d50-ball" cx="0.4" cy="0.35" r="0.7">
            <stop offset="0" stopColor="#5a5d66" /><stop offset="0.5" stopColor="#1c1d21" /><stop offset="1" stopColor="#000" />
          </radialGradient>
        </defs>

        {/* Casing, grille and the level meter */}
        <rect width={WIDTH} height={height} fill={C.casing} />
        {Array.from({ length: 8 }, (_, i) => <path key={i} d={`M10 ${5 + i * 3.6}H${WIDTH - 10}`} stroke={C.grille} strokeWidth={1.6} />)}
        <g data-inactive="the engine does not report its level to the panel" aria-disabled aria-label="Level Meter" role="img">
          <title>Level Meter: the engine does not report its level to the panel</title>
          <rect x={553} y={11} width={139} height={13} fill="#000" />
          {Array.from({ length: 20 }, (_, i) => <rect key={i} x={556 + i * 6.7} y={14} width={5} height={7} fill={i < 13 ? '#123016' : i < 17 ? '#33300f' : '#331210'} />)}
        </g>

        {/* Black band */}
        <rect x={8} y={35} width={WIDTH - 16} height={140} rx={3} fill="url(#d50-band)" stroke={C.bandEdge} strokeWidth={1} />
        <Ink x={22} y={64} size={11} anchor="start" fill="#cfe0f7" weight={800}>Roland</Ink>
        <Ink x={21} y={88} size={27} anchor="start" fill="#b9cdea" weight={800}>D-50</Ink>
        <Ink x={22} y={97} size={7} anchor="start" fill={C.line} weight={500}>LINEAR</Ink>
        <Ink x={22} y={105} size={7} anchor="start" fill={C.line} weight={500}>SYNTHESIZER</Ink>

        {/* Joystick */}
        {([['U', 170, 52, 'M170 60l-4 5h8z'], ['L', 170, 150, 'M170 141l-4-5h8z'], ['1', 122, 104, 'M131 101l5-4v8z'], ['2', 218, 104, 'M209 101l-5-4v8z']] as const).map(([print, x, y, arrow]) => (
          <g key={print}>
            <rect x={x - 4} y={y - 6.5} width={8} height={8} fill={C.chip} />
            <Ink x={x} y={y} size={6.5} fill={C.chipInk}>{print}</Ink>
            <path d={arrow} fill={C.ink} />
          </g>
        ))}
        <g
          role="slider" tabIndex={0} aria-label="Joystick" aria-valuemin={0} aria-valuemax={100} aria-valuenow={values[toneBalance.key]}
          aria-valuetext={`Tone Balance ${values[toneBalance.key]}, Partial Balance ${values[partialBalances[0].key]}`}
          className="group text-accent-primary focus:outline-none" style={{ cursor: 'move', touchAction: 'none' }}
          onPointerDown={(e) => {
            e.preventDefault();
            e.currentTarget.focus();
            const box = e.currentTarget.getBoundingClientRect();
            const at = (ev: { clientX: number; clientY: number }) => stick((ev.clientX - box.left) / (box.width || 1), 1 - (ev.clientY - box.top) / (box.height || 1));
            at(e);
            drag(at);
          }}
          onKeyDown={(e) => {
            const now = latest();
            const x = now[partialBalances[0].key] / 100;
            const y = now[toneBalance.key] / 100;
            if (e.key === 'ArrowUp') stick(x, y + 0.01);
            else if (e.key === 'ArrowDown') stick(x, y - 0.01);
            else if (e.key === 'ArrowLeft') stick(x - 0.01, y);
            else if (e.key === 'ArrowRight') stick(x + 0.01, y);
            else return;
            e.preventDefault();
          }}
        >
          <title>Joystick: up and down is the Tone Balance, left and right the Partial Balance</title>
          <rect x={137} y={68} width={66} height={66} rx={3} fill="#1a1b20" stroke="#000" />
          <rect x={141} y={72} width={58} height={58} rx={2} fill="#0c0d10" stroke={C.buttonEdge} strokeWidth={0.6} />
          <circle cx={170} cy={101} r={22} fill="#050506" />
          <circle cx={170 + (stickX - 0.5) * 26} cy={101 - (stickY - 0.5) * 26} r={14} fill="url(#d50-ball)" stroke="#000" />
          <circle cx={170 + (stickX - 0.5) * 30} cy={101 - (stickY - 0.5) * 30} r={5} fill="#060607" stroke="#33353c" strokeWidth={0.6} />
          <rect x={135} y={66} width={70} height={70} rx={4} fill="none" stroke="currentColor" strokeWidth={1} className="opacity-0 group-focus-visible:opacity-100" />
        </g>

        {/* Volume */}
        <Ink x={250} y={58}>VOLUME</Ink>
        {slider(VOLUME, 250, 66, 80)}

        {/* Display with its Name button and the patch arrows */}
        <rect x={280} y={50} width={252} height={52} rx={2} fill="#000" stroke={C.bandEdge} strokeWidth={0.8} />
        <Ink x={300} y={66}>NAME</Ink>
        <PanelButton x={300} y={71} w={22} h={11} name="Name" pressed={naming === PATCH_NAME} onClick={() => setNaming(naming === PATCH_NAME ? null : PATCH_NAME)} />
        <g role="status" aria-label="Display" onClick={() => setShown(null)}>
          <rect x={316} y={62} width={198} height={32} fill={C.screen} stroke="#1c2a1f" strokeWidth={0.8} />
          <ScreenLine x={321} y={76} room={screen.right ? 110 : 188}>{screen.left[0]}</ScreenLine>
          <ScreenLine x={321} y={89.5} room={screen.right ? 110 : 188}>{screen.left[1]}</ScreenLine>
          {screen.right && <ScreenLine x={436} y={76} room={74}>{screen.right[0]}</ScreenLine>}
          {screen.right && <ScreenLine x={436} y={89.5} room={74}>{screen.right[1]}</ScreenLine>}
        </g>
        {naming === PATCH_NAME && <NameInput name={PATCH_NAME} text={nameAt(PATCH_NAME)} x={317} y={64} w={196} h={28} onWrite={write} onDone={() => setNaming(null)} />}
        <PanelButton x={523} y={64} w={9} h={12} name="Previous Patch" inactive={noPatches} onClick={() => step(-1)}><path d="M523 67l-3 5h6z" fill={C.ink} /></PanelButton>
        <PanelButton x={523} y={80} w={9} h={12} name="Next Patch" inactive={noPatches} onClick={() => step(1)}><path d="M523 89l-3-5h6z" fill={C.ink} /></PanelButton>

        {/* Buttons under the display */}
        <Ink x={298} y={119}>PATCH</Ink>
        <PanelButton x={298} y={124} name="Patch File" onClick={() => fileRef.current?.click()} />
        <Ink x={352} y={119}>KEYBOARD</Ink>
        <PanelButton x={352} y={124} name="Keyboard" pressed={keyboard} onClick={() => setKeyboard(!keyboard)} />
        <Ink x={406} y={119}>OPTION</Ink>
        <PanelButton x={406} y={124} name="Option" pressed={page === OPTION} onClick={() => open(OPTION)} />
        <Ink x={460} y={119}>HELP</Ink>
        <PanelButton x={460} y={124} name="Help" inactive="the app has no D-50 help page to open" />
        <Ink x={514} y={119}>ABOUT</Ink>
        <PanelButton x={514} y={124} name="About" pressed={shown === 'about'} onClick={() => setShown(shown === 'about' ? null : 'about')} />
        <Ink x={298} y={151}>CHASE</Ink>
        <PanelButton x={298} y={156} name="Chase" lit={values[need('patch.chaseSwitch').key] > 0} onClick={() => toggle(need('patch.chaseSwitch'))} />
        <Ink x={352} y={151}>PORTAMENTO</Ink>
        <PanelButton x={352} y={156} name="Portamento" lit={values[need('patch.portaSwitch').key] > 0} onClick={() => toggle(need('patch.portaSwitch'))} />

        {/* Select buttons */}
        {([['COMMON SELECT', 55], ['PARTIAL SELECT', 93], ['PARTIAL ON-OFF', 129]] as const).map(([title, y]) => (
          <g key={title}>
            <path d={`M554 ${y - 2}h${title.length > 13 ? 34 : 36}M${title.length > 13 ? 656 : 654} ${y - 2}H740`} stroke={C.line} strokeWidth={0.8} />
            <Ink x={622} y={y}>{title}</Ink>
          </g>
        ))}
        {selects.map(([x, id, print]) => (
          <g key={id}>
            <PanelButton x={x} y={61} name={`${pageLabel(id)} Select`} lit={page === id} onClick={() => open(id)} />
            <Ink x={x} y={82}>{print}</Ink>
          </g>
        ))}
        {partials.map(([x, toneId, n]) => {
          const id = `${toneId}.partial${n}`;
          const on = partialsOn(toneId);
          const bit = n;
          return (
            <g key={id}>
              <PanelButton x={x} y={99} name={`${pageLabel(id)} Select`} lit={page === id} onClick={() => open(id)} />
              <PanelButton
                x={x} y={135} name={`${pageLabel(id)} On`} lit={(values[on.key] & bit) > 0}
                onClick={() => { write({ [on.key]: values[on.key] ^ bit }); setShown(on); }}
              />
              <Ink x={x} y={118}>{n}</Ink>
              <Ink x={x} y={154}>{n}</Ink>
            </g>
          );
        })}
        {[118, 154].map((y) => (
          <g key={y}>
            <Ink x={597} y={y}>LOWER</Ink>
            <Ink x={697} y={y}>UPPER</Ink>
          </g>
        ))}

        {/* Signal diagram: its labels choose what the sliders show */}
        <rect x={757} y={46} width={222} height={114} fill="none" stroke={C.ink} strokeWidth={0.8} />
        <Ink x={763} y={57} anchor="start">PATCH</Ink>
        {(['upper', 'lower'] as const).map((toneId, i) => {
          const y = 64 + i * 44;
          return (
            <g key={toneId}>
              <rect x={765} y={y} width={112} height={40} fill="none" stroke={C.ink} strokeWidth={0.8} />
              <Ink x={769} y={y + 8} anchor="start">{toneId.toUpperCase()}</Ink>
              <path d={`M812 ${y + 16.5}h5v6h4M812 ${y + 28.5}h5v-6M828 ${y + 22.5}h4M872 ${y + 22.5}h12`} fill="none" stroke={C.ink} strokeWidth={0.8} />
              <circle cx={824.5} cy={y + 22.5} r={3.5} fill="none" stroke={C.ink} strokeWidth={0.8} />
              <path d={`M822.5 ${y + 22.5}h4M824.5 ${y + 20.5}v4`} stroke={C.ink} strokeWidth={0.6} />
              {[1, 2].map((n) => (
                <Chip key={n} x={770} y={y + 12 + (n - 1) * 12} w={42} name={`Diagram ${pageLabel(`${toneId}.partial${n}`)}`} lines={[`PARTIAL ${n}`]} chosen={page === `${toneId}.partial${n}`} onClick={() => open(`${toneId}.partial${n}`)} />
              ))}
              <Chip x={832} y={y + 18} w={40} name={`Diagram ${pageLabel(`${toneId}.common`)}`} lines={['COMMON']} chosen={page === `${toneId}.common`} onClick={() => open(`${toneId}.common`)} />
            </g>
          );
        })}
        <path d="M884 86.5v44M884 108.5h9M935 108.5h8l-3-2.5m3 2.5l-3 2.5" fill="none" stroke={C.ink} strokeWidth={0.8} />
        <circle cx={884} cy={108.5} r={2} fill={C.ink} />
        <Chip x={893} y={99} w={42} h={19} name="Diagram Patch" lines={['PATCH', 'COMMON']} chosen={page === 'patch'} onClick={() => open('patch')} />
        <Ink x={947} y={111} anchor="start">OUTPUT</Ink>
        <Chip x={905} y={142} w={48} name="Diagram Patch Name" lines={['PATCH NAME']} chosen={naming === PATCH_NAME} onClick={() => setNaming(PATCH_NAME)} />

        {/* Slider panel */}
        <rect x={8} y={176} width={WIDTH - 16} height={PANEL_BOTTOM - 176} fill="url(#d50-panel)" />
        {rows.map((row, r) => row.map((group) => {
          const y = ROW_Y[r];
          const left = group.items[0].x - 12;
          const right = group.items[group.items.length - 1].x + 13;
          return (
            <g key={`${r} ${group.title} ${left}`}>
              {group.title && <rect x={left} y={y - 8} width={right - left} height={11} fill="none" stroke={C.line} strokeWidth={0.8} />}
              {group.title && <Ink x={(left + right) / 2} y={y + 0.2}>{group.title}</Ink>}
              {group.items.map(({ param, lines, x }) => (
                <g key={param.key}>
                  {lines.map((line, i) => <Ink key={line + i} x={x} y={y + 26 - (lines.length - 1 - i) * 6.5} size={line.length > 9 ? 5.2 : line.length > 7 ? 5.8 : 6.5}>{line}</Ink>)}
                  {slider(param, x, y + 32)}
                </g>
              ))}
            </g>
          );
        }))}

        {tone && structure && chorusType && (
          <g>
            {/* Chorus type window: a press steps to the next type */}
            <path d="M271 354h44v8" fill="none" stroke={C.line} strokeWidth={0.8} />
            <g
              role="button" tabIndex={0} aria-label="Next Chorus Type" style={{ cursor: 'pointer' }}
              onClick={() => set(chorusType, ((values[chorusType.key] + 1) % (chorusType.max + 1)) / chorusType.max)}
            >
              <title>Next Chorus Type</title>
              <rect x={275} y={357} width={90} height={15} fill={C.screen} stroke="#000" />
              <Ink x={280} y={368} size={8.5} anchor="start" fill={C.screenInk} weight={400} font={MONO}>{`Type ${chorusType.text(values[chorusType.key])}`}</Ink>
              <rect x={352} y={359} width={11} height={11} fill="#555862" stroke="#000" strokeWidth={0.6} />
            </g>

            {/* Tone name */}
            <Ink x={820} y={327}>TONE NAME</Ink>
            <g role="button" tabIndex={0} aria-label={`Edit ${toneName.label}`} style={{ cursor: 'text' }} onClick={() => setNaming(toneName)}>
              <title>{`Edit ${toneName.label}`}</title>
              <rect x={757} y={333} width={128} height={16} fill={C.screen} stroke="#000" />
              <Ink x={762} y={344.5} size={9} anchor="start" fill={C.screenInk} weight={400} font={MONO}>{nameAt(toneName)}</Ink>
              <rect x={871} y={335.5} width={11} height={11} fill="#555862" stroke="#000" strokeWidth={0.6} />
            </g>
            {naming === toneName && <NameInput name={toneName} text={nameAt(toneName)} x={757} y={333} w={128} h={16} onWrite={write} onDone={() => setNaming(null)} />}

            {/* Equalizer diagram, printed */}
            <g aria-hidden fill="none" stroke={C.ink} strokeWidth={0.8}>
              <rect x={747} y={355} width={243} height={92} />
              <path d="M800 378l38 22l-38 22M800 381v38M838 400h37l30 -22l30 22l-30 22l-30 -22M905 381v38M882 400h46M838 392v-14M905 374v-6M945 396v-10M945 404v10" />
              <path d="M800 381l-2 3h4zM800 419l-2 -3h4zM905 381l-2 3h4zM905 419l-2 -3h4zM838 378l-2 3h4zM905 374l-2 -3h4zM945 386l-2 3h4zM945 414l-2 -3h4z" fill={C.ink} stroke="none" />
            </g>
            <Ink x={752} y={366} anchor="start">EQ</Ink>
            <Ink x={838} y={374}>LF</Ink>
            <Ink x={905} y={365}>HF</Ink>
            <Ink x={811} y={402}>LG</Ink>
            <Ink x={893} y={396}>HQ</Ink>
            <Ink x={914} y={410}>HG</Ink>
            <Ink x={950} y={384} anchor="start">BOOST</Ink>
            <Ink x={950} y={420} anchor="start">CUT</Ink>
            <Ink x={775} y={398}>LOW</Ink>
            <Ink x={775} y={406}>FREQ</Ink>
            <Ink x={970} y={398}>HIGH</Ink>
            <Ink x={970} y={406}>FREQ</Ink>

            {/* Pitch envelope diagram, printed */}
            <g aria-hidden fill="none" stroke={C.ink} strokeWidth={0.8}>
              <rect x={747} y={470} width={243} height={96} />
              <path d="M795 520H980" strokeDasharray="3 2" />
              <path d="M802 530L828 498L852 532L880 508H914L946 534H980" />
              <path d="M802 530v12M828 498v44M852 532v10M880 508v34M914 508v40M946 534v8" strokeWidth={0.5} />
            </g>
            <Ink x={752} y={481} anchor="start">PITCH ENV</Ink>
            <Ink x={770} y={517}>CENTER</Ink>
            <Ink x={770} y={525}>PITCH</Ink>
            <Ink x={797} y={540}>L0</Ink>
            <Ink x={828} y={494}>L1</Ink>
            <Ink x={858} y={541}>L2</Ink>
            <Ink x={897} y={504}>SUS L</Ink>
            <Ink x={968} y={545}>END L</Ink>
            <Ink x={815} y={547} size={6}>T1</Ink>
            <Ink x={840} y={547} size={6}>T2</Ink>
            <Ink x={866} y={547} size={6}>T3</Ink>
            <Ink x={930} y={547} size={6}>T4</Ink>
            <rect x={790} y={553} width={36} height={9} rx={1} fill={C.chip} />
            <Ink x={808} y={559.8} size={5.8} fill={C.chipInk}>KEY ON</Ink>
            <rect x={894} y={553} width={40} height={9} rx={1} fill={C.chip} />
            <Ink x={914} y={559.8} size={5.8} fill={C.chipInk}>KEY OFF</Ink>

            {/* Structures */}
            <Ink x={47} y={478} anchor="start">S = SYNTHESIZER SOUND GENERATOR</Ink>
            <Ink x={47} y={489} anchor="start">P = PCM SOUND GENERATOR</Ink>
            <rect x={46} y={494} width={8} height={8} fill={C.chip} />
            <Ink x={50} y={500.5} fill={C.chipInk}>R</Ink>
            <Ink x={57} y={500} anchor="start">= RING MODULATOR</Ink>
            {STRUCTURES.map(([first, second, ring], i) => {
              const x = 45 + i * 89.4;
              const chosen = values[structure.key] === i;
              return (
                <g
                  key={i} role="button" tabIndex={0} aria-label={`Structure ${i + 1}`} aria-pressed={chosen} style={{ cursor: 'pointer' }}
                  onClick={() => set(structure, i / structure.max)}
                  onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); set(structure, i / structure.max); } }}
                >
                  <title>{`Structure ${i + 1}`}</title>
                  <rect x={x} y={510} width={89.4} height={56} fill={chosen ? '#2f4466' : 'transparent'} stroke={chosen ? C.chosen : C.ink} strokeWidth={chosen ? 1.4 : 0.8} />
                  <rect x={x} y={510} width={9} height={9} fill={chosen ? C.chosen : C.chip} />
                  <Ink x={x + 4.5} y={517} fill={C.chipInk}>{i + 1}</Ink>
                  <Ink x={x + 22} y={529}>{first}</Ink>
                  <Ink x={x + 22} y={551}>{second}</Ink>
                  {ring ? (
                    <>
                      <path d={`M${x + 30} 526.5h14l8 8M${x + 30} 548.5h14l8 -8M${x + 62} 537.5h14M${x + 56} 532v-5.5h20v22h-20v-5.5`} fill="none" stroke={C.ink} strokeWidth={0.8} />
                      <rect x={x + 52} y={533} width={9} height={9} fill={C.chip} />
                      <Ink x={x + 56.5} y={540} fill={C.chipInk}>R</Ink>
                    </>
                  ) : (
                    <path d={`M${x + 30} 526.5h44v22h-44`} fill="none" stroke={C.ink} strokeWidth={0.8} />
                  )}
                </g>
              );
            })}
          </g>
        )}

        {/* Keyboard */}
        {keyboard && (
          <g>
            <rect x={0} y={PANEL_BOTTOM} width={WIDTH} height={HEIGHT - PANEL_BOTTOM} fill="#060607" />
            <rect x={70} y={PANEL_BOTTOM + 8} width={903} height={HEIGHT - PANEL_BOTTOM - 8} fill="#000" />
            {whiteKeys.map((midi, i) => (
              <rect key={midi} x={75 + i * keyWidth} y={PANEL_BOTTOM + 14} width={keyWidth - 1} height={74} rx={1.5} fill={down.has(midi) ? C.whiteDown : C.white} {...keyProps(midi)} />
            ))}
            {whiteKeys.map((midi, i) => (KEY_NAMES[(midi + 1) % 12].includes('#') && midi < LAST_KEY ? (
              <rect key={midi + 1} x={75 + (i + 1) * keyWidth - 7.5} y={PANEL_BOTTOM + 14} width={14} height={46} rx={1} fill={down.has(midi + 1) ? C.blackDown : C.black} {...keyProps(midi + 1)} />
            ) : null))}
          </g>
        )}
      </svg>
    </div>
  );
};

/** The same panel over a flat parameter map (HardwareUIWrapper): each changed value goes out under its key. */
export const D50HardwarePanel: React.FC<{ parameters: Record<string, number>; onParamChange: (key: string, value: number) => void; instrumentId?: number }> = ({ parameters, onParamChange, instrumentId }) => (
  <D50Hardware
    config={{ parameters }} instrumentId={instrumentId}
    onChange={(updates) => {
      for (const [key, value] of Object.entries(updates.parameters as Record<string, number>)) if (parameters[key] !== value) onParamChange(key, value);
    }}
  />
);
