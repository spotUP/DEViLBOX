/**
 * CZ101Hardware.tsx - drawn front panel of the Casio CZ-101 (1984), after a photo of the real instrument.
 * The real machine has no knobs: a parameter key puts a value on the display, CURSOR moves between the values of
 * that key and VALUE changes the one shown. The panel works the same way. Dragging on the display sets the value
 * directly. PRESET and INTERNAL pick the factory and the User bank, keys 1-8 pick a patch, SELECT turns the page,
 * CARTRIDGE loads SysEx files (they can also be dropped anywhere on the panel).
 * Keys of the real front the engine has no parameter for are printed pale and flat and do nothing.
 * One key is not on the real front: ERASE (removes the chosen User patch).
 * Inventory: thoughts/shared/research/cz101-parameter-audit-2026-12-26.md.
 */
import React, { useEffect, useRef, useState } from 'react';
import { CHIP_SYNTH_DEFS, type ChipParameterDef } from '@constants/chipParameters';
import { CZ101_PRESET_BANK, cz101PatchParameters } from '@engine/cz101/cz101Presets';
import { useCz101Patches } from '@components/instruments/controls/CZ101PatchBrowser';
import { usePatchPicker } from '@components/instruments/controls/usePatchPicker';
import { ModulePanel, MODULE_PANEL_HOST } from './eurorack/ModulePanel';
import { usePanelDrag } from './eurorack/usePanelDrag';
import { isBlackKey, usePanelKeys } from './usePanelKeys';
import { RealDefs, RealSurface, RealKey, RealGlass, RealSeam } from './realParts';

interface CZ101HardwareProps {
  parameters: Record<string, number>;
  onParamChange: (key: string, value: number) => void;
  /** String parameters (the instrument's own patch travels as `_cz101Tone`). */
  onTextParamChange?: (key: string, value: string) => void;
  /** The instrument the drawn keys play. */
  instrumentId?: number;
}

// Drawn in the pixel space of the photo (1900 wide, the table cut away), then scaled so that the smallest print
// (14 photo pixels) is the 11 units every panel prints its labels at.
const PHOTO_W = 1876;
const PHOTO_H = 590;
const SCALE = 11 / 14;
const WIDTH = Math.round(PHOTO_W * SCALE);
const HEIGHT = Math.round(PHOTO_H * SCALE);
const PRINT = '#ecebf0';
const YELLOW = '#e9c530';
const BLUE = '#8ea4e2';
const CREAM = '#cdb98f';
const DARK = '#27282c';
const LCD_INK = '#1c2219';

/**
 * Every value of the engine, in display order. `group` is the name of the panel control that brings it to the
 * display (the first eight share parameter keys and are stepped through with CURSOR); `lcd` is its 16-character name.
 */
export const CZ101_PANEL_FIELDS = [
  { key: 'waveform1', group: 'DCO 1 Wave Form', name: 'First Waveform', lcd: 'WAVE 1' },
  { key: 'waveform2', group: 'DCO 1 Wave Form', name: 'Second Waveform', lcd: 'WAVE 2' },
  { key: 'window', group: 'DCO 1 Wave Form', name: 'Window', lcd: 'WINDOW' },
  { key: 'dco_depth', group: 'DCO 1 Envelope', name: 'Pitch Drop Depth', lcd: 'PITCH DEPTH' },
  { key: 'dco_rate', group: 'DCO 1 Envelope', name: 'Pitch Drop Speed', lcd: 'PITCH SPEED' },
  { key: 'dcw_depth', group: 'DCW 1 Envelope', name: 'Waveform Depth', lcd: 'DCW DEPTH' },
  { key: 'dcw_rate', group: 'DCW 1 Envelope', name: 'Waveform Speed', lcd: 'DCW SPEED' },
  { key: 'dca_rate', group: 'DCA 1 Envelope', name: 'Amplitude Speed', lcd: 'DCA SPEED' },
  { key: 'volume', group: 'Volume', name: 'Volume', lcd: 'VOLUME' },
  { key: 'ring_mod', group: 'Ring Modulation', name: 'Ring Modulation', lcd: 'RING MOD' },
] as const;
type FieldKey = (typeof CZ101_PANEL_FIELDS)[number]['key'];
/** The values CURSOR steps through. */
const CURSOR_FIELDS = CZ101_PANEL_FIELDS.slice(0, 8);

const def = (key: string): ChipParameterDef => {
  const found = CHIP_SYNTH_DEFS.CZ101.parameters.find((p) => p.key === key);
  if (!found) throw new Error(`CZ101 has no parameter ${key}`);
  return found;
};
const stepOf = (p: ChipParameterDef): number => (p.key === 'volume' ? 0.01 : 1);
const snap = (p: ChipParameterDef, value: number): number => {
  const step = stepOf(p);
  return Math.min(p.max ?? 1, Math.max(p.min ?? 0, Math.round(value / step) * step));
};
const lcdValue = (p: ChipParameterDef, value: number): string =>
  p.options?.find((o) => o.value === Math.round(value))?.label.toUpperCase().replace('DOUBLE', 'DBL')
    ?? (p.key === 'volume' ? String(Math.round(value * 100)) : p.type === 'toggle' ? (value > 0.5 ? 'ON' : 'OFF') : String(Math.round(value)));

