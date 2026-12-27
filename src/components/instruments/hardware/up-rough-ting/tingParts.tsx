/**
 * tingParts.tsx - the drawn parts the desktop view of Up Rough Ting is built from: the materials of the case, a plate,
 * a key, the fader, a curve under glass, the small glyphs and the hollow ring of a control that makes no sound yet.
 * Props in, events out: no store, no engine. The knobs are in upRoughTingKnobs.tsx, key and fader cap in upRoughTingKeys.tsx.
 * shortcut: the colours and isPress are also in UpRoughTingFront.tsx (not exported there); the front imports them from here once it is free to edit
 */
import React from 'react';
import { usePanelDrag } from '../eurorack/usePanelDrag';
import { RealGlass, RealSurface } from '../realParts';
import { TingFaderCap, TingKey } from './upRoughTingKeys';
import { UP_ROUGH_TING_SILENT } from '@/engine/upRoughTing/upRoughTingParams';

export const TING_CASE = '#e9e2d0';
export const TING_KEY_COLOR = '#ece6d6';
export const TING_WHITE = '#f8f6f0';
export const TING_ACCENT = '#f4511e';
export const TING_DARK = '#0f4a3d';
export const TING_WELL = '#2b2a26';
export const TING_GLASS = '#3fc48f';
export const TING_PALE = '#f8f6f0';
/** the ink of the display */
export const TING_INK = '#083327';
const TEXT = 10;

// eslint-disable-next-line react-refresh/only-export-components
export const isPress = (e: React.KeyboardEvent): boolean => e.key === 'Enter' || e.key === ' ';
// eslint-disable-next-line react-refresh/only-export-components
export const clamp01 = (v: number): number => Math.max(0, Math.min(1, v));

/**
 * The one rule for a control that makes no sound yet. `row` is `<block>.<key>`: the rows of UP_ROUGH_TING_SILENT, the whole
 * synth block (no voice reads it yet), and the blocks that are not stored at all (`patch`, `plan`).
 */
// eslint-disable-next-line react-refresh/only-export-components
export const tingSilent = (row: string): boolean => /^(synth|patch|plan)\./.test(row) || UP_ROUGH_TING_SILENT.has(row);

// eslint-disable-next-line react-refresh/only-export-components
export const print = (x: number, y: number, text: string, opts: { color?: string; anchor?: 'start' | 'middle' | 'end'; size?: number; weight?: number; opacity?: number } = {}) => (
  <text x={x} y={y} fontSize={opts.size ?? TEXT} fontWeight={opts.weight} textAnchor={opts.anchor ?? 'start'} fill={opts.color ?? TING_DARK} opacity={opts.opacity} style={{ pointerEvents: 'none' }}>{text}</text>
);

/** Greedy wrap of a printed legend, so a full English name fits under a small knob. */
// eslint-disable-next-line react-refresh/only-export-components
export const wrap = (label: string, max = 11): string[] => {
  const lines: string[] = [];
  for (const word of label.split(' ')) {
    const last = lines[lines.length - 1];
    if (last !== undefined && `${last} ${word}`.length <= max) lines[lines.length - 1] = `${last} ${word}`;
    else lines.push(word);
  }
  return lines;
};

/** The hollow ring: this control makes no sound yet. */
export const Ring: React.FC<{ x: number; y: number; color?: string; r?: number }> = ({ x, y, color = TING_DARK, r = 2.6 }) => (
  <circle data-ring cx={x} cy={y} r={r} fill="none" stroke={color} strokeWidth={1.2} opacity={0.75}><title>No sound yet</title></circle>
);

export const Plate: React.FC<{ width: number; height: number; title?: string; quiet?: boolean; children: React.ReactNode }> = ({ width, height, title, quiet, children }) => (
  <svg width={width} height={height} viewBox={`0 0 ${width} ${height}`} className="shrink-0 block" role="group" aria-label={title}>
    <RealSurface width={width} height={height} rx={3} material="paint" color={TING_WHITE} />
    {title && print(10, 17, title, { size: 11, weight: 500 })}
    {title && quiet && <Ring x={width - 10} y={13} />}
    {children}
  </svg>
);

