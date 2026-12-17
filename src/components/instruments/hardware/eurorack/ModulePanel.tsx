/**
 * ModulePanel.tsx - parts of a drawn Eurorack front panel: the plate with its screws, jacks, LEDs, push buttons
 * and legends. Original drawings (no maker artwork). The colours are panel art, so they are literal, not tokens.
 * A panel is one SVG in module proportions (1 HP = 5.08 mm, 3 U = 128.5 mm); it shrinks to the height it gets.
 */
import React from 'react';

export const PANEL_INK = '#2a2b2f';

export interface ModulePanelProps {
  /** viewBox size; keep width / height near HP * 5.08 / 128.5 */
  width: number;
  height: number;
  title: string;
  subtitle?: string;
  /** small print at the bottom, e.g. the design credit */
  credit?: string;
  children: React.ReactNode;
}

export const ModulePanel: React.FC<ModulePanelProps> = ({ width, height, title, subtitle, credit, children }) => (
  <svg
    viewBox={`0 0 ${width} ${height}`}
    role="group"
    aria-label={`${title} front panel`}
    className="shrink-0 select-none font-sans"
    // max-height takes hold only where the host gives a fixed height (the tracker's panel box)
    style={{ height, maxHeight: '100%', minHeight: 360, aspectRatio: `${width} / ${height}` }}
  >
    <rect x={0.5} y={0.5} width={width - 1} height={height - 1} rx={3} fill="#dcdde0" stroke="#9a9ca2" />
    {[[14, 12], [width - 14, 12], [14, height - 12], [width - 14, height - 12]].map(([x, y]) => (
      <g key={`${x}-${y}`} transform={`translate(${x} ${y})`}>
        <circle r={5.5} fill="#a9abb1" stroke="#7c7e84" />
        <rect x={-3.5} y={-0.75} width={7} height={1.5} fill="#5f6166" />
      </g>
    ))}
    <text x={30} y={38} fontSize={22} fill={PANEL_INK}>{title}</text>
    {subtitle && <text x={31} y={52} fontSize={8} fill={PANEL_INK} opacity={0.7}>{subtitle}</text>}
    {children}
    {credit && <text x={width / 2} y={height - 9} fontSize={6.5} textAnchor="middle" fill={PANEL_INK} opacity={0.7}>{credit}</text>}
  </svg>
);

/** A printed legend; `\n` breaks the line. */
export const PanelLabel: React.FC<{ x: number; y: number; text: string; size?: number; inverse?: boolean }> = ({ x, y, text, size = 8, inverse = false }) => (
  <text x={x} y={y} fontSize={size} textAnchor="middle" fill={inverse ? '#f3f1ec' : PANEL_INK} style={{ pointerEvents: 'none' }}>
    {text.split('\n').map((line, i) => <tspan key={line} x={x} dy={i === 0 ? 0 : size * 1.1}>{line}</tspan>)}
  </text>
);

const activate = (fn: () => void) => (e: React.KeyboardEvent) => {
  if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); fn(); }
};

export interface JackProps {
  cx: number;
  cy: number;
  /** accessible name, e.g. "Timbre Jack" */
  label: string;
  /** something feeds this jack: a plug of `cableColor` sits in it */
  patched: boolean;
  cableColor?: string;
  /** tooltip detail, e.g. the name of the source */
  detail?: string;
  /** click = repatch; leave out for a jack that cannot change */
  onClick?: () => void;
}

/** A 3.5 mm jack: hex nut, socket, and a cable plug when patched. */
export const Jack: React.FC<JackProps> = ({ cx, cy, label, patched, cableColor = '#c94a4a', detail, onClick }) => (
  <g
    transform={`translate(${cx} ${cy})`}
    role={onClick ? 'button' : 'img'}
    tabIndex={onClick ? 0 : undefined}
    aria-label={label}
    aria-pressed={onClick ? patched : undefined}
    onClick={onClick}
    onKeyDown={onClick ? activate(onClick) : undefined}
    className="group text-accent-primary focus:outline-none"
    style={onClick ? { cursor: 'pointer' } : undefined}
  >
    <title>{detail ? `${label}: ${detail}` : label}</title>
    <circle r={15} fill="none" stroke="currentColor" strokeWidth={2} className="opacity-0 group-focus-visible:opacity-100" />
    <polygon points="11,0 5.5,9.5 -5.5,9.5 -11,0 -5.5,-9.5 5.5,-9.5" fill="#b4b6bc" stroke="#7c7e84" />
    <circle r={7} fill="#8a8c92" />
    <circle r={4.5} fill="#101012" />
    {patched && <><circle r={8.5} fill={cableColor} /><circle r={3} fill="#101012" opacity={0.35} /></>}
  </g>
);

/** A panel LED; `color` undefined = off. `pulse` fades the lit colour in and out (a firmware "breathing" LED). */
export const Led: React.FC<{ cx: number; cy: number; r?: number; color?: string; pulse?: boolean }> = ({ cx, cy, r = 4.5, color, pulse = false }) => (
  <>
    <circle cx={cx} cy={cy} r={r} fill={color ?? '#6d6f75'} stroke="#55575c">
      {color && pulse && <animate attributeName="fill" values={`${color};#6d6f75;${color}`} dur="1.2s" repeatCount="indefinite" />}
    </circle>
    {color && <circle cx={cx} cy={cy} r={r + 3} fill={color} opacity={0.25} />}
  </>
);

/** A small round tactile switch. `onPress` / `onRelease` are for a button that is held (a gate), beside the click. */
export const PushButton: React.FC<{
  cx: number; cy: number; label: string; detail?: string; onClick: () => void; onPress?: () => void; onRelease?: () => void;
}> = ({ cx, cy, label, detail, onClick, onPress, onRelease }) => (
  <g
    transform={`translate(${cx} ${cy})`}
    role="button"
    tabIndex={0}
    aria-label={label}
    onClick={onClick}
    onKeyDown={activate(onClick)}
    onPointerDown={onPress}
    onPointerUp={onRelease}
    onPointerLeave={onRelease}
    className="group text-accent-primary focus:outline-none"
    style={{ cursor: 'pointer' }}
  >
    <title>{detail ?? label}</title>
    <circle r={13} fill="none" stroke="currentColor" strokeWidth={2} className="opacity-0 group-focus-visible:opacity-100" />
    <circle r={9} fill="#3a3b40" stroke="#17181a" />
    <circle r={6} fill="#55575d" className="group-active:opacity-60" />
  </g>
);