const press = (fn: () => void) => (e: React.KeyboardEvent) => {
  if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); fn(); }
};
const noPointer = { pointerEvents: 'none' } as const;

/** A legend printed on the panel. Pale when its key does nothing here. */
const Print: React.FC<{ x: number; y: number; text: string; dead?: boolean; color?: string; size?: number }> = ({ x, y, text, dead, color = PRINT, size = 14 }) => (
  <text x={x} y={y} fontSize={size} fontWeight={500} textAnchor="middle" fill={color} opacity={dead ? 0.38 : 1} style={noPointer}>
    {text.split('\n').map((line, i) => <tspan key={line} x={x} dy={i === 0 ? 0 : size}>{line}</tspan>)}
  </text>
);

/** The small red lamp above a key. */
const Lamp: React.FC<{ x: number; y: number; lit?: boolean; dead?: boolean }> = ({ x, y, lit, dead }) => (
  <g aria-hidden="true" style={noPointer} opacity={dead ? 0.4 : 1}>
    {lit && <rect x={x - 11} y={y - 8} width={22} height={16} rx={6} fill="#ff4a36" opacity={0.28} />}
    <rect x={x - 6.5} y={y - 3.5} width={13} height={7} rx={1.2} fill="#141012" />
    <rect x={x - 5} y={y - 2.2} width={10} height={4.4} rx={0.8} fill={lit ? '#ff5b45' : '#4a1d19'} />
  </g>
);

type KeyLook = 'dark' | 'cream' | 'red';
const KEY_W = 42;
const KEY_H = 25;
const keyColor = (look: KeyLook): string => (look === 'cream' ? CREAM : DARK);

/** A key of the real front that the engine has nothing for: flat, pale, not a control. */
const DeadKey: React.FC<{ x: number; y: number; look?: KeyLook; children?: React.ReactNode }> = ({ x, y, look = 'dark', children }) => (
  <g aria-hidden="true" style={noPointer} opacity={0.42} data-dead-key>
    <rect x={x - KEY_W / 2} y={y - KEY_H / 2} width={KEY_W} height={KEY_H} rx={2} fill={keyColor(look)} />
    {look === 'red' && <rect x={x - 13} y={y - 7} width={26} height={14} rx={1} fill="#c8382f" />}
    {children}
  </g>
);

interface PanelKeyProps {
  x: number; y: number; name: string; look?: KeyLook; pressed?: boolean; disabled?: boolean; width?: number;
  onPress: () => void;
  /** Keeps stepping while held, as the value keys of the real machine do. */
  repeat?: boolean;
  children?: React.ReactNode;
}
const PanelKey: React.FC<PanelKeyProps> = ({ x, y, name, look = 'dark', pressed, disabled, width = KEY_W, onPress, repeat, children }) => {
  const latest = useRef(onPress);
  useEffect(() => { latest.current = onPress; });
  const timer = useRef<{ wait?: number; tick?: number; ran: boolean }>({ ran: false });
  const stop = () => { window.clearTimeout(timer.current.wait); window.clearInterval(timer.current.tick); };
  useEffect(() => stop, []);
  const hold = repeat ? {
    onPointerDown: () => {
      stop();
      timer.current.ran = false;
      timer.current.wait = window.setTimeout(() => {
        timer.current.tick = window.setInterval(() => { timer.current.ran = true; latest.current(); }, 55);
      }, 380);
    },
    onPointerUp: stop, onPointerLeave: stop, onPointerCancel: stop,
  } : {};
  return (
    <g
      role="button" tabIndex={0} aria-label={name} aria-pressed={pressed} aria-disabled={disabled || undefined}
      className="group text-accent-primary focus:outline-none" style={{ cursor: 'pointer' }}
      // a click that ends a held repeat has already stepped
      onClick={() => { if (timer.current.ran) timer.current.ran = false; else onPress(); }}
      onKeyDown={press(onPress)}
      {...hold}
    >
      <title>{name}</title>
      <rect x={x - width / 2 - 5} y={y - KEY_H / 2 - 5} width={width + 10} height={KEY_H + 10} rx={4} fill="none" stroke="currentColor" strokeWidth={2} className="opacity-0 group-focus-visible:opacity-100" />
      <RealKey x={x - width / 2} y={y - KEY_H / 2} width={width} height={KEY_H} color={keyColor(look)} well="#111113" />
      {look === 'red' && <rect x={x - 13} y={y - 8} width={26} height={14} rx={1} fill="#c8382f" style={noPointer} />}
      {children}
    </g>
  );
};

const arrow = (x: number, y: number, way: 'up' | 'down' | 'left' | 'right'): string =>
  way === 'up' ? `M${x} ${y - 7}l8 13h-16z` : way === 'down' ? `M${x} ${y + 6}l8-13h-16z`
    : way === 'left' ? `M${x - 8} ${y - 1}l13-8v16z` : `M${x + 8} ${y - 1}l-13-8v16z`;
