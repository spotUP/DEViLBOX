/**
 * GenericHardware.tsx - the one drawn front panel of every synth that has no panel of its own
 * (owner 2026-12-26: "build a realistic generic hw ui that all synths without any hw ui can use").
 *
 * The panel is laid out from data: titled sections of knobs, rocker switches and selectors, plus a display with the
 * synth name, the instrument name and the value being moved. It holds no list of controls. The two descriptions the
 * plain views already use feed it: a chip definition (constants/chipParameters, through chipPanelGroups) and a synth
 * layout (constants/synthLayouts, through useLayoutParams). Case and plate finish follow the synth family (FINISHES).
 * No keys are drawn: the panel plays no notes, the test keyboard under the editor does.
 */
import React, { useEffect, useRef, useState } from 'react';
import type { SynthType } from '@typedefs/instrument';
import type { ControlDescriptor, SynthPanelLayout } from '@/types/synthPanel';
import { getChipSynthDef, type ChipParameterDef } from '@/constants/chipParameters';
import { getSynthLayout } from '@/constants/synthLayouts';
import { SYNTH_INFO } from '@constants/synthCategories/synthInfo';
import { useInstrumentStore } from '@stores/useInstrumentStore';
import { linearToLog, logToLinear } from '@components/controls/knobCurve';
import { getSynthEnclosure, useLayoutParams } from '../controls/DOMSynthPanel';
import { chipPanelGroups, makeFormatDisplay } from './MAMEGenericHardware';
import { hasHardwareUI } from './HardwareUIWrapper';
import { ModulePanel, PanelLabel, PANEL_TEXT, MODULE_PANEL_HOST } from './eurorack/ModulePanel';
import { EurorackKnob } from './eurorack/EurorackKnob';
import { FaceplateTouchFrame } from '../mobile/FaceplateTouchFrame';
import {
  RealDefs, RealSurface, RealScrew, RealLamp, RealRocker, RealGlass, RealPrintBar, realKnob,
  type CaseMaterial, type RealKnobStyle,
} from './realParts';

/* ── The panel's own description of a control ───────────────────────────── */

type ControlValue = number | string | boolean;

export interface PanelControl {
  key: string;
  label: string;
  /** knob = a pot with a scale; switch = a rocker with a lamp; choice = a selector over `options` */
  kind: 'knob' | 'switch' | 'choice';
  min?: number;
  max?: number;
  step?: number;
  logarithmic?: boolean;
  bipolar?: boolean;
  defaultValue?: number;
  format?: (value: number) => string;
  options?: { value: number | string; label: string }[];
  /** MIDI route of the control, the same name the plain view gives its knob */
  paramKey?: string;
}

export interface PanelSection { title: string; controls: PanelControl[] }

/* ── Finish by synth family: data, not components ───────────────────────── */

interface Finish {
  caseMaterial: CaseMaterial;
  caseColor?: string;
  plateMaterial: CaseMaterial;
  plateColor?: string;
  /** light print on a dark plate */
  inverse: boolean;
  /** width of the case beside the plate: rack ears, wood cheeks or a plain rim */
  side: number;
  sides: 'ears' | 'cheeks' | 'rim';
  glass: string;
  lit: string;
  knob: RealKnobStyle;
}

const FINISHES = {
  /** a black steel rack unit: sound chips */
  rack: { caseMaterial: 'paint', caseColor: '#17181a', plateMaterial: 'paint', plateColor: '#25272b', inverse: true, side: 34, sides: 'ears', glass: '#150b02', lit: '#ffb347', knob: { cap: 'metal' } },
  /** a pale desk synth between wood cheeks */
  desk: { caseMaterial: 'wood', plateMaterial: 'paint', inverse: false, side: 28, sides: 'cheeks', glass: '#1a0504', lit: '#ff5a45', knob: { skirt: true } },
  /** a brushed metal studio unit */
  studio: { caseMaterial: 'paint', caseColor: '#2a2b2f', plateMaterial: 'metal', inverse: false, side: 14, sides: 'rim', glass: '#03140a', lit: '#6dff9c', knob: {} },
  /** a moulded plastic box */
  plastic: { caseMaterial: 'plastic', caseColor: '#3a3c41', plateMaterial: 'plastic', plateColor: '#4a4d53', inverse: true, side: 14, sides: 'rim', glass: '#04101a', lit: '#7fd4ff', knob: { cap: '#d8d3c2', pointer: '#232427' } },
} satisfies Record<string, Finish>;
export type FinishName = keyof typeof FINISHES;

