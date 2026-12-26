/**
 * ZynAddSubFXHardware.tsx - drawn panel for ZynAddSubFX after its own interface (Zyn-Fusion): top bar with the logo and
 * the two-line readout, side bar with the sections, engine switches and the voice grid, a tab strip, one big graph with a
 * column beside it, three titled modules of dials, the graph tabs and the keyboard.
 * Original drawing in SVG, one part only. Every control is a key of ZynAddSubFXConfig that the engine reads
 * (public/zynaddsubfx/ZynAddSubFX.worklet.js PARAM_MAP), written through the same onParamChange as the editor view.
 * Controls of the original that the engine has no parameter for are not drawn as controls; the detail inventory and what
 * each one needs is in thoughts/shared/research/zynaddsubfx-real-interface-2026-12-25.md ("Detail round 2").
 */
import React, { useEffect, useRef, useState } from 'react';
import * as Tone from 'tone';
import { getToneEngine } from '@engine/ToneEngine';
import { useInstrumentStore } from '@stores/useInstrumentStore';
import { DEFAULT_ZYNADDSUBFX, type ZynAddSubFXConfig } from '@engine/zynaddsubfx/ZynAddSubFXSynth';
import type { CurveDescriptor } from '@/types/synthPanel';
import { zynAmpEnvelope, zynCurves, zynFilterEnvelope, zynOscillatorPoints, ZYN_BASE_FUNCTIONS, ZYN_FILTER_TYPES } from '../curves/zynCurves';
import { MODULE_PANEL_HOST, ModulePanel } from './eurorack/ModulePanel';
import { EurorackKnob } from './eurorack/EurorackKnob';

interface ZynAddSubFXHardwareProps {
  parameters: Record<string, number>;
  onParamChange: (key: string, value: number) => void;
  /** the instrument the keyboard plays */
  instrumentId?: number;
}

type ZynKey = keyof ZynAddSubFXConfig;
export type ZynPanelView = 'global' | 'effects' | 'add' | 'sub' | 'pad';

/** The original's colours, sampled from the owner's picture of Zyn-Fusion. */
const INK = {
  back: '#383839', side: '#353536', plate: '#474848', bar: '#393939', graph: '#212121', fill: '#1a2930', edge: '#101111', grid: '#2d2f30',
  rule: '#2a4a63', head: '#5cc9a7', arc: '#4fb8e8', track: '#1e3346', lit: '#02818e', engine: '#019c8c', under: '#51fafe', litText: '#c4f8fb',
  cell: '#424b56', keys: '#a6adb5', keyDark: '#1b1c1d', text: '#d4d4d4', dim: '#8d9399',
} as const;
// The original window is 1434 x 798; this is the same plan at 0.837, so the smallest print stays readable.
const WIDTH = 1200;
const HEIGHT = 668;
const MAIN_X = 123;
const GRAPH = { x: MAIN_X, y: 92, w: 904, h: 261 } as const;
const RIGHT = { x: 1035, w: 153 } as const;
const MODULE = { y: 355, bar: 20, bottom: 572, w: 354, gap: 2 } as const;
const PITCH = 88;
const KEYBOARD = { x: 12, y: 609, w: 684, h: 52, whites: 57 } as const;
const SIDE_Y: Record<ZynPanelView, number> = { global: 66, effects: 92, add: 124, sub: 182, pad: 208 };

interface DialDef {
  key: ZynKey;
  /** accessible name and readout, full words */
  label: string;
  /** legend under the dial; `\n` breaks the line */
  print: string;
  min?: number;
  max?: number;
  /** a stepped dial: this many steps over the range */
  steps?: number;
  names?: readonly string[];
}
interface ChoiceDef { key: ZynKey; label: string; options: readonly string[]; /** stored value = index / divisor */ divisor?: number }
interface GroupDef { title: string; perRow: number; dials: DialDef[] }

const BIPOLAR = { min: -1, max: 1 } as const;
const OCTAVE = { min: -4, max: 4, steps: 8 } as const;
// PADnoteParameters::Pbwscale_translate, in the order of the engine's index
const PAD_BANDWIDTH_SCALES = ['Normal', 'Equal Hz', 'Quarter', 'Half', 'Three Quarters', 'One And A Half', 'Double', 'Inverse Half'] as const;
const PAD_BANDWIDTH_POWERS = [1, 0, 0.25, 0.5, 0.75, 1.5, 2, -0.5] as const;
// EffUI.fl, reverb presets 0..7 (the engine's preset number has 8 steps)
const REVERB_PRESETS = ['Cathedral 1', 'Cathedral 2', 'Cathedral 3', 'Hall 1', 'Hall 2', 'Room 1', 'Room 2', 'Basement'] as const;
const SLOT_PRESETS = ['Preset 1', 'Preset 2', 'Preset 3', 'Preset 4', 'Preset 5', 'Preset 6', 'Preset 7', 'Preset 8'] as const;
const EFFECT_TYPES = ['Off', 'Reverb', 'Echo', 'Chorus', 'Phaser', 'Alien Wah', 'Distortion', 'Equalizer', 'Dynamic Filter'] as const;
// SUBnoteUI.fl "Mag.Type"
const SUB_MAGNITUDE_TYPES = ['Linear', '-40 dB', '-60 dB', '-80 dB', '-100 dB'] as const;
const PAD_QUALITIES = ['Low', 'Medium', 'High', 'Ultra'] as const;

