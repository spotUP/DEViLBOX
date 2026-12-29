/**
 * lemusPlate.tsx - the controls of the drawn fronts of the lemus effects (BBE 362, ProCo RAT, Alesis 3630): a knob, a
 * two-position switch and a lamp, each named by its parameter. The table of the machine (lemusEffects.ts) gives names and ranges.
 */
import React from 'react';
import { MODULE_PANEL_HOST } from '@components/instruments/hardware/eurorack/ModulePanel';
import { EurorackKnob } from '@components/instruments/hardware/eurorack/EurorackKnob';
import { RealLamp, realKnob, type KnobLook } from '@components/instruments/hardware/realParts';
import { fromNormalized, type MutableParam } from '@constants/cloudsWarps';

/**
 * Classes of the element around a lemus front. The whole front fits the room there is, so no control hides behind a
 * sideways scroll (owner 2026-12-29); the class outranks the smallest-print width ModulePanel sets inline.
 * shortcut: the print of a rack front goes below ModulePanel's MIN_PRINT in a narrow editor, PlateState says what a
 * switch is at; gone when the makers' own GUIs replace these drawings.
 */
// eslint-disable-next-line react-refresh/only-export-components
export const PLATE_HOST = `${MODULE_PANEL_HOST} w-full min-w-0 [&>svg]:mx-auto [&>svg]:!min-w-0`;

/**
 * Spread on the PLATE_HOST element: the front is a drawn picture, so in the bitmap font looks its print keeps its own
 * sizes and a plain face (as the Devil Fish and Up Rough Ting fronts). Pinned to the 8 px cell face, the print of a
 * rack front shrank to 4 px and, at its own size, ran into itself.
 */
// eslint-disable-next-line react-refresh/only-export-components
export const PLATE_PRINT = {
  'data-drawn-picture': true,
  style: { '--theme-font-sans': 'Inter', textTransform: 'none' } as React.CSSProperties,
} as const;

/** What a switch of the front is at, in the app's own type: readable however small the front is drawn. */
export const PlateState: React.FC<{ label: string; name: string; on: boolean }> = ({ label, name, on }) => (
  <p className="mt-1 text-center text-[11px] text-text-secondary" data-plate-state={label}>
    {label}: <span className={on ? 'text-accent-success' : 'text-accent-error'}>{name}</span>
  </p>
);

const FOCUS = 'opacity-0 group-focus-visible:opacity-100';
const isPress = (e: React.KeyboardEvent): boolean => e.key === 'Enter' || e.key === ' ';

/** Finger size: a knob answers this far from its centre, in panel units. */
export const REACH = 26;
/** A moulded black knob that answers within `reach`; `ridges` turn with its pointer. */
// eslint-disable-next-line react-refresh/only-export-components
export const plateKnob = (ridges = 0, reach = REACH): KnobLook => (radius) => {
  const { body, pointer } = realKnob()(radius);
  return {
    body: <><circle r={reach} fill="transparent" />{body}</>,
    pointer: (
      <>
        {Array.from({ length: ridges }, (_, i) => (
          <line key={i} y1={-radius * 0.82} y2={-radius * 0.98} stroke="#4a4b50" transform={`rotate(${(i * 360) / ridges})`} />
        ))}
        {pointer}
      </>
    ),
  };
};

interface PlateControl { param: MutableParam; value: number; onSet: (value: number) => void }

export const PlateKnob: React.FC<PlateControl & {
  /** MIDI route prefix, e.g. 'bbe362' */
  route: string; text: (value: number) => string; cx: number; cy: number; radius: number; look: KnobLook; sweep?: number;
}> = ({ param, value, onSet, route, text, ...drawing }) => {
  const turn = (v: number) => (v - param.min) / (param.max - param.min);
  return (
    <g data-param={param.key}>
      <EurorackKnob
        {...drawing} label={param.label} paramKey={`${route}.${param.key}`} value={turn(value)} defaultValue={turn(param.def)}
        onChange={(n) => onSet(fromNormalized(param, n))} formatValue={(n) => text(fromNormalized(param, n))}
      />
    </g>
  );
};

/** A two-position switch around its drawing; the ring and the finger area share one box. */
export const PlateSwitch: React.FC<PlateControl & {
  names: readonly [string, string]; x: number; y: number; width: number; height: number; round?: boolean; children: React.ReactNode;
}> = ({ param, value, onSet, names, x, y, width, height, round = false, children }) => {
  const on = value > 0.5;
  const flip = () => onSet(on ? 0 : 1);
  return (
    <g
      role="switch" tabIndex={0} aria-checked={on} aria-label={param.label} data-param={param.key}
      onClick={flip} onKeyDown={(e) => { if (isPress(e)) { e.preventDefault(); flip(); } }}
      className="group text-accent-primary focus:outline-none" style={{ cursor: 'pointer' }}
    >
      <title>{`${param.label}: ${names[on ? 1 : 0]}`}</title>
      <rect x={x} y={y} width={width} height={height} fill="transparent" />
      {children}
      <rect x={x} y={y} width={width} height={height} rx={round ? width / 2 : 4} fill="none" stroke="currentColor" strokeWidth={2} className={FOCUS} />
    </g>
  );
};

/** A lamp that glows by `level` 0..1. */
export const PlateLamp = React.memo<{ id: string; cx: number; cy: number; r?: number; color: string; level: number; label: string }>(({
  id, cx, cy, r = 4, color, level, label,
}) => (
  <g role="img" aria-label={label} data-param={id} data-level={level}>
    <title>{label}</title>
    <RealLamp cx={cx} cy={cy} r={r} color={color} lit={false} />
    {level > 0 && <g opacity={level}><RealLamp cx={cx} cy={cy} r={r} color={color} lit /></g>}
  </g>
));
PlateLamp.displayName = 'PlateLamp';
