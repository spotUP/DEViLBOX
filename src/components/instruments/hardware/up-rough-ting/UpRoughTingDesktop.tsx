/**
 * UpRoughTingDesktop.tsx - the desktop view of Up Rough Ting: a second layout over the same instrument as the hardware
 * view (UpRoughTingFront). Same materials, keys, fader and display, laid out for a mouse and a wide window: all 48 pads,
 * the four group strips, the main effect, the output and the editor of the chosen pad are on the desk at once.
 * Props in, events out: the panel owns the config, the chosen pad and the notes. Every control of the parameter table
 * reads and writes the config through the kit, so both views show one state.
 * Not stored yet (no place in the config, hollow ring): the voice patch of a synth pad.
 * Note Repeat and its Timing are kept in the view (useTingRepeat.ts). Chop to Pads and Bounce to Pad change the kit through the panel, one undo step each.
 * The punch effects are held, not stored: they go to the synth as they are pressed (useTingPunch.ts).
 * The live loop is not stored either: its plate shows the state the synth reports and sends each press to it.
 * Spec: thoughts/shared/design/up-rough-ting-desktop/spec-2026-12-26.md.
 */
import React, { createContext, useContext, useEffect, useRef, useState } from 'react';
import { TabStrip } from '@components/ui/TabStrip';
import { UP_ROUGH_TING_LOGO_RATIO, UpRoughTingLogo } from '@components/ui/UpRoughTingLogo';
import { EurorackKnob } from '../eurorack/EurorackKnob';
import { RealDefs, RealGlass, RealKey, RealLamp, type KnobLook } from '../realParts';
import { KNOB_ACCENT, KNOB_DARK, KNOB_WHITE } from './upRoughTingKnobs';
import { TingKey } from './upRoughTingKeys';
import { TING_FADER_TARGETS, TING_GROUPS, TING_PAD_LABELS, type UpRoughTingFrontProps, type UpRoughTingVoiceFrontProps } from './UpRoughTingFront';
import { UpRoughTingDisplay } from './UpRoughTingDisplay';
import { UpRoughTingVoicePlates } from './UpRoughTingVoicePlates';
import { TingEffectDrawing } from './upRoughTingEffectDrawings';
import { tingPointerPressure, useTingPunch } from './useTingPunch';
import { isPress } from './usePressHold';
import { TING_REPEAT_DEFAULT, TING_REPEAT_NAMES, useTingRepeat, type TingPlayPad } from './useTingRepeat';
import {
  ChokeGlyph, KeyCap, ModeGlyph, Plate, Plot, Ring, Slider, SourceGlyph, TING_ACCENT, TING_CASE, TING_DARK, TING_GLASS, TING_GROUP_GLYPHS, TING_INK,
  TING_KEY_COLOR, TING_PALE, TING_CASE_SHADOW, TING_DIM, TING_MATERIALS, TING_WELL, clamp01, grip, print, tingSilent, wrap,
} from './tingParts';
import { hybridWaveAt } from '@components/instruments/curves/amigaHybridCurves';
import { tingPlots, tingTrim } from '@components/instruments/curves/upRoughTingCurves';
import { UP_ROUGH_TING_PARAMS, UP_ROUGH_TING_PUNCHES, type UpRoughTingBlock, type UpRoughTingConfig, type UpRoughTingParam } from '@/engine/upRoughTing/upRoughTingParams';
import {
  TING_GROUP_PADS, TING_KEY_NAMES, TING_KEY_PLACES, TING_KEYS_RANGES, TING_SCALES, tingKeys, tingRange, tingScaleNote, tingEffectOn, tingSoundOf, tingValue, withOnlyTingEffect, withTingBounce, withTingChop, withTingEffect, withTingKeys, withTingValue,
} from '@/engine/upRoughTing/upRoughTingKit';
import { TING_SYNTH_CONTROLS, TING_SYNTH_GROUPS, TING_SYNTH_NAMES, tingSynthControl, tingSynthKnob, tingWavetable } from '@/engine/upRoughTing/upRoughTingSynths';

/** The window width from which the panel shows the desktop view when the user never chose. */
export const TING_DESKTOP_FROM = 1150;
export type TingView = 'desktop' | 'hardware';
const VIEW_KEY = 'devilbox.upRoughTing.view.v1';

/** The view of the panel: what the user chose last (kept in this browser), else by the width of the window. */
// eslint-disable-next-line react-refresh/only-export-components
export function useTingView(): [TingView, (view: TingView) => void] {
  const stored = (): TingView | null => { const v = localStorage.getItem(VIEW_KEY); return v === 'desktop' || v === 'hardware' ? v : null; };
  const [chosen, setChosen] = useState<TingView | null>(stored);
  const [wide, setWide] = useState(() => window.innerWidth >= TING_DESKTOP_FROM);
  useEffect(() => {
    const measure = () => setWide(window.innerWidth >= TING_DESKTOP_FROM);
    window.addEventListener('resize', measure);
    return () => window.removeEventListener('resize', measure);
  }, []);
  return [chosen ?? (wide ? 'desktop' : 'hardware'), (view) => { localStorage.setItem(VIEW_KEY, view); setChosen(view); }];
}

/** The switch between the two views: always there. */
export const TingViewSwitch: React.FC<{ view: TingView; onView: (view: TingView) => void }> = ({ view, onView }) => (
  <TabStrip<TingView> ariaLabel="View of Up Rough Ting" active={view} onChange={onView}
    tabs={[{ id: 'desktop', label: 'Desktop view' }, { id: 'hardware', label: 'Hardware view' }]} />
);

export interface UpRoughTingDesktopProps {
  config: UpRoughTingConfig;
  /** the panel's one way to change the instrument */
  change: (edit: (now: UpRoughTingConfig) => UpRoughTingConfig) => void;
  /** the chosen pad, 0..47 */
  pad: number;
  onChoosePad: (pad: number) => void;
  /** per group, one bit per pad place: the pads the synth says are sounding */
  sounding: readonly number[];
  /** per group, one bit per pad place: the loops that wait for the bar */
  waiting?: readonly number[];
  /** pads (0..47) pressed and let go together, at one time: the switch of a bank */
  onTapPads: (pads: number[]) => void;
  /** a pad (0..47) played as itself */
  onPad: TingPlayPad;
  /** a key of the drawn keyboard (MIDI number): with Keys on it plays the Keys pad at that note */
  onNote: (midi: number, down: boolean) => void;
  onKeys: (on: boolean) => void;
  /** open the sound list of the chosen pad */
  onSoundList: () => void;
  /** open a sample file for the chosen pad; the pack is loaded from the bar above both views */
  onLoad: () => void;
  display: UpRoughTingFrontProps['display'];
  playing: boolean;
  recording: boolean;
  voice: UpRoughTingVoiceFrontProps;
  /** a punch effect (0 to 9) at a pressure of 1 to 255; 0 lets it go */
  onPunch?: (punch: number, pressure: number) => void;
  /** Chop to Pads: the sample of the chosen pad in `parts` equal parts onto the pads after it */
  onChop?: (parts: number) => void;
  /** Bounce to Pad: the chosen pad, printed with the main effects and their tails, as a new sample on an empty pad */
  onBounce?: () => void;
  live?: TingLive;
}

/** The live loop as the synth reports it, and the panel's way to it. */
export interface TingLive {
  /** 0 = off, 1 = it plays, 2 = it plays until the next bar line, 3 = the catch waits until a full bar was heard */
  state: 0 | 1 | 2 | 3;
  /** the piece that plays: 0 to 4 = the bar, 1/2, 1/4, 1/8, 1/16 */
  size: number;
  /** where the piece begins, 0 to 255 of the bar */
  start: number;
  /** 1 catches the last bar, 0 lets go at once, 2 lets go on the next bar line */
  onLive: (state: 0 | 1 | 2) => void;
  onWindow: (window: { size?: number; start?: number }) => void;
}
export const TING_LIVE_STATES = ['Off', 'Playing', 'Leaving on the next bar', 'Waiting until a full bar was heard'] as const;
export const TING_LIVE_SIZES = ['Whole bar', '1/2 bar', '1/4 bar', '1/8 bar', '1/16 bar'] as const;
const LIVE_OFF: TingLive = { state: 0, size: 0, start: 0, onLive: () => {}, onWindow: () => {} };