const Arrow: React.FC<{ x: number; y: number; way: 'up' | 'down' | 'left' | 'right' }> = ({ x, y, way }) => (
  <path d={arrow(x, y, way)} fill="none" stroke={PRINT} strokeWidth={1.4} strokeLinejoin="round" style={noPointer} />
);

/** A thin printed bracket over a pair of keys, with its title. */
const Bracket: React.FC<{ x1: number; x2: number; y: number; text: string; dead?: boolean }> = ({ x1, x2, y, text, dead }) => {
  const mid = (x1 + x2) / 2;
  const half = text.length * 4.8 + 6;
  return (
    <g style={noPointer} opacity={dead ? 0.38 : 1}>
      <path d={`M${x1} ${y + 5}V${y}H${mid - half}M${mid + half} ${y}H${x2}V${y + 5}`} fill="none" stroke={PRINT} strokeWidth={0.9} />
      <text x={mid} y={y + 5} fontSize={14} fontWeight={500} textAnchor="middle" fill={PRINT}>{text}</text>
    </g>
  );
};

/** The slanted blue bar that heads a block of the signal path. */
const BlockBar: React.FC<{ x: number; y: number; width: number; text: string; dead?: boolean }> = ({ x, y, width, text, dead }) => (
  <g style={noPointer} opacity={dead ? 0.45 : 1}>
    <path d={`M${x} ${y}H${x + width - 11}l11 17H${x + 11}z`} fill={BLUE} />
    <text x={x + width / 2} y={y + 13.5} fontSize={14} fontWeight={500} textAnchor="middle" fill="#2f4f96">{text}</text>
  </g>
);

// The eight waveform pictures printed under the display (front art: the engine numbers its waveforms differently).
const comb = (shape: (t: number) => number): string =>
  Array.from({ length: 13 }, (_, k) => `${k === 0 ? 'M' : 'L'}${3 + k * 2} ${20 - (k % 2 ? shape(k / 12) * 16 : 0)}`).join('');
const WAVE_ART = [
  'M3 20L9 3L27 20', 'M3 20V4H15V20H27', 'M3 20V4H8V20H27', 'M3 20Q9 -8 15 20Q21 -8 27 20', 'M3 20V4L15 20H27',
  comb((t) => 1 - t), comb((t) => 1 - Math.abs(2 * t - 1)), comb((t) => Math.min(1, 2.4 * (1 - t))),
];

const VOLUME_TOP = 372;
const VOLUME_TRACK = 150;
const VOLUME_CAP = 26;
const WHITE_KEYS = 29;
const KEYS_LEFT = 131;
const KEYS_TOP = 353;
const KEYS_BOTTOM = 585;
const WHITE_W = (1772 - KEYS_LEFT) / WHITE_KEYS;
const FIRST_NOTE = 36; // C2: the 49 keys reach C6

/**
 * CZ-101 hardware panel. Every control writes the editor's real parameters (the keys of CHIP_SYNTH_DEFS.CZ101),
 * and choosing a patch also writes the values it implies, so both views always agree.
 */
