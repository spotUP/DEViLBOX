/**
 * keyboardPanelParts.tsx - the controls the drawn keyboard panels share (Rhodes, Wurlitzer 200A, Hammond console).
 * A panel is a list of PanelControl rows; the same list is the panel's control inventory, so the test
 * (__tests__/keyboardPanelsReachConfig.test.tsx) walks it and no control can be on the list without being drawn.
 */
import React from 'react';
import type { SynthPanelLayout, KnobDescriptor } from '@/types/synthPanel';
import { PanelLabel, PushButton } from './eurorack/ModulePanel';
import { EurorackKnob } from './eurorack/EurorackKnob';
import { RealLamp, RealRocker, type KnobLook } from './realParts';
import { DrawbarSlider } from '../shared/DrawbarSlider';
import { isBlackKey, usePanelKeys } from './usePanelKeys';

export interface KeyboardPanelProps {
  parameters: Record<string, number>;
  onParamChange: (key: string, value: number) => void;
  /** The instrument the drawn keys play. */
  instrumentId?: number;
}

interface ControlBase {
  /** The stored key (config key or parameter name). */
  key: string;
  /** The full name, read by a screen reader and shown as the tooltip. */
  name: string;
  /** The short text drawn at the control. */
  label: string;
  default: number;
}
export interface KnobControl extends ControlBase {
  kind: 'knob';
  min: number;
  max: number;
  /** A stepped rotary switch: one name per whole value from `min`. */
  options?: readonly string[];
  format?: (stored: number) => string;
}
/** A rocker tablet with two positions: stored 0 and 1. */
export interface TabletControl extends ControlBase { kind: 'tablet'; states: readonly [string, string] }
/** A row of buttons with a lamp each: stored value = the option's index. */
export interface SelectControl extends ControlBase {
  kind: 'select';
  options: readonly string[];
  /** The stored value of each option, where it is not the option's index; `indexOf` then reads a stored value back. */
  values?: readonly number[];
  indexOf?: (stored: number) => number;
  /** The text drawn under each button, where it differs from the option's name (a line break). */
  print?: readonly string[];
}
/** An organ drawbar, 0-8. */
export interface DrawbarControl extends ControlBase { kind: 'drawbar'; color: string }
export type PanelControl = KnobControl | TabletControl | SelectControl | DrawbarControl;
export interface PanelGroup { title: string; controls: PanelControl[] }

const layoutKnobs = (layout: SynthPanelLayout): KnobDescriptor[] =>
  [...(layout.sections ?? []), ...(layout.tabs ?? []).flatMap((t) => t.sections)]
    .flatMap((s) => s.controls)
    .filter((c): c is KnobDescriptor => c.type === 'knob');

/** A knob whose range and value text come from the synth's layout page (one source for both views). */
export function layoutKnob(
  layout: SynthPanelLayout, defaults: object, key: string, name: string, label: string,
): KnobControl {
  const d = layoutKnobs(layout).find((c) => c.key === key);
  if (!d) throw new Error(`${layout.name} panel: the layout has no knob "${key}"`);
  const stored = (defaults as Record<string, unknown>)[key];
  return {
    kind: 'knob', key, name, label, min: d.min ?? 0, max: d.max ?? 1, format: d.formatValue,
    default: typeof stored === 'number' ? stored : d.defaultValue ?? d.min ?? 0,
  };
}

const SELECT_STEP = 44;
const GROUP_GAP = 18;
export const controlWidth = (c: PanelControl, knobStep = 66): number =>
  c.kind === 'knob' ? knobStep : c.kind === 'tablet' ? 56 : c.kind === 'drawbar' ? 30 : SELECT_STEP * c.options.length;
export const groupWidth = (g: PanelGroup, knobStep?: number): number => g.controls.reduce((w, c) => w + controlWidth(c, knobStep), 0);
export const rowWidth = (groups: PanelGroup[], knobStep?: number): number =>
  groups.reduce((w, g) => w + groupWidth(g, knobStep), 0) + GROUP_GAP * (groups.length - 1);

