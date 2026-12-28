/**
 * UpRoughTingFront.tsx - the drawn front of Up Rough Ting, our own dub and dancehall rhythm box.
 * The places and proportions of every part are those of the box that inspired it, measured from real pictures:
 * thoughts/shared/research/up-rough-ting-front-2026-12-26.md (fractions of the box, sources, what no picture shows,
 * and where we depart on purpose; part by part against the box in up-rough-ting-front-against-box-2026-12-27.md). Own name, own colours, words in place of pictures; no maker name, logo or artwork.
 * Props in, callbacks out: no store, no engine. The sound core is wired by its own glue later.
 */
import React from 'react';
import { MODULE_PANEL_HOST, ModulePanel, PANEL_TEXT } from '../eurorack/ModulePanel';
import { EurorackKnob } from '../eurorack/EurorackKnob';
import { usePanelDrag } from '../eurorack/usePanelDrag';
import { RealDefs, RealGlass, RealLamp, RealScrew, RealSurface } from '../realParts';
import { KNOB_ACCENT, KNOB_DARK, KNOB_WHITE } from './upRoughTingKnobs';
import { TING_FADER_CAP, TingFaderCap, TingKey } from './upRoughTingKeys';
import { UP_ROUGH_TING_LOGO_RATIO, UpRoughTingLogo } from '@components/ui/UpRoughTingLogo';
import { TING_GROUP_LABELS } from '@/engine/upRoughTing/upRoughTingKit';
import { usePressHold } from './usePressHold';
import { UpRoughTingDisplay, type UpRoughTingDisplayProps } from './UpRoughTingDisplay';
import {
  TING_ACCENT as ACCENT, TING_ACCENT_PRINT as ACCENT_PRINT, TING_CASE as CASE, TING_CASE_SHADE, TING_DARK as DARK, TING_GLASS as GLASS, TING_KEY_COLOR as KEY, TING_MATERIALS,
  TING_PALE as PALE, TING_WHITE as WHITE,
} from './tingMaterials';

/** The box is 176 x 240 mm in the pictures' proportion (0.733); the switch stands above its top edge. */
// 528 wide: at the label size of the house (11) every full word then fits its key, measured in Chrome
const WIDTH = 528;
const BOX = 720;
const TOP = 8;
/** Measured: seven columns and five rows on one pitch of 0.1365 of the width (research file, table "The box"). */
const COLUMNS = [0.088, 0.225, 0.362, 0.499, 0.635, 0.771, 0.907].map((f) => Math.round(f * WIDTH));
const ROWS = [0.5, 0.6, 0.7, 0.8, 0.9].map((f) => Math.round(f * BOX));
const LIGHT_ROWS = [0.55, 0.65, 0.75, 0.85].map((f) => Math.round(f * BOX));
/** The opening a pad stands in: 0.090 of the width, square. A mode key with its print is the same square, halved. */
const PAD = 48;
const KEY_HEIGHT = PAD / 2;
const KNOB = Math.round(0.046 * WIDTH);
const PLATE = { right: Math.round(0.68 * WIDTH), top: Math.round(0.034 * BOX), bottom: Math.round(0.232 * BOX) };
const DISPLAY_BOTTOM = Math.round(0.435 * BOX);
const FADER = { top: Math.round(0.712 * BOX), bottom: Math.round(0.856 * BOX), cap: TING_FADER_CAP };

/** Colours of the box in the pictures: cream case, white plate and pads, orange and dark green. */
const inkOn = (color: string): string => (color === DARK || color === ACCENT ? PALE : DARK);
/** The pads are printed as the number pad of the box, row by row. */
export const TING_PAD_LABELS = ['7', '8', '9', '4', '5', '6', '1', '2', '3', 'Dot', '0', 'Enter'] as const;

export const TING_GROUPS = TING_GROUP_LABELS;
/** What the one fader can move, in pad order: the print above each pad. Hold Fader and press the pad. */
export const TING_FADER_TARGETS = ['Level', 'Pitch', 'Time', 'Low Pass', 'High Pass', 'Send', 'Attack', 'Release', 'Pan', 'Tune', 'Velocity', 'Modulation'] as const;

/**
 * The fourteen modes: seven keys, each with the printed second function under it as a button of its own.
 * `x` / `y`: what the two knobs turn in that mode, only where the box audit states it (riddim-box-parameter-audit).
 */