const LAYOUT_FINISHES: FinishName[] = ['desk', 'studio', 'plastic'];
/** A chip gets the rack unit; any other synth the finish of its family (its first category), so a family looks alike. */
// eslint-disable-next-line react-refresh/only-export-components
export function finishOf(synthType: string): FinishName {
  if (getChipSynthDef(synthType)) return 'rack';
  const family = (SYNTH_INFO as Record<string, { categories?: readonly string[] }>)[synthType]?.categories?.[0] ?? synthType;
  let sum = 0;
  for (const ch of family) sum += ch.charCodeAt(0);
  return LAYOUT_FINISHES[sum % LAYOUT_FINISHES.length];
}

/** Black or white print on a bar of `hex`, whichever reads. */
const inkOn = (hex: string): string => {
  const m = /^#([0-9a-f]{6})$/i.exec(hex);
  if (!m) return '#f3f1ec';
  const n = parseInt(m[1], 16);
  return ((n >> 16) * 299 + ((n >> 8) & 255) * 587 + (n & 255) * 114) / 1000 > 140 ? '#17181a' : '#f3f1ec';
};

/* ── Layout: cells in lines, sections in rows ───────────────────────────── */

const CELL = 78;        // width of one control cell
const CELL_HEIGHT = 124;
const HEAD = 18;        // section title bar
const PAD = 8;          // inside a section, left and right
const GAP = 10;         // between sections
const TOP = 96;         // display and name
const LADDER = 5;       // a choice of up to this many options is a lamp ladder; more is a rotary selector
const CHARS = 9;        // legend characters per cell (the widest theme font is monospace: 6.6 units a character)
const MIN_WIDTH = 900;
const MAX_SCALE = 1.35; // a small unit in a wide editor is drawn at most this much over its print size
const MAX_WIDTH = 1100; // ModulePanel keeps the print readable: wider would scroll in a 1000 px editor. A wider editor gets a wider plate (hostWidth).

/** Words of a legend in lines of at most `chars` characters. */
const wrap = (text: string, chars: number): string[] => {
  const out: string[] = [];
  for (const word of text.split(' ')) {
    const last = out[out.length - 1];
    if (last !== undefined && `${last} ${word}`.length <= chars) out[out.length - 1] = `${last} ${word}`;
    else out.push(word);
  }
  return out;
};

const cellsOf = (c: PanelControl): number => {
  const options = c.kind === 'choice' ? c.options ?? [] : [];
  const longest = Math.max(0, ...options.map((o) => o.label.length));
  const forOptions = options.length ? Math.ceil((longest * 7 + (options.length <= LADDER ? 26 : 16)) / CELL) : 1;
  let cells = Math.max(1, Math.min(3, forOptions));
  while (cells < 3 && wrap(c.label, cells * CHARS).length > 2) cells += 1;
  return cells;
};

interface PlacedControl { control: PanelControl; cells: number; at: number; line: number }
interface PlacedSection { title: string; accentIndex: number; controls: PlacedControl[]; cells: number; lines: number; x: number; y: number; width: number; height: number }