const EFFECT_KNOBS: readonly (readonly [string, string, string, string])[] = [
  ['delayTime', 'Time', 'delayFeedback', 'Feedback'], ['reverbSize', 'Size', 'reverbColour', 'Colour'], ['distortionDrive', 'Drive', 'distortionColour', 'Colour'],
  ['chorusRate', 'Rate', 'chorusFeedback', 'Feedback'], ['filterCutoff', 'Cutoff', 'filterResonance', 'Resonance'], ['compressorDrive', 'Drive', 'compressorSpeed', 'Speed'],
  ['phaserRate', 'Rate', 'phaserFeedback', 'Feedback'],
];
/** The kinds in the order the sound runs through them (the core's chain). */
const EFFECT_CHAIN: readonly number[] = [3, 6, 5, 7, 4, 1, 2];
const GROUP_KEYS = UP_ROUGH_TING_PARAMS.group.filter((p) => p.key !== 'faderTarget').map((p) => p.key);
/** The twelve keys of the punch plate: the ten punches of the table, then the two keys (0 and Enter) that have none. */
const PUNCH: readonly string[] = [...UP_ROUGH_TING_PUNCHES, '', ''];

const row = (key: string, label: string, min: number, max: number, def: number, options?: readonly string[]): UpRoughTingParam => ({ key, label, min, max, def, unit: '', ...(options && { options }) });
/** Keys mode: stored in `config.keys`, the ranges are the kit's. */
const KEYS_ROWS: readonly UpRoughTingParam[] = [
  row('scale', 'Scale', ...TING_KEYS_RANGES.scale, 0, TING_SCALES.map((s) => s.name)),
  row('key', 'Key', ...TING_KEYS_RANGES.key, 0, TING_KEY_NAMES),
  row('octave', 'Octave', ...TING_KEYS_RANGES.octave, 0),
];
/** Planned controls with no row in the parameter table yet: shown with the ring, kept in the view only. */
const PLAN: readonly UpRoughTingParam[] = [
  row('x', 'Knob X', 0, 255, 150),
  row('y', 'Knob Y', 0, 255, 90),
];
/** Kept in the view and working: no ring. The Timing choices are those of useTingRepeat.ts, which the box view steps through too. */
const TOOLS: readonly UpRoughTingParam[] = [
  row('repeatTiming', 'Timing', 0, TING_REPEAT_NAMES.length - 1, TING_REPEAT_DEFAULT, TING_REPEAT_NAMES),
];
const REPEAT_TIMING = 'tools.0.repeatTiming';
/** The parts Chop to Pads offers, in both views. */
// eslint-disable-next-line react-refresh/only-export-components
export const TING_CHOP_PARTS: readonly number[] = [4, 8, 12];
const TABLE_BLOCKS: readonly string[] = ['pad', 'group', 'master', 'synth'];

/** A control by its id `<block>.<index>.<key>`: pad, group, master (the table), synth (a preset: its patch and the table), keys, plan (planned). */
const rowOf = (id: string): UpRoughTingParam | undefined => {
  const [block, , key] = id.split('.');
  if (block === 'keys') return KEYS_ROWS.find((p) => p.key === key);
  if (block === 'plan') return PLAN.find((p) => p.key === key);
  if (block === 'tools') return TOOLS.find((p) => p.key === key);
  if (block === 'synth') return tingSynthControl(key);
  return UP_ROUGH_TING_PARAMS[block as UpRoughTingBlock]?.find((p) => p.key === key);
};
const valueText = (r: UpRoughTingParam, v: number): string => r.options?.[v - r.min] ?? String(v);
const padLabel = (pad: number): string => TING_PAD_LABELS[TING_KEY_PLACES.indexOf(pad % TING_GROUP_PADS)];
/** A pad by its group letter and its key, as the pads are printed: `B 7`. */
// eslint-disable-next-line react-refresh/only-export-components
export const tingPadName = (pad: number): string => `${'ABCD'[Math.floor(pad / TING_GROUP_PADS)]} ${padLabel(pad)}`;

/** The desk: every control reads and writes through it. */
interface Desk {
  config: UpRoughTingConfig;
  change: UpRoughTingDesktopProps['change'];
  pad: number;
  get: (id: string) => number;
  range: (id: string) => [number, number];
  set: (id: string, value: number) => void;
  /** the name of the sound or synth preset on a pad */
  name: (pad: number) => string;
}
const DeskContext = createContext<Desk | null>(null);
const useDesk = (): Desk => useContext(DeskContext)!;

/** The MIDI route of a control: the routes turn the chosen pad, its group, the master and Keys (parameterRouter.ts). */
const routeOf = (id: string, pad: number): string | undefined => {
  const [block, index, key] = id.split('.'), at = Number(index);
  if (block === 'pad' ? at === pad : block === 'group' ? at === Math.floor(pad / TING_GROUP_PADS) : block === 'master' || block === 'keys' || block === 'synth') return `upRoughTing.${block}.${key}`;
  return undefined;
};

/** A knob of the desk: the table row gives name, range and steps; the legend is printed under it. */
const Dial: React.FC<{ id: string; cx: number; cy: number; r?: number; label?: string; look?: KnobLook; marked?: boolean; onLabel?: () => void; text?: (v: number) => string; /** a shorter travel than the range of the row */ travel?: [number, number]; /** what a screen reader calls the knob, when two knobs turn one row */ name?: string; /** the most letters of a legend line, where the knobs stand closer than the usual legend is wide */ fit?: number }> = ({ fit, id, cx, cy, r = 12, label, look = KNOB_WHITE, marked, onLabel, text, travel, name }) => {
  const d = useDesk();
  const p = rowOf(id);
  if (!p) return null;
  const [block, , key] = id.split('.');
  const [low, high] = d.range(id), min = Math.max(low, travel?.[0] ?? low), max = Math.min(high, travel?.[1] ?? high), span = max - min, v = d.get(id);
  const say = (value: number): string => text?.(value) ?? valueText(p, value);
  const lines = wrap(label ?? p.label, fit);
  // a control that changes nothing in the sound is shown with its reason and cannot be turned
  const unused = block === 'synth' ? tingSynthControl(key)?.unused : undefined;
  if (unused) return (
    <g data-row={`${block}.${key}`} role="img" aria-disabled aria-label={`${label ?? p.label}: not in use, ${unused}`}>
      <title>{`${label ?? p.label}: not in use, ${unused}`}</title>
      <g opacity={0.4} style={{ pointerEvents: 'none' }} aria-hidden>
        <EurorackKnob cx={cx} cy={cy} radius={r} value={0} label={p.label} look={look} onChange={() => {}} />
      </g>
      <rect x={cx - r - 6} y={cy - r - 4} width={2 * r + 12} height={2 * r + 8} fill="transparent" />
      {lines.map((line, i) => <text key={i} x={cx} y={cy + r + 12 + i * 11} fontSize={10} textAnchor="middle" fill={TING_DARK} opacity={0.55}>{line}</text>)}
      {tingSilent(`${block}.${key}`) && <Ring x={cx + r + 3} y={cy - r + 2} />}
    </g>
  );
  return (
    <g data-row={`${block}.${key}`}>
      <EurorackKnob
        cx={cx} cy={cy} radius={r} value={span > 0 ? clamp01((v - min) / span) : 0} label={name ?? p.label} defaultValue={span > 0 ? clamp01((p.def - min) / span) : 0} look={look}
        steps={p.options ? p.options.length : span > 0 && span <= 16 ? span + 1 : undefined} paramKey={routeOf(id, d.pad)}
        formatValue={(n) => say(Math.round(min + n * span))}
        onChange={(n) => d.set(id, Math.round(min + n * span))}
      />
      <g onClick={onLabel} style={onLabel && { cursor: 'pointer' }} {...(onLabel && { role: 'button', tabIndex: 0, 'aria-label': `Fader moves ${p.label}`, 'aria-pressed': !!marked, onKeyDown: (e: React.KeyboardEvent) => { if (isPress(e)) { e.preventDefault(); onLabel(); } } })}>
        {onLabel && <rect x={cx - 22} y={cy + r + 2} width={44} height={lines.length * 11 + 3} fill="transparent"><title>Click: the fader of this group moves this control</title></rect>}
        {lines.map((line, i) => <text key={i} x={cx} y={cy + r + 12 + i * 11} fontSize={10} textAnchor="middle" fill={marked ? TING_ACCENT : TING_DARK} fontWeight={marked ? 500 : undefined} style={{ pointerEvents: 'none' }}>{line}</text>)}
      </g>
      {marked && <RealLamp cx={cx - r - 3} cy={cy - r + 2} r={2.5} color={TING_ACCENT} lit />}
      {tingSilent(`${block}.${key}`) && <Ring x={cx + r + 3} y={cy - r + 2} />}
    </g>
  );
};

