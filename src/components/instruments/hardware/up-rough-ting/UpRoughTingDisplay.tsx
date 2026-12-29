/**
 * UpRoughTingDisplay.tsx - the display of Up Rough Ting as a fixed segment display: every mark is drawn once in the
 * glass, faint when off and coloured when on. Our own drawing (owner 2026-12-26: "Redraw, our own art"); nothing of
 * any maker is copied. A mark exists only for a state the instrument really has: the list is at each prop below.
 * Props in, nothing out: no store, no engine. It draws no glass of its own: the front puts it inside its RealGlass.
 */
import React from 'react';
import { TING_GROUP_NAMES } from '@/engine/upRoughTing/upRoughTingKit';

/** The window of the front: 514 x 142. */
export const TING_DISPLAY = { width: 514, height: 142 } as const;
/** What the large digits can count: the word beside them lights. */
export const TING_READOUTS = ['Sound', 'BPM', 'Effect'] as const;
export type TingReadout = (typeof TING_READOUTS)[number];

export interface UpRoughTingDisplayProps {
  x?: number;
  y?: number;
  /** 0..3, index of TING_GROUP_NAMES: the group mark A to D that is lit */
  group: number;
  /** level bars, one column a group, each 0..1: the Level the group is SET to (the word Level stands beside them); not a meter */
  groupLevels: readonly number[];
  /** the lamp above each level column: a pad of that group sounds now */
  groupSounding: readonly boolean[];
  /** the mode words in the order of the keys, each key followed by its second function */
  modes: readonly string[];
  /** the mode word that is lit */
  mode: string;
  /** large digits: 0-9, minus and space, each may carry a point ("120.0", "5", "--"); more than four are drawn narrower */
  readout: string;
  readoutKind: TingReadout;
  /** page marks: `pages` of them are drawn dark, the one at `page` (from 0) is lit; none when the mode has one page */
  page: number;
  pages: number;
  /** pad block: pads sounding now, 0..11 in front order */
  litPads: readonly number[];
  /** pad block: the pad the knobs work on, 0..11 */
  chosenPad: number;
  /** record mark: the tracker records */
  recording: boolean;
  /** play mark: the song plays */
  playing: boolean;
  /** piano keys mark: the Keys key is on */
  keys: boolean;
  /** fine mark: the Fine key is on */
  fine: boolean;
  /** fader mark: the Fader key is on, the next pad chooses what the fader moves */
  choosingTarget: boolean;
  /** pad with a wave in it: the chosen pad holds a sound */
  loaded: boolean;
  /** crossed speaker mark: a control shown now does not reach the sound yet */
  noSoundYet: boolean;
  /** empty pattern mark: the pattern of the song that is open holds no note */
  emptyPattern?: boolean;
  /** undo mark: there is a step to take back */
  undo?: boolean;
  /** compressor mark: the Master Compressor Drive is above 0 */
  compressor?: boolean;
  /** synth pad mark: the chosen pad plays a synth */
  synthPad?: boolean;
  /** loop mark: the live loop holds a bar */
  loop?: boolean;
  /** stretch mark: the sample of the chosen pad is stretched to the tempo or to bars */
  stretch?: boolean;
  /** mono and stereo marks: the channels of the sample of the chosen pad, one ring each; 0 lights none */
  channels?: 0 | 1 | 2;
  /** the text lines, each from a new line and wrapped whole: never cut. Screen readers read exactly these. */
  lines: readonly string[];
}

const INK = '#083327';
const PALE = '#f8f6f0';
// dark enough for the pale letter of the lit tile to be read on it (4.5:1)
const RED = '#d42c14';
const GOLD = '#ffd84a';
const BLUE = '#1b3fae';
const GROUP_COLORS = [RED, BLUE, GOLD, PALE] as const;
const MONO = 'ui-monospace, Menlo, monospace';
/** How dark a mark is in the glass when it is off. */
const FAINT = 0.13;

const TEXT = { x: 96, y: 60, width: 408, height: 55, pad: 6 };
/** Text size, and line pitch; the first that holds every line is used. */
const TEXT_SIZES = [[11, 12.4], [9.5, 10.2], [7.5, 8.4], [6.5, 7.2]] as const;