function layOut(sections: PanelSection[], inner: number): { placed: PlacedSection[]; height: number } {
  const most = Math.floor((inner - 2 * PAD) / CELL);
  const sized = sections.map((section, accentIndex): PlacedSection => {
    const controls: PlacedControl[] = [];
    let line = 0, at = 0, widest = 0;
    for (const control of section.controls) {
      const cells = cellsOf(control);
      if (at + cells > most) { line += 1; at = 0; }
      controls.push({ control, cells, at, line });
      at += cells;
      widest = Math.max(widest, at);
    }
    const forTitle = Math.min(most, Math.ceil((section.title.length * 7.5 + 20) / CELL));
    return { title: section.title, accentIndex, controls, cells: Math.max(widest, forTitle), lines: line + 1, x: 0, y: 0, width: 0, height: 0 };
  });

  // Sections fill rows; what is left of a row is shared out, so every row ends at the plate's edge
  const rows: PlacedSection[][] = [];
  let used = 0;
  for (const section of sized) {
    const width = section.cells * CELL + 2 * PAD;
    const row = rows[rows.length - 1];
    if (row && used + GAP + width <= inner) { row.push(section); used += GAP + width; }
    else { rows.push([section]); used = width; }
  }
  let y = 0;
  for (const row of rows) {
    const natural = row.reduce((sum, s) => sum + s.cells * CELL + 2 * PAD, 0) + GAP * (row.length - 1);
    const spare = (inner - natural) / row.length;
    const height = HEAD + 6 + Math.max(...row.map((s) => s.lines)) * CELL_HEIGHT + 6;
    let x = 0;
    for (const section of row) {
      section.x = x; section.y = y; section.height = height;
      section.width = section.cells * CELL + 2 * PAD + spare;
      x += section.width + GAP;
    }
    y += height + GAP;
  }
  return { placed: sized, height: y };
}

/* ── Controls ───────────────────────────────────────────────────────────── */

const clamp = (v: number, lo: number, hi: number): number => Math.min(hi, Math.max(lo, v));
const press = (fn: () => void) => (e: React.KeyboardEvent) => {
  if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); fn(); }
};
const FOCUS = 'opacity-0 group-focus-visible:opacity-100';
const PRESSABLE = 'group text-accent-primary focus:outline-none';

const defaultFormat = (c: PanelControl) => (v: number): string => {
  const span = (c.max ?? 1) - (c.min ?? 0);
  if (span <= 1) return `${Math.round(v * 100)}%`;
  return (c.step ?? 1) < 1 ? v.toFixed(2) : `${Math.round(v)}`;
};

/** The index of the option that holds `value`; numbers match as the plain chip panel matches them. */
const optionIndex = (c: PanelControl, value: unknown): number => Math.max(0, (c.options ?? []).findIndex((o) =>
  typeof o.value === 'number' ? Math.abs(Number(value) - o.value) < 0.01 : o.value === value));

/** What the display shows for a control. */
const valueText = (c: PanelControl, value: unknown): string => {
  if (c.kind === 'switch') return isOn(value) ? 'On' : 'Off';
  if (c.kind === 'choice') return c.options?.[optionIndex(c, value)]?.label ?? '';
  return (c.format ?? defaultFormat(c))(Number(value) || 0);
};
const isOn = (value: unknown): boolean => (typeof value === 'number' ? value > 0.5 : !!value);

interface CellProps {
  control: PanelControl;
  /** centre of the cell and its top edge */
  cx: number;
  y: number;
  width: number;
  value: unknown;
  finish: Finish;
  onChange: (control: PanelControl, value: ControlValue) => void;
}

const TICKS = Array.from({ length: 11 }, (_, i) => i);