export const TING_MODES = {
  sound: { label: 'Sound', x: 'Level', y: 'Pitch' },
  edit: { label: 'Edit' },
  main: { label: 'Main', x: 'Input gain', y: 'Input send' },
  commit: { label: 'Commit' },
  tempo: { label: 'Tempo', x: 'BPM', y: 'Metronome' },
  loop: { label: 'Loop', x: 'Length', y: 'Start' },
  sample: { label: 'Sample', x: 'Level', y: 'Threshold' },
  chop: { label: 'Chop', x: 'In point', y: 'Out point' },
  timing: { label: 'Timing', y: 'Swing' },
  correct: { label: 'Correct' },
  effect: { label: 'Effect' },
  output: { label: 'Output', x: 'Drive', y: 'Speed' },
  erase: { label: 'Erase' },
  system: { label: 'System' },
} as const satisfies Record<string, { label: string; x?: string; y?: string }>;
export type TingMode = keyof typeof TING_MODES;

/**
 * A key with its printed second function under it: column, row, the two modes and the two colours, as on the pictures.
 * Together they are one square of a pad's size, centred on the row: the upper half is the key in its opening, the lower
 * half the printed field.
 */
const MODE_KEYS: { column: number; row: number; key: TingMode; print: TingMode; keyColor: string; printColor: string }[] = [
  { column: 1, row: 0, key: 'sound', print: 'edit', keyColor: KEY, printColor: WHITE },
  { column: 2, row: 0, key: 'main', print: 'commit', keyColor: KEY, printColor: ACCENT },
  { column: 3, row: 0, key: 'tempo', print: 'loop', keyColor: KEY, printColor: DARK },
  { column: 5, row: 1, key: 'sample', print: 'chop', keyColor: ACCENT, printColor: ACCENT },
  { column: 6, row: 1, key: 'timing', print: 'correct', keyColor: DARK, printColor: DARK },
  { column: 5, row: 2, key: 'effect', print: 'output', keyColor: KEY, printColor: WHITE },
  { column: 6, row: 2, key: 'erase', print: 'system', keyColor: KEY, printColor: WHITE },
];

export interface UpRoughTingFrontProps {
  /** 0..3, index of TING_GROUPS */
  group: number;
  mode: TingMode;
  /** index of TING_FADER_TARGETS: what the fader moves for the group */
  faderTarget: number;
  /** The Fader key is on: the next pad chooses the fader target and does not play. */
  choosingTarget: boolean;
  keys: boolean;
  /** Fine adjustment of knobs and fader (the place of the box's second-layer key; we have no second layer). */
  fine: boolean;
  recording: boolean;
  playing: boolean;
  /** all 0..1 */
  volume: number;
  x: number;
  y: number;
  fader: number;
  /** pads sounding now, 0..11 */
  litPads?: readonly number[];
  /** the pad the knobs and the sound list work on, 0..11: a line around it */
  chosenPad?: number;
  /** what the display shows beyond the state above: digits, pages, levels, marks and the text lines */
  display: Omit<UpRoughTingDisplayProps, 'x' | 'y' | 'group' | 'modes' | 'mode' | 'litPads' | 'chosenPad' | 'recording' | 'playing' | 'keys' | 'fine' | 'choosingTarget'>;
  onGroup: (group: number) => void;
  onMode: (mode: TingMode) => void;
  onPad: (pad: number, down: boolean) => void;
  /** The pads punch in effects now: the name of each pad's punch in pad order, '' for a pad that has none. */
  punches?: readonly string[];
  onFaderTarget: (target: number) => void;
  onChoosingTarget: (on: boolean) => void;
  onKeys: (on: boolean) => void;
  onFine: (on: boolean) => void;
  onRecord: () => void;
  onPlay: () => void;
  /** minus = -1, plus = 1 */
  onStep: (direction: -1 | 1) => void;
  onVolume: (value: number) => void;
  onX: (value: number) => void;
  onY: (value: number) => void;
  onFader: (value: number) => void;
}

const print = (x: number, y: number, text: string, color = DARK, anchor: 'start' | 'middle' = 'middle') => (
  <text x={x} y={y} fontSize={PANEL_TEXT.label} textAnchor={anchor} fill={color} style={{ pointerEvents: 'none' }}>{text}</text>
);

/** Something pressed: a focus ring, the name, and either a click or a hold (`onHold` gets down and up). */
const Hit: React.FC<{
  x: number; y: number; width: number; height: number; label: string; pressed?: boolean;
  onPress?: () => void; onHold?: (down: boolean) => void; children: React.ReactNode;
}> = ({ x, y, width, height, label, pressed, onPress, onHold, children }) => {
  const handlers = usePressHold(onPress, onHold);
  return (
  <g
    role="button" tabIndex={0} aria-label={label} aria-pressed={pressed}
    {...handlers}
    className="group text-accent-primary focus:outline-none"
    style={{ cursor: 'pointer', touchAction: 'none' }}
  >
    <title>{label}</title>
    {children}
    <rect x={x - 3} y={y - 3} width={width + 6} height={height + 6} rx={4} fill="none" stroke="currentColor" strokeWidth={2} className="opacity-0 group-focus-visible:opacity-100" />
  </g>
  );
};

