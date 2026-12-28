/**
 * Data and drawing parts of the automation lanes look draft (AutomationLanesLookDraft.tsx).
 * Draft code: nothing is wired. The curve shapes come from the real lane geometry (lanePath.ts).
 */
import React from 'react';
import { makeLaneEvaluator, laneSampleRows, lanePathD } from '@/lib/automation/lanePath';
import type { AutomationPoint } from '@typedefs/automation';

// eslint-disable-next-line react-refresh/only-export-components -- demo data shared by the two draft files
export const ROW_H = 14;
// eslint-disable-next-line react-refresh/only-export-components -- demo data shared by the two draft files
export const ROWS = 64;
const H = ROW_H * ROWS;
/** Row the pointer rests on in the hover and editing states. */
const POINTER_ROW = 44;
/** Today's fixed lane slot (automationLaneReserve.ts AUTOMATION_LANE_WIDTH). */
const TODAY_SLOT = 56;
const RAIL_W = 40;
const POP_W = 96;

export type Look = 'today' | 'behind' | 'rail' | 'stripes' | 'bars';
export type LaneState = 'rest' | 'hover' | 'edit' | 'play';

export interface Lane {
  name: string;
  /** The value has a middle (pan): the bars look grows it from the centre. */
  twoSided?: boolean;
  color: string;
  points: AutomationPoint[];
  at: (row: number) => number;
  /** False when every point holds the same value. */
  moving: boolean;
}

// eslint-disable-next-line react-refresh/only-export-components -- demo data shared by the draft files
export const lane = (name: string, color: string, pairs: [number, number][], twoSided?: boolean): Lane => {
  const points = pairs.map(([row, value]) => ({ row, value }));
  const evaluate = makeLaneEvaluator(points);
  const values = pairs.map((p) => p[1]);
  return { name, twoSided, color, points, at: (row) => evaluate(row) ?? 0, moving: Math.max(...values) - Math.min(...values) > 0.001 };
};

const NAMES = ['C-', 'C#', 'D-', 'D#', 'E-', 'F-', 'F#', 'G-', 'G#', 'A-', 'A#', 'B-'];
const noteName = (n: number) => `${NAMES[(n - 1) % 12]}${Math.floor((n - 1) / 12)}`;
const BASS = [20, 47, 32, 42, 28, 25, 13, 37, 40, 16, 42, 44, 23, 20, 13, 32];

export interface DemoChannel {
  name: string;
  width: number;
  instrument: string;
  /** Note number of a row, 0 for an empty row. */
  note: (row: number) => number;
  /** Text after the instrument column. */
  tail: string;
  lanes: Lane[];
}

/**
 * Pattern 0 of "Daft Punk - Da Funk (Alt)" (public/data/songs/devilbox/303-alt): notes of the
 * TB-303, kick and hats channels and all seven TB-303 lanes, point for point. The song has no
 * lane on a drum channel, so the Hats "Level" lane is invented to show a channel with one lane.
 */
// eslint-disable-next-line react-refresh/only-export-components -- demo data shared by the two draft files
export const CHANNELS: DemoChannel[] = [
  {
    name: 'TB-303', width: 150, instrument: '01', tail: ' .. ... ...',
    note: (r) => (r % 32 === 31 ? 44 : BASS[r % 16]),
    lanes: [
      lane('Cutoff', 'var(--color-synth-filter)', [[0, 0.88], [40, 0.88], [48, 0.62], [63, 0.62]]),
      lane('Resonance', 'var(--color-synth-pan)', [[0, 0.9], [32, 0.9], [48, 0.7], [63, 0.692]]),
      lane('Envelope', 'var(--color-synth-envelope)', [[0, 0.867], [32, 0.9], [48, 0.6], [63, 0.591]]),
      lane('Decay', 'var(--color-synth-accent)', [[0, 0.6], [32, 0.6], [48, 0.4], [63, 0.4]]),
      lane('Accent', 'var(--color-synth-drive)', [[0, 1], [47, 1], [48, 0.85], [63, 0.85]]),
      lane('Volume', 'var(--color-synth-volume)', [[0, 1], [47, 1], [48, 0.95], [63, 0.95]]),
      lane('Delay', 'var(--color-synth-effects)', [[0, 0], [63, 0]]),
    ],
  },
  { name: 'Kick', width: 64, instrument: '02', tail: '', note: (r) => ([0, 6, 9, 10].includes(r % 16) ? 49 : 0), lanes: [] },
  {
    name: 'Hats', width: 64, instrument: '02', tail: '',
    note: (r) => ([6, 14].includes(r % 16) ? 52 : [0, 2, 3, 4, 8, 10, 11, 12].includes(r % 16) ? 51 : 0),
    lanes: [lane('Level', 'var(--color-synth-volume)', [[0, 0.35], [24, 0.4], [56, 0.95], [63, 0.5]])],
  },
];

const percent = (v: number) => Math.round(v * 100);