/** Wraps the lines at spaces, at the largest size that holds them all. No word is dropped: one too long is split. */
// shortcut: the smallest size takes about 100 signs a row and 6 rows; more text than that runs below the field, still whole
// eslint-disable-next-line react-refresh/only-export-components
export function fitTingText(lines: readonly string[]): { size: number; pitch: number; rows: string[] } {
  let fit = { size: 0, pitch: 0, rows: [] as string[] };
  for (const [size, pitch] of TEXT_SIZES) {
    const most = Math.floor((TEXT.width - 2 * TEXT.pad) / (size * 0.602));
    const rows: string[] = [];
    for (const line of lines) {
      let row = '', gap = '';
      // the spaces between words are kept as written: two of them part the pad from its sound
      for (const token of line.match(/\S+|\s+/g) ?? []) {
        if (!token.trim()) { gap = row ? token : ''; continue; }
        let word = token;
        if (row && row.length + gap.length + word.length > most) { rows.push(row); row = ''; gap = ''; }
        while (word.length > most) { rows.push(word.slice(0, most)); word = word.slice(most); }
        row += gap + word; gap = '';
      }
      if (row) rows.push(row);
    }
    fit = { size, pitch, rows };
    if (rows.length * pitch <= TEXT.height - 2) break;
  }
  return fit;
}

const mark = (lit: boolean, color: string): { fill: string; opacity: number; 'data-lit': boolean } => ({ fill: lit ? color : INK, opacity: lit ? 1 : FAINT, 'data-lit': lit });
/** A lit pale or gold shape gets a dark edge, or it melts into the green. */
const edge = (lit: boolean): { stroke?: string; strokeWidth?: number; strokeLinejoin?: 'round' } => (lit ? { stroke: INK, strokeWidth: 0.9, strokeLinejoin: 'round' } : {});

// ── large digits: seven segments and a point ─────────────────────────────────
const DIGIT = { width: 25, height: 46, thick: 6, pitch: 33 };
const SEGMENTS: Record<string, string> = {
  '0': 'abcdef', '1': 'bc', '2': 'abdeg', '3': 'abcdg', '4': 'bcfg', '5': 'acdfg', '6': 'acdefg', '7': 'abc', '8': 'abcdefg', '9': 'abcdfg', '-': 'g', ' ': '',
};
const bar = (x1: number, y1: number, x2: number, y2: number): string => {
  const h = DIGIT.thick / 2;
  return y1 === y2
    ? `${x1},${y1} ${x1 + h},${y1 - h} ${x2 - h},${y1 - h} ${x2},${y1} ${x2 - h},${y1 + h} ${x1 + h},${y1 + h}`
    : `${x1},${y1} ${x1 + h},${y1 + h} ${x1 + h},${y2 - h} ${x1},${y2} ${x1 - h},${y2 - h} ${x1 - h},${y1 + h}`;
};
const SEGMENT_SHAPES: Record<string, string> = (() => {
  const { width: w, height: t } = DIGIT, h = DIGIT.thick / 2, gap = 0.9, m = t / 2;
  return {
    a: bar(h + gap, h, w - h - gap, h), g: bar(h + gap, m, w - h - gap, m), d: bar(h + gap, t - h, w - h - gap, t - h),
    f: bar(h, h + gap, h, m - gap), b: bar(w - h, h + gap, w - h, m - gap), e: bar(h, m + gap, h, t - h - gap), c: bar(w - h, m + gap, w - h, t - h - gap),
  };
})();

/** "120.0" -> four cells from the right, a point belongs to the digit before it. Signs the cells cannot show stay dark. A longer number gets a cell a digit. */
function cellsOf(readout: string): { segments: string; point: boolean }[] {
  const cells: { segments: string; point: boolean }[] = [];
  for (const sign of readout) {
    if (sign === '.' && cells.length) cells[cells.length - 1].point = true;
    else cells.push({ segments: SEGMENTS[sign] ?? '', point: false });
  }
  return [...Array.from({ length: 4 }, () => ({ segments: '', point: false })), ...cells].slice(-Math.max(4, cells.length));
}