interface PadsProps { sounding: readonly number[]; waiting: readonly number[]; onTapPads: (pads: number[]) => void; onChoosePad: (pad: number) => void; onPad: (pad: number, down: boolean) => void; onSoundList: () => void }

/* ── Plates ── */
const GroupPlate: React.FC<PadsProps & { group: number; width: number; padWidth: number }> = ({ group, width, padWidth: pw, sounding, waiting, onTapPads, onChoosePad, onPad, onSoundList }) => {
  const d = useDesk();
  const ph = 58, top = 32, strip = top + 4 * (ph + 6) + 4;
  const target = d.get(`group.${group}.faderTarget`), targetId = `group.${group}.${GROUP_KEYS[target]}`;
  const [low, high] = d.range(targetId);
  const perRow = (width - 52) / 4 >= 56 ? 4 : 3, cell = (width - 52) / perRow, knobRows = 12 / perRow;
  const current = Math.floor(d.pad / TING_GROUP_PADS) === group;
  const modes = UP_ROUGH_TING_PARAMS.pad.find((p) => p.key === 'playMode')?.options ?? [];
  // The switch of the bank presses its loop pads: a loop switched off runs on silently, so it comes back in its place
  const first = group * TING_GROUP_PADS, loop = modes.indexOf('Loop');
  const loops = TING_KEY_PLACES.reduce((bits, place) => (d.get(`pad.${first + place}.playMode`) === loop && d.get(`pad.${first + place}.source`) === 0 && d.get(`pad.${first + place}.sound`) > 0 ? bits | 1 << place : bits), 0);
  const on = (sounding[group] ?? 0) & loops, coming = (waiting[group] ?? 0) & loops;
  const kept = useRef(0);
  const bank = () => {
    const bits = on | coming ? (kept.current = on | coming) : (kept.current & loops) || loops;
    onTapPads(Array.from({ length: TING_GROUP_PADS }, (_, place) => first + place).filter((p) => bits >> (p - first) & 1));
  };
  return (
    <Plate width={width} height={strip + 7 + knobRows * 45}>
      <g transform="translate(20 16)">{TING_GROUP_GLYPHS[group]}</g>
      {print(38, 20, TING_GROUPS[group], { size: 11, weight: 500, color: current ? TING_ACCENT : TING_DARK })}
      <g role="status" aria-label={`${TING_GROUPS[group]} ${sounding[group] ? 'sounds' : 'is silent'}`}><RealLamp cx={width - 14} cy={15} r={3.5} color={TING_ACCENT} lit={!!sounding[group]} /></g>
      <KeyCap x={width - 78} y={5} width={50} height={18} text={on ? 'On' : coming ? 'Waits' : 'Off'} on={on !== 0} onPress={bank}
        label={`Loops of ${TING_GROUPS[group]} on or off. Off: its loops that sound go silent and run on. On: the same loops come back in time, or with none remembered every loop pad that holds a sound. Other pads are not started. Also with Keys on`} />
      {TING_PAD_LABELS.map((label, i) => {
        const place = TING_KEY_PLACES[i], pad = group * TING_GROUP_PADS + place, x = 8 + (i % 3) * (pw + 5), y = top + Math.floor(i / 3) * (ph + 6);
        const full = d.get(`pad.${pad}.sound`) > 0, source = d.get(`pad.${pad}.source`), mode = d.get(`pad.${pad}.playMode`), name = d.name(pad);
        const loaded = full || source === 1;
        const press = (down: boolean) => { if (down) onChoosePad(pad); onPad(pad, down); };
        return (
          <g key={pad} role="button" tabIndex={0} aria-label={`Pad ${label}: ${name}`} aria-pressed={pad === d.pad} data-pad={pad}
            onPointerDown={() => press(true)} onPointerUp={() => press(false)} onPointerLeave={(e) => { if (e.buttons) press(false); }}
            onPointerCancel={() => press(false)} onBlur={() => press(false)}
            onDoubleClick={onSoundList}
            onKeyDown={(e) => { if (!isPress(e)) return; e.preventDefault(); if (!e.repeat) press(true); }} onKeyUp={(e) => { if (isPress(e)) press(false); }}
            className="group text-accent-primary focus:outline-none" style={{ cursor: 'pointer', touchAction: 'none' }}>
            <title>{`Pad ${label}: ${name}${loaded ? `, ${source === 1 ? `synth${tingSilent('pad.source') ? ' (no sound yet)' : ''}` : 'sample'}, plays ${modes[mode]}` : ''}. Double-click: the sound list`}</title>
            <RealKey x={x} y={y} width={pw} height={ph} color={TING_KEY_COLOR} well={TING_WELL} lamp={TING_ACCENT} lit={((sounding[group] ?? 0) >> place & 1) === 1} />
            {print(x + 4, y + 14, label === 'Dot' ? '.' : label === 'Enter' ? 'Ent' : label, { opacity: TING_DIM })}
            {print(x + pw / 2, y + 33, name.length > pw / 5.6 ? `${name.slice(0, Math.max(3, Math.floor(pw / 5.6) - 1))}...` : name, { anchor: 'middle', opacity: loaded ? 1 : TING_DIM, weight: loaded ? 500 : undefined })}
            {loaded && <SourceGlyph x={x + 11} y={y + ph - 11} source={source} />}
            {loaded && source === 1 && tingSilent('pad.source') && <Ring x={x + 22} y={y + ph - 14} r={2.2} />}
            {loaded && <ModeGlyph x={x + pw - 12} y={y + ph - 10} mode={mode} />}
            {loaded && d.get(`pad.${pad}.muteGroup`) === 1 && <ChokeGlyph x={x + pw - 10} y={y + 11} />}
            {pad === d.pad && <rect x={x - 1.5} y={y - 1.5} width={pw + 3} height={ph + 3} rx={4} fill="none" stroke={TING_ACCENT} strokeWidth={3} />}
            <rect x={x - 3} y={y - 3} width={pw + 6} height={ph + 6} rx={4} fill="none" stroke="currentColor" strokeWidth={2} className="opacity-0 group-focus-visible:opacity-100" />
          </g>
        );
      })}
      <line x1={8} y1={strip} x2={width - 8} y2={strip} stroke={TING_DARK} strokeWidth={0.75} opacity={0.4} />
      <Slider x={24} top={strip + 10} bottom={strip + knobRows * 45 - 23} label={`Fader of ${TING_GROUPS[group]}: ${TING_FADER_TARGETS[target]}`}
        value={clamp01((d.get(targetId) - low) / (high - low))} onChange={(n) => d.set(targetId, Math.round(low + n * (high - low)))} />
      {print(24, strip + knobRows * 45 - 5, 'Fader', { anchor: 'middle' })}
      <g data-row="group.faderTarget">
        {GROUP_KEYS.map((key, i) => (
          <Dial key={key} id={`group.${group}.${key}`} cx={48 + cell * (i % perRow) + cell / 2} cy={strip + 22 + Math.floor(i / perRow) * 45} r={10}
            look={key === 'effectSend' ? KNOB_ACCENT : key === 'level' ? KNOB_DARK : KNOB_WHITE} marked={i === target}
            label={key === 'effectSend' ? 'Send' : undefined} onLabel={() => d.set(`group.${group}.faderTarget`, i)} />
        ))}
      </g>
    </Plate>
  );
};