export interface KeyCapProps {
  x: number; y: number; width: number; height?: number; text: string; label?: string; on?: boolean;
  /** `<block>.<key>` of the table row this key sets: the ring follows it */
  row?: string;
  /** the ring, for a key with no table row */
  quiet?: boolean;
  onPress?: () => void; onHold?: (down: boolean) => void; onMenu?: () => void;
}
export const KeyCap: React.FC<KeyCapProps> = ({ x, y, width, height = 24, text, label = text, on = false, row, quiet = row ? tingSilent(row) : false, onPress, onHold, onMenu }) => (
  <g
    role="button" tabIndex={0} aria-label={label} aria-pressed={on} data-row={row} onClick={onPress}
    onPointerDown={onHold && (() => onHold(true))} onPointerUp={onHold && (() => onHold(false))}
    onPointerLeave={onHold && ((e) => { if (e.buttons) onHold(false); })}
    onContextMenu={onMenu && ((e) => { e.preventDefault(); onMenu(); })}
    onKeyDown={(e) => { if (!isPress(e) || e.repeat) return; e.preventDefault(); if (onHold) onHold(true); else onPress?.(); }}
    onKeyUp={onHold && ((e) => { if (isPress(e)) onHold(false); })}
    className="group text-accent-primary focus:outline-none" style={{ cursor: 'pointer', touchAction: 'none' }}
  >
    <title>{quiet ? `${label} (no sound yet)` : label}</title>
    <TingKey x={x - 2} y={y - 2} width={width + 4} height={height + 5} color={on ? TING_ACCENT : TING_KEY_COLOR} />
    {print(x + width / 2, y + height / 2 + (quiet ? 5.5 : 3.5), text, { anchor: 'middle', color: on ? TING_PALE : TING_DARK })}
    {quiet && <Ring x={x + width - 5.5} y={y + 5.5} r={2.2} color={on ? TING_PALE : TING_DARK} />}
    <rect x={x - 3} y={y - 3} width={width + 6} height={height + 6} rx={4} fill="none" stroke="currentColor" strokeWidth={2} className="opacity-0 group-focus-visible:opacity-100" />
  </g>
);

/** The fader of the front: a round cap of the case colour in a dark slot. `value` 0..1. */
export const Slider: React.FC<{ x: number; top: number; bottom: number; value: number; onChange: (value: number) => void; label: string }> = ({ x, top, bottom, value, onChange, label }) => {
  const cap = 10, length = bottom - top, travel = length - cap * 2;
  const { shown, handlers } = usePanelDrag({ turn: value, onTurn: onChange, keyStep: 0.01, shiftStep: 0.1, travel: () => travel });
  const cy = bottom - cap - shown * travel;
  return (
    <g role="slider" tabIndex={0} aria-label={label} aria-orientation="vertical" aria-valuemin={0} aria-valuemax={1} aria-valuenow={shown} {...handlers}
      className="group text-accent-primary focus:outline-none" style={{ cursor: 'ns-resize', touchAction: 'none' }}>
      <title>{`${label}: ${Math.round(shown * 100)}%`}</title>
      <rect x={x - 16} y={top} width={32} height={length} fill="transparent" />
      <rect x={x - 4} y={top} width={8} height={length} rx={4} fill="#070708" />
      <line x1={x - 13} y1={(top + bottom) / 2} x2={x + 13} y2={(top + bottom) / 2} stroke={TING_DARK} strokeWidth={0.75} />
      <TingFaderCap cx={x} cy={cy} r={cap} color={TING_KEY_COLOR} />
      <rect x={x - 19} y={top - 3} width={38} height={length + 6} rx={4} fill="none" stroke="currentColor" strokeWidth={2} className="opacity-0 group-focus-visible:opacity-100" />
    </g>
  );
};