const general = (engine: 'add' | 'sub' | 'pad', name: string): GroupDef => ({
  title: 'GENERAL', perRow: 3,
  dials: [
    { key: `${engine}Volume`, label: `${name} Volume`, print: 'VOLUME' },
    { key: `${engine}Panning`, label: `${name} Panning`, print: 'PANNING', ...BIPOLAR },
    { key: `${engine}Octave`, label: `${name} Octave`, print: 'OCTAVE', ...OCTAVE },
    { key: `${engine}Detune`, label: `${name} Detune`, print: 'DETUNE', ...BIPOLAR },
  ],
});
const envelope = (prefix: 'filter' | 'amp', name: string): GroupDef => ({
  title: `${name.toUpperCase()} ENVELOPE`, perRow: 3,
  dials: (['Attack', 'Decay', 'Sustain', 'Release'] as const).map((stage) => ({ key: `${prefix}${stage}` as ZynKey, label: `${name} ${stage}`, print: stage.toUpperCase() })),
});
const VOICES = [1, 2, 3, 4] as const;
type Voice = (typeof VOICES)[number];
const voiceGroup = (n: Voice): GroupDef => ({
  title: `VOICE ${n}`, perRow: 3,
  dials: [
    { key: `addVoice${n}Volume`, label: `Voice ${n} Volume`, print: 'VOLUME' },
    { key: `addVoice${n}Detune`, label: `Voice ${n} Detune`, print: 'DETUNE', ...BIPOLAR },
    // voice 1 has no octave of its own in the engine: it follows the ADD octave
    ...(n === 1 ? [] : [{ key: `addVoice${n}Octave` as ZynKey, label: `Voice ${n} Octave`, print: 'OCTAVE', ...OCTAVE }]),
  ],
});
const waveChoice = (n: Voice): ChoiceDef => ({ key: `addVoice${n}Wave`, label: `Voice ${n} Base Function`, options: ZYN_BASE_FUNCTIONS });

const GROUPS: Record<Exclude<ZynPanelView, 'add'>, GroupDef[]> = {
  sub: [
    general('sub', 'SUB'),
    { title: 'BANDWIDTH', perRow: 3, dials: [
      { key: 'subBandwidth', label: 'SUB Bandwidth', print: 'BANDWIDTH' },
      { key: 'subBandwidthScale', label: 'SUB Bandwidth Scale', print: 'BANDWIDTH\nSCALE' },
      { key: 'subNumHarmonics', label: 'SUB Filter Stages', print: 'FILTER\nSTAGES', min: 1, max: 5, steps: 4 },
    ] },
    { title: 'HARMONICS', perRow: 3, dials: ([1, 2, 3, 4, 5, 6] as const).map((n) => ({ key: `subHarmonic${n}` as ZynKey, label: `SUB Harmonic ${n}`, print: `HARMONIC ${n}` })) },
  ],
  pad: [
    general('pad', 'PAD'),
    { title: 'HARMONIC STRUCTURE', perRow: 2, dials: [
      { key: 'padBandwidth', label: 'PAD Bandwidth', print: 'BANDWIDTH' },
      { key: 'padBandwidthScale', label: 'PAD Bandwidth Scale', print: 'BANDWIDTH\nSCALE', steps: 7, names: PAD_BANDWIDTH_SCALES },
    ] },
  ],
  global: [
    { title: 'FILTER', perRow: 4, dials: [
      { key: 'filterCutoff', label: 'Filter Cutoff', print: 'CUTOFF' },
      { key: 'filterResonance', label: 'Filter Resonance', print: 'RESONANCE' },
      { key: 'filterEnvAmount', label: 'Filter Envelope Amount', print: 'ENVELOPE\nAMOUNT' },
      { key: 'filterKeyTrack', label: 'Filter Key Tracking', print: 'KEY\nTRACKING' },
      { key: 'filterVelocity', label: 'Filter Velocity', print: 'VELOCITY' },
    ] },
    envelope('filter', 'Filter'),
    envelope('amp', 'Amplitude'),
  ],
  effects: [
    { title: 'REVERB', perRow: 2, dials: [
      { key: 'reverbWet', label: 'Reverb Mix', print: 'MIX' },
      { key: 'reverbSize', label: 'Reverb Preset', print: 'PRESET', steps: 7, names: REVERB_PRESETS },
    ] },
    { title: 'EFFECT SLOT 1', perRow: 2, dials: [{ key: 'chorusRate', label: 'Effect Slot 1 Preset', print: 'PRESET', steps: 7, names: SLOT_PRESETS }] },
    { title: 'EFFECT SLOT 3', perRow: 2, dials: [{ key: 'distortionDrive', label: 'Effect Slot 3 Preset', print: 'PRESET', steps: 7, names: SLOT_PRESETS }] },
  ],
};
const groupsOf = (view: ZynPanelView, voice: Voice): GroupDef[] => (view === 'add' ? [general('add', 'ADD'), voiceGroup(voice)] : GROUPS[view]);

const SIDE_CHOICES: Array<ChoiceDef & { view: ZynPanelView; title: string }> = [
  { view: 'sub', key: 'subMagType', label: 'SUB Magnitude Type', title: 'MAGNITUDE TYPE', options: SUB_MAGNITUDE_TYPES },
  { view: 'pad', key: 'padQuality', label: 'PAD Quality', title: 'QUALITY', options: PAD_QUALITIES },
  { view: 'global', key: 'filterType', label: 'Filter Type', title: 'FILTER TYPE', options: ZYN_FILTER_TYPES.slice(0, 6) },
];
const EFFECT_SLOTS: Array<ChoiceDef & { title: string }> = [
  { key: 'chorusWet', label: 'Effect Slot 1 Type', title: 'EFFECT SLOT 1', options: EFFECT_TYPES, divisor: 7 },
  { key: 'distortionWet', label: 'Effect Slot 3 Type', title: 'EFFECT SLOT 3', options: EFFECT_TYPES, divisor: 7 },
];
const SECTIONS: Array<{ view: ZynPanelView; name: string; power?: ZynKey }> = [
  { view: 'global', name: 'GLOBAL' },
  { view: 'effects', name: 'EFFECTS' },
  { view: 'add', name: 'ADD', power: 'addEnable' },
  { view: 'sub', name: 'SUB', power: 'subEnable' },
  { view: 'pad', name: 'PAD', power: 'padEnable' },
];
const GLOBAL_TABS = ['AMPLITUDE', 'FILTER ENVELOPE', 'FILTER RESPONSE'] as const;