const LAMP_ON = '#ff5a3c';
const press = (fn: () => void) => (e: React.KeyboardEvent) => {
  if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); fn(); }
};

interface ControlViewProps extends KeyboardPanelProps {
  control: PanelControl;
  /** Centre of the control. */
  x: number;
  y: number;
  /** MIDI route prefix: the knob's paramKey is `<prefix>.<key>`. */
  prefix: string;
  /** Light lettering, for a dark part of the panel. */
  inverse?: boolean;
  /** A realistic drawing for the knobs (`realKnob(...)` of realParts). */
  look?: KnobLook;
}

export const PanelControlView: React.FC<ControlViewProps> = ({ control: c, x, y, prefix, inverse, look, parameters, onParamChange }) => {
  const stored = parameters[c.key] ?? c.default;

  if (c.kind === 'knob') {
    const span = c.max - c.min;
    const whole = !!c.options;
    const toStored = (n: number): number => (whole ? Math.round(c.min + n * span) : c.min + n * span);
    const text = (n: number): string => {
      const v = toStored(n);
      return c.options ? c.options[v - c.min] ?? String(v) : c.format ? c.format(v) : `${Math.round(n * 100)}%`;
    };
    return (
      <g>
        <EurorackKnob
          cx={x} cy={y} radius={16} look={look}
          value={(stored - c.min) / span}
          onChange={(n) => onParamChange(c.key, toStored(n))}
          label={c.name}
          paramKey={`${prefix}.${c.key}`}
          defaultValue={(c.default - c.min) / span}
          steps={whole ? span : undefined}
          formatValue={text}
        />
        <PanelLabel x={x} y={y + 36} text={c.label} inverse={inverse} />
      </g>
    );
  }

  if (c.kind === 'tablet') {
    const on = stored >= 0.5;
    const flip = () => onParamChange(c.key, on ? 0 : 1);
    return (
      <g>
        <PanelLabel x={x} y={y - 32} text={c.label} inverse={inverse} />
        <g
          transform={`translate(${x} ${y})`} role="button" tabIndex={0} aria-label={c.name} aria-pressed={on}
          onClick={flip} onKeyDown={press(flip)}
          className="group text-accent-primary focus:outline-none" style={{ cursor: 'pointer' }}
        >
          <title>{`${c.name}: ${c.states[on ? 1 : 0]}`}</title>
          <rect x={-21} y={-27} width={42} height={54} rx={5} fill="none" stroke="currentColor" strokeWidth={2} className="opacity-0 group-focus-visible:opacity-100" />
          {/* The pressed half of the rocker lies in shadow. */}
          <RealRocker x={-17} y={-23} width={34} height={46} on={on} color="#e9e3d0" />
        </g>
        <PanelLabel x={x} y={y + 38} text={c.states[on ? 1 : 0]} inverse={inverse} />
      </g>
    );
  }

  if (c.kind === 'select') {
    const current = c.indexOf ? c.indexOf(stored) : Math.round(stored);
    const left = x - (SELECT_STEP * (c.options.length - 1)) / 2;
    return (
      <g>
        <PanelLabel x={x} y={y - 32} text={c.label} inverse={inverse} />
        {c.options.map((option, i) => (
          <g key={option}>
            <RealLamp cx={left + i * SELECT_STEP} cy={y - 18} r={3.5} color={LAMP_ON} lit={current === i} />
            <PushButton cx={left + i * SELECT_STEP} cy={y + 2} label={`${c.name}: ${option}`} onClick={() => onParamChange(c.key, c.values?.[i] ?? i)} />
            <PanelLabel x={left + i * SELECT_STEP} y={y + 26} text={c.print?.[i] ?? option} inverse={inverse} />
          </g>
        ))}
      </g>
    );
  }

  // The drawbar itself is DrawbarSlider (pointer, keys, name); the drawing lies over its track and takes no pointer.
  const capY = y + 46 - (Math.max(0, Math.min(8, stored)) / 8) * 96;
  const light = c.color.toLowerCase() > '#8';
  return (
    <g>
      <foreignObject x={x - 15} y={y - 78} width={30} height={160}>
        <div className="text-text-primary">
          <DrawbarSlider name={c.name} label={c.label} value={stored} color={c.color} accentColor="currentColor" onChange={(v) => onParamChange(c.key, v)} />
        </div>
      </foreignObject>
      <g data-drawbar aria-hidden="true" style={{ pointerEvents: 'none' }}>
        <rect x={x - 13} y={y - 59} width={26} height={114} rx={2} fill="#060607" />
        <rect x={x - 13} y={y - 59} width={26} height={114} rx={2} fill="url(#rp-recess)" />
        {/* the numbered metal bar, out of the console as far as the drawbar is drawn */}
        <rect x={x - 7} y={capY} width={14} height={y + 54 - capY} fill="url(#rp-metal)" />
        {Array.from({ length: Math.round(stored) }, (_, i) => (
          <text key={i} x={x} y={capY + 21 + i * 12} fontSize={11} textAnchor="middle" fill="#1a1a1c">{Math.round(stored) - i}</text>
        ))}
        <rect x={x - 10} y={capY - 5} width={22} height={15} rx={3} fill="#000" opacity={0.55} />
        <rect x={x - 11} y={capY - 8} width={22} height={15} rx={3} fill={c.color} stroke={light ? '#000' : '#fff'} strokeOpacity={0.35} strokeWidth={0.75} />
        <rect x={x - 11} y={capY - 8} width={22} height={15} rx={3} fill="url(#rp-sheen)" />
      </g>
    </g>
  );
};