/** A square pad or a low key, centred on (cx, cy), with its word or number. */
const Cap: React.FC<{
  cx: number; cy: number; height?: number; label: string; text?: string; big?: boolean; color?: string; pressed?: boolean;
  /** the word stands at the top of the pad, as on Record, Play and Enter of the box */
  top?: boolean; ink?: string;
  /** an own flat drawing above the word (group pads) */
  glyph?: React.ReactNode;
  onPress?: () => void; onHold?: (down: boolean) => void;
}> = ({ cx, cy, height = PAD, label, text = label, big = false, color = KEY, pressed, top, ink = inkOn(color), glyph, onPress, onHold }) => {
  const x = cx - PAD / 2, y = cy - height / 2;
  return (
    <Hit x={x} y={y} width={PAD} height={height} label={label} pressed={pressed} onPress={onPress} onHold={onHold}>
      <TingKey x={x} y={y} width={PAD} height={height} color={color} />
      {glyph && <g transform={`translate(${cx} ${cy - 7})`} style={{ pointerEvents: 'none' }}>{glyph}</g>}
      {big
        ? <text x={cx} y={cy + 14} fontSize={40} fontWeight={700} textAnchor="middle" fill={ink} style={{ pointerEvents: 'none' }}>{text}</text>
        : glyph
          // 9 px: "C Chords" does not fit the cap at the label size
          ? <text x={cx} y={cy + 16} fontSize={9} textAnchor="middle" fill={ink} style={{ pointerEvents: 'none' }}>{text}</text>
          : print(cx, top ? y + 15 : cy + 3.5, text, ink)}
    </Hit>
  );
};

/** Own flat drawings for the four groups: a drum, four strings, three keys, a disc. */
const GROUP_GLYPHS: React.ReactNode[] = [
  <g key="drums"><rect x={-8} y={-5} width={16} height={10} fill={DARK} /><ellipse cx={0} cy={-5} rx={8} ry={3} fill={ACCENT} /></g>,
  <g key="bass">{[-6, -2, 2, 6].map((y) => <rect key={y} x={-9} y={y - 0.75} width={18} height={1.5} fill={DARK} />)}<circle cx={3} cy={-2} r={2.5} fill={ACCENT} /></g>,
  <g key="chords">{[-8, -2, 4].map((x, i) => <rect key={x} x={x} y={-7} width={4} height={14} fill={i === 1 ? ACCENT : DARK} />)}</g>,
  <g key="shots"><circle r={8} fill={ACCENT} /><circle r={2} fill={PALE} /></g>,
];

const Fader: React.FC<{ value: number; onChange: (value: number) => void; fine: boolean; target: string }> = ({ value, onChange, fine, target }) => {
  const length = FADER.bottom - FADER.top;
  const travel = length - FADER.cap * 2;
  const { shown, handlers } = usePanelDrag({
    turn: value, onTurn: onChange, keyStep: fine ? 0.001 : 0.01, shiftStep: 0.1,
    travel: (el) => ((el.getBoundingClientRect().height || length) * travel) / length,
  });
  const x = COLUMNS[0];
  const cy = FADER.bottom - FADER.cap - shown * travel;
  const text = `${Math.round(shown * 100)}%`;
  return (
    <g role="slider" tabIndex={0} aria-label={`Fader: ${target}`} aria-orientation="vertical" aria-valuemin={0} aria-valuemax={1} aria-valuenow={shown} aria-valuetext={text}
      {...handlers} className="group text-accent-primary focus:outline-none" style={{ cursor: 'ns-resize', touchAction: 'none' }}>
      <title>{`Fader, ${target}: ${text}`}</title>
      {/* the whole slot takes the pointer, not only the cap */}
      <rect x={x - PAD / 2} y={FADER.top} width={PAD} height={length} fill="transparent" />
      <rect x={x - 3} y={FADER.top} width={6} height={length} rx={3} fill="#070708" />
      <line x1={x - 21} y1={(FADER.top + FADER.bottom) / 2} x2={x + 21} y2={(FADER.top + FADER.bottom) / 2} stroke={DARK} strokeWidth={0.75} />
      <TingFaderCap cx={x} cy={cy} color={KEY} />
      <rect x={x - PAD / 2 - 3} y={FADER.top - 3} width={PAD + 6} height={length + 6} rx={4} fill="none" stroke="currentColor" strokeWidth={2} className="opacity-0 group-focus-visible:opacity-100" />
    </g>
  );
};