/** Every config key the panel draws a control for: the inventory the reach test checks against the engine's list. */
export const ZYN_PANEL_KEYS: ZynKey[] = [
  ...SECTIONS.flatMap((s) => (s.power ? [s.power] : [])),
  ...general('add', 'ADD').dials.map((d) => d.key),
  ...VOICES.flatMap((n) => [...voiceGroup(n).dials.map((d) => d.key), waveChoice(n).key]),
  ...Object.values(GROUPS).flatMap((groups) => groups.flatMap((g) => g.dials.map((d) => d.key))),
  ...SIDE_CHOICES.map((c) => c.key),
  ...EFFECT_SLOTS.map((c) => c.key),
];
/** Config keys the engine does not read (a `null` row of the worklet's PARAM_MAP): no control is drawn for them. */
export const ZYN_KEYS_WITHOUT_ENGINE_PARAMETER: ZynKey[] = ['padProfileWidth', 'padProfileStretch', 'reverbDamp', 'chorusDepth', 'distortionType', 'eqLow', 'eqHigh'];

const curves = zynCurves(() => 48000);
const percent = (v: number): string => `${Math.round(v * 100)}%`;
const signed = (v: number): string => `${v > 0 ? '+' : ''}${v}`;
const clamp01 = (v: number): number => Math.min(1, Math.max(0, v));
const MIDDLE_C = 261.63;
const HARMONIC_AXIS = [150, 3300] as const;
const KEY_NAMES = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'] as const;
const WHITE_STEPS = [0, 2, 4, 5, 7, 9, 11] as const;
const noteName = (midi: number): string => `${KEY_NAMES[midi % 12]}${Math.floor(midi / 12) - 1}`;

interface Box { x: number; y: number; w: number; h: number }
type Points = ReadonlyArray<readonly [number, number]>;
type Domain = readonly [number, number];
type Staged = ReturnType<typeof zynAmpEnvelope>;
const logAt = (v: number, [a, b]: Domain): number => Math.log(Math.max(v, 1e-9) / a) / Math.log(b / a);
const linearAt = (v: number, [a, b]: Domain): number => (v - a) / (b - a || 1);

function pathOf(points: Points, xDomain: Domain, yDomain: Domain, box: Box, log: boolean, fill: boolean): string {
  if (points.length === 0) return '';
  const at = ([px, py]: readonly [number, number]): string => {
    const x = box.x + clamp01(log ? logAt(px, xDomain) : linearAt(px, xDomain)) * box.w;
    const y = box.y + box.h - clamp01(linearAt(py, yDomain)) * box.h;
    return `${x.toFixed(1)} ${y.toFixed(1)}`;
  };
  const line = `M${points.map(at).join('L')}`;
  return fill ? `${line}L${box.x + box.w} ${box.y + box.h}L${box.x} ${box.y + box.h}Z` : line;
}

/** Harmonic magnitudes 1..count of one cycle (plain Fourier sum; the cycle is short). */
function harmonicsOf(cycle: Points, count: number): number[] {
  const out: number[] = [];
  for (let h = 1; h <= count; h++) {
    let re = 0;
    let im = 0;
    cycle.forEach(([, y], i) => { const a = (2 * Math.PI * h * i) / cycle.length; re += y * Math.cos(a); im += y * Math.sin(a); });
    out.push(Math.hypot(re, im));
  }
  const top = Math.max(...out, 1e-9);
  return out.map((m) => m / top);
}

const Text: React.FC<{ x: number; y: number; text: string; fill?: string; size?: number; anchor?: 'start' | 'middle' | 'end' }> = ({ x, y, text, fill = INK.text, size = 12, anchor = 'middle' }) => (
  <text x={x} y={y} fontSize={size} textAnchor={anchor} fill={fill} style={{ pointerEvents: 'none' }}>
    {text.split('\n').map((line, i) => <tspan key={line} x={x} dy={i === 0 ? 0 : size + 1}>{line}</tspan>)}
  </text>
);

/** The graph's ruling: `nx` by `ny` cells, as in the original's plots. */
const Grid: React.FC<{ box: Box; nx: number; ny: number }> = ({ box, nx, ny }) => (
  <g style={{ pointerEvents: 'none' }}>
    {Array.from({ length: nx + 1 }, (_, i) => <line key={`x${i}`} x1={box.x + (i * box.w) / nx} x2={box.x + (i * box.w) / nx} y1={box.y} y2={box.y + box.h} stroke={INK.grid} strokeWidth={1} />)}
    {Array.from({ length: ny + 1 }, (_, i) => <line key={`y${i}`} x1={box.x} x2={box.x + box.w} y1={box.y + (i * box.h) / ny} y2={box.y + (i * box.h) / ny} stroke={INK.grid} strokeWidth={1} />)}
  </g>
);