// ── marks: each drawn in a 20 x 20 box ───────────────────────────────────────
const ring = (cx: number, cy: number, r: number): string => `M${cx - r},${cy}a${r},${r} 0 1,0 ${2 * r},0a${r},${r} 0 1,0 ${-2 * r},0z`;
const MARKS = {
  // a pattern frame with a stroke through it
  emptyPattern: { color: PALE, d: 'M1,2h18v16h-18zM3,4h14v12h-14zM14.2,5.2l1.2,1.2l-9.6,8.4l-1.2,-1.2z' },
  // an arrow that turns back
  undo: { color: PALE, d: 'M1,7L8,2v3.6h4.5a6,6 0 0 1 0,12h-7v-2.6h7a3.4,3.4 0 0 0 0,-6.8h-4.5v3.8z' },
  // two arrows that press on a bar
  compressor: { color: GOLD, d: 'M2,8.8h16v2.4h-16zM10,7.4L5.5,2.5h3.3v-2h2.4v2h3.3zM10,12.6L5.5,17.5h3.3v2h2.4v-2h3.3z' },
  // the pad frame of the sound mark with a square wave in it
  synthPad: { color: PALE, d: 'M3,1h14a2,2 0 0 1 2,2v14a2,2 0 0 1 -2,2h-14a2,2 0 0 1 -2,-2v-14a2,2 0 0 1 2,-2zM3,3h14v14h-14zM4.2,7h1.6v6h-1.6zM5.8,7h3.4v1.6h-3.4zM9.2,7h1.6v6h-1.6zM10.8,11.4h3.4v1.6h-3.4zM14.2,7h1.6v6h-1.6z' },
  // a closed track with a play head in it
  loop: { color: GOLD, d: 'M6,4h8a6,6 0 0 1 0,12h-8a6,6 0 0 1 0,-12zM6,6.6h8a3.4,3.4 0 0 1 0,6.8h-8a3.4,3.4 0 0 1 0,-6.8zM8.2,8L12.4,10L8.2,12z' },
  // an arrow that pulls to both sides
  stretch: { color: PALE, d: 'M0.5,10L6,5.2v3.6h8v-3.6L19.5,10L14,14.8v-3.6h-8v3.6z' },
  // one ring for each channel, side by side in one place: one lit is mono, both lit is stereo
  channelOne: { color: PALE, d: `${ring(5.5, 10, 4.5)}${ring(5.5, 10, 2.6)}` },
  channelTwo: { color: PALE, d: `${ring(14.5, 10, 4.5)}${ring(14.5, 10, 2.6)}` },
  recording: { color: RED, d: `${ring(10, 10, 8.5)}${ring(10, 10, 6.2)}${ring(10, 10, 4.4)}` },
  playing: { color: PALE, d: 'M4.5,2.5L17.5,10L4.5,17.5z' },
  // a pad with a wave in it. Not a disc: on the box that inspired ours a disc stands for group D
  loaded: { color: GOLD, d: 'M3,1h14a2,2 0 0 1 2,2v14a2,2 0 0 1 -2,2h-14a2,2 0 0 1 -2,-2v-14a2,2 0 0 1 2,-2zM3,3h14v14h-14zM4.5,10.8L7.5,5.2L10.5,12.2L13,7.8L15.5,10.8v2.2L13,10.8L10.5,15.6L7.5,8.6L4.5,13z' },
  keys: { color: PALE, d: 'M1,2.5h3.6v9h1.6v6.5h-5.2zM8.6,2.5h2.8v9h1.2v6.5h-5.2v-6.5h1.2zM15.4,2.5h3.6v15.5h-5.2v-6.5h1.6zM5.4,2.5h2.4v8h-2.4zM12.2,2.5h2.4v8h-2.4z' },
  // fine: two arrows closing on one line
  fine: { color: PALE, d: 'M0.5,4.5L7,10L0.5,15.5zM19.5,4.5L13,10L19.5,15.5zM8.8,1h2.4v18h-2.4z' },
  // the fader waits for a pad: track, cap and scale. No slit in the cap: a box with a slit is the box's USB mark
  choosingTarget: { color: GOLD, d: 'M9,0.5h2v6.5h-2zM9,13h2v6.5h-2zM5.5,7h9v6h-9zM1,2h4.5v1.4h-4.5zM14.5,2h4.5v1.4h-4.5zM1,9.3h2.5v1.4h-2.5zM16.5,9.3h2.5v1.4h-2.5zM1,16.6h4.5v1.4h-4.5zM14.5,16.6h4.5v1.4h-4.5z' },
  // a speaker and a cross: this control makes no sound yet
  noSoundYet: { color: RED, d: 'M1,7h4L10.5,2.5v15L5,13h-4zM12.3,6.6l1.3,-1.3l2.4,2.4l2.4,-2.4l1.3,1.3l-2.4,2.4l2.4,2.4l-1.3,1.3l-2.4,-2.4l-2.4,2.4l-1.3,-1.3l2.4,-2.4z' },
} as const;
type MarkName = keyof typeof MARKS;
/** Three rows of five places. The two channel rings share the second to last place, the page marks take the last. */
const MARK_PLACES: readonly MarkName[] = [
  'recording', 'playing', 'emptyPattern', 'undo', 'keys',
  'loaded', 'synthPad', 'stretch', 'loop', 'compressor',
  'fine', 'choosingTarget', 'noSoundYet', 'channelOne', 'channelTwo',
];
const MARK_COLUMNS = 5, LAST_MARK_PLACE = 13, MARK_SCALE = 0.7;