/** The top strip: printed tabs naming the sockets on the rear edge, and the power switch standing above the edge. */
const SocketStrip: React.FC = () => {
  const tab = (centre: number, width: number, text: string, color: string) => (
    <g key={text} aria-hidden="true">
      <rect x={centre - width / 2} y={4} width={width} height={PLATE.top - 6} rx={1} fill={color} />
      {print(centre, PLATE.top - 6, text, inkOn(color))}
    </g>
  );
  return (
    <g data-socket-strip>
      <rect x={Math.round(0.922 * WIDTH) - 5} y={-TOP + 1} width={10} height={TOP} rx={1} fill={ACCENT} aria-hidden="true" />
      {tab(COLUMNS[0], PAD, 'Output', WHITE)}
      {tab(Math.round(0.271 * WIDTH), PAD, 'Input', ACCENT)}
      <rect x={Math.round(0.363 * WIDTH)} y={2} width={Math.round(0.227 * WIDTH)} height={PLATE.top - 2} fill={DARK} aria-hidden="true" />
      {print(Math.round(0.42 * WIDTH), PLATE.top - 6, 'Sync', PALE)}
      {print(Math.round(0.533 * WIDTH), PLATE.top - 6, 'MIDI', PALE)}
      {tab(COLUMNS[5], PAD, 'USB', TING_CASE_SHADE)}
      {print(COLUMNS[6], PLATE.top - 6, 'Power')}
    </g>
  );
};

/** Speaker grille: slats over a round opening, and the microphone hole. Drawn only; the computer has both. */
const Speaker: React.FC = () => {
  const cx = Math.round(0.84 * WIDTH), cy = Math.round(0.127 * BOX), r = Math.round(0.114 * WIDTH);
  const slats: React.ReactNode[] = [];
  for (let y = PLATE.top + 4; y < PLATE.bottom - 3; y += 7) {
    slats.push(<rect key={y} x={PLATE.right + 3} y={y} width={WIDTH - PLATE.right - 6} height={4} rx={1} fill={CASE} />);
    slats.push(<line key={`s${y}`} x1={PLATE.right + 3} y1={y + 4.5} x2={WIDTH - 3} y2={y + 4.5} stroke="#000" strokeOpacity={0.3} />);
  }
  return (
    <g data-speaker aria-hidden="true">
      <circle cx={cx} cy={cy} r={r} fill="#101012" />
      {slats}
      <circle cx={Math.round(0.748 * WIDTH)} cy={Math.round(0.217 * BOX)} r={2} fill="#101012" />
    </g>
  );
};

