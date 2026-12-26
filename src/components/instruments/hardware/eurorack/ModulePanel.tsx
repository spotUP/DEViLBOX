/**
 * ModulePanel.tsx - parts of a drawn Eurorack front panel: the plate with its screws, jacks, LEDs, push buttons
 * and legends. Original drawings (no maker artwork). The colours are panel art, so they are literal, not tokens.
 * A panel is one SVG in module proportions (1 HP = 5.08 mm, 3 U = 128.5 mm). It renders 1:1 (one viewBox
 * unit = one CSS pixel) and in a narrower host shrinks until its smallest print is MIN_PRINT screen pixels; below that
 * the host (MODULE_PANEL_HOST) scrolls. The room's height limits the width too, down to half the drawn size.
 */
import React, { useRef } from 'react';
import { usePanelRoomWidth } from '../usePanelRoom';

export const PANEL_INK = '#2a2b2f';

/** The panel type scale, in viewBox units = screen pixels at full size. Nothing printed on a panel is smaller than `label`. */
export const PANEL_TEXT = { title: 24, section: 13, label: 11 } as const;
/** No print on a panel goes below this many screen pixels. 8.75 lets a 1200 px panel stand whole in a 1000 px editor. */
const MIN_PRINT = 8.75;
/**
 * Classes of the element around a panel. An editor's content flows in two columns (`.synth-editor-content`), which gave a
 * panel half the editor; and it inherits a scrollbar that macOS hides, so the panel looked cut off (owner 2026-12-25).
 */
export const MODULE_PANEL_HOST = 'overflow-auto scrollbar-always [column-span:all]';
export type PanelTextSize = 'section' | 'label';
const LINE = 1.15;

/** Lines of `text` (split on `\n`) as tspans; `lift` moves the block up so its last line sits on `y`. */
const lines = (text: string, x: number, size: number, lift = false) => {
  const all = text.split('\n');
  return all.map((line, i) => (
    <tspan key={`${i}-${line}`} x={x} dy={i === 0 ? (lift ? -(all.length - 1) * size * LINE : 0) : size * LINE}>{line}</tspan>
  ));
};

export interface ModulePanelProps {
  /** viewBox size; keep width / height near HP * 5.08 / 128.5 */
  width: number;
  height: number;
  title: string;
  subtitle?: string;
  /** small print at the bottom, e.g. the design credit; `\n` breaks the line (the last line sits on the bottom edge) */
  credit?: string;
  /**
   * A unit that copies no real device (a chip that never had a panel): plate and print take the app theme's tokens, so
   * the panel is one look in light and dark themes. Legends inside follow through THEMED_INK. Real front panels leave it out.
   */
  themed?: boolean;
  /** The panel draws its own case, screws and name (realParts): only the sized <svg> and the credit come from here. */
  bare?: boolean;
  /** An instrument's front panel fills the editor's width; a module stays at its drawn size. */
  fill?: boolean;
  children: React.ReactNode;
}

/** Class of print on a panel: a class outranks the literal `fill` attribute, and only bites inside a themed panel. */
const THEMED_INK = '[.panel-themed_&]:fill-text-primary';

export const ModulePanel: React.FC<ModulePanelProps> = ({ width, height, title, subtitle, credit, themed = false, bare = false, fill = false, children }) => {
  const ref = useRef<SVGSVGElement>(null);
  // Owner 2026-12-26: "vertical max has to decide width"
  const room = usePanelRoomWidth(ref, width / height);
  const readable = Math.ceil((width * MIN_PRINT) / PANEL_TEXT.label);
  const widest = room && Math.max(Math.ceil(width / 2), room);
  return (
  <svg
    ref={ref}
    viewBox={`0 0 ${width} ${height}`}
    role="group"
    aria-label={`${title} front panel`}
    className={`block shrink-0 select-none font-sans${themed ? ' panel-themed text-accent-primary' : ''}`}
    width={width}
    height={height}
    style={{ width: '100%', height: 'auto', maxWidth: fill ? widest : Math.min(width, widest ?? width), minWidth: Math.min(readable, widest ?? readable), margin: widest && '0 auto' }}
  >
    {!bare && <>
    <rect x={0.5} y={0.5} width={width - 1} height={height - 1} rx={3} fill="#dcdde0" stroke="#9a9ca2"
      className={themed ? 'fill-dark-bgSecondary stroke-dark-border' : undefined} />
    {[[14, 12], [width - 14, 12], [14, height - 12], [width - 14, height - 12]].map(([x, y]) => (
      <g key={`${x}-${y}`} transform={`translate(${x} ${y})`}>
        <circle r={5.5} fill="#a9abb1" stroke="#7c7e84" />
        <rect x={-3.5} y={-0.75} width={7} height={1.5} fill="#5f6166" />
      </g>
    ))}
    <text x={30} y={40} fontSize={PANEL_TEXT.title} fill={PANEL_INK} className={THEMED_INK}>{title}</text>
    {subtitle && <text x={31} y={56} fontSize={PANEL_TEXT.label} fill={PANEL_INK} className={THEMED_INK} opacity={0.75}>{subtitle}</text>}
    </>}
    {children}
    {credit && (
      <text x={width / 2} y={height - 10} fontSize={PANEL_TEXT.label} textAnchor="middle" fill={PANEL_INK} className={THEMED_INK} opacity={0.75}>
        {lines(credit, width / 2, PANEL_TEXT.label, true)}
      </text>
    )}
  </svg>
  );
};

/** A printed legend; `\n` breaks the line. `size` is a step of PANEL_TEXT, never a number. */
export const PanelLabel: React.FC<{ x: number; y: number; text: string; size?: PanelTextSize; inverse?: boolean }> = ({ x, y, text, size = 'label', inverse = false }) => (
  <text x={x} y={y} fontSize={PANEL_TEXT[size]} textAnchor="middle" fill={inverse ? '#f3f1ec' : PANEL_INK} className={THEMED_INK}
    fontWeight={size === 'section' ? 500 : undefined} style={{ pointerEvents: 'none' }}>
    {lines(text, x, PANEL_TEXT[size])}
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