/** A drawn curve under glass that takes a drag: (0..1 across, 0..1 down). The same values have knobs, so the keyboard reaches them. */
export const Plot: React.FC<{ x: number; y: number; width: number; height: number; title: string; onDrag: (fx: number, fy: number, first: boolean) => void; children: React.ReactNode }> = ({ x, y, width, height, title, onDrag, children }) => {
  const move = (e: React.PointerEvent<SVGRectElement>, first: boolean) => {
    const r = e.currentTarget.getBoundingClientRect();
    onDrag(clamp01((e.clientX - r.left) / r.width), clamp01((e.clientY - r.top) / r.height), first);
  };
  return (
    <g>
      <RealGlass x={x} y={y} width={width} height={height} tint={TING_GLASS}>
        {print(x + 6, y + 13, title, { color: TING_INK })}
        {children}
      </RealGlass>
      <rect x={x} y={y} width={width} height={height} fill="transparent" style={{ cursor: 'ew-resize', touchAction: 'none' }}
        onPointerDown={(e) => { e.currentTarget.setPointerCapture(e.pointerId); move(e, true); }} onPointerMove={(e) => { if (e.buttons) move(e, false); }}>
        <title>{`${title}: drag the handles`}</title>
      </rect>
    </g>
  );
};
// eslint-disable-next-line react-refresh/only-export-components
export const grip = (x: number, y: number) => <circle cx={x} cy={y} r={4} fill={TING_ACCENT} stroke={TING_PALE} strokeWidth={1.2} style={{ pointerEvents: 'none' }} />;

// eslint-disable-next-line react-refresh/only-export-components
export const TING_GROUP_GLYPHS: React.ReactNode[] = [
  <g key="drums"><rect x={-8} y={-5} width={16} height={10} fill={TING_DARK} /><ellipse cx={0} cy={-5} rx={8} ry={3} fill={TING_ACCENT} /></g>,
  <g key="bass">{[-6, -2, 2, 6].map((y) => <rect key={y} x={-9} y={y - 0.75} width={18} height={1.5} fill={TING_DARK} />)}<circle cx={3} cy={-2} r={2.5} fill={TING_ACCENT} /></g>,
  <g key="chords">{[-8, -2, 4].map((x, i) => <rect key={x} x={x} y={-7} width={4} height={14} fill={i === 1 ? TING_ACCENT : TING_DARK} />)}</g>,
  <g key="shots"><circle r={8} fill={TING_ACCENT} /><circle r={2} fill={TING_PALE} /></g>,
];

/** 0 = a sample (bars), 1 = the synth (a wave). */
export const SourceGlyph: React.FC<{ x: number; y: number; source: number }> = ({ x, y, source }) => (source === 1
  ? <path d={`M${x - 5} ${y} q2.5 -7 5 0 t5 0`} fill="none" stroke={TING_DARK} strokeWidth={1.4} />
  : <g fill={TING_DARK}><rect x={x - 5} y={y - 2} width={2} height={4} /><rect x={x - 1.5} y={y - 4.5} width={2} height={9} /><rect x={x + 2} y={y - 3} width={2} height={6} /></g>);
const MODE_PATHS = ['M-5 0H4M1 -3L4 0L1 3', 'M-5 -3V3M5 -3V3M-5 0H5', 'M-6 2q3 -7 6 0q3 -7 6 0', 'M3.5 0A3.5 3.5 0 1 1 0 -3.5M-0.5 -6L2.5 -3.5L-0.5 -1'];
/** The play mode of a pad: Oneshot, Key, Legato, Loop. */
export const ModeGlyph: React.FC<{ x: number; y: number; mode: number }> = ({ x, y, mode }) => (
  <path d={MODE_PATHS[mode]} transform={`translate(${x} ${y})`} fill="none" stroke={TING_DARK} strokeWidth={1.3} strokeLinecap="round" strokeLinejoin="round" />
);
/** The pad is in the mute group. */
export const ChokeGlyph: React.FC<{ x: number; y: number }> = ({ x, y }) => <rect x={x - 3} y={y - 3} width={6} height={6} transform={`rotate(45 ${x} ${y})`} fill={TING_DARK} />;