export const UpRoughTingFront: React.FC<UpRoughTingFrontProps> = (p) => {
  const targetName = TING_FADER_TARGETS[p.faderTarget] ?? TING_FADER_TARGETS[0];
  const names = TING_MODES[p.mode] as { label: string; x?: string; y?: string };
  const percent = (v: number) => `${Math.round(v * 100)}%`;
  return (
    <ModulePanel bare width={WIDTH} height={BOX + TOP} title="Up Rough Ting">
      <RealDefs />
      <g transform={`translate(0 ${TOP})`} style={TING_MATERIALS}>
        <RealSurface width={WIDTH} height={BOX} rx={5} material="plastic" color={CASE} />
        <SocketStrip />

        <g data-name-plate>
          <RealSurface x={0} y={PLATE.top} width={PLATE.right} height={PLATE.bottom - PLATE.top} rx={2} material="paint" color={WHITE} />
          {[[11, PLATE.top + 11], [PLATE.right - 11, PLATE.top + 11], [11, PLATE.bottom - 11], [PLATE.right - 11, PLATE.bottom - 11]].map(([x, y], i) => (
            <RealScrew key={`${x}-${y}`} cx={x} cy={y} r={3} turn={20 + i * 40} />
          ))}
          <UpRoughTingLogo x={18} y={PLATE.top + 12} width={212} height={212 / UP_ROUGH_TING_LOGO_RATIO} ink={DARK} accent={ACCENT} />
          <text x={23} y={PLATE.top + 112} fontSize={PANEL_TEXT.section} fill={ACCENT}>Dub and dancehall</text>
          <text x={23} y={PLATE.bottom - 9} fontSize={PANEL_TEXT.section} fill={DARK}>Rhythm box for the sound system</text>
        </g>
        <Speaker />

        <g data-display role="status" aria-label="Display">
          <rect x={0} y={PLATE.bottom} width={WIDTH} height={DISPLAY_BOTTOM - PLATE.bottom} fill="#1d1d1b" />
          <RealGlass x={7} y={PLATE.bottom + 2} width={WIDTH - 14} height={DISPLAY_BOTTOM - PLATE.bottom - 4} tint={GLASS}>
            <UpRoughTingDisplay
              x={7} y={PLATE.bottom + 2} {...p.display} group={p.group} modes={Object.values(TING_MODES).map((m) => m.label)} mode={TING_MODES[p.mode].label}
              litPads={p.litPads ?? []} chosenPad={p.chosenPad ?? -1} recording={p.recording} playing={p.playing} keys={p.keys} fine={p.fine} choosingTarget={p.choosingTarget}
            />
          </RealGlass>
        </g>

        {/* print above the knob row */}
        {print(COLUMNS[0], Math.round(0.45 * BOX) + 4, 'Volume')}
        {print((COLUMNS[1] + COLUMNS[2]) / 2, Math.round(0.45 * BOX) + 4, 'Live')}
        {/* the box's print lines: Live spans Sound and Main, a rule runs from Tempo to BPM and on to Metronome */}
        <path d={`M${COLUMNS[1]} ${ROWS[0] - KEY_HEIGHT - 5} V${Math.round(0.45 * BOX)} H${(COLUMNS[1] + COLUMNS[2]) / 2 - 16} M${(COLUMNS[1] + COLUMNS[2]) / 2 + 16} ${Math.round(0.45 * BOX)} H${COLUMNS[2]} V${ROWS[0] - KEY_HEIGHT - 5} M${COLUMNS[3]} ${ROWS[0] - KEY_HEIGHT - 5} V${Math.round(0.45 * BOX)} H${COLUMNS[5] - 18} M${COLUMNS[5] + 17} ${Math.round(0.45 * BOX)} H${COLUMNS[6] - 35}`} fill="none" stroke={DARK} strokeWidth={0.75} />
        {print(COLUMNS[5], Math.round(0.45 * BOX) + 4, 'BPM')}
        {print(COLUMNS[6], Math.round(0.45 * BOX) + 4, 'Metronome')}
        {/* a bracket ties each knob to the key under it: Gain from X to Sample, Swing from Y to Timing */}
        {([[COLUMNS[5], -1, ACCENT_PRINT, 'Gain'], [COLUMNS[6], 1, DARK, 'Swing']] as const).map(([column, side, color, word]) => {
          const bx = column + side * (PAD / 2 + 12), stub = column + side * (PAD / 2 + 3), key = ROWS[1] - KEY_HEIGHT / 2, mid = (ROWS[0] + key) / 2;
          return (
            <g key={word} aria-hidden="true">
              <path d={`M${stub} ${ROWS[0]} H${bx} V${mid - 17} M${bx} ${mid + 17} V${key} H${stub}`} fill="none" stroke={color} strokeWidth={0.75} />
              <text transform={`translate(${bx} ${mid}) rotate(${side * 90})`} y={4} fontSize={PANEL_TEXT.label} textAnchor="middle" fill={color}>{word}</text>
            </g>
          );
        })}

        <text x={COLUMNS[5]} y={Math.round(0.55 * BOX) + 6} fontSize={17} fontWeight={700} textAnchor="middle" fill={ACCENT_PRINT}>X</text>
        <text x={COLUMNS[6]} y={Math.round(0.55 * BOX) + 6} fontSize={17} fontWeight={700} textAnchor="middle" fill={DARK}>Y</text>

        <EurorackKnob cx={COLUMNS[0]} cy={ROWS[0]} radius={KNOB} value={p.volume} onChange={p.onVolume} label="Volume" look={KNOB_WHITE} defaultValue={0.8} formatValue={percent} />
        <EurorackKnob cx={COLUMNS[5]} cy={ROWS[0]} radius={KNOB} value={p.x} onChange={p.onX} label={names.x ? `Knob X: ${names.x}` : 'Knob X'} look={KNOB_ACCENT} formatValue={percent} />
        <EurorackKnob cx={COLUMNS[6]} cy={ROWS[0]} radius={KNOB} value={p.y} onChange={p.onY} label={names.y ? `Knob Y: ${names.y}` : 'Knob Y'} look={KNOB_DARK} formatValue={percent} />

        {MODE_KEYS.map((k) => {
          const cx = COLUMNS[k.column], cy = ROWS[k.row];
          const x = cx - PAD / 2;
          return (
            <g key={k.key}>
              <Cap cx={cx} cy={cy - KEY_HEIGHT / 2} height={KEY_HEIGHT} label={TING_MODES[k.key].label} color={k.keyColor} pressed={p.mode === k.key} onPress={() => p.onMode(k.key)} />
              {/* the second word is a flat printed field, flush with the case, exactly under the key's opening */}
              <Hit x={x} y={cy} width={PAD} height={KEY_HEIGHT} label={TING_MODES[k.print].label} pressed={p.mode === k.print} onPress={() => p.onMode(k.print)}>
                <rect x={x} y={cy} width={PAD} height={KEY_HEIGHT} fill={k.printColor} />
                <rect x={x} y={cy} width={PAD} height={KEY_HEIGHT} fill="#000" className="opacity-0 group-active:opacity-25" />
                {print(cx, cy + KEY_HEIGHT / 2 + 4, TING_MODES[k.print].label, inkOn(k.printColor))}
              </Hit>
            </g>
          );
        })}

        {/* left column: Keys, Fader, the fader, Fine */}
        <Cap cx={COLUMNS[0]} cy={Math.round(0.584 * BOX)} height={KEY_HEIGHT} label="Keys" pressed={p.keys} onPress={() => p.onKeys(!p.keys)} />
        <Cap cx={COLUMNS[0]} cy={Math.round(0.65 * BOX)} height={KEY_HEIGHT} label="Fader" pressed={p.choosingTarget} onPress={() => p.onChoosingTarget(!p.choosingTarget)} />
        <Fader value={p.fader} onChange={p.onFader} fine={p.fine} target={targetName} />
        <Cap cx={COLUMNS[0]} cy={Math.round(0.917 * BOX)} height={KEY_HEIGHT} label="Fine" pressed={p.fine} onPress={() => p.onFine(!p.fine)} />

        {/* group pads with their lights, under their heading */}
        {print(COLUMNS[1] - 4, LIGHT_ROWS[0] + 4, 'Group', DARK, 'start')}
        {TING_GROUPS.map((name, i) => (
          <g key={name}>
            <RealLamp cx={COLUMNS[1] - 11} cy={LIGHT_ROWS[i]} r={3.5} color={ACCENT} lit={p.group === i} />
            <Cap cx={COLUMNS[1]} cy={ROWS[i + 1]} label={`Group ${name}`} text={name} color={KEY} glyph={GROUP_GLYPHS[i]} pressed={p.group === i} onPress={() => p.onGroup(i)} />
          </g>
        ))}

        {/* twelve pads, each with its light and the fader target printed beside it */}
        {TING_FADER_TARGETS.map((target, i) => {
          const cx = COLUMNS[2 + (i % 3)], row = Math.floor(i / 3);
          const name = TING_PAD_LABELS[i], face = name === 'Dot' ? '.' : name;
          const lit = p.choosingTarget ? p.faderTarget === i : p.litPads?.includes(i) ?? false;
          return (
            <g key={target}>
              <RealLamp cx={cx - 11} cy={LIGHT_ROWS[row]} r={3.5} color={ACCENT} lit={lit} />
              {print(cx - 4, LIGHT_ROWS[row] + 4, target, DARK, 'start')}
              {p.choosingTarget
                ? <Cap cx={cx} cy={ROWS[row + 1]} label={`Pad ${name}: fader moves ${target}`} text={face} big={face.length === 1} top ink={face === 'Enter' ? ACCENT : undefined} color={WHITE} pressed={p.faderTarget === i} onPress={() => p.onFaderTarget(i)} />
                : <Cap cx={cx} cy={ROWS[row + 1]} label={p.punches ? `Pad ${name}: ${p.punches[i] ? `${p.punches[i]}, hold to punch in` : 'no punch effect'}` : `Pad ${name}`} text={face} big={face.length === 1} top ink={face === 'Enter' ? ACCENT : undefined} color={WHITE} onHold={(down) => p.onPad(i, down)} />}
              {p.chosenPad === i && !p.choosingTarget && <rect data-chosen-pad={name} x={cx - PAD / 2 - 2} y={ROWS[row + 1] - PAD / 2 - 2} width={PAD + 4} height={PAD + 4} rx={4} fill="none" stroke={ACCENT} strokeWidth={2} style={{ pointerEvents: 'none' }} />}
            </g>
          );
        })}

        {/* minus and plus, the two lights, Record and Play */}
        <Cap cx={COLUMNS[5]} cy={ROWS[3]} label="Minus" text="−" big onPress={() => p.onStep(-1)} />
        <Cap cx={COLUMNS[6]} cy={ROWS[3]} label="Plus" text="+" big onPress={() => p.onStep(1)} />
        <RealLamp cx={Math.round(0.748 * WIDTH)} cy={LIGHT_ROWS[3]} r={3.5} color={ACCENT} lit={p.recording} />
        <RealLamp cx={Math.round(0.794 * WIDTH)} cy={LIGHT_ROWS[3]} r={3.5} color={ACCENT} lit={p.playing} />
        <Cap cx={COLUMNS[5]} cy={ROWS[4]} label="Record" top color={ACCENT} pressed={p.recording} onPress={p.onRecord} />
        <Cap cx={COLUMNS[6]} cy={ROWS[4]} label="Play" top color={DARK} pressed={p.playing} onPress={p.onPlay} />
      </g>
    </ModulePanel>
  );
};