export const CZ101Hardware: React.FC<CZ101HardwareProps> = ({ parameters, onParamChange, onTextParamChange, instrumentId }) => {
  const { program, ownPatch, userPatches, activeUser, current, dragOver, setDragOver, chooseFactory, chooseUser, onPatchLoaded, onDrop, removePatch } =
    useCz101Patches(parameters, onParamChange, onTextParamChange);
  const { openPicker, picker } = usePatchPicker('CZ101', onPatchLoaded);
  const { down, keyProps } = usePanelKeys(instrumentId);

  const [selected, setSelected] = useState<FieldKey>('waveform1');
  const [bank, setBank] = useState<'preset' | 'internal'>(ownPatch ? 'internal' : 'preset');
  const [page, setPage] = useState(0);

  const implied = cz101PatchParameters(current.patch) as Record<string, number>;
  const valueOf = (key: string): number => parameters[key] ?? implied[key] ?? def(key).default;
  const write = (key: FieldKey, value: number) => { setSelected(key); onParamChange(key, snap(def(key), value)); };

  const field = CZ101_PANEL_FIELDS.find((f) => f.key === selected)!;
  const fieldDef = def(selected);
  const low = fieldDef.min ?? 0;
  const span = (fieldDef.max ?? 1) - low;
  const stepValue = (way: 1 | -1) => write(selected, valueOf(selected) + way * stepOf(fieldDef));
  const moveCursor = (way: 1 | -1) => {
    const at = CURSOR_FIELDS.findIndex((f) => f.key === selected);
    setSelected(CURSOR_FIELDS[Math.min(CURSOR_FIELDS.length - 1, Math.max(0, at + way))].key);
  };
  const groupLit = (group: string): boolean => field.group === group;
  const openGroup = (group: string) => setSelected(CZ101_PANEL_FIELDS.find((f) => f.group === group)!.key);

  // Data entry by hand: dragging on the display, or the arrow keys while it has the focus.
  const display = usePanelDrag({
    turn: (valueOf(selected) - low) / span,
    onTurn: (turn) => write(selected, low + turn * span),
    defaultTurn: (fieldDef.default - low) / span,
    keyStep: stepOf(fieldDef) / span,
  });

  const volumeDef = def('volume');
  const volume = usePanelDrag({
    turn: valueOf('volume'), onTurn: (turn) => write('volume', turn), defaultTurn: volumeDef.default, keyStep: 0.01,
    travel: (el) => ((el.getBoundingClientRect().height || VOLUME_TRACK + 12) * (VOLUME_TRACK - VOLUME_CAP)) / (VOLUME_TRACK + 12),
  });
  const capY = VOLUME_TOP + (1 - volume.shown) * (VOLUME_TRACK - VOLUME_CAP);

  // The two patch banks, eight to a page
  const names = bank === 'preset' ? CZ101_PRESET_BANK.map((entry) => entry.patch.name ?? '') : userPatches.map((entry) => entry.name);
  const pages = Math.max(1, Math.ceil(names.length / 8));
  const shownPage = Math.min(page, pages - 1);
  const chosen = bank === 'preset' ? (ownPatch ? -1 : program) : userPatches.findIndex((entry) => entry.id === activeUser?.id);
  const choose = (index: number) => {
    if (index >= names.length) return;
    if (bank === 'preset') chooseFactory(index); else chooseUser(userPatches[index].id);
  };
  const showBank = (next: 'preset' | 'internal') => { setBank(next); setPage(0); };
  const erase = () => { if (activeUser) { removePatch(activeUser.id); chooseFactory(0); showBank('preset'); } };
  const ringOn = valueOf('ring_mod') > 0.5;

  const emptyBank = bank === 'internal' && userPatches.length === 0;
  const line1 = dragOver ? 'DROP SYSEX FILES' : emptyBank ? 'INTERNAL EMPTY' : (current.patch.name ?? '').toUpperCase();
  const line2Name = dragOver ? 'TO LOAD THEM' : emptyBank ? 'LOAD: CARTRIDGE' : field.lcd;
  const line2Value = dragOver || emptyBank ? '' : lcdValue(fieldDef, valueOf(selected));
  const valueText = `${field.name}: ${lcdValue(fieldDef, valueOf(selected))}`;

  const whiteNotes: number[] = [];
  const blackNotes: Array<[midi: number, x: number]> = [];
  for (let midi = FIRST_NOTE; whiteNotes.length < WHITE_KEYS; midi++) {
    if (isBlackKey(midi)) blackNotes.push([midi, KEYS_LEFT + whiteNotes.length * WHITE_W]); else whiteNotes.push(midi);
  }

  // [x, legend] of the two rows of cream parameter keys
  const ROW1 = 185;
  const ROW2 = 288;
  const liveKeys: Array<[x: number, legend: string, group: string]> = [
    [1332, 'WAVE\nFORM', 'DCO 1 Wave Form'], [1382, 'ENV', 'DCO 1 Envelope'], [1502, 'ENV', 'DCW 1 Envelope'], [1622, 'ENV', 'DCA 1 Envelope'],
  ];
  const deadRow1: Array<[number, string]> = [[1450, 'KEY\nFOLLOW'], [1570, 'KEY\nFOLLOW']];
  const deadRow2: Array<[number, string]> = [[1334, 'WAVE\nFORM'], [1384, 'ENV'], [1452, 'KEY\nFOLLOW'], [1504, 'ENV'], [1572, 'KEY\nFOLLOW'], [1624, 'ENV']];

  return (
    <div
      data-sample-drop-zone
      onDragOver={(event) => { event.preventDefault(); setDragOver(true); }}
      onDragLeave={() => setDragOver(false)}
      onDrop={onDrop}
      className={`${MODULE_PANEL_HOST} w-full p-2`}
    >
      <ModulePanel bare fill width={WIDTH} height={HEIGHT} title="Casio CZ-101">
        <RealDefs />
        <g transform={`scale(${SCALE}) translate(-12 -22)`}>
          {/* the black case, the speckled grey control plate, the darker bend block and the display block */}
          <RealSurface x={12} y={22} width={PHOTO_W} height={PHOTO_H} rx={7} material="plastic" color="#131315" />
          <RealSurface x={127} y={88} width={1735} height={258} rx={2} material="paint" color="#5a5a64" />
          <rect x={127} y={88} width={1735} height={258} fill="url(#rp-grain)" opacity={0.35} style={noPointer} />
          <RealSurface x={30} y={88} width={97} height={258} rx={2} material="paint" color="#4f4f59" />
          <RealSurface x={20} y={346} width={108} height={250} rx={3} material="paint" color="#4f4f59" />
          <RealSurface x={1774} y={346} width={96} height={250} rx={3} material="paint" color="#4f4f59" />
          <rect x={127} y={337} width={662} height={8} fill={BLUE} /><rect x={794} y={337} width={292} height={8} fill={BLUE} /><rect x={1092} y={337} width={762} height={8} fill={BLUE} />
          <RealSeam x1={791} y1={88} x2={791} y2={346} />
          <RealSeam x1={1089} y1={88} x2={1089} y2={346} />
          <line x1={296} y1={96} x2={296} y2={328} stroke={PRINT} strokeOpacity={0.55} />

          {/* top strip: the names and the printed charts */}
          <text x={144} y={69} fontSize={35} fontWeight={700} fill="#f4f4f6" textLength={146} lengthAdjust="spacingAndGlyphs" style={noPointer}>CASIO</text>
          <text x={316} y={69} fontSize={33} fontWeight={700} fill="#131315" stroke={YELLOW} strokeWidth={1.6} textLength={110} lengthAdjust="spacingAndGlyphs" style={noPointer}>CZ-101</text>
          <g style={noPointer} aria-hidden="true">
            {['M4 14l6-7 6 12 6-7', 'M4 20L24 6V20', 'M4 6L24 20V6', 'M4 20V7H14V20H24V7'].map((d, i) => (
              <g key={d} transform={`translate(${1194 + i * 32} 38)`}>
                <rect width={29} height={26} fill="none" stroke={BLUE} strokeWidth={0.9} />
                <path d={d} fill="none" stroke={YELLOW} strokeWidth={1.4} />
              </g>
            ))}
            <text x={1257} y={80} fontSize={14} fontWeight={500} textAnchor="middle" fill={PRINT}>VIBRATO WAVE</text>
            <rect x={1336} y={38} width={72} height={28} fill="none" stroke={BLUE} strokeWidth={0.9} />
            <path d="M1360 38V66M1384 38V66M1336 47H1360M1336 56H1360M1384 47H1408M1384 56H1408M1365 44l14 5M1365 57q3.5-6 7 0t7 0" fill="none" stroke={BLUE} strokeWidth={0.8} />
            <rect x={1420} y={38} width={170} height={28} fill="none" stroke={BLUE} strokeWidth={0.9} />
            <path d="M1505 38V66" fill="none" stroke={BLUE} strokeWidth={0.7} />
            <path d="M1425 63L1446 42L1462 54L1476 49L1488 61L1505 46H1540L1550 55L1562 50L1585 63" fill="none" stroke={YELLOW} strokeWidth={1.6} />
            <text x={1505} y={80} fontSize={14} fontWeight={500} textAnchor="middle" fill={PRINT}>ENVELOPE</text>
          </g>
          <Bracket x1={1690} x2={1832} y={42} text="MASTER TUNE" dead />
          <g aria-hidden="true" opacity={0.42} style={noPointer}>
            <rect x={1716} y={56} width={36} height={20} rx={2} fill="#232327" /><rect x={1772} y={56} width={36} height={20} rx={2} fill="#232327" />
            <Arrow x={1734} y={66} way="down" /><Arrow x={1790} y={66} way="up" />
          </g>

          {/* pitch bend wheel: the engine has no bend parameter, so it is part of the picture */}
          <g aria-hidden="true" style={noPointer}>
            <rect x={48} y={96} width={62} height={156} rx={4} fill="#0c0c0d" /><rect x={48} y={96} width={62} height={156} rx={4} fill="url(#rp-recess)" />
            <rect x={54} y={112} width={48} height={124} rx={10} fill="#1d1e21" /><rect x={54} y={112} width={48} height={124} rx={10} fill="url(#rp-sheen-soft)" />
            {Array.from({ length: 15 }, (_, i) => <rect key={i} x={56} y={118 + i * 8} width={44} height={2.2} fill="#000" opacity={0.6} />)}
            <path d="M116 100l5 62h-10zM116 244l5-62h-10z" fill="none" stroke={PRINT} strokeWidth={0.8} opacity={0.6} />
          </g>
          <Print x={78} y={303} text="PITCH BEND" color={YELLOW} dead />

          {/* EFFECT: nothing of it in the engine */}
          <Print x={218} y={110} text="EFFECT" color={YELLOW} size={15} dead />
          <DeadKey x={190} y={182} /><Print x={188} y={211} text={"BEND\nRANGE"} dead />
          <Lamp x={248} y={158} dead /><DeadKey x={248} y={182} /><Print x={250} y={211} text={"VIBRATO\nON/OFF"} dead />
          <DeadKey x={188} y={287} /><Print x={188} y={313} text="TIME" dead />
          <Lamp x={246} y={263} dead /><DeadKey x={246} y={287} /><Print x={246} y={313} text="ON/OFF" dead />
          <Print x={217} y={329} text="PORTAMENTO" dead />

          {/* PROGRAMMER: the patch memory */}
          <Print x={540} y={110} text="PROGRAMMER" color={YELLOW} size={15} />
          <Lamp x={362} y={124} lit={bank === 'preset'} />
          <PanelKey x={362} y={148} name="Preset: the factory patches" pressed={bank === 'preset'} onPress={() => showBank('preset')} /><Print x={362} y={176} text="PRESET" />
          <Lamp x={442} y={124} lit={bank === 'internal'} />
          <PanelKey x={442} y={148} name="Internal: the User patches" pressed={bank === 'internal'} onPress={() => showBank('internal')} /><Print x={442} y={176} text="INTERNAL" />
          <Lamp x={522} y={124} />
          <PanelKey x={522} y={148} name="Cartridge: load SysEx files into the User patches" onPress={() => { showBank('internal'); openPicker(); }} /><Print x={522} y={176} text="CARTRIDGE" />
          <rect x={612} y={112} width={86} height={72} fill="none" stroke={BLUE} strokeWidth={0.8} opacity={0.4} style={noPointer} />
          <Lamp x={655} y={122} dead /><DeadKey x={655} y={143} look="red" /><Print x={655} y={167} text={"COMPARE/\nRECALL"} dead />
          {Array.from({ length: 8 }, (_, i) => {
            const x = 338 + i * 44.4;
            const index = shownPage * 8 + i;
            const name = names[index];
            return (
              <g key={i}>
                <Lamp x={x} y={193} lit={index === chosen} />
                <PanelKey x={x} y={216} look="cream" name={name ? `Tone ${index + 1}: ${name}` : `Tone ${index + 1}: empty`} pressed={index === chosen} disabled={!name} onPress={() => choose(index)}>
                  <text x={x} y={221} fontSize={14} fontWeight={700} textAnchor="middle" fill="#1c1c1e" style={noPointer}>{i + 1}</text>
                </PanelKey>
              </g>
            );
          })}
          <PanelKey x={728} y={216} width={58} look="cream" name="Select: the next eight patches" onPress={() => setPage((shownPage + 1) % pages)}>
            <text x={728} y={221} fontSize={14} fontWeight={700} textAnchor="middle" fill="#1c1c1e" textLength={50} lengthAdjust="spacingAndGlyphs" style={noPointer}>SELECT</text>
          </PanelKey>
          {/* the blue strip: the numbers the eight keys stand for on the later pages */}
          <rect x={316} y={235} width={444} height={15} fill={BLUE} style={noPointer} />
          {Array.from({ length: 8 }, (_, i) => (
            <text key={i} x={338 + i * 44.4} y={247.5} fontSize={14} fontWeight={500} textAnchor="middle" fill="#2f4f96" style={noPointer}>{Math.max(1, shownPage) * 8 + i + 1}</text>
          ))}
          <Lamp x={728} y={242.5} lit={shownPage > 0} />
          <Lamp x={348} y={264} dead /><DeadKey x={348} y={287} /><Print x={348} y={313} text="SOLO" dead />
          <Lamp x={408} y={264} dead /><DeadKey x={408} y={287} /><Print x={408} y={313} text={"TONE\nMIX"} dead />
          <DeadKey x={485} y={287} /><Print x={485} y={313} text={"KEY\nTRANSPOSE"} dead />
          <Lamp x={573} y={264} lit={!!activeUser} />
          <PanelKey x={573} y={287} name="Erase: remove the chosen User patch" disabled={!activeUser} onPress={erase} /><Print x={573} y={313} text="ERASE" />
          <DeadKey x={649} y={287} look="red" /><Print x={649} y={313} text="WRITE" dead />
          <DeadKey x={724} y={287} /><Print x={724} y={313} text="MIDI" dead />

          {/* the display: patch name above, the value in hand below; drag on it or use the arrow keys */}
          <RealSurface x={794} y={90} width={292} height={112} rx={3} material="plastic" color="#17181b" />
          <rect x={812} y={108} width={254} height={86} rx={2} fill="none" stroke={BLUE} strokeWidth={1.2} style={noPointer} />
          <Print x={939} y={191} text="DIGITAL SYNTHESIZER" />
          <g
            role="slider" tabIndex={0} aria-label="Display: data entry" aria-valuemin={0} aria-valuemax={1} aria-valuenow={display.shown} aria-valuetext={valueText}
            className="group text-accent-primary focus:outline-none" style={{ cursor: 'ns-resize', touchAction: 'none' }}
            {...display.handlers}
          >
            <title>{`${valueText}. Drag to change it.`}</title>
            <RealGlass x={828} y={117} width={222} height={54} tint="#b7c0aa">
              <text x={833} y={139} fontSize={19} className="font-mono" fill={LCD_INK} data-lcd-line="1"
                textLength={line1.length > 18 ? 212 : undefined} lengthAdjust="spacingAndGlyphs">{line1}</text>
              <text x={833} y={163} fontSize={19} className="font-mono" fill={LCD_INK} data-lcd-line="2">{line2Name}</text>
              <text x={1045} y={163} fontSize={19} className="font-mono" textAnchor="end" fill={LCD_INK} data-lcd-value>{line2Value}</text>
            </RealGlass>
            <rect x={824} y={113} width={230} height={62} rx={3} fill="none" stroke="currentColor" strokeWidth={2} className="opacity-0 group-focus-visible:opacity-100" />
          </g>

          {/* DATA ENTRY */}
          <Print x={940} y={218} text="WAVE FORM" />
          <g style={noPointer} aria-hidden="true">
            {WAVE_ART.map((d, i) => (
              <g key={i} transform={`translate(${801 + i * 34.6} 224)`}>
                <path d="M0 26V0M0 26H34.6" fill="none" stroke={BLUE} strokeWidth={0.8} />
                <path d={d} fill="none" stroke={YELLOW} strokeWidth={1.3} />
              </g>
            ))}
            <path d="M1077.8 224V250" stroke={BLUE} strokeWidth={0.8} />
          </g>
          <Bracket x1={818} x2={914} y={263} text="VALUE" />
          <PanelKey x={838} y={287} name="Value Down" repeat onPress={() => stepValue(-1)}><Arrow x={838} y={287} way="down" /></PanelKey>
          <PanelKey x={894} y={287} name="Value Up" repeat onPress={() => stepValue(1)}><Arrow x={894} y={287} way="up" /></PanelKey>
          <Print x={838} y={313} text="SAVE" dead /><Print x={894} y={313} text="LOAD" dead />
          <Bracket x1={965} x2={1061} y={263} text="CURSOR" />
          <PanelKey x={985} y={287} name="Cursor Left: the previous value" onPress={() => moveCursor(-1)}><Arrow x={985} y={288} way="left" /></PanelKey>
          <PanelKey x={1041} y={287} name="Cursor Right: the next value" onPress={() => moveCursor(1)}><Arrow x={1041} y={288} way="right" /></PanelKey>
          <Print x={1013} y={328} text="DATA ENTRY" color={YELLOW} size={15} />

          {/* PARAMETER */}
          <Print x={1473} y={112} text="PARAMETER" color={YELLOW} size={15} />
          <Bracket x1={1106} x2={1210} y={126} text="ENV STEP" dead />
          <DeadKey x={1130} y={150}><Arrow x={1130} y={150} way="down" /></DeadKey><DeadKey x={1186} y={150}><Arrow x={1186} y={150} way="up" /></DeadKey>
          <Print x={1130} y={176} text="DOWN" dead /><Print x={1186} y={176} text="UP" dead />
          <Bracket x1={1104} x2={1212} y={192} text="ENV POINT" dead />
          <DeadKey x={1130} y={217} /><DeadKey x={1186} y={217} />
          <Print x={1128} y={243} text="SUSTAIN" dead /><Print x={1188} y={243} text="END" dead />
          <rect x={1112} y={258} width={96} height={64} fill="none" stroke={BLUE} strokeWidth={0.8} style={noPointer} />
          <PanelKey x={1160} y={284} look="red" name="Initialize: put the value shown back to its start" onPress={() => write(selected, fieldDef.default)} /><Print x={1160} y={316} text="INITIALIZE" />
          <rect x={1220} y={142} width={78} height={180} fill="none" stroke={BLUE} strokeWidth={0.8} opacity={0.4} style={noPointer} />
          <DeadKey x={1259} y={184} look="cream" /><Print x={1259} y={211} text="VIBRATO" dead />
          <DeadKey x={1259} y={288} look="cream" /><Print x={1259} y={314} text="OCTAVE" dead />

          <path d="M1299 147V306M1299 147H1660M1299 253H1660" fill="none" stroke={BLUE} strokeWidth={0.9} opacity={0.6} style={noPointer} />
          <BlockBar x={1300} y={130} width={118} text="DCO  1" /><BlockBar x={1420} y={130} width={118} text="DCW  1" /><BlockBar x={1540} y={130} width={118} text="DCA  1" />
          <BlockBar x={1302} y={236} width={118} text="DCO  2" dead /><BlockBar x={1422} y={236} width={118} text="DCW  2" dead /><BlockBar x={1542} y={236} width={118} text="DCA  2" dead />
          {liveKeys.map(([x, legend, group]) => (
            <g key={group}>
              <Lamp x={x} y={161} lit={groupLit(group)} />
              <PanelKey x={x} y={ROW1} look="cream" name={group} pressed={groupLit(group)} onPress={() => openGroup(group)} />
              <Print x={x} y={211} text={legend} />
            </g>
          ))}
          {deadRow1.map(([x, legend]) => <g key={x}><Lamp x={x} y={161} dead /><DeadKey x={x} y={ROW1} look="cream" /><Print x={x} y={211} text={legend} dead /></g>)}
          {deadRow2.map(([x, legend]) => <g key={x}><Lamp x={x} y={264} dead /><DeadKey x={x} y={ROW2} look="cream" /><Print x={x} y={314} text={legend} dead /></g>)}

          {/* line select and detune: one line pair in the engine, no parameter for either */}
          <g style={noPointer} opacity={0.45} aria-hidden="true">
            <path d="M1660 147H1736M1660 253H1736M1666 147V185H1672M1666 253V200H1672M1734 178H1742M1734 200H1742" fill="none" stroke={BLUE} strokeWidth={1} />
            <rect x={1672} y={160} width={62} height={72} fill="none" stroke={BLUE} strokeWidth={0.9} />
          </g>
          <DeadKey x={1703} y={185} look="cream" /><Print x={1703} y={222} text="DETUNE" dead />
          {['1', '2', "1+2'", "1+1'"].map((t, i) => <g key={t}><Print x={1750 + i * 28} y={150} text={t} dead /><Lamp x={1750 + i * 28} y={161} dead /></g>)}
          <DeadKey x={1803} y={187} look="red" /><Print x={1803} y={214} text={"LINE\nSELECT"} dead />
          <Lamp x={1754} y={264} lit={ringOn} />
          <PanelKey x={1754} y={288} name="Ring Modulation" pressed={ringOn} onPress={() => write('ring_mod', ringOn ? 0 : 1)} /><Print x={1754} y={313} text="RING" />
          <Lamp x={1810} y={264} dead /><DeadKey x={1810} y={288} /><Print x={1810} y={313} text="NOISE" dead />
          <Print x={1782} y={330} text="MODULATION" />

          {/* volume: the one slider of the real front */}
          <g
            role="slider" tabIndex={0} aria-label="Volume" aria-orientation="vertical" aria-valuemin={0} aria-valuemax={1} aria-valuenow={volume.shown}
            aria-valuetext={`${Math.round(volume.shown * 100)}%`}
            className="group text-accent-primary focus:outline-none" style={{ cursor: 'ns-resize', touchAction: 'none' }}
            {...volume.handlers}
          >
            <title>{`Volume: ${Math.round(volume.shown * 100)}%`}</title>
            <rect x={50} y={VOLUME_TOP - 6} width={40} height={VOLUME_TRACK + 12} rx={3} fill="#3f3f47" stroke="currentColor" strokeWidth={2} className="[stroke-opacity:0] group-focus-visible:[stroke-opacity:1]" />
            {Array.from({ length: 11 }, (_, i) => <rect key={i} x={i % 5 === 0 ? 34 : 40} y={VOLUME_TOP + VOLUME_CAP / 2 + (i / 10) * (VOLUME_TRACK - VOLUME_CAP) - 0.5} width={i % 5 === 0 ? 58 : 50} height={1} fill={PRINT} opacity={0.55} />)}
            <rect x={64} y={VOLUME_TOP - 2} width={12} height={VOLUME_TRACK + 4} rx={2} fill="#050506" />
            <rect x={64} y={VOLUME_TOP - 2} width={12} height={VOLUME_TRACK + 4} rx={2} fill="url(#rp-recess)" />
            <rect x={58} y={capY + 3} width={28} height={VOLUME_CAP} rx={2} fill="#000" opacity={0.5} />
            <rect x={56} y={capY} width={28} height={VOLUME_CAP} rx={2} fill="#1f2023" />
            <rect x={56} y={capY} width={28} height={VOLUME_CAP} rx={2} fill="url(#rp-sheen)" />
            {[0.3, 0.5, 0.7].map((f) => <rect key={f} x={57} y={capY + VOLUME_CAP * f - 0.75} width={26} height={1.5} fill="#000" opacity={0.6} />)}
          </g>
          <text x={96} y={VOLUME_TOP + 12} fontSize={14} fontWeight={500} fill={PRINT} textLength={28} lengthAdjust="spacingAndGlyphs" style={noPointer}>MAX</text>
          <text x={96} y={VOLUME_TOP + VOLUME_TRACK - 2} fontSize={14} fontWeight={500} fill={PRINT} textLength={26} lengthAdjust="spacingAndGlyphs" style={noPointer}>MIN</text>
          <Print x={72} y={552} text="VOLUME" color={YELLOW} size={15} />

          {/* power: always on here */}
          <g aria-hidden="true" style={noPointer}>
            <Lamp x={1826} y={387} lit />
            <rect x={1812} y={416} width={30} height={58} rx={3} fill="#0d0d0e" /><rect x={1815} y={419} width={24} height={52} rx={2} fill="#232427" />
            <rect x={1815} y={419} width={24} height={26} rx={2} fill="url(#rp-sheen)" /><rect x={1821} y={424} width={12} height={5} rx={1} fill="#e2402f" />
            <text x={1826} y={499} fontSize={15} fontWeight={500} textAnchor="middle" fill={YELLOW}>POWER</text>
          </g>

          {/* the 49 mini keys */}
          <rect x={KEYS_LEFT - 3} y={KEYS_TOP - 5} width={1772 - KEYS_LEFT + 6} height={KEYS_BOTTOM - KEYS_TOP + 12} fill="#0a0a0b" style={noPointer} />
          {whiteNotes.map((midi, i) => {
            const x = KEYS_LEFT + i * WHITE_W;
            return (
              <g key={midi} {...keyProps(midi)}>
                <rect x={x + 0.8} y={KEYS_TOP} width={WHITE_W - 1.6} height={KEYS_BOTTOM - KEYS_TOP} rx={2.5} fill={down.has(midi) ? '#d2cec2' : '#f5f3ec'} />
                <rect x={x + 0.8} y={KEYS_BOTTOM - 12} width={WHITE_W - 1.6} height={12} rx={2.5} fill="#000" opacity={0.1} />
                <rect x={x + 0.8} y={KEYS_TOP} width={WHITE_W - 1.6} height={9} fill="#000" opacity={0.16} />
              </g>
            );
          })}
          {blackNotes.map(([midi, x]) => (
            <g key={midi} {...keyProps(midi)}>
              <rect x={x - 17} y={KEYS_TOP} width={34} height={142} rx={2} fill="#060607" />
              <rect x={x - 13} y={KEYS_TOP} width={26} height={down.has(midi) ? 136 : 130} rx={2} fill={down.has(midi) ? '#1a1b1d' : '#2a2b2e'} />
              <rect x={x - 11} y={KEYS_TOP + 4} width={5} height={118} rx={2} fill="#fff" opacity={0.13} />
            </g>
          ))}
        </g>
      </ModulePanel>
      {picker}
    </div>
  );
};