const KnobCell: React.FC<CellProps> = ({ control: c, cx, y, value, finish, onChange }) => {
  const min = c.min ?? 0, max = c.max ?? 1;
  const toTurn = (v: number): number => clamp(c.logarithmic ? logToLinear(clamp(v, min, max), min, max) : (v - min) / (max - min || 1), 0, 1);
  const fromTurn = (turn: number): number => {
    const raw = c.logarithmic ? linearToLog(turn, min, max) : min + turn * (max - min);
    return c.step ? clamp(Number((min + Math.round((raw - min) / c.step) * c.step).toFixed(6)), min, max) : raw;
  };
  const stepCount = c.step ? Math.round((max - min) / c.step) : 0;
  const format = c.format ?? defaultFormat(c);
  const ink = finish.inverse ? '#f3f1ec' : '#2a2b2f';
  return (
    <>
      {TICKS.map((i) => {
        const long = i === 0 || i === 10 || (c.bipolar && i === 5);
        return <line key={i} x1={cx} y1={y + 62 - 25} x2={cx} y2={y + 62 - (long ? 32 : 29)} stroke={ink} strokeOpacity={0.8}
          strokeWidth={long ? 1.5 : 1} transform={`rotate(${i * 30 - 150} ${cx} ${y + 62})`} />;
      })}
      <EurorackKnob
        cx={cx} cy={y + 62} radius={19}
        value={toTurn(Number(value) || 0)}
        onChange={(turn) => onChange(c, fromTurn(turn))}
        label={c.label}
        paramKey={c.paramKey}
        defaultValue={c.defaultValue === undefined ? undefined : toTurn(c.defaultValue)}
        formatValue={(turn) => format(fromTurn(turn))}
        steps={stepCount > 0 && stepCount <= 64 ? stepCount : undefined}
        look={realKnob(finish.knob)}
      />
    </>
  );
};

const SwitchCell: React.FC<CellProps> = ({ control: c, cx, y, value, finish, onChange }) => {
  const on = isOn(value);
  const flip = () => onChange(c, !on);
  return (
    <g role="switch" aria-checked={on} aria-label={c.label} tabIndex={0} onClick={flip} onKeyDown={press(flip)} className={PRESSABLE} style={{ cursor: 'pointer' }}>
      <title>{`${c.label}: ${on ? 'On' : 'Off'}`}</title>
      <rect x={cx - 20} y={y + 30} width={40} height={66} rx={4} fill="none" stroke="currentColor" strokeWidth={2} className={FOCUS} />
      <RealLamp cx={cx} cy={y + 40} lit={on} color={finish.lit} />
      <RealRocker x={cx - 13} y={y + 52} width={26} height={38} on={on} />
    </g>
  );
};

/** Up to LADDER options: a lamp and a legend for each, press one to choose it. */
const LadderCell: React.FC<CellProps> = ({ control: c, cx, y, width, value, finish, onChange }) => {
  const options = c.options ?? [];
  const chosen = optionIndex(c, value);
  const longest = Math.max(...options.map((o) => o.label.length));
  const left = cx - Math.min(width - 8, 20 + longest * 6.2) / 2;
  return (
    <g role="radiogroup" aria-label={c.label}>
      {options.map((option, i) => {
        const choose = () => onChange(c, option.value);
        return (
          <g key={`${i}-${option.label}`} role="radio" aria-checked={i === chosen} aria-label={option.label} tabIndex={0}
            onClick={choose} onKeyDown={press(choose)} className={PRESSABLE} style={{ cursor: 'pointer' }}>
            <rect x={cx - width / 2 + 2} y={y + 33 + i * 17} width={width - 4} height={16} rx={2} fill="transparent" />
            <rect x={cx - width / 2 + 2} y={y + 33 + i * 17} width={width - 4} height={16} rx={2} fill="none" stroke="currentColor" strokeWidth={2} className={FOCUS} />
            <RealLamp cx={left + 6} cy={y + 41 + i * 17} r={3.5} lit={i === chosen} color={finish.lit} />
            <text x={left + 16} y={y + 45 + i * 17} fontSize={PANEL_TEXT.label} fill={finish.inverse ? '#f3f1ec' : '#2a2b2f'}
              opacity={i === chosen ? 1 : 0.7} style={{ pointerEvents: 'none' }}>{option.label}</text>
          </g>
        );
      })}
    </g>
  );
};