/** One lane as a vertical curve: the value runs across `w`, the fill is the amount. */
const Curve: React.FC<{ lane: Lane; x: number; w: number; fill: number; line: number; bold?: boolean; points?: boolean; markRow?: number }> = ({ lane: l, x, w, fill, line, bold, points, markRow }) => {
  const toX = (v: number) => v * (w - 2) + 1;
  const rows = laneSampleRows(l.points, ROWS);
  const d = lanePathD(rows, rows.map((r) => toX(l.at(r))), ROW_H, H);
  return (
    <g transform={`translate(${x} 0)`}>
      {fill > 0 && <path d={d.fill} fill={l.color} fillOpacity={fill} />}
      <path d={d.line} fill="none" stroke={l.color} strokeOpacity={line} strokeWidth={bold ? 1.5 : 1} />
      {points && l.points.map((p) => (
        <rect key={p.row} x={toX(p.value) - 2.5} y={p.row * ROW_H + ROW_H / 2 - 2.5} width={5} height={5} fill={l.color} />
      ))}
      {markRow !== undefined && <circle cx={toX(l.at(markRow))} cy={markRow * ROW_H + ROW_H / 2} r={2.5} fill={l.color} />}
    </g>
  );
};

/** One lane as a stripe whose strength follows the value: a held value is an even shade, a sweep a fade. */
const Stripe: React.FC<{ lane: Lane; x: number; w: number; strong?: boolean }> = ({ lane: l, x, w, strong }) => (
  <g>
    {Array.from({ length: ROWS }, (_, r) => (
      <rect key={r} x={x} y={r * ROW_H} width={w} height={ROW_H} fill={l.color} fillOpacity={(strong ? 0.3 : 0.04) + 0.45 * l.at(r)} />
    ))}
  </g>
);

const Tag: React.FC<{ lane: Lane; row: number; left: number }> = ({ lane: l, row, left }) => (
  <div className="absolute z-10 h-4 px-1 flex items-center gap-1 rounded-sm bg-dark-bgTertiary border border-dark-borderLight font-sans text-[10px] text-text-primary whitespace-nowrap" style={{ left, top: row * ROW_H - 1 }}>
    <span className="w-1.5 h-1.5 rounded-sm" style={{ background: l.color }} />
    {l.name}
    <span className="font-mono">{percent(l.at(row))}</span>
  </div>
);

export interface LaneChannelProps {
  channel: DemoChannel;
  look: Look;
  /** The pointer is over this channel: hover and editing states apply to it only. */
  active: boolean;
  state: LaneState;
  playRow: number;
  /** Look 'bars' (LaneBarsLook.tsx): width of the lanes beside the notes, the header line and the lanes themselves. */
  extraWidth?: number;
  header?: React.ReactNode;
  children?: React.ReactNode;
}

export const RowNumbers: React.FC = () => (
  <div className="text-right text-text-muted border-r border-dark-border">
    <div className="h-[34px] bg-dark-bgSecondary border-b border-dark-border" />
    {Array.from({ length: ROWS }, (_, r) => (
      <div key={r} className="px-1" style={{ height: ROW_H, lineHeight: `${ROW_H}px` }}>{String(r).padStart(2, '0')}</div>
    ))}
  </div>
);