interface PlateButtonProps {
  x: number; y: number; w: number; h: number; label: string; text?: string; active: boolean; onClick: () => void; param?: string;
  /** 'tab' is lit with a bright rule under it, 'engine' is the green of the chosen engine, 'cell' a number of a grid */
  kind?: 'plate' | 'tab' | 'engine' | 'cell';
  size?: number;
  children?: React.ReactNode;
}
/** A plate button of the original: shaded fill with a dark edge, solid teal when chosen. */
const PlateButton: React.FC<PlateButtonProps> = ({ x, y, w, h, label, text, active, onClick, param, kind = 'plate', size = 12, children }) => (
  <g
    role="button" tabIndex={0} aria-label={label} aria-pressed={active} data-param={param}
    onClick={onClick}
    onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); onClick(); } }}
    className="group focus:outline-none" style={{ cursor: 'pointer' }}
  >
    <title>{label}</title>
    <rect x={x} y={y} width={w} height={h} rx={2} fill={active ? (kind === 'engine' ? INK.engine : INK.lit) : kind === 'cell' ? INK.cell : 'url(#zynPlate)'} stroke={INK.edge} strokeWidth={1} />
    {active && kind === 'tab' && <rect x={x + 0.5} y={y + h - 2.5} width={w - 1} height={2} fill={INK.under} />}
    <rect x={x + 1.5} y={y + 1.5} width={w - 3} height={h - 3} rx={2} fill="none" stroke={INK.text} className="opacity-0 group-focus-visible:opacity-100" />
    {text !== undefined && <Text x={x + w / 2} y={y + h / 2 + size * 0.36} text={text} size={size} fill={active ? INK.litText : INK.text} />}
    {children}
  </g>
);

interface KnobDraw {
  cx: number; cy: number;
  /** position 0..1 and the position a double click returns to */
  n: number; fallback: number;
  label: string; print: string; steps?: number; bipolar?: boolean; paramKey?: string; small?: boolean;
  format: (n: number) => string;
  onChange: (n: number) => void;
}
/** A dial of the original: grey disc with a white pointer inside a thick value arc (300 degrees; bipolar fills from the top). */
const dialOf = (k: KnobDraw) => {
  const R = k.small ? 19 : 30;
  const point = (t: number): string => {
    const a = ((t * 300 - 150 - 90) * Math.PI) / 180;
    return `${(k.cx + R * Math.cos(a)).toFixed(1)} ${(k.cy + R * Math.sin(a)).toFixed(1)}`;
  };
  const arc = (from: number, to: number): string => {
    const [a, b] = from <= to ? [from, to] : [to, from];
    return `M${point(a)}A${R} ${R} 0 ${(b - a) * 300 > 180 ? 1 : 0} 1 ${point(b)}`;
  };
  const width = k.small ? 5 : 7;
  return (
    <g key={k.label}>
      <path d={arc(0, 1)} fill="none" stroke={INK.track} strokeWidth={width} style={{ pointerEvents: 'none' }} />
      <path d={arc(k.bipolar ? 0.5 : 0, k.n)} fill="none" stroke={INK.arc} strokeWidth={width} style={{ pointerEvents: 'none' }} />
      <EurorackKnob
        cx={k.cx} cy={k.cy} radius={k.small ? 12 : 20} variant="flat"
        value={k.n} onChange={k.onChange} label={k.label} paramKey={k.paramKey} defaultValue={k.fallback} steps={k.steps} formatValue={k.format}
      />
      <Text x={k.cx} y={k.cy + R + (k.small ? 15 : 18)} text={k.print} size={k.small ? 11 : 12} />
    </g>
  );
};