/** More options than a ladder holds: a stepped rotary selector with a window that names the position. */
const SelectorCell: React.FC<CellProps> = ({ control: c, cx, y, width, value, finish, onChange }) => {
  const options = c.options ?? [];
  const last = Math.max(1, options.length - 1);
  const chosen = optionIndex(c, value);
  const at = (turn: number): number => clamp(Math.round(turn * last), 0, last);
  const fits = Math.floor((width - 14) / 6.2);
  const name = options[chosen]?.label ?? '';
  return (
    <>
      {options.length <= 24 && options.map((_, i) => (
        <circle key={i} cx={cx} cy={y + 62 - 27} r={1.2} fill={finish.inverse ? '#f3f1ec' : '#2a2b2f'} transform={`rotate(${(i / last) * 300 - 150} ${cx} ${y + 62})`} />
      ))}
      <EurorackKnob
        cx={cx} cy={y + 62} radius={19}
        value={chosen / last}
        onChange={(turn) => { const option = options[at(turn)]; if (option && at(turn) !== chosen) onChange(c, option.value); }}
        label={c.label}
        paramKey={c.paramKey}
        formatValue={(turn) => options[at(turn)]?.label ?? ''}
        steps={last}
        look={realKnob({ ...finish.knob, skirt: true })}
      />
      <RealGlass x={cx - width / 2 + 6} y={y + 98} width={width - 12} height={17} tint={finish.glass}>
        <text x={cx} y={y + 110.5} fontSize={PANEL_TEXT.label} textAnchor="middle" fill={finish.lit} style={{ pointerEvents: 'none' }}>
          {name.length > fits ? `${name.slice(0, Math.max(1, fits - 1))}…` : name}
        </text>
      </RealGlass>
    </>
  );
};

const cellOf = (c: PanelControl): React.FC<CellProps> =>
  c.kind === 'switch' ? SwitchCell : c.kind === 'knob' ? KnobCell : (c.options?.length ?? 0) <= LADDER ? LadderCell : SelectorCell;

/* ── The panel ──────────────────────────────────────────────────────────── */

export interface GenericPanelProps {
  name: string;
  subtitle?: string;
  finish: FinishName;
  /** colour of the section title bars */
  accent: string;
  sections: PanelSection[];
  get: (key: string) => unknown;
  set: (key: string, value: ControlValue) => void;
  instrumentId?: number;
}