/** The print keeps one plain face in every theme, as the Devil Fish front does. */
const PRINT_FACE = 'Inter'; // ModulePanel reads the theme's face through this variable (font-sans)
const MIC = { width: 250, height: 340, x: 56, y: 10, w: 160, h: 250 };

export interface UpRoughTingVoiceFrontProps {
  /** 0 = off, 1..4 */
  preset: number;
  /** 1..4: the sample slot the play button starts */
  slot: number;
  /** a sample of the voice section plays */
  playing: boolean;
  /** the microphone of the computer is open */
  microphone: boolean;
  shaking: boolean;
  /** 0..1 */
  level: number;
  handle: number;
  onPreset: () => void;
  onSlot: () => void;
  onPlay: (down: boolean) => void;
  /** Opens or closes the microphone. The browser asks for it here, at the press, and nowhere before. */
  onMicrophone: () => void;
  onShake: (down: boolean) => void;
  onLevel: (value: number) => void;
  onHandle: (value: number) => void;
}

/** The lever on the side: pulled towards the body, it stays where the hand leaves it. */
const Lever: React.FC<{ value: number; onChange: (value: number) => void }> = ({ value, onChange }) => {
  const { x, y, w, h } = MIC;
  const length = 0.59 * h;
  const { shown, handlers } = usePanelDrag({
    turn: value, onTurn: onChange, keyStep: 0.01, shiftStep: 0.1, paramKey: 'upRoughTing.voice.handle',
    travel: (el) => (el.getBoundingClientRect().height || length) / 2,
  });
  const tip = x - (0.22 - 0.16 * shown) * w;
  const text = `${Math.round(shown * 100)}%`;
  return (
    <g role="slider" tabIndex={0} aria-label="Handle" aria-orientation="vertical" aria-valuemin={0} aria-valuemax={1} aria-valuenow={shown} aria-valuetext={text}
      {...handlers} className="group text-accent-primary focus:outline-none" style={{ cursor: 'ns-resize', touchAction: 'none' }}>
      <title>{`Handle: ${text}`}</title>
      <rect x={x - 0.24 * w} y={y + 0.14 * h} width={0.24 * w} height={length} fill="transparent" />
      <polygon points={`${x},${y + 0.14 * h} ${tip},${y + 0.2 * h} ${tip + 0.19 * w},${y + 0.73 * h} ${x},${y + 0.73 * h}`} fill={ACCENT} stroke="#000" strokeOpacity={0.3} />
      <rect x={x - 0.24 * w - 3} y={y + 0.14 * h - 3} width={0.24 * w + 6} height={length + 6} rx={4} fill="none" stroke="currentColor" strokeWidth={2} className="opacity-0 group-focus-visible:opacity-100" />
    </g>
  );
};