export const LaneChannel: React.FC<LaneChannelProps> = ({ channel, look, active, state: pageState, playRow, extraWidth = 0, header, children }) => {
  const state: LaneState = pageState === 'play' || active ? pageState : 'rest';
  const { lanes, width: W } = channel;
  const moving = lanes.filter((l) => l.moving);
  const held = lanes.filter((l) => !l.moving);
  const front: Lane | undefined = lanes[0];
  /** The lane under the pointer in the hover state: the fourth one where there are several. */
  const hovered = moving[3] ?? front;
  const others = moving.filter((l) => l !== front);
  const gutter = lanes.length === 0 ? 0
    : look === 'today' ? TODAY_SLOT
    : look === 'rail' ? RAIL_W + 4 * others.length
    : look === 'stripes' ? 5 * moving.length + 1 : look === 'bars' ? extraWidth : 0;
  const hot = state === 'hover' || state === 'edit';
  const edit = state === 'edit';
  const readRow = state === 'play' ? playRow : hot ? POINTER_ROW : 0;
  const mark = state === 'play' ? playRow : undefined;
  const popLane = edit ? front : hovered;

  let curves: React.ReactNode = null;
  let overlay: React.ReactNode = null;
  if (look === 'today') {
    const per = Math.floor(TODAY_SLOT / Math.max(1, lanes.length));
    const laneW = lanes.length > 1 ? Math.max(4, per - 2) : 48;
    const left = (i: number) => W + (lanes.length > 1 ? i * per + 1 : 4);
    curves = lanes.map((l, i) => <Curve key={l.name} lane={l} x={left(i)} w={laneW} fill={0.2} line={0.8} bold points={hot && l === front} />);
    overlay = lanes.map((l, i) => (
      <span key={l.name} className="absolute top-0 max-h-24 overflow-hidden whitespace-nowrap text-[9px] font-mono text-text-muted" style={{ left: left(i), writingMode: 'vertical-rl' }}>{l.name}</span>
    ));
  } else if (look === 'behind' && front) {
    curves = (
      <>
        {!edit && others.map((l) => <Curve key={l.name} lane={l} x={3} w={W - 6} fill={0} line={state === 'hover' ? (l === hovered ? 1 : 0.5) : 0.22} bold={state === 'hover' && l === hovered} />)}
        <Curve lane={front} x={3} w={W - 6} fill={hot ? 0.2 : 0.13} line={edit ? 1 : hot ? 0.8 : 0.45} bold={edit} points={edit} markRow={mark} />
      </>
    );
    if (state === 'hover' && hovered) overlay = <Tag lane={hovered} row={POINTER_ROW} left={Math.min(W - 60, hovered.at(POINTER_ROW) * W + 6)} />;
  } else if (look === 'rail' && front) {
    curves = (
      <>
        <Curve lane={front} x={W} w={RAIL_W} fill={0.18} line={hot ? 1 : 0.8} bold={edit} points={edit} markRow={mark} />
        {others.map((l, i) => <Stripe key={l.name} lane={l} x={W + RAIL_W + 4 * i + 1} w={3} strong={state === 'hover' && l === hovered} />)}
      </>
    );
    if (state === 'hover' && hovered) overlay = <Tag lane={hovered} row={POINTER_ROW} left={W - 44} />;
  } else if (look === 'stripes' && front) {
    curves = moving.map((l, i) => <Stripe key={l.name} lane={l} x={W + 5 * i + 1} w={4} strong={hot && l === popLane} />);
    if (hot && popLane) {
      overlay = (
        <div className="absolute top-0 z-10 bg-dark-bgTertiary border-x border-dark-borderLight shadow-lg" style={{ left: W + gutter, width: POP_W, height: H }}>
          <svg width={POP_W} height={H} className="block" aria-hidden><Curve lane={popLane} x={0} w={POP_W} fill={0.18} line={0.9} bold={edit} points={edit} /></svg>
          <Tag lane={popLane} row={POINTER_ROW} left={4} />
        </div>
      );
    }
  }

  const dimText = look === 'behind' && edit;
  return (
    <div className="border-r border-dark-border last:border-r-0" style={{ width: W + gutter }}>
      <div className="h-[34px] px-1.5 flex flex-col justify-center bg-dark-bgSecondary border-b border-dark-border font-sans overflow-hidden whitespace-nowrap">
        <span className="text-[11px] text-text-primary">{channel.name}</span>
        {header ?? (look !== 'today' && front && (
          <span className="flex items-center gap-1 text-[10px] text-text-secondary" title={held.length ? `Held at one value: ${held.map((l) => `${l.name} ${percent(l.at(0))}`).join(', ')}` : undefined}>
            <span className="w-2 h-2 shrink-0 rounded-sm" style={{ background: front.color }} />
            {edit ? `Editing ${front.name}` : front.name}
            <span className="font-mono text-text-primary">{percent(front.at(readRow))}</span>
            {!edit && others.map((l) => (
              <span key={l.name} className={`shrink-0 rounded-sm ${state === 'hover' && l === hovered ? 'w-2 h-2' : 'w-1.5 h-1.5'}`} style={{ background: l.color }} />
            ))}
            {!edit && held.length > 0 && <span className="text-[9px] text-text-muted">+{held.length}</span>}
          </span>
        ))}
      </div>
      <div className="relative" style={{ height: H }}>
        {Array.from({ length: ROWS }, (_, r) => (
          <div key={r} style={{ height: ROW_H, background: `var(--color-tracker-row-${pageState === 'play' && r === playRow ? 'current' : r % 4 === 0 ? 'highlight' : 'even'})` }} />
        ))}
        {(look === 'rail' || look === 'bars') && gutter > 0 && <div className="absolute inset-y-0 right-0 bg-dark-bgSecondary border-l border-dark-border" style={{ width: gutter }} />}
        <svg width={W + gutter} height={H} className="absolute inset-0" aria-hidden>{curves}</svg>
        <div className="absolute inset-0" style={{ opacity: dimText ? 0.35 : 1 }}>
          {Array.from({ length: ROWS }, (_, r) => {
            const n = channel.note(r);
            return (
              <div key={r} className="px-1.5 whitespace-pre" style={{ height: ROW_H, lineHeight: `${ROW_H}px` }}>
                <span style={{ color: `var(--color-cell-${n ? 'note' : 'empty'})` }}>{n ? noteName(n) : '---'}</span>
                <span style={{ color: `var(--color-cell-${n ? 'instrument' : 'empty'})` }}> {n ? channel.instrument : '..'}</span>
                <span style={{ color: 'var(--color-cell-empty)' }}>{channel.tail}</span>
              </div>
            );
          })}
        </div>
        {overlay}
        {children}
      </div>
    </div>
  );
};