const BrandPlate: React.FC<{ width: number }> = ({ width }) => (
  <Plate width={width} height={150}>
    {print(10, 19, 'Desktop view', { opacity: 0.7 })}
    <line x1={10} y1={28} x2={width - 10} y2={28} stroke={TING_DARK} strokeWidth={0.75} opacity={0.4} />
    <SourceGlyph x={17} y={45} source={0} />{print(30, 49, 'Sample')}
    <SourceGlyph x={17} y={67} source={1} />{print(30, 71, 'Synth')}
    <ModeGlyph x={17} y={90} mode={3} />{print(30, 93, 'Loop')}
    <ChokeGlyph x={17} y={111} />{print(30, 115, 'Mute group')}
  </Plate>
);

/** The main effects: the Sends of the four banks, then one section per effect in the order of the chain. Many can be on at once. */
const EffectPlate: React.FC<{ width: number }> = ({ width }) => {
  const d = useDesk();
  const solo = d.get('master.0.effectSolo') === 1, kinds = UP_ROUGH_TING_PARAMS.master.find((p) => p.key === 'effect')?.options ?? [];
  const anyOn = EFFECT_CHAIN.some((kind) => tingEffectOn(d.config, kind)), unsent = [0, 1, 2, 3].every((g) => d.get(`group.${g}.effectSend`) === 0);
  const x0 = 190, sw = (width - x0 - 8) / 7;
  const turn = (id: string): number => { const [min, max] = d.range(id); return max > min ? clamp01((d.get(id) - min) / (max - min)) : 0; };
  return (
    <Plate width={width} height={164} title="Main effects">
      {/* the trap: an effect is on and no bank sends to it */}
      {anyOn && unsent && <g role="status" data-send-notice>{print(104, 17, 'An effect is on, but every Send is at 0. Turn up the Send of a bank to hear it.', { color: TING_ACCENT, weight: 500 })}</g>}
      <KeyCap x={width - 128} y={5} width={60} height={18} text="All Off" label="All main effects off" row="master.effect" on={!anyOn} onPress={() => d.change((now) => withOnlyTingEffect(now, 0))} />
      <KeyCap x={width - 60} y={5} width={50} height={18} text="Solo" label="Effect solo: hear only the effect" row="master.effectSolo" on={solo} onPress={() => d.set('master.0.effectSolo', solo ? 0 : 1)} />
      {print(10, 42, 'Send of each bank', { opacity: 0.7 })}
      {[0, 1, 2, 3].map((g) => <Dial key={g} id={`group.${g}.effectSend`} cx={32 + g * 44} cy={66} r={11} label={TING_GROUPS[g]} look={KNOB_ACCENT} />)}
      {print(10, 122, 'An effect is heard only on a', { opacity: 0.7 })}
      {print(10, 134, 'bank whose Send is up.', { opacity: 0.7 })}
      {EFFECT_CHAIN.map((kind, i) => {
        const [a, aLabel, b, bLabel] = EFFECT_KNOBS[kind - 1], x = x0 + i * sw, on = tingEffectOn(d.config, kind);
        return (
          <g key={kind}>
            {/* the path of the sound: from the Sends through each section to the next */}
            <path d={`M${x - 3} 76l6 5l-6 5z`} fill={TING_DARK} opacity={0.6} />
            <KeyCap x={x + 5} y={30} width={sw - 10} height={20} text={kinds[kind]} label={`Main effect ${kinds[kind]}`} row="master.effects" on={on} onPress={() => d.change((now) => withTingEffect(now, kind, !tingEffectOn(now, kind)))} />
            <RealGlass x={x + 8} y={62} width={sw - 16} height={38} tint={TING_GLASS}>
              <TingEffectDrawing kind={kind} a={turn(`master.0.${a}`)} b={turn(`master.0.${b}`)} x={x + 8} y={62} width={sw - 16} height={38} on={on} />
            </RealGlass>
            <Dial id={`master.0.${a}`} cx={x + sw * 0.28} cy={124} label={aLabel} look={on ? KNOB_ACCENT : KNOB_WHITE} />
            <Dial id={`master.0.${b}`} cx={x + sw * 0.72} cy={124} label={bLabel} look={on ? KNOB_ACCENT : KNOB_WHITE} />
          </g>
        );
      })}
    </Plate>
  );
};

const OutputPlate: React.FC<{ width: number }> = ({ width }) => {
  const d = useDesk();
  const targets = d.get('master.0.duckTargets'), layerOut = d.get('master.0.layerOut'), step = Math.min(64, (width - 64) / 3), x0 = 8 + step / 2;
  // the logo takes the bigger of its two free rooms: the whole height between the dials and Layer Out (wide plate), or the band under Layer Out, left of Ducks (narrow plate)
  const logoLeft = 8 + 3 * step + 12, tall = Math.min(130 * UP_ROUGH_TING_LOGO_RATIO, width - 184 - logoLeft), band = Math.min(58 * UP_ROUGH_TING_LOGO_RATIO, width - 64 - logoLeft), inBand = band >= tall;
  const logoWidth = Math.max(0, tall, band), logoHeight = logoWidth / UP_ROUGH_TING_LOGO_RATIO, logoRoom = width - (inBand ? 64 : 184) - logoLeft;
  return (
    <Plate width={width} height={150} title="Output">
      <Dial id="master.0.volume" cx={x0} cy={50} look={KNOB_DARK} />
      {print(x0 + step * 1.5, 30, 'Compressor', { anchor: 'middle', opacity: 0.7 })}
      <Dial id="master.0.masterDrive" cx={x0 + step} cy={50} label="Drive" />
      <Dial id="master.0.masterSpeed" cx={x0 + step * 2} cy={50} label="Speed" />
      {print(width - 172, 30, 'Layer Out', { opacity: 0.7 })}
      {rowOf('master.0.layerOut')!.options!.map((name, i) => (
        <KeyCap key={name} x={width - 172 + (i % 2) * 84} y={36 + Math.floor(i / 2) * 25} width={80} height={19} text={name} label={`Layer Out: ${name}`} row="master.layerOut"
          on={layerOut === i} onPress={() => d.set('master.0.layerOut', i)} />
      ))}
      {print(10, 92, 'Sidechain', { opacity: 0.7 })}
      <Dial id="master.0.duckSource" cx={x0} cy={112} r={10} label="Source" text={(v) => (v === 0 ? 'Off' : `${TING_GROUPS[Math.floor((v - 1) / TING_GROUP_PADS)]} ${padLabel(v - 1)}: ${d.name(v - 1)}`)} />
      <Dial id="master.0.duckLength" cx={x0 + step} cy={112} r={10} label="Length" />
      <Dial id="master.0.duckShape" cx={x0 + step * 2} cy={112} r={10} label="Shape" />
      {print(width - 30, 92, 'Ducks', { anchor: 'middle', opacity: 0.7 })}
      {['A', 'B', 'C', 'D'].map((letter, g) => (
        <KeyCap key={letter} x={width - 52 + (g % 2) * 24} y={98 + Math.floor(g / 2) * 23} width={20} height={19} text={letter} label={`Sidechain ducks ${TING_GROUPS[g]}`} row="master.duckTargets"
          on={(targets & (1 << g)) !== 0} onPress={() => d.set('master.0.duckTargets', targets ^ (1 << g))} />
      ))}
      <g data-logo><UpRoughTingLogo x={logoLeft + (logoRoom - logoWidth) / 2} y={(inBand ? 115 : 75) - logoHeight / 2} width={logoWidth} height={logoHeight} ink={TING_DARK} accent={TING_ACCENT} /></g>
    </Plate>
  );
};

const OCTAVES = 4, WHITE_AT = [0, -1, 1, -1, 2, 3, -1, 4, -1, 5, -1, 6], BLACK_AFTER = [0, 0, 1, 1, 2, 3, 3, 4, 4, 5, 5, 6];
const noteName = (midi: number): string => `${TING_KEY_NAMES[midi % 12]}${Math.floor(midi / 12) - 1}`;