/**
 * The voice section (the hand microphone), at the microphone's measured proportions. The three side buttons choose
 * the preset, choose the sample and play it; the lever is the handle; holding the grille is a shake. Of the eight
 * lights the upper four show the preset; the lower four show the sample slot, which is our own use of them.
 */
export const UpRoughTingVoiceFront: React.FC<UpRoughTingVoiceFrontProps> = (p) => {
  const { x, y, w, h } = MIC;
  const grille = Math.round(0.547 * h);
  const holes: React.ReactNode[] = [];
  for (let gy = y + 10; gy < y + grille - 4; gy += 10) for (let gx = x + 10; gx < x + 0.8 * w; gx += 10) holes.push(<circle key={`${gx}-${gy}`} cx={gx} cy={gy} r={3} fill="#101012" />);
  const lights = [0.07, 0.128, 0.187, 0.245, 0.295, 0.355, 0.415, 0.475].map((f, i) => (
    <RealLamp key={f} cx={x + 0.856 * w} cy={y + f * h} r={3} color={i < 4 ? ACCENT : GLASS} lit={i < 4 ? p.preset === i + 1 : p.slot === i - 3} />
  ));
  const side = (f: number, color: string, label: string, press: { onPress?: () => void; onHold?: (down: boolean) => void; pressed?: boolean }) => (
    <Hit x={x + w - 2} y={y + f * h} width={13} height={0.085 * h} label={label} {...press}>
      <rect x={x + w - 2} y={y + f * h} width={13} height={0.085 * h} rx={2} fill={color} stroke="#000" strokeOpacity={0.4} />
    </Hit>
  );
  const key = { x: x + w - 92, y: y + grille + 30, width: 76, height: KEY_HEIGHT };
  const percent = (v: number) => `${Math.round(v * 100)}%`;
  return (
    <ModulePanel bare width={MIC.width} height={MIC.height} title="Up Rough Ting voice section">
      <RealDefs />
      <g data-voice-front style={TING_MATERIALS}>
        <Lever value={p.handle} onChange={p.onHandle} />
        {side(0.13, ACCENT, `Voice Preset: ${p.preset ? p.preset : 'Off'}`, { onPress: p.onPreset })}
        {side(0.35, DARK, `Voice Sample: ${p.slot}`, { onPress: p.onSlot })}
        {side(0.73, WHITE, 'Play Voice Sample', { onHold: p.onPlay, pressed: p.playing })}
        <g aria-hidden="true">
          <rect x={x + 0.28 * w - 7} y={y + h} width={14} height={0.16 * h} fill="#6f7479" />
          {[0.03, 0.07, 0.11].map((f) => <rect key={f} x={x + 0.28 * w - 10} y={y + h + f * h} width={20} height={4} fill="#6f7479" />)}
          <line x1={x + 0.28 * w} y1={y + h} x2={x + 0.28 * w} y2={MIC.height} stroke="#6f7479" strokeWidth={5} />
        </g>
        <RealSurface x={x} y={y} width={w} height={grille} rx={3} color={CASE} />
        <Hit x={x + 4} y={y + 4} width={0.8 * w - 4} height={grille - 8} label="Shake" pressed={p.shaking} onHold={p.onShake}>
          <rect x={x + 4} y={y + 4} width={0.8 * w - 4} height={grille - 8} fill="transparent" />
          {holes}
        </Hit>
        <rect x={x + 0.856 * w - 6} y={y + 0.045 * h} width={12} height={0.225 * h} rx={6} fill="#3b3d41" aria-hidden="true" />
        <rect x={x + 0.856 * w - 6} y={y + 0.27 * h} width={12} height={0.23 * h} rx={6} fill="#3b3d41" aria-hidden="true" />
        {lights}
        <RealSurface x={x} y={y + grille} width={w} height={h - grille} rx={3} material="paint" color={WHITE} />
        {[[x + 11, y + grille + 11], [x + w - 11, y + grille + 11], [x + 11, y + h - 11], [x + w - 11, y + h - 11]].map(([sx, sy], i) => (
          <RealScrew key={`${sx}-${sy}`} cx={sx} cy={sy} r={4.5} turn={10 + i * 50} />
        ))}
        <EurorackKnob cx={x + 38} cy={y + grille + 44} radius={KNOB * 0.7} value={p.level} onChange={p.onLevel} label="Voice Level" paramKey="upRoughTing.voice.level" look={KNOB_WHITE} defaultValue={1} formatValue={percent} />
        {print(x + 38, y + grille + 80, 'Level')}
        <Hit {...key} label="Microphone" pressed={p.microphone} onPress={p.onMicrophone}>
          <TingKey {...key} color={p.microphone ? ACCENT : KEY} />
          {print(key.x + key.width / 2, key.y + key.height / 2 + 4, 'Microphone', inkOn(p.microphone ? ACCENT : KEY))}
        </Hit>
        <text x={x + w - 54} y={y + grille + 84} fontSize={PANEL_TEXT.title} fontWeight={500} textAnchor="middle" fill={DARK} style={{ pointerEvents: 'none' }}>Voice</text>
      </g>
    </ModulePanel>
  );
};

/** Box and voice place side by side; they stack where the room is narrow. */
export const UpRoughTingHardware: React.FC<UpRoughTingFrontProps & { voice: UpRoughTingVoiceFrontProps; children?: React.ReactNode }> = ({ children, voice, ...props }) => (
  // data-drawn-picture: the print keeps its own face and sizes in the bitmap font themes (as the Devil Fish front)
  <div data-drawn-picture className={`${MODULE_PANEL_HOST} w-full p-2 flex flex-wrap items-start justify-center gap-6`}>
    <div className="contents" style={{ '--theme-font-sans': PRINT_FACE, textTransform: 'none' } as React.CSSProperties}>
      <UpRoughTingFront {...props} />
      <UpRoughTingVoiceFront {...voice} />
    </div>
    {children}
  </div>
);