export const GenericPanel: React.FC<GenericPanelProps> = ({ name, subtitle, finish: finishName, accent, sections, get, set, instrumentId }) => {
  const finish: Finish = FINISHES[finishName];
  /** the control last moved: the display shows its value */
  const [moved, setMoved] = useState<PanelControl | null>(null);
  const instrumentName = useInstrumentStore((s) => (instrumentId === undefined ? undefined : s.instruments.find((i) => i.id === instrumentId)?.name));

  // A wide editor gets more controls in a line, not larger ones: the plate is laid out again when the editor is resized (never per frame).
  const hostRef = useRef<HTMLDivElement>(null);
  const [hostWidth, setHostWidth] = useState(0);
  useEffect(() => {
    const host = hostRef.current;
    if (!host || typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(() => setHostWidth(Math.floor(host.clientWidth / 40) * 40));
    observer.observe(host);
    return () => observer.disconnect();
  }, []);

  const cellCount = sections.reduce((sum, s) => sum + s.controls.reduce((n, c) => n + cellsOf(c), 0), 0);
  const chrome = 2 * finish.side + 2 * 16;
  // Few controls: a small unit drawn large. Many: the widest plate that still reads in a narrow editor.
  const width = clamp(Math.ceil(Math.sqrt(cellCount * 6)) * CELL + chrome + 4 * PAD, Math.max(MIN_WIDTH, Math.round(hostWidth / MAX_SCALE)), Math.max(MAX_WIDTH, hostWidth));
  const inner = width - chrome;
  const { placed, height: sectionsHeight } = layOut(sections, inner);
  const height = TOP + sectionsHeight + 18;
  const left = finish.side + 16;
  const ink = finish.inverse ? '#f3f1ec' : '#2a2b2f';
  const change = (control: PanelControl, value: ControlValue) => { setMoved(control); set(control.key, value); };
  const screws: Array<[number, number]> = finish.sides === 'ears'
    ? [[finish.side / 2, 22], [finish.side / 2, height - 22], [width - finish.side / 2, 22], [width - finish.side / 2, height - 22]]
    : [[finish.side + 12, 20], [finish.side + 12, height - 20], [width - finish.side - 12, 20], [width - finish.side - 12, height - 20]];

  // On a phone or tablet the plate is scaled to the width, with zoom and pan, like the panels of HardwareUIWrapper.
  return (
    <FaceplateTouchFrame>
    <div ref={hostRef} className={MODULE_PANEL_HOST} data-generic-panel={name}>
      <ModulePanel width={width} height={height} title={name} bare fill>
        <RealDefs />
        <RealSurface width={width} height={height} rx={6} material={finish.caseMaterial} color={finish.caseColor} />
        <RealSurface x={finish.side} y={8} width={width - 2 * finish.side} height={height - 16} rx={3} material={finish.plateMaterial} color={finish.plateColor} />
        {screws.map(([x, y], i) => <RealScrew key={i} cx={x} cy={y} r={finish.sides === 'ears' ? 6 : 4.5} turn={25 + i * 40} cross={finish.sides !== 'ears'} />)}

        <RealGlass x={left + 14} y={24} width={330} height={50} tint={finish.glass}>
          <text x={left + 26} y={45} fontSize={PANEL_TEXT.section} fill={finish.lit} style={{ pointerEvents: 'none' }}>{(instrumentName ?? name).slice(0, 40)}</text>
          <text data-panel-readout x={left + 26} y={64} fontSize={PANEL_TEXT.section} fill={finish.lit} className="font-mono" style={{ pointerEvents: 'none' }}>
            {(moved ? `${moved.label}  ${valueText(moved, get(moved.key))}` : 'Ready').slice(0, 38)}
          </text>
        </RealGlass>
        <text x={width - left - 4} y={52} fontSize={name.length > 26 ? PANEL_TEXT.section : PANEL_TEXT.title} textAnchor="end" fill={ink}>{name}</text>
        {subtitle && <text x={width - left - 4} y={70} fontSize={PANEL_TEXT.label} textAnchor="end" fill={ink} opacity={0.75}>{subtitle.slice(0, 72)}</text>}

        {placed.map((section, s) => {
          const cell = (section.width - 2 * PAD) / section.cells;
          const x0 = left + section.x, y0 = TOP + section.y;
          return (
            <g key={`${s}-${section.title}`} role="group" aria-label={section.title}>
              <rect x={x0} y={y0} width={section.width} height={section.height} rx={2} fill={finish.inverse ? '#000' : '#fff'} opacity={finish.inverse ? 0.16 : 0.2} />
              <RealPrintBar x={x0} y={y0} width={section.width} height={HEAD} color={accent} ink={inkOn(accent)} text={section.title} size={PANEL_TEXT.section} />
              {section.controls.map(({ control, cells, at, line }, i) => {
                const cx = x0 + PAD + (at + cells / 2) * cell;
                const y = y0 + HEAD + 6 + line * CELL_HEIGHT;
                const legend = wrap(control.label, cells * CHARS);
                const Cell = cellOf(control);
                return (
                  <g key={`${i}-${control.key}`} data-panel-control={control.key}>
                    <PanelLabel x={cx} y={y + (legend.length > 1 ? 12 : 24)} text={legend.slice(0, 2).join('\n')} inverse={finish.inverse} />
                    <Cell control={control} cx={cx} y={y} width={cells * cell} value={get(control.key)} finish={finish} onChange={change} />
                  </g>
                );
              })}
            </g>
          );
        })}
      </ModulePanel>
    </div>
    </FaceplateTouchFrame>
  );
};

/* ── The two descriptions the plain views use ───────────────────────────── */

const chipControl = (p: ChipParameterDef): PanelControl => ({
  key: p.key,
  label: p.label,
  kind: p.type === 'toggle' ? 'switch' : p.type === 'select' && p.options?.length ? 'choice' : 'knob',
  min: p.min, max: p.max, step: p.step, logarithmic: p.logarithmic, bipolar: p.bipolar, defaultValue: p.default,
  format: makeFormatDisplay(p),
  options: p.options,
  paramKey: `parameters.${p.key}`,
});

/** Sections of a chip, from its definition. Empty when the chip has no definition or no panel settings. */
// eslint-disable-next-line react-refresh/only-export-components
export function chipSections(synthType: string): PanelSection[] {
  const def = getChipSynthDef(synthType);
  return def ? [...chipPanelGroups(def)].map(([title, params]) => ({ title, controls: params.map(chipControl) })) : [];
}

const layoutControl = (c: ControlDescriptor, paramKey?: string): PanelControl => {
  switch (c.type) {
    case 'knob': return { key: c.key, label: c.label, kind: 'knob', min: c.min, max: c.max, step: c.step, bipolar: c.bipolar, defaultValue: c.defaultValue, format: c.formatValue, paramKey };
    case 'slider': return { key: c.key, label: c.label, kind: 'knob', min: c.min, max: c.max, bipolar: c.centerDetent, paramKey };
    case 'toggle': return { key: c.key, label: c.label, kind: 'switch' };
    case 'switch3way': return { key: c.key, label: c.label, kind: 'choice', options: c.labels.map((label, value) => ({ value, label })) };
    case 'select': return { key: c.key, label: c.label, kind: 'choice', options: c.options };
  }
};

/** A section of a tab page: the page name first, unless the section name says it already ("Filter" + "Filter Envelope", "Osc" + "Oscillator 1"). */
const tabTitle = (tab: string, section: string): string =>
  !section ? tab : section.toLowerCase().includes(tab.toLowerCase()) ? section : `${tab} ${section}`;

/** Sections of a synth layout, every tab included: the panel shows all of them at once. */
// eslint-disable-next-line react-refresh/only-export-components
export function layoutSections(layout: SynthPanelLayout | undefined, paramKeyOf?: (key: string) => string | undefined): PanelSection[] {
  if (!layout) return [];
  const tabbed = (layout.tabs ?? []).flatMap((tab) => tab.sections.map((section) => ({ ...section, label: tabTitle(tab.label, section.label) })));
  return [...(layout.sections ?? []), ...tabbed]
    .filter((section) => section.controls.length > 0)
    .map((section) => ({ title: section.label, controls: section.controls.map((c) => layoutControl(c, paramKeyOf?.(c.key))) }));
}

/** True when the shared drawn panel stands in: the synth has no panel of its own and its controls are described. */
// eslint-disable-next-line react-refresh/only-export-components
export function hasGenericPanel(synthType: SynthType): boolean {
  return !hasHardwareUI(synthType) && (chipSections(synthType).length > 0 || layoutSections(getSynthLayout(synthType)).length > 0);
}

export const GenericChipHardware: React.FC<{
  synthType: string;
  parameters: Record<string, number | string>;
  onParamChange: (key: string, value: number) => void;
  instrumentId?: number;
}> = ({ synthType, parameters, onParamChange, instrumentId }) => {
  const def = getChipSynthDef(synthType);
  const sections = chipSections(synthType);
  if (!def) return null;
  const defaults = new Map(sections.flatMap((s) => s.controls).map((c) => [c.key, c.defaultValue]));
  return (
    <GenericPanel
      name={def.name} subtitle={def.subtitle} finish={finishOf(synthType)} accent={def.color} sections={sections} instrumentId={instrumentId}
      get={(key) => parameters[key] ?? defaults.get(key)}
      set={(key, value) => onParamChange(key, typeof value === 'boolean' ? (value ? 1 : 0) : Number(value))}
    />
  );
};

export const GenericLayoutHardware: React.FC<{
  synthType: string;
  layout: SynthPanelLayout;
  config: Record<string, unknown>;
  onChange: (updates: Record<string, unknown>) => void;
  instrumentId?: number;
}> = ({ synthType, layout, config, onChange, instrumentId }) => {
  const { getValue, updateParam, laneOf } = useLayoutParams(layout, config, onChange, instrumentId);
  return (
    <GenericPanel
      name={layout.name} finish={finishOf(synthType)} accent={getSynthEnclosure(layout.name).accent} instrumentId={instrumentId}
      sections={layoutSections(layout, (key) => laneOf(key)?.parameter)}
      get={getValue} set={updateParam}
    />
  );
};