/** Keys: the Keys pad played in pitch on a drawn keyboard. The dots are the tones the twelve pads of the hardware view play. */
const KeysPlate: React.FC<{ width: number; onKeys: (on: boolean) => void; onNote: (midi: number, down: boolean) => void }> = ({ width, onKeys, onNote }) => {
  const d = useDesk();
  const [held, setHeld] = useState(-1);
  const keys = tingKeys(d.config);
  const tones = Array.from({ length: TING_GROUP_PADS }, (_, place) => tingScaleNote(keys, place));
  const base = Math.min(127 - OCTAVES * 12 + 1 - ((127 - OCTAVES * 12 + 1) % 12), tones[0] - (tones[0] % 12));
  const left = 232, kw = (width - left - 10) / (OCTAVES * 7), bw = Math.min(8, kw * 0.62);
  const keyAt = (n: number) => {
    const o = Math.floor(n / 12), black = WHITE_AT[n % 12] < 0;
    return { black, x: left + (black ? (o * 7 + BLACK_AFTER[n % 12] + 1) * kw - bw / 2 : (o * 7 + WHITE_AT[n % 12]) * kw) };
  };
  const notes = Array.from({ length: OCTAVES * 12 }, (_, n) => n);
  const press = (midi: number) => { if (keys.on) { setHeld(midi); onNote(midi, true); } };
  /** Always told: a second finger or Keys off meanwhile must not leave the note on. The panel ignores a key that is not held. */
  const letGo = (midi: number) => { setHeld((now) => (now === midi ? -1 : now)); onNote(midi, false); };
  const drawKey = (n: number) => {
    const midi = base + n, { black, x } = keyAt(n), place = tones.indexOf(midi), root = midi % 12 === keys.key, w = black ? bw : kw - 1, h = black ? 36 : 60;
    return (
      <g key={n} role="button" aria-label={`Key ${noteName(midi)}`} data-note={midi} style={{ cursor: keys.on ? 'pointer' : 'default', touchAction: 'none' }}
        onPointerDown={() => press(midi)} onPointerUp={() => letGo(midi)} onPointerLeave={() => letGo(midi)}>
        <title>{`${noteName(midi)}${place >= 0 ? `: pad ${TING_PAD_LABELS[TING_KEY_PLACES.indexOf(place)]}` : ''}${keys.on ? '' : '. Turn Keys on to play'}`}</title>
        <rect x={x} y={28} width={w} height={h} rx={1.5} fill={held === midi ? TING_ACCENT : black ? TING_DARK : TING_KEY_COLOR} stroke={TING_WELL} strokeWidth={0.75} />
        {place >= 0 && <circle cx={x + w / 2} cy={28 + h - 8} r={black ? 2.2 : 3} fill={root ? TING_ACCENT : black ? TING_PALE : TING_DARK} />}
      </g>
    );
  };
  return (
    <Plate width={width} height={120} title="Keys">
      <KeyCap x={10} y={30} width={56} height={28} text={keys.on ? 'Keys on' : 'Keys off'} label="Keys: the keyboard, MIDI and the computer keys play the chosen pad as notes. The pads go on playing their own sounds" on={keys.on} onPress={() => onKeys(!keys.on)} />
      <Dial id="keys.0.scale" cx={98} cy={44} r={11} />
      <Dial id="keys.0.key" cx={146} cy={44} r={11} />
      <Dial id="keys.0.octave" cx={194} cy={44} r={11} />
      {print(10, 96, keys.on ? `${TING_GROUPS[Math.floor(keys.pad / TING_GROUP_PADS)]} ${padLabel(keys.pad)}: ${d.name(keys.pad)}` : 'Off: the pads play their sounds', { weight: 500 })}
      {print(10, 109, `${TING_KEY_NAMES[keys.key]} ${TING_SCALES[keys.scale].name}, octave ${keys.octave}`)}
      <rect x={left - 3} y={25} width={OCTAVES * 7 * kw + 5} height={66} rx={2} fill={TING_WELL} />
      <g opacity={keys.on ? 1 : 0.55}>
        {notes.filter((n) => !keyAt(n).black).map(drawKey)}
        {notes.filter((n) => keyAt(n).black).map(drawKey)}
      </g>
      {print(left, 109, 'Dots: the tones of the twelve pads. Every key plays.', { opacity: 0.7 })}
    </Plate>
  );
};

/** The punch effects: held from here, they go straight to the synth and are not stored. */
const PunchPlate: React.FC<{ width: number; onPunch?: (punch: number, pressure: number) => void }> = ({ width, onPunch }) => {
  const punch = useTingPunch((p, pressure) => onPunch?.(p, pressure));
  const kw = (width - 20 - 25) / 6;
  return (
    <Plate width={width} height={120} title="Punch effects">
      {PUNCH.map((name, i) => {
        const x = 10 + (i % 6) * (kw + 5), y = 28 + Math.floor(i / 6) * 34;
        if (!name) return <g key={i} data-punch-empty><TingKey x={x - 2} y={y - 2} width={kw + 4} height={33} color={TING_KEY_COLOR} />{print(x + kw / 2, y + 17.5, 'Empty', { anchor: 'middle', opacity: TING_DIM })}<title>Empty</title></g>;
        const press = (e: React.PointerEvent): void => punch.press(i, tingPointerPressure(e));
        return (
          <g key={i} data-punch={i} onPointerDown={press} onPointerMove={press} onPointerCancel={() => punch.hold(i, false)}>
            <KeyCap x={x} y={y} width={kw} height={28} text={name} label={`${name}: hold, or right-click to keep it on`} on={punch.held.includes(i)}
              onHold={(down) => punch.hold(i, down)} onMenu={() => punch.keep(i)} />
          </g>
        );
      })}
      {print(10, 108, 'Hold a key to punch in. Right-click keeps it on.', { opacity: 0.7 })}
    </Plate>
  );
};

/** The live loop: the last bar of the output caught and looped. The words and the lamp follow the synth, never the press. */
const LivePlate: React.FC<{ width: number; live?: TingLive }> = ({ width, live: { state, size, start, onLive, onWindow } = LIVE_OFF }) => {
  const words = TING_LIVE_STATES[state];
  const knob = (cx: number, legend: string) => print(cx, 108, legend, { anchor: 'middle' });
  return (
    <Plate width={width} height={120} title="Live loop">
      <KeyCap x={10} y={30} width={84} height={26} text="Catch" label={`Catch the last bar and loop it. Now: ${words}`} on={state !== 0} onPress={() => onLive(1)} />
      <KeyCap x={100} y={30} width={84} height={26} text="Leave now" label="Leave the live loop now" onPress={() => onLive(0)} />
      <KeyCap x={190} y={30} width={100} height={26} text="Leave on the bar" label="Leave the live loop on the next bar line" on={state === 2} onPress={() => onLive(2)} />
      <RealLamp cx={14} cy={78} r={3} color={TING_ACCENT} lit={state === 1 || state === 2} />
      <g data-live-state role="status" aria-label={`Live loop: ${words}`}>{wrap(words, 22).map((line, i) => <React.Fragment key={i}>{print(22, 81.5 + i * 12, line)}</React.Fragment>)}</g>
      <EurorackKnob cx={196} cy={80} radius={10} value={size / (TING_LIVE_SIZES.length - 1)} steps={TING_LIVE_SIZES.length} defaultValue={0} label="Live loop length" look={KNOB_WHITE} paramKey="upRoughTing.live.size"
        formatValue={(n) => TING_LIVE_SIZES[Math.round(n * (TING_LIVE_SIZES.length - 1))]} onChange={(n) => onWindow({ size: Math.round(n * (TING_LIVE_SIZES.length - 1)) })} />
      {knob(196, 'Length')}
      <EurorackKnob cx={256} cy={80} radius={10} value={start / 255} defaultValue={0} label="Live loop start" look={KNOB_WHITE} paramKey="upRoughTing.live.start"
        formatValue={(n) => `${Math.round(n * 100)}% of the bar`} onChange={(n) => onWindow({ start: Math.round(n * 255) })} />
      {knob(256, 'Start')}
    </Plate>
  );
};