interface RowProps extends KeyboardPanelProps {
  groups: PanelGroup[];
  /** Left edge of the row and the centre line of its controls. */
  x: number;
  y: number;
  /** Distance of the group titles above the centre line. */
  titleRise?: number;
  prefix: string;
  inverse?: boolean;
  /** Room of one knob; the console packs its 17 knobs closer. */
  knobStep?: number;
  /** A realistic drawing for the knobs (`realKnob(...)` of realParts). */
  look?: KnobLook;
}

/** Groups of controls side by side, each under its title. */
export const PanelRow: React.FC<RowProps> = ({ groups, x, y, titleRise = 52, prefix, inverse, knobStep, look, parameters, onParamChange }) => {
  let left = x;
  return (
    <>
      {groups.map((group) => {
        const start = left;
        left += groupWidth(group, knobStep) + GROUP_GAP;
        let at = start;
        return (
          <g key={group.title}>
            <PanelLabel x={start + groupWidth(group, knobStep) / 2} y={y - titleRise} text={group.title} size="section" inverse={inverse} />
            {group.controls.map((control) => {
              const cx = at + controlWidth(control, knobStep) / 2;
              at += controlWidth(control, knobStep);
              return (
                <PanelControlView
                  key={control.key} control={control} x={cx} y={y} prefix={prefix} inverse={inverse} look={look}
                  parameters={parameters} onParamChange={onParamChange}
                />
              );
            })}
          </g>
        );
      })}
    </>
  );
};

/**
 * The drawn keys of the instrument, white keys side by side from `firstKey` (MIDI, a white key) up. They play it.
 * Seen from above and a little from the front, as the player sees them: each key shows its top and its front face, a
 * black key throws a shadow on its neighbours. A held key sinks: the front face goes under, the top falls into the shade
 * of the keys beside it. `felt` = the colour of the felt strip under the rail, at the far end of the keys.
 */
