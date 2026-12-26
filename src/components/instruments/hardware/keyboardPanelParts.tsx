/**
 * keyboardPanelParts.tsx - the controls the drawn keyboard panels share (Rhodes, Wurlitzer 200A, Hammond console).
 * A panel is a list of PanelControl rows; the same list is the panel's control inventory, so the test
 * (__tests__/keyboardPanelsReachConfig.test.tsx) walks it and no control can be on the list without being drawn.
 */
import React from 'react';
import type { SynthPanelLayout, KnobDescriptor } from '@/types/synthPanel';
import { PanelLabel, Led, PushButton } from './eurorack/ModulePanel';
import { EurorackKnob } from './eurorack/EurorackKnob';
import { DrawbarSlider } from '../shared/DrawbarSlider';

export interface KeyboardPanelProps {
  parameters: Record<string, number>;
  onParamChange: (key: string, value: number) => void;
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
export interface SelectControl extends ControlBase { kind: 'select'; options: readonly string[] }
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
}

export const PanelControlView: React.FC<ControlViewProps> = ({ control: c, x, y, prefix, inverse, parameters, onParamChange }) => {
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
          cx={x} cy={y} radius={16}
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
          <rect x={-18} y={-24} width={36} height={48} rx={3} fill="#ece6d4" stroke="#8d8672" />
          {/* The pressed half of the rocker lies in shadow. */}
          <rect x={-18} y={on ? 0 : -24} width={36} height={24} rx={3} fill="#bfb8a2" />
          <line x1={-18} y1={0} x2={18} y2={0} stroke="#8d8672" />
        </g>
        <PanelLabel x={x} y={y + 38} text={c.states[on ? 1 : 0]} inverse={inverse} />
      </g>
    );
  }

  if (c.kind === 'select') {
    const current = Math.round(stored);
    const left = x - (SELECT_STEP * (c.options.length - 1)) / 2;
    return (
      <g>
        <PanelLabel x={x} y={y - 32} text={c.label} inverse={inverse} />
        {c.options.map((option, i) => (
          <g key={option}>
            <Led cx={left + i * SELECT_STEP} cy={y - 18} r={3.5} color={current === i ? LAMP_ON : undefined} />
            <PushButton cx={left + i * SELECT_STEP} cy={y + 2} label={`${c.name}: ${option}`} onClick={() => onParamChange(c.key, i)} />
            <PanelLabel x={left + i * SELECT_STEP} y={y + 26} text={option} inverse={inverse} />
          </g>
        ))}
      </g>
    );
  }

  return (
    <foreignObject x={x - 15} y={y - 78} width={30} height={160}>
      <div className="text-text-primary">
        <DrawbarSlider name={c.name} label={c.label} value={stored} color={c.color} accentColor="currentColor" onChange={(v) => onParamChange(c.key, v)} />
      </div>
    </foreignObject>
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
}

/** Groups of controls side by side, each under its title. */
export const PanelRow: React.FC<RowProps> = ({ groups, x, y, titleRise = 52, prefix, inverse, knobStep, parameters, onParamChange }) => {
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
                  key={control.key} control={control} x={cx} y={y} prefix={prefix} inverse={inverse}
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

/** A drawn strip of piano keys, for looks only. Starts on a C. */
export const KeyBed: React.FC<{ x: number; y: number; width: number; height: number; whiteKeys: number }> = ({ x, y, width, height, whiteKeys }) => {
  const w = width / whiteKeys;
  return (
    <g aria-hidden="true">
      <rect x={x - 4} y={y - 4} width={width + 8} height={height + 8} rx={2} fill="#17181a" />
      {Array.from({ length: whiteKeys }, (_, i) => (
        <rect key={`w${i}`} x={x + i * w} y={y} width={w - 1} height={height} rx={1.5} fill="#f3f1ec" stroke="#b9b6ad" />
      ))}
      {Array.from({ length: whiteKeys - 1 }, (_, i) => ([0, 1, 3, 4, 5].includes(i % 7)
        ? <rect key={`b${i}`} x={x + (i + 1) * w - w * 0.3} y={y} width={w * 0.6} height={height * 0.62} rx={1.5} fill="#101012" />
        : null))}
    </g>
  );
};