const ToolsPlate: React.FC<{ width: number; repeat: boolean; onRepeat: (on: boolean) => void; onChop?: (parts: number) => void; onBounce?: () => void }> = ({ width, repeat, onRepeat, onChop, onBounce }) => {
  const d = useDesk();
  const [parts, setParts] = useState(8);
  const second = Math.max(168, width - 106), name = d.name(d.pad);
  // the same function as the bounce itself: the key says beforehand which pad gets the print, or why none does
  const bounce = withTingBounce(d.config, d.pad);
  const lands = bounce.problem ?? `The print goes to ${tingPadName(bounce.pad)}${bounce.dry ? ', without the main effects: its bank adds them' : ''}`;
  // the same function as the chop itself: the plate says beforehand which pads it fills, or why it cannot
  const chop = withTingChop(d.config, d.pad, parts);
  const fills = chop.problem ?? `Fills ${tingPadName(chop.pads[0])} to ${tingPadName(chop.pads[parts - 1])}`;
  return (
    <Plate width={width} height={120} title="Pad tools">
      <KeyCap x={10} y={30} width={92} height={26} text="Note Repeat" label="Note repeat: a held pad repeats at the Timing, in time with the song. Press a pad with Shift: it repeats until the next press. With Keys on the keys that are down sound in turn, in the order they were pressed" on={repeat} onPress={() => onRepeat(!repeat)} />
      <Dial id={REPEAT_TIMING} cx={130} cy={42} r={10} />
      <KeyCap x={second} y={30} width={96} height={26} text="Bounce to Pad" label={`Bounce ${name} to a pad: its sound with the main effects and their tails becomes a new sample on an empty pad, which plays it dry. ${lands}`} onPress={() => onBounce?.()} />
      <KeyCap x={10} y={75} width={92} height={26} text="Chop to Pads" label={`Chop ${name} in ${parts} equal parts onto the pads after it. ${fills}`} onPress={() => onChop?.(parts)} />
      {TING_CHOP_PARTS.map((n, i) => <KeyCap key={n} x={108 + i * 21} y={75} width={17} height={26} text={String(n)} label={`Chop in ${n} parts`} on={parts === n} onPress={() => setParts(n)} />)}
      <g data-chop-fills>{print(10, 115, fills)}</g>
    </Plate>
  );
};

const env = (x: number, y: number, w: number, h: number, a: number, dec: number, sus: number, r: number): { path: string; points: [number, number][] } => {
  const base = y + h - 8, top = y + 22, ax = x + 8 + a * w * 0.25, dx = ax + dec * w * 0.25, sy = top + (1 - sus) * (base - top), rx0 = x + w * 0.66, rx = rx0 + 4 + r * (w * 0.34 - 12);
  return { path: `M${x + 8} ${base}L${ax} ${top}L${dx} ${sy}L${rx0} ${sy}L${rx} ${base}`, points: [[ax, top], [dx, sy], [rx, base]] };
};