export const ZynAddSubFXHardware: React.FC<ZynAddSubFXHardwareProps> = ({ parameters, onParamChange, instrumentId }) => {
  const [view, setView] = useState<ZynPanelView>('add');
  const [voice, setVoice] = useState<Voice>(1);
  const [globalTab, setGlobalTab] = useState(0);
  const [readout, setReadout] = useState<[string, string]>(['ZynAddSubFX', 'Turn a dial to read its value here']);
  const [keyVelocity, setKeyVelocity] = useState(0.8);
  const [keyOctave, setKeyOctave] = useState(0);
  const [down, setDown] = useState<ReadonlySet<number>>(new Set());
  const [lastKey, setLastKey] = useState('none yet');
  const held = useRef(new Set<number>());

  const stored = (key: ZynKey): number => parameters[key] ?? DEFAULT_ZYNADDSUBFX[key] ?? 0;
  const get = (key: string): number => stored(key as ZynKey);
  const write = (key: ZynKey, value: number, name: string, shown: string) => { setReadout([name, shown]); onParamChange(key, value); };

  // Keys: through the engine, the way the instrument list and the other drawn panels play (D50Hardware)
  const play = (midi: number, on: boolean) => {
    if (on === held.current.has(midi)) return;
    if (on) held.current.add(midi); else held.current.delete(midi);
    setDown(new Set(held.current));
    const instrument = useInstrumentStore.getState().instruments.find((i) => i.id === instrumentId);
    if (!instrument) return;
    const engine = getToneEngine();
    if (!on) { engine.triggerNoteRelease(instrument.id, noteName(midi), Tone.now(), instrument); return; }
    setLastKey(noteName(midi));
    void engine.ensureInstrumentReady(instrument).then(() => {
      if (held.current.has(midi)) engine.triggerNoteAttack(instrument.id, noteName(midi), Tone.now(), keyVelocity, instrument);
    });
  };
  const playRef = useRef(play);
  useEffect(() => { playRef.current = play; });
  useEffect(() => () => { for (const midi of [...held.current]) playRef.current(midi, false); }, []);

  const dial = (d: DialDef, cx: number, cy: number) => {
    const min = d.min ?? 0;
    const span = (d.max ?? 1) - min;
    const step = (n: number): number => Math.round(n * (d.steps ?? 1));
    const toStored = (n: number): number => (d.steps ? min + (step(n) * span) / d.steps : min + n * span);
    const format = (n: number): string => {
      if (d.names) return d.names[step(n)] ?? '';
      if (d.steps) return min < 0 ? signed(toStored(n)) : String(toStored(n));
      return min < 0 ? signed(Math.round(toStored(n) * 100)) + '%' : percent(n);
    };
    return dialOf({
      cx, cy, label: d.label, print: d.print, steps: d.steps, bipolar: min < 0, paramKey: `zyn.${d.key}`, format,
      n: clamp01((stored(d.key) - min) / span),
      fallback: clamp01(((DEFAULT_ZYNADDSUBFX[d.key] ?? 0) - min) / span),
      onChange: (v) => write(d.key, toStored(v), d.label, format(v)),
    });
  };

  const choice = (c: ChoiceDef, index: number, box: Box, size = 12) => {
    const current = Math.round(stored(c.key) * (c.divisor ?? 1));
    const name = c.options[index];
    return (
      <PlateButton
        key={`${c.key}${index}`} {...box} label={`${c.label}: ${name}`} text={name} size={size} active={current === index} param={c.key}
        onClick={() => write(c.key, index / (c.divisor ?? 1), c.label, name)}
      />
    );
  };

  /** A read-only value of the column beside the graph: name over a sunk field, as the original's "sustain point". */
  const fact = (x: number, y: number, w: number, name: string, value: string) => (
    <g key={name}>
      <Text x={x} y={y + 10} anchor="start" size={11} fill={INK.dim} text={name} />
      <rect x={x} y={y + 15} width={w} height={22} rx={2} fill={INK.graph} stroke={INK.edge} />
      <Text x={x + w / 2} y={y + 30.5} text={value} />
    </g>
  );

  const side = SIDE_CHOICES.find((c) => c.view === view);
  const plot: Box = { x: GRAPH.x + 10, y: GRAPH.y + 26, w: GRAPH.w - 20, h: GRAPH.h - 36 };
  const caption = (text: string, x = plot.x) => <Text x={x} y={GRAPH.y + 17} anchor="start" text={text} fill={INK.dim} />;
  const groups = groupsOf(view, voice);
  const effectName = (key: ZynKey): string => EFFECT_TYPES[Math.round(stored(key) * 7)] ?? '';
  const waveName = ZYN_BASE_FUNCTIONS[Math.round(stored(`addVoice${voice}Wave`))] ?? '';

  const curve = (c: CurveDescriptor, box: Box, env?: Staged) => {
    const domain = (d: CurveDescriptor['xDomain']): Domain => (typeof d === 'function' ? d(get) : d);
    const xd = domain(c.xDomain);
    const log = c.xScale === 'log';
    // the corner of the envelope at time t, as a point of the plot
    const corner = (e: Staged, t: number): [number, number] => {
      const p = e.points.find(([x]) => x >= t - 1e-9) ?? e.points[e.points.length - 1];
      return [box.x + clamp01(linearAt(t, xd)) * box.w, box.y + box.h - clamp01(p[1]) * box.h];
    };
    return (
      <g>
        {log
          ? [100, 1000, 10000].map((hz) => <line key={hz} x1={box.x + logAt(hz, xd) * box.w} x2={box.x + logAt(hz, xd) * box.w} y1={box.y} y2={box.y + box.h} stroke={INK.grid} />)
          : <Grid box={box} nx={8} ny={4} />}
        {c.series(get).map((s, i) => (
          <g key={i}>
            {s.fill && <path d={pathOf(s.points, xd, domain(c.yDomain), box, log, true)} fill={INK.fill} />}
            {/* a `var(...)` colour belongs to the editor theme; on this panel the second line is the dim ink */}
            <path d={pathOf(s.points, xd, domain(c.yDomain), box, log, false)} fill="none" stroke={s.color ? INK.dim : INK.arc} strokeWidth={2.5} strokeLinejoin="round" />
          </g>
        ))}
        {env && (
          <g style={{ pointerEvents: 'none' }}>
            {/* the sustain point: the upright rule of the original */}
            <line x1={corner(env, env.releaseAt)[0]} x2={corner(env, env.releaseAt)[0]} y1={box.y} y2={box.y + box.h} stroke={INK.rule} />
            {[0, env.attackEnd, env.decayEnd, env.releaseAt, env.total].map((t, i) => {
              const [x, y] = corner(env, t);
              return <rect key={i} x={x - 3} y={y - 3} width={6} height={6} fill={INK.graph} stroke={i === 1 ? '#7be04a' : INK.arc} strokeWidth={1.5} />;
            })}
          </g>
        )}
        {caption(`${c.label}   ${c.readout?.(get) ?? ''}`)}
      </g>
    );
  };

  /** Bands over a log frequency axis for middle C: `bands` are [low Hz, high Hz, height 0..1]. */
  const bands = (list: Array<[number, number, number]>, text: string) => (
    <g>
      <Grid box={plot} nx={12} ny={4} />
      {list.map(([low, high, level], i) => {
        const x1 = plot.x + clamp01(logAt(low, HARMONIC_AXIS)) * plot.w;
        const x2 = plot.x + clamp01(logAt(high, HARMONIC_AXIS)) * plot.w;
        const h = clamp01(level) * plot.h;
        return <rect key={i} x={x1} y={plot.y + plot.h - h} width={Math.max(2, x2 - x1)} height={h} fill={INK.arc} opacity={0.85} />;
      })}
      {caption(text)}
    </g>
  );

  const graph = () => {
    if (view === 'add') {
      const cycle = zynOscillatorPoints(Math.round(stored(`addVoice${voice}Wave`)));
      const half = (plot.w - 16) / 2;
      const wave: Box = { ...plot, w: half };
      const spectrum: Box = { x: plot.x + half + 16, y: plot.y, w: half, h: plot.h };
      const stems = harmonicsOf(cycle, 32);
      return (
        <g>
          <Grid box={wave} nx={8} ny={4} />
          <Grid box={spectrum} nx={8} ny={4} />
          <path d={`${pathOf(cycle, [0, 1], [-1.05, 1.05], wave, false, false)}L${wave.x + wave.w} ${wave.y + wave.h / 2}L${wave.x} ${wave.y + wave.h / 2}Z`} fill={INK.fill} />
          <line x1={wave.x} x2={wave.x + wave.w} y1={wave.y + wave.h / 2} y2={wave.y + wave.h / 2} stroke={INK.rule} />
          <path d={pathOf(cycle, [0, 1], [-1.05, 1.05], wave, false, false)} fill="none" stroke={INK.arc} strokeWidth={2.5} strokeLinejoin="round" />
          {stems.map((m, i) => (
            <rect key={i} x={spectrum.x + (i * spectrum.w) / stems.length + 1.5} y={spectrum.y + spectrum.h - m * spectrum.h} width={Math.max(2, spectrum.w / stems.length - 3)} height={m * spectrum.h} fill={INK.arc} />
          ))}
          {caption(`Voice ${voice} Waveform   ${waveName}`)}
          {caption('Harmonics 1 to 32', spectrum.x)}
        </g>
      );
    }
    if (view === 'sub') {
      // SUBnoteParameters::convertBandwidth: bandwidth in octaves, relative to the harmonic's frequency
      const stages = Math.min(5, Math.max(1, Math.round(stored('subNumHarmonics'))));
      const list = ([1, 2, 3, 4, 5, 6] as const).map((n): [number, number, number] => {
        const hz = MIDDLE_C * n;
        const octaves = Math.min(25, Math.pow(10, (stored('subBandwidth') - 1) * 4) * stages * Math.pow(1000 / hz, (stored('subBandwidthScale') * 127 - 64) / 64 * 3));
        return [hz * Math.pow(2, -octaves / 2), hz * Math.pow(2, octaves / 2), stored(`subHarmonic${n}`)];
      });
      return bands(list, 'Harmonic bands at middle C: level and bandwidth');
    }
    if (view === 'pad') {
      // PADnoteParameters::setPbandwidth and generatespectrum_bandwidthMode, before the profile's own width correction
      const cents = Math.pow(10, Math.pow(clamp01(stored('padBandwidth')), 1.1) * 4) * 0.25;
      const power = PAD_BANDWIDTH_POWERS[Math.round(stored('padBandwidthScale') * 7)] ?? 1;
      const widthHz = (n: number): number => (Math.pow(2, cents / 1200) - 1) * MIDDLE_C * Math.pow(n, power);
      const list = Array.from({ length: 12 }, (_, i): [number, number, number] => [MIDDLE_C * (i + 1) - widthHz(i + 1) / 2, MIDDLE_C * (i + 1) + widthHz(i + 1) / 2, 0.8]);
      return bands(list, `Bandwidth of each harmonic at middle C. Harmonic 1: ${cents.toFixed(1)} cents, ${widthHz(1).toFixed(1)} Hz`);
    }
    if (view === 'global') {
      const knobs = (p: 'amp' | 'filter') => ({ attack: stored(`${p}Attack`), decay: stored(`${p}Decay`), sustain: stored(`${p}Sustain`), release: stored(`${p}Release`) });
      if (globalTab === 1) return curve(curves.filterEnv, plot, zynFilterEnvelope({ ...knobs('filter'), amount: stored('filterEnvAmount') }));
      return globalTab === 2 ? curve(curves.filter, plot) : curve(curves.amp, plot, zynAmpEnvelope(knobs('amp')));
    }
    return (
      <g>
        {EFFECT_SLOTS.map((slot, s) => {
          const x0 = plot.x + s * (plot.w / 2 + 8);
          return (
            <g key={slot.key}>
              <Text x={x0} y={GRAPH.y + 17} anchor="start" text={`${slot.title} TYPE`} fill={INK.head} />
              {slot.options.map((_, i) => choice(slot, i, { x: x0 + (i % 3) * 146, y: plot.y + 6 + Math.floor(i / 3) * 70, w: 140, h: 58 }, 13))}
            </g>
          );
        })}
      </g>
    );
  };

  /** The column beside the graph: the section's choice as a stack of plates, or its values as read-only fields. */
  const column = () => {
    if (side) {
      const pitch = Math.min(42, (GRAPH.h - 22) / side.options.length);
      return (
        <g>
          <Text x={RIGHT.x + RIGHT.w / 2} y={GRAPH.y + 14} text={side.title} />
          {side.options.map((_, i) => choice(side, i, { x: RIGHT.x, y: GRAPH.y + 22 + i * pitch, w: RIGHT.w, h: pitch - 6 }, 13))}
        </g>
      );
    }
    const rows: Array<[string, string]> = view === 'add'
      ? [['BASE FUNCTION', waveName], ['VOICE VOLUME', percent(stored(`addVoice${voice}Volume`))], ['VOICE DETUNE', `${signed(Math.round(stored(`addVoice${voice}Detune`) * 100))}%`], ['ADD VOLUME', percent(stored('addVolume'))], ['ADD OCTAVE', signed(Math.round(stored('addOctave')))]]
      : [['EFFECT SLOT 1', effectName('chorusWet')], ['REVERB', REVERB_PRESETS[Math.round(stored('reverbSize') * 7)] ?? ''], ['REVERB MIX', percent(stored('reverbWet'))], ['EFFECT SLOT 3', effectName('distortionWet')]];
    return (
      <g>
        <Text x={RIGHT.x + RIGHT.w / 2} y={GRAPH.y + 14} text={view === 'add' ? `VOICE ${voice}` : 'EFFECT CHAIN'} />
        {rows.map(([name, value], i) => fact(RIGHT.x, GRAPH.y + 24 + i * 46, RIGHT.w, name, value))}
      </g>
    );
  };

  const moduleBox = (index: number, title: string, children: React.ReactNode) => {
    const x = MAIN_X + index * (MODULE.w + MODULE.gap);
    return (
      <g key={title}>
        <rect x={x} y={MODULE.y} width={MODULE.w} height={MODULE.bar} fill={INK.bar} stroke={INK.edge} />
        <Text x={x + 8} y={MODULE.y + 14.5} anchor="start" size={13} text={title} fill={INK.head} />
        <rect x={x} y={MODULE.y + MODULE.bar + 2} width={MODULE.w} height={MODULE.bottom - MODULE.y - MODULE.bar - 2} fill={INK.plate} stroke={INK.edge} />
        {children}
      </g>
    );
  };

  const heading = view === 'add' ? `ADD SYNTHESIZER, VOICE ${voice}` : view === 'sub' ? 'SUB SYNTHESIZER' : view === 'pad' ? 'PAD SYNTHESIZER' : view === 'global' ? 'GLOBAL' : 'EFFECTS';
  const engines = SECTIONS.flatMap((s) => (s.power ? [{ name: s.name, on: stored(s.power) >= 0.5, level: stored(`${s.view as 'add' | 'sub' | 'pad'}Volume`) }] : []));
  const whiteWidth = KEYBOARD.w / KEYBOARD.whites;
  const midiOfWhite = (i: number): number => 12 * (Math.floor(i / 7) + 1 + keyOctave) + WHITE_STEPS[i % 7];
  const keyProps = (midi: number) => ({
    role: 'button', 'aria-label': `Key ${noteName(midi)}`, 'aria-pressed': down.has(midi), style: { cursor: 'pointer', touchAction: 'none' as const },
    onPointerDown: (e: React.PointerEvent) => { e.preventDefault(); play(midi, true); },
    onPointerUp: () => play(midi, false),
    onPointerLeave: () => play(midi, false),
    onPointerEnter: (e: React.PointerEvent) => { if (e.buttons === 1) play(midi, true); },
  });

  return (
    <div className={`${MODULE_PANEL_HOST} w-full p-2`}>
      <ModulePanel width={WIDTH} height={HEIGHT} title="ZynAddSubFX">
        <defs>
          <linearGradient id="zynPlate" x1="0" x2="0" y1="0" y2="1"><stop offset="0" stopColor="#4d4e4e" /><stop offset="1" stopColor="#3f4040" /></linearGradient>
          <linearGradient id="zynKey" x1="0" x2="0" y1="0" y2="1"><stop offset="0" stopColor="#8f969d" /><stop offset="0.25" stopColor={INK.keys} /><stop offset="1" stopColor="#b9bfc6" /></linearGradient>
        </defs>
        <rect width={WIDTH} height={HEIGHT} fill={INK.back} stroke={INK.edge} />

        {/* top bar: the logo, the two-line readout, the state of the three engines */}
        <path d="M14 12h34l-20 22h20l-6 10H10l20-22H20z" fill="#3aa893" style={{ pointerEvents: 'none' }} />
        <path d="M14 12h34l-7 8H20z" fill="#7fe0c8" style={{ pointerEvents: 'none' }} />
        <Text x={56} y={38} anchor="start" text="ZYN" size={22} fill="#8fd9c6" />
        <rect x={MAIN_X} y={8} width={765} height={48} rx={2} fill={INK.graph} stroke={INK.edge} />
        <Text x={MAIN_X + 6} y={25} anchor="start" text={readout[0].toUpperCase()} size={13} fill={INK.arc} />
        <line x1={MAIN_X + 4} x2={MAIN_X + 761} y1={31.5} y2={31.5} stroke={INK.rule} />
        <Text x={MAIN_X + 6} y={48} anchor="start" text={readout[1]} size={13} />
        {engines.map((e, i) => (
          <g key={e.name}>
            <rect x={896 + i * 98} y={8} width={94} height={22} rx={2} fill="url(#zynPlate)" stroke={INK.edge} />
            <circle cx={908 + i * 98} cy={19} r={4} fill={e.on ? INK.under : INK.graph} stroke={INK.edge} />
            <Text x={918 + i * 98} y={23} anchor="start" text={`${e.name} ${e.on ? 'ON' : 'OFF'}`} fill={e.on ? INK.text : INK.dim} />
          </g>
        ))}
        <rect x={896} y={34} width={290} height={22} rx={2} fill={INK.graph} stroke={INK.edge} />
        <Text x={902} y={49} anchor="start" text={`FILTER: ${ZYN_FILTER_TYPES[Math.round(stored('filterType'))] ?? ''}`} />

        {/* side bar: sections, engine switches, the ADD voices, the engine levels */}
        <rect x={6} y={62} width={105} height={540} rx={2} fill={INK.side} stroke={INK.edge} />
        {SECTIONS.map((s) => {
          const y = SIDE_Y[s.view];
          const on = s.power ? stored(s.power) >= 0.5 : false;
          const power = s.power;
          return (
            <g key={s.view}>
              {power && (
                <PlateButton x={10} y={y} w={24} h={22} label={`${s.name} Enable`} active={on} kind="engine" param={power} onClick={() => write(power, on ? 0 : 1, `${s.name} Enable`, on ? 'off' : 'on')}>
                  <path d={`M${22 - 4} ${y + 8}a5.5 5.5 0 1 0 8 0M22 ${y + 5}v6`} fill="none" stroke={on ? '#ffffff' : INK.dim} strokeWidth={1.6} strokeLinecap="round" style={{ pointerEvents: 'none' }} />
                </PlateButton>
              )}
              <PlateButton x={power ? 36 : 10} y={y} w={power ? 71 : 97} h={22} label={`${s.name} section`} text={s.name} active={view === s.view} kind={power ? 'engine' : 'plate'} onClick={() => setView(s.view)} />
            </g>
          );
        })}
        <rect x={10} y={150} width={97} height={26} rx={2} fill={INK.graph} stroke={INK.edge} />
        {VOICES.map((n, i) => (
          <PlateButton key={n} x={12.5 + i * 23.5} y={152.5} w={21.5} h={21} label={`VOICE ${n}`} text={String(n)} kind="cell" active={view === 'add' && voice === n} onClick={() => { setVoice(n); setView('add'); }} />
        ))}
        <Text x={10} y={250} anchor="start" size={11} text="ENGINE LEVELS" fill={INK.head} />
        <rect x={10} y={256} width={97} height={62} rx={2} fill={INK.graph} stroke={INK.edge} />
        {engines.map((e, i) => (
          <g key={e.name}>
            <Text x={14} y={273 + i * 19} anchor="start" size={11} text={e.name} fill={e.on ? INK.text : INK.dim} />
            <rect x={44} y={265 + i * 19} width={58} height={8} fill={INK.track} opacity={e.on ? 1 : 0.4} />
            <rect x={44} y={265 + i * 19} width={58 * clamp01(e.level)} height={8} fill={e.on ? INK.arc : INK.dim} />
          </g>
        ))}

        {/* tab strip: the section in view */}
        <rect x={MAIN_X} y={66} width={view === 'add' ? 250 : 170} height={24} rx={2} fill={INK.lit} stroke={INK.edge} />
        <rect x={MAIN_X + 0.5} y={87.5} width={(view === 'add' ? 250 : 170) - 1} height={2} fill={INK.under} />
        <Text x={MAIN_X + (view === 'add' ? 125 : 85)} y={82.5} text={heading} fill={INK.litText} size={13} />

        <rect x={GRAPH.x} y={GRAPH.y} width={GRAPH.w} height={GRAPH.h} fill={INK.graph} stroke={INK.edge} />
        {graph()}
        {column()}

        {groups.map((group, g) => moduleBox(g, group.title, group.dials.map((d, i) => {
          const row = Math.floor(i / group.perRow);
          const short = row > 0 && group.dials.length - row * group.perRow < group.perRow;
          const x = MAIN_X + g * (MODULE.w + MODULE.gap) + (MODULE.w - group.perRow * PITCH) / 2 + PITCH / 2 + (i % group.perRow) * PITCH + (short ? PITCH / 2 : 0);
          return dial(d, x, 418 + row * 98);
        })))}
        {view === 'add' && (() => {
          const x = MAIN_X + 2 * (MODULE.w + MODULE.gap);
          const waves = waveChoice(voice);
          return moduleBox(2, `VOICE ${voice} BASE FUNCTION`, waves.options.map((_, i) => choice(waves, i, { x: x + 5 + (i % 2) * 173, y: 382 + Math.floor(i / 2) * 23.5, w: 171, h: 21 })));
        })()}
        {/* drawn as a module with no dials: the engine build has no parameter for the profile (see the research file) */}
        {view === 'pad' && moduleBox(2, 'HARMONIC PROFILE', <Text x={MAIN_X + 2 * (MODULE.w + MODULE.gap) + MODULE.w / 2} y={470} fill={INK.dim} text={'Profile width and stretch are not in this engine build.\nThe engine uses its standard profile.'} />)}

        {view === 'global' && GLOBAL_TABS.map((name, i) => (
          <PlateButton key={name} x={MAIN_X + i * 152} y={575} w={150} h={24} label={name} text={name} kind="tab" active={globalTab === i} onClick={() => setGlobalTab(i)} />
        ))}

        {/* keyboard: eight octaves through the app's note path, its octave and velocity dials, what it last played */}
        <rect x={6} y={604} width={WIDTH - 12} height={60} rx={2} fill="#2b2b2c" stroke={INK.edge} />
        {Array.from({ length: KEYBOARD.whites }, (_, i) => {
          const midi = midiOfWhite(i);
          return <rect key={midi} {...keyProps(midi)} x={KEYBOARD.x + i * whiteWidth} y={KEYBOARD.y} width={whiteWidth - 1.5} height={KEYBOARD.h} rx={1} fill={down.has(midi) ? INK.arc : 'url(#zynKey)'} />;
        })}
        {Array.from({ length: KEYBOARD.whites - 1 }, (_, i) => {
          if (i % 7 === 2 || i % 7 === 6) return null;
          const midi = midiOfWhite(i) + 1;
          return <rect key={midi} {...keyProps(midi)} x={KEYBOARD.x + (i + 1) * whiteWidth - 4.25} y={KEYBOARD.y} width={7} height={KEYBOARD.h * 0.6} fill={down.has(midi) ? INK.lit : INK.keyDark} />;
        })}
        {dialOf({ cx: 738, cy: 626, small: true, n: keyVelocity, fallback: 0.8, label: 'Keyboard Velocity', print: 'VELOCITY', format: percent, onChange: setKeyVelocity })}
        {dialOf({ cx: 806, cy: 626, small: true, n: (keyOctave + 1) / 2, fallback: 0.5, steps: 2, bipolar: true, label: 'Keyboard Octave', print: 'OCTAVE', format: (n) => signed(Math.round(n * 2) - 1), onChange: (n) => setKeyOctave(Math.round(n * 2) - 1) })}
        {fact(860, 612, 156, 'KEYBOARD RANGE', `${noteName(midiOfWhite(0))} to ${noteName(midiOfWhite(KEYBOARD.whites - 1))}`)}
        {fact(1030, 612, 156, 'LAST KEY', lastKey)}
      </ModulePanel>
    </div>
  );
};