export const KeyBed: React.FC<{ x: number; y: number; width: number; height: number; firstKey: number; lastKey: number; instrumentId?: number; felt?: string }> = ({ x, y, width, height, firstKey, lastKey, instrumentId, felt }) => {
  const { down, keyProps } = usePanelKeys(instrumentId);
  const whites = Array.from({ length: lastKey - firstKey + 1 }, (_, i) => firstKey + i).filter((midi) => !isBlackKey(midi));
  const w = width / whites.length;
  const lip = Math.round(height * 0.09);
  const blackLength = height * 0.62;
  const slope = Math.round(height * 0.07);
  return (
    <g data-key-bed>
      <defs>
        <linearGradient id="kb-white" x1={0} y1={0} x2={0} y2={1}><stop offset={0} stopColor="#dedacd" /><stop offset={0.2} stopColor="#f4f1e7" /><stop offset={1} stopColor="#fcfaf4" /></linearGradient>
        <linearGradient id="kb-white-down" x1={0} y1={0} x2={0} y2={1}><stop offset={0} stopColor="#d6d2c4" /><stop offset={1} stopColor="#bdb7a6" /></linearGradient>
        <linearGradient id="kb-black" x1={0} y1={0} x2={1} y2={0}><stop offset={0} stopColor="#4a4b50" /><stop offset={0.25} stopColor="#2a2b2f" /><stop offset={1} stopColor="#1a1b1e" /></linearGradient>
        <linearGradient id="kb-rail-shade" x1={0} y1={0} x2={0} y2={1}><stop offset={0} stopColor="#000" stopOpacity={0.5} /><stop offset={1} stopColor="#000" stopOpacity={0} /></linearGradient>
      </defs>
      <rect x={x - 1} y={y - 1} width={width + 1} height={height + 2} fill="#0b0b0c" />
      {whites.map((midi, i) => {
        const held = down.has(midi);
        const kx = x + i * w;
        return (
          <g key={midi} {...keyProps(midi)}>
            {/* front face, in the shade under the top */}
            <rect x={kx} y={y} width={w - 1} height={height} rx={1.5} fill="#a8a291" />
            <rect x={kx} y={y} width={w - 1} height={height - (held ? 2 : lip)} rx={1} fill={`url(#${held ? 'kb-white-down' : 'kb-white'})`} />
            {held
              ? <rect x={kx} y={y} width={Math.min(3, w / 4)} height={height - 2} fill="#000" opacity={0.28} />
              : <rect x={kx} y={y + height - lip} width={w - 1} height={1} fill="#fff" opacity={0.9} />}
          </g>
        );
      })}
      {felt && <rect x={x - 1} y={y - 1} width={width + 1} height={4} fill={felt} style={{ pointerEvents: 'none' }} />}
      <rect x={x - 1} y={y - 1} width={width + 1} height={height * 0.14} fill="url(#kb-rail-shade)" style={{ pointerEvents: 'none' }} />
      {whites.map((midi, i) => {
        if (!isBlackKey(midi + 1) || midi >= lastKey) return null;
        const held = down.has(midi + 1);
        const bx = x + (i + 1) * w - w * 0.3;
        const bw = w * 0.6;
        const front = held ? 2 : slope;
        return (
          <g key={midi + 1} {...keyProps(midi + 1)}>
            {/* its shadow on the white keys, away from the light; shorter when the key is down */}
            <rect x={bx + (held ? 1 : 3)} y={y} width={bw} height={blackLength + (held ? 1 : 4)} rx={1.5} fill="#000" opacity={0.3} />
            <rect x={bx} y={y} width={bw} height={blackLength} rx={1.5} fill="#08080a" />
            <rect x={bx + 1} y={y} width={bw - 2.4} height={blackLength - front} rx={1} fill={held ? '#18191b' : 'url(#kb-black)'} />
            {!held && <rect x={bx + 1} y={y + blackLength - front - 1} width={bw - 2.4} height={1} fill="#fff" opacity={0.22} />}
          </g>
        );
      })}
    </g>
  );
};