/** The editor of the chosen pad. Source Sample: the wave with its handles. Source Synth: the whole voice. */
const EditorPlate: React.FC<{ width: number; onSoundList: () => void; onLoad: () => void }> = ({ width, onSoundList, onLoad }) => {
  const d = useDesk();
  const which = useRef(0);
  const chosen = d.pad, group = Math.floor(chosen / TING_GROUP_PADS), id = (key: string) => `pad.${chosen}.${key}`;
  const source = d.get(id('source')), preset = d.get(id('synthPreset'));
  const title = `Pad ${TING_GROUPS[group].slice(0, 1)} ${padLabel(chosen)}: ${d.name(chosen)}`;
  const header = (
    <>
      <KeyCap x={width - 356} y={4} width={62} height={19} text="Sounds" label="Sound list of this pad" row="pad.sound" onPress={onSoundList} />
      <KeyCap x={width - 286} y={4} width={70} height={19} text="Load Sample" label="Load one sample onto this pad" onPress={onLoad} />
      {print(width - 150, 17, 'Source', { anchor: 'end', opacity: 0.7 })}
      <KeyCap x={width - 142} y={4} width={62} height={19} text="Sample" on={source === 0} onPress={() => d.set(id('source'), 0)} />
      <KeyCap x={width - 72} y={4} width={62} height={19} text="Synth" row="pad.source" on={source === 1} onPress={() => d.set(id('source'), 1)} />
    </>
  );

  if (source === 1) {
    const patch = (key: string) => `synth.${preset - 1}.${key}`;
    // Knob X and Knob Y of the box: each turns the control its choice names. Transpose travels two octaves on them.
    const macros = (['knobX', 'knobY'] as const).map((knob) => {
      const target = tingSynthKnob(d.config, preset - 1, knob), section = TING_SYNTH_GROUPS[target.group];
      const label = `Knob ${knob.slice(-1)}: ${target.group === 'pad' || target.label.startsWith(section) ? target.label : `${section} ${target.label}`}`;
      return { id: patch(target.key), label, name: label, travel: target.key === 'transpose' ? [-24, 24] as [number, number] : undefined };
    });
    const norm = (key: string) => { const [min, max] = d.range(patch(key)); return max > min ? (d.get(patch(key)) - min) / (max - min) : 0; };
    const setNorm = (key: string, n: number) => { const [min, max] = d.range(patch(key)); d.set(patch(key), Math.round(min + clamp01(n) * (max - min))); };
    const sections: { title: string; ids: string[] }[] = [
      { title: `Pad ${padLabel(chosen)}`, ids: ['amplitude', 'pitch', 'pan', 'playMode', 'attack', 'release', 'rootNote', 'muteGroup'].map(id) },
      { title: 'Knob X and Knob Y', ids: ['macro.0', 'macro.1', patch('knobX'), patch('knobY')] },
      { title: 'Pressure and age', ids: ['pressureToPitch', 'pressureToRate', 'pressureToCutoff', 'age'].map(patch) },
    ];
    for (const p of TING_SYNTH_CONTROLS) {
      if (p.group === 'pad') continue; // the six of the table stand in the two sections above
      const name = TING_SYNTH_GROUPS[p.group] ?? p.group, last = sections[sections.length - 1];
      if (last.title === name) last.ids.push(patch(p.key)); else sections.push({ title: name, ids: [patch(p.key)] });
    }
    const cw = 70, ch = 102, columns = Math.floor((width - 16) / cw), top = 134;
    let at = 0;
    const placed = sections.flatMap((section) => {
      if (at % columns > columns - Math.min(2, section.ids.length)) at += columns - (at % columns); // never a heading alone at the row end
      const cells = section.ids.map((knob, i) => ({ knob, heading: i === 0 ? section.title : '', length: section.ids.length - i, at: at++ }));
      at += Math.max(0, Math.ceil((section.title.length * 5.8 + 14) / cw) - section.ids.length); // room for a heading longer than its knobs
      return cells;
    });
    const rows = Math.ceil(at / columns);
    const gw = (width - 516 - 14) / 3 - 10, gx = (n: number) => 510 + n * (gw + 10);
    const wave = d.get(patch('oscillator1Wave')), cutoff = norm('cutoff'), resonance = norm('resonance');
    const table = tingWavetable(wave), cycle = table && hybridWaveAt(table, d.get(patch('wavePosition')));
    const shape = (t: number): number => (cycle ? cycle[Math.floor(t * cycle.length)] : wave === 0 ? 1 - 2 * t : wave === 1 ? (t < 0.5 ? 1 : -1) : wave === 2 ? 1 - 4 * Math.abs(t - 0.5) : Math.sin(t * Math.PI * 2));
    const wavePath = Array.from({ length: 81 }, (_, i) => `${i ? 'L' : 'M'}${gx(0) + 6 + (i / 80) * (gw - 12)} ${86 - shape((i / 40) % 1) * 26}`).join('');
    const fx = gx(1) + 6 + cutoff * (gw - 12), fy = 76 - resonance * 34;
    const adsr = env(gx(2), 28, gw, 94, norm('attack'), norm('decay'), norm('sustain'), norm('release'));
    return (
      <Plate width={width} height={top + rows * ch + 4} title={title}>
        {header}
        {print(10, 40, 'Synth sound', { opacity: 0.7 })}
        {TING_SYNTH_NAMES.map((name, i) => <KeyCap key={i} x={10 + (i % 6) * 82} y={48 + Math.floor(i / 6) * 32} width={77} height={26} text={name} label={`Synth sound ${i + 1}: ${name}`} row="pad.synthPreset" on={preset === i + 1}
          onPress={() => d.set(id('synthPreset'), i + 1)} />)}
        <Plot x={gx(0)} y={28} width={gw} height={94} title="Oscillator" onDrag={() => {}}><path d={wavePath} fill="none" stroke={TING_INK} strokeWidth={1.6} /></Plot>
        <Plot x={gx(1)} y={28} width={gw} height={94} title="Filter" onDrag={(x, y) => { setNorm('cutoff', x); setNorm('resonance', 1 - (y - 0.15) / 0.6); }}>
          <path d={`M${gx(1) + 6} 76H${fx - 14}Q${fx - 3} 76 ${fx} ${fy}Q${fx + 4} ${fy + 20} ${Math.min(gx(1) + gw - 4, fx + 30)} 116`} fill="none" stroke={TING_INK} strokeWidth={1.6} />
          {grip(fx, fy)}
        </Plot>
        <Plot x={gx(2)} y={28} width={gw} height={94} title="Amplitude envelope" onDrag={(x, _y, first) => {
          if (first) which.current = x < 0.3 ? 0 : x < 0.6 ? 1 : 2;
          if (which.current === 0) setNorm('attack', x / 0.25); else if (which.current === 1) setNorm('decay', (x - 0.25 * norm('attack')) / 0.25); else setNorm('release', (x - 0.68) / 0.3);
        }}>
          <path d={adsr.path} fill="none" stroke={TING_INK} strokeWidth={1.6} />{adsr.points.map(([x, y], i) => <React.Fragment key={i}>{grip(x, y)}</React.Fragment>)}
        </Plot>
        {tingSilent('pad.source') && [0, 1, 2].map((n) => <Ring key={n} x={gx(n) + gw - 10} y={38} color={TING_INK} />)}
        {placed.map(({ knob, heading, length, at: n }) => {
          const col = n % columns, x = 8 + col * cw, y = top + Math.floor(n / columns) * ch, run = Math.min(length, columns - col);
          return (
            <g key={knob}>
              {heading && <>{print(x + 4, y + 10, heading, { weight: 500 })}<line x1={x + 4} y1={y + 14} x2={x + run * cw - 6} y2={y + 14} stroke={TING_DARK} strokeWidth={0.75} opacity={0.4} /></>}
              {knob.startsWith('macro.') ? <Dial {...macros[Number(knob.slice(6))]} cx={x + cw / 2} cy={y + 31} r={10} look={KNOB_ACCENT} /> : <Dial id={knob} cx={x + cw / 2} cy={y + 31} r={10} />}
            </g>
          );
        })}
      </Plate>
    );
  }

  const wg = width - 592, timeKey = wg >= 440 ? 57 : 47, gx = wg + 24, fx = gx + 184, px = fx + 184;
  const sound = tingSoundOf(d.config, chosen), [, frames] = d.range(id('trimStart'));
  const [from, to] = tingTrim(d.config, chosen, frames), a = frames ? from / frames : 0, b = frames ? to / frames : 1;
  // the real wave of the sound: the same plot the hardware view shows
  const wave = sound ? tingPlots(d.config, chosen, [TING_INK])[0] : undefined, seconds = wave?.curve.xDomain[1] || 1;
  const wavePath = (wave?.series[0]?.points ?? []).map(([t, v], i) => `${i ? 'L' : 'M'}${(12 + (t / seconds) * (wg - 4)).toFixed(1)} ${(92 - v * 44).toFixed(1)}`).join('');
  const slices = d.get(id('slices'));
  const padEnv = env(gx, 28, 170, 118, d.get(id('attack')) / 255, 0, 1, d.get(id('release')) / 255);
  const lp = d.get(`group.${group}.lowPass`) / 255, hp = d.get(`group.${group}.highPass`) / 255;
  const fl = fx + 8 + hp * 150, fr = fx + 8 + lp * 154;
  const modes = rowOf(id('playMode'))?.options ?? [], times = rowOf(id('timeMode'))?.options ?? [];
  const trim = (x: number, first: boolean) => {
    if (!frames) return;
    if (first) which.current = Math.abs(x - a) <= Math.abs(x - b) ? 0 : 1;
    const start = which.current === 0 ? Math.min(Math.round(x * frames), to - 1) : from, end = which.current === 0 ? to : Math.max(Math.round(x * frames), from + 1);
    // a length of 0 runs to the end of the sound
    d.change((now) => withTingValue(withTingValue(now, 'pad', chosen, 'trimStart', start), 'pad', chosen, 'trimLength', end >= frames ? 0 : end - start));
  };
  return (
    <Plate width={width} height={214} title={title}>
      {header}
      <Plot x={10} y={28} width={wg} height={118} title={sound ? `${((to - from) / sound.rate).toFixed(3)} seconds` : 'No sound on this pad'} onDrag={(x, _y, first) => trim(x, first)}>
        {wavePath && <path d={wavePath} fill="none" stroke={TING_INK} strokeWidth={1} />}
        {slices > 0 && Array.from({ length: slices - 1 }, (_, i) => { const x = 10 + (a + ((i + 1) / slices) * (b - a)) * wg; return <line key={i} x1={x} y1={50} x2={x} y2={134} stroke={TING_INK} strokeWidth={0.75} opacity={0.6} />; })}
        <rect x={10} y={28} width={a * wg} height={118} fill={TING_INK} opacity={0.4} />
        <rect x={10 + b * wg} y={28} width={(1 - b) * wg} height={118} fill={TING_INK} opacity={0.4} />
        {[a, b].map((f, i) => <g key={i} style={{ pointerEvents: 'none' }}><rect x={10 + f * wg - 1} y={28} width={2} height={118} fill={TING_ACCENT} /><path d={`M${10 + f * wg} 146l${i ? -9 : 9} 0l${i ? 9 : -9} -11z`} fill={TING_ACCENT} /></g>)}
      </Plot>
      {print(10, 163, 'Time mode', { opacity: 0.7 })}
      {times.map((name, i) => <KeyCap key={name} x={10 + i * (timeKey + 5)} y={170} width={timeKey} text={name} label={`Time mode ${name}`} row="pad.timeMode" on={d.get(id('timeMode')) === i} onPress={() => d.set(id('timeMode'), i)} />)}
      {['sampleTempo', 'bars', 'slices', 'trimStart', 'trimLength'].map((key, i) => <Dial key={key} id={id(key)} cx={4 * (timeKey + 5) + 40 + i * 50} cy={168} r={10} fit={9}
        text={key === 'sampleTempo' ? (v) => `${(v / 100).toFixed(2)} BPM` : undefined} />)}

      <Plot x={gx} y={28} width={170} height={118} title="Envelope" onDrag={(x, _y, first) => {
        if (first) which.current = x < 0.5 ? 0 : 1;
        if (which.current === 0) d.set(id('attack'), Math.round(clamp01(x / 0.25) * 255)); else d.set(id('release'), Math.round(clamp01((x - 0.68) / 0.3) * 255));
      }}>
        <path d={padEnv.path} fill="none" stroke={TING_INK} strokeWidth={1.6} />{grip(...padEnv.points[0])}{grip(...padEnv.points[2])}
      </Plot>
      {['attack', 'release', 'amplitude'].map((key, i) => <Dial key={key} id={id(key)} cx={gx + 30 + i * 55} cy={168} r={10} look={key === 'amplitude' ? KNOB_DARK : KNOB_WHITE} />)}

      <Plot x={fx} y={28} width={170} height={118} title={`Filter of ${TING_GROUPS[group]}`} onDrag={(x, _y, first) => {
        if (first) which.current = Math.abs(x - hp) <= Math.abs(x - lp) ? 0 : 1;
        d.set(`group.${group}.${which.current === 0 ? 'highPass' : 'lowPass'}`, Math.round(x * 255));
      }}>
        <path d={`M${fx + 4} 136L${Math.max(fx + 4, fl - 16)} 136Q${fl - 4} 136 ${fl} 80H${fr}Q${fr + 4} 136 ${Math.min(fx + 166, fr + 16)} 136`} fill="none" stroke={TING_INK} strokeWidth={1.6} />
        {grip(fl, 80)}{grip(fr, 80)}
      </Plot>
      {['group.lowPass', 'group.highPass'].some(tingSilent) && <Ring x={fx + 160} y={38} color={TING_INK} />}
      {['pitch', 'pan', 'rootNote'].map((key, i) => <Dial key={key} id={id(key)} cx={fx + 30 + i * 55} cy={168} r={10} />)}

      {print(px, 40, 'Play mode', { opacity: 0.7 })}
      {modes.map((name, i) => <KeyCap key={name} x={px + (i % 2) * 84} y={48 + Math.floor(i / 2) * 32} width={79} height={26} text={name} label={`Play mode ${name}`} row="pad.playMode" on={d.get(id('playMode')) === i} onPress={() => d.set(id('playMode'), i)} />)}
      <KeyCap x={px} y={126} width={79} height={26} text="Mute Group" label="Mute group: the pads of this group with the mark cut each other" row="pad.muteGroup" on={d.get(id('muteGroup')) === 1} onPress={() => d.set(id('muteGroup'), d.get(id('muteGroup')) ? 0 : 1)} />
      <Dial id={id('synthPreset')} cx={px + 124} cy={134} r={10} />
    </Plate>
  );
};