/** A speaker box of the sound system: the lamp over a level column. */
const BOX_LAMP = `M0,0h14.4v7.8h-14.4z${ring(7.2, 3.9, 2.4)}`;

export const UpRoughTingDisplay: React.FC<UpRoughTingDisplayProps> = (p) => {
  const cells = cellsOf(p.readout);
  const text = fitTingText(p.lines);
  const rows = Math.ceil(p.modes.length / 7);
  return (
    <svg data-ting-display x={p.x} y={p.y} width={TING_DISPLAY.width} height={TING_DISPLAY.height} viewBox={`0 0 ${TING_DISPLAY.width} ${TING_DISPLAY.height}`}>
      {/* the record mark breathes while the tracker records, only for those who did not ask for less motion */}
      <style>{'@keyframes ting-display-record{50%{opacity:.45}}@media (prefers-reduced-motion:no-preference){[data-ting-display] [data-mark="recording"][data-lit="true"]{animation:ting-display-record 1.2s ease-in-out infinite}}'}</style>
      <g aria-hidden="true">
        {/* group marks: letter and name */}
        {TING_GROUP_NAMES.map((name, i) => {
          const lit = i === p.group, y = 7 + i * 33;
          return (
            <g key={name} data-group={name} data-lit={lit}>
              <rect x={8} y={y} width={29} height={29} rx={4} fill={lit ? GROUP_COLORS[i] : 'none'} stroke={INK} strokeWidth={lit ? 1.4 : 1.2} strokeOpacity={lit ? 1 : 0.3} />
              <text x={22.5} y={y + 22} fontSize={22} fontWeight={700} textAnchor="middle" fill={lit && i < 2 ? PALE : INK} opacity={lit ? 1 : 0.36}>{'ABCD'[i]}</text>
              <text x={43} y={y + 19} fontSize={11.5} fontWeight={lit ? 600 : 500} fill={INK} opacity={lit ? 1 : 0.5}>{name}</text>
            </g>
          );
        })}

        {/* what the digits count */}
        {TING_READOUTS.map((word, i) => (
          <text key={word} data-readout={word} data-lit={word === p.readoutKind} x={96} y={21 + i * 15} fontSize={10.5} fontWeight={600} fill={INK} opacity={word === p.readoutKind ? 1 : 0.4}>{word}</text>
        ))}
        {/* the digits lean a little, as a hand-cut stencil would */}
        <g transform={`translate(140 8) scale(${4 / cells.length} 1) skewX(-5)`}>
          {cells.map((cell, i) => (
            <g key={i} data-digit={i} transform={`translate(${i * DIGIT.pitch + 4} 0)`}>
              {Object.entries(SEGMENT_SHAPES).map(([segment, points]) => (
                <polygon key={segment} points={points} {...mark(cell.segments.includes(segment), INK)} />
              ))}
              <rect x={DIGIT.width + 1.6} y={DIGIT.height - 5.5} width={5} height={5.5} rx={1} {...mark(cell.point, INK)} />
            </g>
          ))}
        </g>

        {/* the pad block: three by four, as the pads lie */}
        {Array.from({ length: 12 }, (_, i) => {
          const x = 282 + (i % 3) * 12, y = 9 + Math.floor(i / 3) * 10.6, lit = p.litPads.includes(i);
          return (
            <g key={i} data-pad={i} data-lit={lit} data-chosen={i === p.chosenPad}>
              <rect x={x} y={y} width={10} height={8.6} rx={1.6} fill={lit ? PALE : INK} opacity={lit ? 1 : FAINT} stroke={lit ? INK : 'none'} strokeWidth={0.8} />
              {i === p.chosenPad && <rect x={x + 0.9} y={y + 0.9} width={8.2} height={6.8} rx={1.1} fill="none" stroke={INK} strokeWidth={1.8} />}
            </g>
          );
        })}

        {/* marks, three rows of five places; the page marks take the last place */}
        {MARK_PLACES.map((name, i) => {
          const place = Math.min(i, LAST_MARK_PLACE);
          const lit = name === 'channelOne' ? (p.channels ?? 0) >= 1 : name === 'channelTwo' ? p.channels === 2 : !!p[name];
          return <path key={name} data-mark={name} d={MARKS[name].d} fillRule="evenodd" transform={`translate(${329 + (place % MARK_COLUMNS) * 19} ${8 + Math.floor(place / MARK_COLUMNS) * 17}) scale(${MARK_SCALE})`} {...mark(lit, MARKS[name].color)} {...edge(lit && MARKS[name].color !== RED)} />;
        })}
        {Array.from({ length: 6 }, (_, i) => {
          const there = p.pages > 1 && i < p.pages, lit = there && i === p.page;
          return <rect key={i} data-page={i} data-lit={lit} x={405 + (i % 3) * 4.9} y={42 + Math.floor(i / 3) * 7.4} width={3.7} height={6} rx={0.8} fill={INK} opacity={lit ? 1 : there ? 0.38 : FAINT} />;
        })}

        {/* level bars: the Level each group is set to, named so; the speaker box above lights while the group sounds */}
        <text data-level-word x={432} y={48.3} fontSize={8.5} fontWeight={600} fill={INK} transform="rotate(-90 432 48.3)">Level</text>
        {TING_GROUP_NAMES.map((name, g) => {
          const x = 436 + g * 18.4, steps = Math.round(Math.min(1, Math.max(0, p.groupLevels[g] ?? 0)) * 6), sounding = !!p.groupSounding[g];
          return (
            <g key={name} data-level={name} data-steps={steps}>
              <path d={BOX_LAMP} data-sounding={name} fillRule="evenodd" transform={`translate(${x} 7)`} {...mark(sounding, GROUP_COLORS[g])} {...edge(sounding)} />
              {Array.from({ length: 6 }, (_, s) => (
                <rect key={s} x={x} y={44.4 - s * 5.3} width={14.4} height={3.9} rx={0.8} {...mark(s < steps, GROUP_COLORS[g])} {...edge(s < steps && g >= 2)} />
              ))}
              <text x={x + 7.2} y={56.5} fontSize={8.5} fontWeight={700} textAnchor="middle" fill={INK} opacity={g === p.group ? 1 : 0.5}>{'ABCD'[g]}</text>
            </g>
          );
        })}

        {/* the text field and the mode words */}
        <rect x={TEXT.x} y={TEXT.y} width={TEXT.width} height={TEXT.height} rx={3} fill={INK} opacity={0.09} />
        {p.modes.map((word, i) => {
          const lit = word === p.mode, width = TEXT.width / Math.ceil(p.modes.length / rows), x = TEXT.x + Math.floor(i / rows) * width, y = 117 + (i % rows) * 11.5;
          return (
            <g key={word} data-mode={word} data-lit={lit}>
              {lit && <rect x={x + 1} y={y} width={width - 2} height={10.6} rx={2} fill={INK} />}
              <text x={x + width / 2} y={y + 8.4} fontSize={9.5} fontWeight={lit ? 600 : 500} textAnchor="middle" fill={lit ? PALE : INK} opacity={lit ? 1 : 0.5}>{word}</text>
            </g>
          );
        })}
      </g>

      {/* the text itself is what a screen reader gets, as before */}
      {text.rows.map((row, i) => (
        <text key={i} data-text-row x={TEXT.x + TEXT.pad} y={TEXT.y + (TEXT.height - text.rows.length * text.pitch) / 2 + (i + 0.78) * text.pitch} fontSize={text.size} fontWeight={500} fill={INK} xmlSpace="preserve" style={{ fontFamily: MONO, whiteSpace: 'pre' }}>{row}</text>
      ))}
    </svg>
  );
};