export const UpRoughTingDesktop: React.FC<UpRoughTingDesktopProps> = ({ config, change, pad, onChoosePad, sounding, waiting = [], onTapPads, onPad, onNote, onKeys, onSoundList, onLoad, display, playing, recording, voice, onPunch, onChop, onBounce, live }) => {
  /** plan values: no place in the config yet */
  const [local, setLocal] = useState<Record<string, number>>({});
  const [measured, setMeasured] = useState(1300);
  const host = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const el = host.current;
    if (!el || typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(([entry]) => { if (entry.contentRect.width) setMeasured(Math.floor(entry.contentRect.width)); });
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  const names = new Map((config.sounds ?? []).map((s) => [s.number, s.name]));
  const stored = (id: string): [UpRoughTingBlock, number, string] | null => { const [block, index, key] = id.split('.'); return TABLE_BLOCKS.includes(block) ? [block as UpRoughTingBlock, Number(index), key] : null; };
  const keys = tingKeys(config);
  const desk: Desk = {
    config, change, pad,
    get: (id) => {
      const at = stored(id), key = id.split('.')[2];
      if (at) return tingValue(config, ...at);
      if (id.startsWith('keys.')) return key === 'scale' ? keys.scale : key === 'key' ? keys.key : keys.octave;
      return local[id] ?? rowOf(id)?.def ?? 0;
    },
    range: (id) => { const at = stored(id), p = rowOf(id); return at ? tingRange(config, ...at) : p ? [p.min, p.max] : [0, 0]; },
    set: (id, value) => {
      const at = stored(id), key = id.split('.')[2];
      if (at) change((now) => withTingValue(now, ...at, value));
      else if (id.startsWith('keys.')) change((now) => withTingKeys(now, key === 'scale' ? { scale: value } : key === 'key' ? { key: value } : { octave: value }));
      else setLocal((v) => ({ ...v, [id]: value }));
    },
    name: (p) => (tingValue(config, 'pad', p, 'source') === 1 ? TING_SYNTH_NAMES[tingValue(config, 'pad', p, 'synthPreset') - 1] : names.get(tingValue(config, 'pad', p, 'sound')) ?? 'Empty'),
  };

  // the desk never gets narrower than the width it is drawn for: below it the view scrolls sideways
  const cw = Math.max(TING_DESKTOP_FROM - 40, measured), W = cw - 28;
  const wide = W >= 1290 + 308; // the live loop plate stands beside the punch plate in both layouts
  const bw = Math.floor((W - 3 * 8) / 4), pw = Math.floor((bw - 26) / 3);
  const group = Math.floor(pad / TING_GROUP_PADS);
  const litPads = TING_KEY_PLACES.flatMap((place, front) => ((sounding[group] ?? 0) >> place & 1 ? [front] : []));
  const [repeat, setRepeat] = useState(false);
  const repeatPad = useTingRepeat(onPad, repeat, desk.get(REPEAT_TIMING));
  // Keys on: the keys that are held on the drawn keyboard sound in turn. The Keys plate has no pressure to give
  const repeatKey = useTingRepeat((key, down) => onNote(key, down), repeat && keys.on, desk.get(REPEAT_TIMING), { arpeggio: true });
  const pads: PadsProps = {
    sounding, waiting, onTapPads, onChoosePad, onSoundList,
    onPad: repeatPad, // also with Keys on: here only the keyboard, MIDI and the computer keys play the Keys pad
  };

  return (
    <DeskContext.Provider value={desk}>
      <div ref={host} className="w-full min-w-0 overflow-x-auto">
        <svg width={0} height={0} className="absolute" aria-hidden="true"><RealDefs /></svg>
        <div data-drawn-picture className="flex flex-col gap-2.5" style={{ width: cw, fontFamily: 'Inter, sans-serif', textTransform: 'none', '--theme-font-sans': 'Inter', ...TING_MATERIALS } as React.CSSProperties}>
          <div className="flex flex-col gap-2 p-3.5 rounded-lg" style={{ width: W + 28, background: TING_CASE, boxShadow: TING_CASE_SHADOW }}>
            <div className="flex flex-wrap gap-2">
              <BrandPlate width={112} />
              <svg width={526} height={150} viewBox="0 0 526 150" className="shrink-0 block" role="status" aria-label="Display">
                <rect width={526} height={150} rx={3} fill="#1d1d1b" />
                <RealGlass x={6} y={4} width={514} height={142} tint={TING_GLASS}>
                  <UpRoughTingDisplay x={6} y={4} {...display} group={group} modes={[]} mode="" litPads={litPads} chosenPad={TING_KEY_PLACES.indexOf(pad % TING_GROUP_PADS)} recording={recording} playing={playing} keys={keys.on} fine={false} choosingTarget={false} />
                </RealGlass>
              </svg>
              <OutputPlate width={Math.max(208, W - 112 - 526 - 16)} />
            </div>
            <div className="flex flex-wrap gap-2">
              {[0, 1, 2, 3].map((g) => <GroupPlate key={g} {...pads} group={g} width={bw} padWidth={pw} />)}
            </div>
            {/* under the banks, whose Sends feed it, and as wide as the desk: seven sections in the order of the chain */}
            <EffectPlate width={W} />
            {wide ? (
              <div className="flex flex-wrap gap-2">
                <KeysPlate width={W - 500 - 300 - 270 - 24} onKeys={onKeys} onNote={repeatKey} />
                <PunchPlate width={500} onPunch={onPunch} />
                <LivePlate width={300} live={live} />
                <ToolsPlate width={270} repeat={repeat} onRepeat={setRepeat} onChop={onChop} onBounce={onBounce} />
              </div>
            ) : (
              <>
                <div className="flex flex-wrap gap-2">
                  <KeysPlate width={W - 300 - 8} onKeys={onKeys} onNote={repeatKey} />
                  <ToolsPlate width={300} repeat={repeat} onRepeat={setRepeat} onChop={onChop} onBounce={onBounce} />
                </div>
                <div className="flex flex-wrap gap-2">
                  <PunchPlate width={W - 300 - 8} onPunch={onPunch} />
                  <LivePlate width={300} live={live} />
                </div>
              </>
            )}
            <EditorPlate width={W} onSoundList={onSoundList} onLoad={onLoad} />
          </div>
          <UpRoughTingVoicePlates config={config} change={change} voice={voice} width={W + 28} />
        </div>
      </div>
    </DeskContext.Provider>
  );
};
