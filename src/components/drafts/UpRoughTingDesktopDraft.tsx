/**
 * UpRoughTingDesktopDraft.tsx - the desktop view of Up Rough Ting, with local state only: nothing here makes sound.
 *
 * The hardware view (UpRoughTingFront) is true to the device: modes, one fader, two paged knobs. This view uses the same
 * materials, keys, fader and display, laid out for a mouse and a wide window: all 48 pads, the four group strips, the
 * main effect, the output and the editor of the chosen pad are on the desk at once.
 * Spec: thoughts/shared/design/up-rough-ting-desktop/spec-2026-12-26.md.
 */
import React, { createContext, useContext, useEffect, useRef, useState } from 'react';
import { TabStrip } from '@components/ui/TabStrip';
import { EurorackKnob } from '@components/instruments/hardware/eurorack/EurorackKnob';
import { usePanelDrag } from '@components/instruments/hardware/eurorack/usePanelDrag';
import { RealDefs, RealGlass, RealKey, RealLamp, RealSurface, type KnobLook } from '@components/instruments/hardware/realParts';
import { KNOB_ACCENT, KNOB_DARK, KNOB_WHITE } from '@components/instruments/hardware/up-rough-ting/upRoughTingKnobs';
import { TingFaderCap, TingKey } from '@components/instruments/hardware/up-rough-ting/upRoughTingKeys';
import { UP_ROUGH_TING_LOGO_RATIO, UpRoughTingLogo } from '@components/ui/UpRoughTingLogo';
import {
  TING_FADER_TARGETS, TING_GROUPS, TING_PAD_LABELS, UpRoughTingHardware, UpRoughTingVoiceFront, type TingMode,
} from '@components/instruments/hardware/up-rough-ting/UpRoughTingFront';
import { UpRoughTingDisplay } from '@components/instruments/hardware/up-rough-ting/UpRoughTingDisplay';
import { UpRoughTingVoiceEditor } from '@components/instruments/hardware/up-rough-ting/UpRoughTingVoiceEditor';
import { UP_ROUGH_TING_PARAMS, UP_ROUGH_TING_SILENT, type UpRoughTingBlock, type UpRoughTingConfig, type UpRoughTingParam } from '../../engine/upRoughTing/upRoughTingParams';
import { HYBRID_PARAMS } from '../../engine/amigahybrid/amigaHybridParams';
import { INPUT_CLASS, noise, useDemoTick } from './draftParts';

/* ── To be extracted from UpRoughTingFront.tsx (not exported there today; the build step moves them to one shared file) ── */
const CASE = '#e9e2d0';
const KEY = '#ece6d6';
const WHITE = '#f8f6f0';
const ACCENT = '#f4511e';
const DARK = '#0f4a3d';
const WELL = '#2b2a26';
const GLASS = '#3fc48f';
const PALE = '#f8f6f0';
const INK = '#083327'; // the display's ink
const GROUP_GLYPHS: React.ReactNode[] = [
  <g key="drums"><rect x={-8} y={-5} width={16} height={10} fill={DARK} /><ellipse cx={0} cy={-5} rx={8} ry={3} fill={ACCENT} /></g>,
  <g key="bass">{[-6, -2, 2, 6].map((y) => <rect key={y} x={-9} y={y - 0.75} width={18} height={1.5} fill={DARK} />)}<circle cx={3} cy={-2} r={2.5} fill={ACCENT} /></g>,
  <g key="chords">{[-8, -2, 4].map((x, i) => <rect key={x} x={x} y={-7} width={4} height={14} fill={i === 1 ? ACCENT : DARK} />)}</g>,
  <g key="shots"><circle r={8} fill={ACCENT} /><circle r={2} fill={PALE} /></g>,
];
const isPress = (e: React.KeyboardEvent): boolean => e.key === 'Enter' || e.key === ' ';
/* ── end of the block to be extracted ── */

const TEXT = 10;
const print = (x: number, y: number, text: string, opts: { color?: string; anchor?: 'start' | 'middle' | 'end'; size?: number; weight?: number; opacity?: number } = {}) => (
  <text x={x} y={y} fontSize={opts.size ?? TEXT} fontWeight={opts.weight} textAnchor={opts.anchor ?? 'start'} fill={opts.color ?? DARK} opacity={opts.opacity} style={{ pointerEvents: 'none' }}>{text}</text>
);
const clamp = (v: number): number => Math.max(0, Math.min(1, v));

/** Greedy wrap of a printed legend, so a full English name fits under a small knob. */
const wrap = (label: string, max = 11): string[] => {
  const lines: string[] = [];
  for (const word of label.split(' ')) {
    const last = lines[lines.length - 1];
    if (last !== undefined && `${last} ${word}`.length <= max) lines[lines.length - 1] = `${last} ${word}`;
    else lines.push(word);
  }
  return lines;
};

/* ── The content of the draft: an own kit of 48 pads ── */
interface DemoSound { name: string; source: 0 | 1; mode: 0 | 1 | 2 | 3; choke?: boolean; seconds: number; tempo?: number }
const s = (name: string, seconds: number, mode: 0 | 1 | 2 | 3 = 0, extra: Partial<DemoSound> = {}): DemoSound => ({ name, seconds, mode, source: 0, ...extra });
const synth = (name: string, mode: 0 | 1 | 2 | 3 = 1): DemoSound => ({ name, seconds: 0, mode, source: 1 });
const SOUNDS: readonly DemoSound[] = [
  // A Drums
  s('Kick Deep', 0.41), s('Kick Knock', 0.28), s('Snare Crack', 0.33), s('Rim Dry', 0.12), s('Hat Tight', 0.08, 0, { choke: true }), s('Hat Open', 0.52, 0, { choke: true }),
  s('Clap Yard', 0.3), s('Tom Low', 0.6), s('Shaker', 0.2), s('Cowbell', 0.25), s('Crash Dub', 2.4), s('Riddim Loop', 4, 3, { tempo: 120 }),
  // B Bass
  s('Sub Round', 0.9, 1), synth('Sub Growl'), s('Bass Pluck', 0.5, 1), s('Bass Slide', 0.8, 2), synth('Wobble', 2), s('Bass Stab', 0.3),
  s('Octave Hit', 0.35), s('Low Drone', 8, 3, { tempo: 120 }), synth('Reese', 2), s('Long Boom', 1.8), s('Bass Mute', 0.1), s('Bass Loop', 4, 3, { tempo: 120 }),
  // C Chords
  s('Skank Minor', 0.22, 1), s('Skank Major', 0.22, 1), s('Organ Bubble', 2, 3, { tempo: 120 }), s('Piano Chop', 0.4, 1), s('Rhodes Stab', 0.5, 1), s('Horn Hit', 0.7),
  synth('Strings Pad'), s('Guitar Chop', 0.2, 1), s('Clav Jab', 0.18, 1), s('Melodica', 1.1, 2), s('Brass Swell', 1.6), s('Chord Loop', 4, 3, { tempo: 120 }),
  // D Shots
  s('Air Horn', 1.3), synth('Siren Rise'), synth('Siren Fall'), synth('Laser', 0), s('Rewind', 1.9), s('Echo Shout', 0.8),
  s('Tape Stop', 1.2), s('Dub Splash', 2.2), s('Thunder', 3.1), s('Bell', 1.4), s('Riser', 4, 0, { tempo: 120 }),
  // more of the pack, not on a pad
  s('Kick Soft', 0.36), s('Snare Wood', 0.3), s('Hat Loose', 0.15), s('Bongo High', 0.2), s('Bongo Low', 0.3), s('Sub Square', 0.9),
  s('Organ Stab', 0.3), s('Horn Fall', 0.9), s('Dub Shout', 0.7), s('Vinyl Noise', 4, 3),
];
/** Draft names only: the plan (step 6) names the real synth presets. */
const SYNTH_PRESETS = ['Sub Bass', 'Growl Bass', 'Reese Bass', 'Pluck', 'Organ', 'Strings', 'Lead', 'Siren Rise', 'Siren Fall', 'Siren Wobble', 'Laser', 'Bell'];
const PUNCH = ['Stutter', 'Pitch Fall', 'Bit Reduction', 'Low Pass', 'High Pass', 'Main Effect', 'Beat Repeat', 'Tape Slow', 'Pan Sweep', 'Octave Shift', '', ''];
const NOTE_NAMES = ['C', 'C sharp', 'D', 'D sharp', 'E', 'F', 'F sharp', 'G', 'G sharp', 'A', 'A sharp', 'B'];
const SCALES: readonly (readonly number[])[] = [[0, 2, 4, 5, 7, 9, 11], [0, 2, 3, 5, 7, 8, 10], [0, 2, 4, 6, 7, 9, 11], [0, 3, 5, 7, 10], [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11]];
const EFFECT_KNOBS: readonly (readonly [string, string, string, string])[] = [
  ['delayTime', 'Time', 'delayFeedback', 'Feedback'], ['reverbSize', 'Size', 'reverbColour', 'Colour'], ['distortionDrive', 'Drive', 'distortionColour', 'Colour'],
  ['chorusRate', 'Rate', 'chorusFeedback', 'Feedback'], ['filterCutoff', 'Cutoff', 'filterResonance', 'Resonance'], ['compressorDrive', 'Drive', 'compressorSpeed', 'Speed'],
  ['phaserRate', 'Rate', 'phaserFeedback', 'Feedback'],
];
const GROUP_KEYS = UP_ROUGH_TING_PARAMS.group.slice(0, 12).map((p) => p.key);

/** Planned controls with no row in the parameter table yet. */
const row = (key: string, label: string, min: number, max: number, def: number, options?: readonly string[]): UpRoughTingParam => ({ key, label, min, max, def, unit: '', ...(options && { options }) });
const PLAN: readonly UpRoughTingParam[] = [
  row('scale', 'Scale', 0, 4, 3, ['Major', 'Minor', 'Lydian', 'Minor Pentatonic', 'Twelve Tone']),
  row('key', 'Key', 0, 11, 9, NOTE_NAMES),
  row('octave', 'Octave', -2, 2, 0),
  row('repeatRate', 'Rate', 0, 5, 3, ['Quarter', 'Eighth', 'Eighth Triplet', 'Sixteenth', 'Sixteenth Triplet', 'Thirty-second']),
  row('chopParts', 'Parts', 2, 12, 8),
  row('x', 'Knob X', 0, 255, 150),
  row('y', 'Knob Y', 0, 255, 90),
];
const SYNTH_PATCH = HYBRID_PARAMS[1];
const PATCH_TITLES: Record<string, string> = {
  voice: 'Voice', oscillator1: 'Oscillator 1', wavetable: 'Wavetable', oscillator2: 'Oscillator 2', phaseModulation: 'Phase modulation', unison: 'Unison', pitch: 'Pitch',
  filter: 'Filter', filterEnvelope: 'Filter envelope', drive: 'Drive', lfo: 'Low frequency oscillator', sends: 'Sends', amplitude: 'Amplitude envelope', vowel: 'Vowel',
};

/** A control by its id `<block>.<index>.<key>`: pad, group, master, synth (the table), patch (Hybrid voice), plan (planned). */
const rowOf = (id: string): UpRoughTingParam | undefined => {
  const [block, , key] = id.split('.');
  if (block === 'plan') return PLAN.find((p) => p.key === key);
  if (block === 'patch') {
    const p = SYNTH_PATCH.find((k) => k.key === key);
    return p && { key: p.key, label: p.label, min: p.min, max: p.max, def: p.def, unit: String(p.unit), ...(p.options && { options: p.options }) };
  }
  return UP_ROUGH_TING_PARAMS[block as UpRoughTingBlock]?.find((p) => p.key === key);
};
/** The one rule for a control that makes no sound yet: a small hollow ring at its top right (or at the title of a plate). */
const silent = (id: string): boolean => {
  const [block, , key] = id.split('.');
  return block === 'synth' || block === 'patch' || block === 'plan' || UP_ROUGH_TING_SILENT.has(`${block}.${key}`);
};
const valueText = (r: UpRoughTingParam, v: number): string => r.options?.[v - r.min] ?? String(v);

interface Desk { get: (id: string, fallback?: number) => number; set: (id: string, value: number) => void; touch: (text: string) => void }
const DeskContext = createContext<Desk>({ get: () => 0, set: () => {}, touch: () => {} });
const useDesk = (): Desk => useContext(DeskContext);

const seed = (): Record<string, number> => {
  const v: Record<string, number> = { 'master.0.effect': 1, 'master.0.volume': 210, 'master.0.duckSource': 1, 'master.0.duckTargets': 0b0110, 'master.0.delayFeedback': 170, 'master.0.masterDrive': 90 };
  for (let i = 0; i < 48; i++) {
    const sound = SOUNDS[i], empty = i === 47;
    v[`pad.${i}.sound`] = empty ? 0 : i + 1;
    if (empty) continue;
    v[`pad.${i}.playMode`] = sound.mode;
    v[`pad.${i}.source`] = sound.source;
    if (sound.choke) v[`pad.${i}.muteGroup`] = 1;
    if (sound.mode === 3) { v[`pad.${i}.timeMode`] = 2; v[`pad.${i}.bars`] = 2; }
  }
  [13, 16, 20, 30, 37, 38, 39].forEach((pad, n) => { v[`pad.${pad}.synthPreset`] = [2, 10, 3, 6, 8, 9, 11][n]; });
  [[200, 20], [230, 0], [190, 150], [220, 110]].forEach(([level, send], g) => { v[`group.${g}.level`] = level; v[`group.${g}.effectSend`] = send; });
  v['group.2.faderTarget'] = 5; v['group.3.faderTarget'] = 5; v['group.2.highPass'] = 60; v['group.1.lowPass'] = 170;
  v['pad.0.attack'] = 4; v['pad.0.release'] = 190; v['trim.0.b'] = 820; v['trim.11.a'] = 60;
  return v;
};

/* ── Drawn parts of the desk ── */
const Ring: React.FC<{ x: number; y: number }> = ({ x, y }) => (
  <circle cx={x} cy={y} r={2.6} fill="none" stroke={DARK} strokeWidth={1.2} opacity={0.75}><title>No sound yet</title></circle>
);

const Plate: React.FC<{ width: number; height: number; title?: string; quiet?: boolean; children: React.ReactNode }> = ({ width, height, title, quiet, children }) => (
  <svg width={width} height={height} viewBox={`0 0 ${width} ${height}`} className="shrink-0 block" role="group" aria-label={title}>
    <RealSurface width={width} height={height} rx={3} material="paint" color={WHITE} />
    {title && print(10, 17, title, { size: 11, weight: 500 })}
    {title && quiet && <Ring x={width - 10} y={13} />}
    {children}
  </svg>
);

const KeyCap: React.FC<{
  x: number; y: number; width: number; height?: number; text: string; label?: string; on?: boolean; quiet?: boolean;
  onPress?: () => void; onHold?: (down: boolean) => void; onMenu?: () => void;
}> = ({ x, y, width, height = 24, text, label = text, on = false, quiet, onPress, onHold, onMenu }) => (
  <g
    role="button" tabIndex={0} aria-label={label} aria-pressed={on} onClick={onPress}
    onPointerDown={onHold && (() => onHold(true))} onPointerUp={onHold && (() => onHold(false))}
    onPointerLeave={onHold && ((e) => { if (e.buttons) onHold(false); })}
    onContextMenu={onMenu && ((e) => { e.preventDefault(); onMenu(); })}
    onKeyDown={(e) => { if (!isPress(e) || e.repeat) return; e.preventDefault(); if (onHold) onHold(true); else onPress?.(); }}
    onKeyUp={onHold && ((e) => { if (isPress(e)) onHold(false); })}
    className="group text-accent-primary focus:outline-none" style={{ cursor: 'pointer', touchAction: 'none' }}
  >
    <title>{quiet ? `${label} (no sound yet)` : label}</title>
    <TingKey x={x - 2} y={y - 2} width={width + 4} height={height + 5} color={on ? ACCENT : KEY} />
    {print(x + width / 2, y + height / 2 + (quiet ? 5.5 : 3.5), text, { anchor: 'middle', color: on ? PALE : DARK })}
    {quiet && <circle cx={x + width - 5.5} cy={y + 5.5} r={2.2} fill="none" stroke={on ? PALE : DARK} strokeWidth={1.1} opacity={0.75} />}
    <rect x={x - 3} y={y - 3} width={width + 6} height={height + 6} rx={4} fill="none" stroke="currentColor" strokeWidth={2} className="opacity-0 group-focus-visible:opacity-100" />
  </g>
);

/** A knob of the desk: the table row gives name, range and steps; the legend is printed under it. */
const Dial: React.FC<{ id: string; cx: number; cy: number; r?: number; label?: string; look?: KnobLook; marked?: boolean; onLabel?: () => void; text?: (v: number) => string }> = ({ id, cx, cy, r = 12, label, look = KNOB_WHITE, marked, onLabel, text }) => {
  const d = useDesk();
  const p = rowOf(id);
  if (!p) return null;
  const span = p.max - p.min, v = d.get(id);
  const say = (value: number): string => text?.(value) ?? valueText(p, value);
  const lines = wrap(label ?? p.label);
  return (
    <g>
      <EurorackKnob
        cx={cx} cy={cy} radius={r} value={(v - p.min) / span} label={p.label} defaultValue={(p.def - p.min) / span} look={look}
        steps={p.options ? p.options.length : span <= 16 ? span + 1 : undefined}
        formatValue={(n) => say(Math.round(p.min + n * span))}
        onChange={(n) => { const next = Math.round(p.min + n * span); d.set(id, next); d.touch(`${p.label}  ${say(next)}`); }}
      />
      <g onClick={onLabel} style={onLabel && { cursor: 'pointer' }}>
        {onLabel && <rect x={cx - 22} y={cy + r + 2} width={44} height={lines.length * 11 + 3} fill="transparent"><title>Click: the fader of this group moves this control</title></rect>}
        {lines.map((line, i) => <text key={i} x={cx} y={cy + r + 12 + i * 11} fontSize={TEXT} textAnchor="middle" fill={marked ? ACCENT : DARK} fontWeight={marked ? 500 : undefined} style={{ pointerEvents: 'none' }}>{line}</text>)}
      </g>
      {marked && <RealLamp cx={cx - r - 3} cy={cy - r + 2} r={2.5} color={ACCENT} lit />}
      {silent(id) && <Ring x={cx + r + 3} y={cy - r + 2} />}
    </g>
  );
};

/** The fader of the front: a round cap of the case colour in a dark slot. */
const Slider: React.FC<{ x: number; top: number; bottom: number; value: number; onChange: (value: number) => void; label: string }> = ({ x, top, bottom, value, onChange, label }) => {
  const cap = 10, length = bottom - top, travel = length - cap * 2;
  const { shown, handlers } = usePanelDrag({ turn: value, onTurn: onChange, keyStep: 0.01, shiftStep: 0.1, travel: () => travel });
  const cy = bottom - cap - shown * travel;
  return (
    <g role="slider" tabIndex={0} aria-label={label} aria-orientation="vertical" aria-valuemin={0} aria-valuemax={1} aria-valuenow={shown} {...handlers}
      className="group text-accent-primary focus:outline-none" style={{ cursor: 'ns-resize', touchAction: 'none' }}>
      <title>{`${label}: ${Math.round(shown * 100)}%`}</title>
      <rect x={x - 16} y={top} width={32} height={length} fill="transparent" />
      <rect x={x - 4} y={top} width={8} height={length} rx={4} fill="#070708" />
      <line x1={x - 13} y1={(top + bottom) / 2} x2={x + 13} y2={(top + bottom) / 2} stroke={DARK} strokeWidth={0.75} />
      <TingFaderCap cx={x} cy={cy} r={cap} color={KEY} />
      <rect x={x - 19} y={top - 3} width={38} height={length + 6} rx={4} fill="none" stroke="currentColor" strokeWidth={2} className="opacity-0 group-focus-visible:opacity-100" />
    </g>
  );
};

/** A drawn curve under glass that takes a drag: (0..1 across, 0..1 down). */
const Plot: React.FC<{ x: number; y: number; width: number; height: number; title: string; onDrag: (fx: number, fy: number, first: boolean) => void; children: React.ReactNode }> = ({ x, y, width, height, title, onDrag, children }) => {
  const move = (e: React.PointerEvent<SVGRectElement>, first: boolean) => {
    const r = e.currentTarget.getBoundingClientRect();
    onDrag(clamp((e.clientX - r.left) / r.width), clamp((e.clientY - r.top) / r.height), first);
  };
  return (
    <g>
      <RealGlass x={x} y={y} width={width} height={height} tint={GLASS}>
        {print(x + 6, y + 13, title, { color: INK })}
        {children}
      </RealGlass>
      <rect x={x} y={y} width={width} height={height} fill="transparent" style={{ cursor: 'ew-resize', touchAction: 'none' }}
        onPointerDown={(e) => { e.currentTarget.setPointerCapture(e.pointerId); move(e, true); }} onPointerMove={(e) => { if (e.buttons) move(e, false); }}>
        <title>{`${title}: drag the handles`}</title>
      </rect>
    </g>
  );
};
const grip = (x: number, y: number) => <circle cx={x} cy={y} r={4} fill={ACCENT} stroke={PALE} strokeWidth={1.2} style={{ pointerEvents: 'none' }} />;

const SourceGlyph: React.FC<{ x: number; y: number; source: number }> = ({ x, y, source }) => (source === 1
  ? <path d={`M${x - 5} ${y} q2.5 -7 5 0 t5 0`} fill="none" stroke={DARK} strokeWidth={1.4} />
  : <g fill={DARK}><rect x={x - 5} y={y - 2} width={2} height={4} /><rect x={x - 1.5} y={y - 4.5} width={2} height={9} /><rect x={x + 2} y={y - 3} width={2} height={6} /></g>);
const MODE_PATHS = ['M-5 0H4M1 -3L4 0L1 3', 'M-5 -3V3M5 -3V3M-5 0H5', 'M-6 2q3 -7 6 0q3 -7 6 0', 'M3.5 0A3.5 3.5 0 1 1 0 -3.5M-0.5 -6L2.5 -3.5L-0.5 -1'];
const ModeGlyph: React.FC<{ x: number; y: number; mode: number }> = ({ x, y, mode }) => (
  <path d={MODE_PATHS[mode]} transform={`translate(${x} ${y})`} fill="none" stroke={DARK} strokeWidth={1.3} strokeLinecap="round" strokeLinejoin="round" />
);
const ChokeGlyph: React.FC<{ x: number; y: number }> = ({ x, y }) => <rect x={x - 3} y={y - 3} width={6} height={6} transform={`rotate(45 ${x} ${y})`} fill={DARK} />;

/* ── What plays in the draft: a one-drop riddim on a silent clock ── */
const PATTERN: Record<number, readonly number[]> = { 0: [0, 10], 3: [8], 4: [0, 2, 4, 6, 8, 10, 12, 14], 5: [15], 12: [0, 3, 8, 11], 24: [2, 6, 10, 14], 27: [6, 14] };
const LOOPS: Record<number, number> = { 11: 32, 26: 16 };

interface Shared {
  chosen: number; choose: (pad: number) => void; lit: readonly number[]; press: (pad: number, down: boolean) => void;
  tick: number; soundOf: (pad: number) => DemoSound | undefined; drop: (pad: number, sound: number) => void;
}

/* ── Plates ── */
const GroupPlate: React.FC<Shared & { group: number; width: number; padWidth: number }> = ({ group, width, padWidth: pw, chosen, choose, lit, press, tick, soundOf, drop }) => {
  const d = useDesk();
  const ph = 58, top = 32, strip = top + 4 * (ph + 6) + 4;
  const target = d.get(`group.${group}.faderTarget`);
  const targetId = `group.${group}.${GROUP_KEYS[target]}`, targetRow = rowOf(targetId);
  const perRow = (width - 52) / 4 >= 56 ? 4 : 3, cell = (width - 52) / perRow, knobRows = 12 / perRow;
  const sounding = lit.some((p) => Math.floor(p / 12) === group) || Object.keys(LOOPS).some((p) => Math.floor(Number(p) / 12) === group);
  const level = sounding ? 3 + Math.round(noise(tick + group * 7) * 3) : 0;
  const current = Math.floor(chosen / 12) === group;
  return (
    <Plate width={width} height={strip + 7 + knobRows * 45}>
      <g transform="translate(20 16)">{GROUP_GLYPHS[group]}</g>
      {print(38, 20, TING_GROUPS[group], { size: 11, weight: 500, color: current ? ACCENT : DARK })}
      {Array.from({ length: 6 }, (_, i) => <rect key={i} x={width - 62 + i * 9} y={11} width={6} height={9} rx={1} fill={i < level ? (i > 4 ? ACCENT : DARK) : DARK} opacity={i < level ? 1 : 0.15} />)}
      {TING_PAD_LABELS.map((padLabel, i) => {
        const pad = group * 12 + i, sound = soundOf(pad), x = 8 + (i % 3) * (pw + 5), y = top + Math.floor(i / 3) * (ph + 6);
        const source = d.get(`pad.${pad}.source`), mode = d.get(`pad.${pad}.playMode`), loop = LOOPS[pad];
        const name = sound ? (source === 1 && sound.source === 0 ? SYNTH_PRESETS[d.get(`pad.${pad}.synthPreset`) - 1] : sound.name) : 'Empty';
        return (
          <g key={pad} role="button" tabIndex={0} aria-label={`Pad ${padLabel}: ${name}`} aria-pressed={pad === chosen}
            onPointerDown={() => { choose(pad); press(pad, true); }} onPointerUp={() => press(pad, false)} onPointerLeave={(e) => { if (e.buttons) press(pad, false); }}
            onDoubleClick={() => d.touch('The browser shows this sound')}
            onContextMenu={(e) => { e.preventDefault(); d.touch('Menu: Copy, Paste, Swap, Clear'); }}
            onDragOver={(e) => e.preventDefault()} onDrop={(e) => { e.preventDefault(); const n = Number(e.dataTransfer.getData('text/plain')); if (n) drop(pad, n); }}
            onKeyDown={(e) => { if (isPress(e) && !e.repeat) { e.preventDefault(); choose(pad); press(pad, true); } }} onKeyUp={(e) => { if (isPress(e)) press(pad, false); }}
            className="group text-accent-primary focus:outline-none" style={{ cursor: 'pointer', touchAction: 'none' }}>
            <title>{`Pad ${padLabel}: ${name}${sound ? `, ${source === 1 ? 'synth (no sound yet)' : 'sample'}, plays ${UP_ROUGH_TING_PARAMS.pad[3].options?.[mode]}` : ''}`}</title>
            <RealKey x={x} y={y} width={pw} height={ph} color={KEY} well={WELL} lamp={ACCENT} lit={lit.includes(pad) || (loop !== undefined)} />
            {print(x + 4, y + 14, padLabel === 'Dot' ? '.' : padLabel === 'Enter' ? 'Ent' : padLabel, { opacity: 0.6 })}
            {print(x + pw / 2, y + 33, name, { anchor: 'middle', opacity: sound ? 1 : 0.45, weight: sound ? 500 : undefined })}
            {sound && <SourceGlyph x={x + 11} y={y + ph - 11} source={source} />}
            {sound && source === 1 && <circle cx={x + 22} cy={y + ph - 14} r={2.2} fill="none" stroke={DARK} strokeWidth={1.1} opacity={0.75} />}
            {sound && <ModeGlyph x={x + pw - 12} y={y + ph - 10} mode={mode} />}
            {sound && d.get(`pad.${pad}.muteGroup`) === 1 && <ChokeGlyph x={x + pw - 10} y={y + 11} />}
            {loop !== undefined && <>
              <rect x={x + 28} y={y + ph - 13} width={pw - 50} height={4} rx={2} fill={DARK} opacity={0.2} />
              <rect x={x + 28} y={y + ph - 13} width={(pw - 50) * ((tick % loop) / loop)} height={4} rx={2} fill={ACCENT} />
            </>}
            {pad === chosen && <rect x={x - 1.5} y={y - 1.5} width={pw + 3} height={ph + 3} rx={4} fill="none" stroke={ACCENT} strokeWidth={3} />}
            <rect x={x - 3} y={y - 3} width={pw + 6} height={ph + 6} rx={4} fill="none" stroke="currentColor" strokeWidth={2} className="opacity-0 group-focus-visible:opacity-100" />
          </g>
        );
      })}
      <line x1={8} y1={strip} x2={width - 8} y2={strip} stroke={DARK} strokeWidth={0.75} opacity={0.4} />
      {targetRow && <Slider x={24} top={strip + 10} bottom={strip + knobRows * 45 - 23} label={`Fader of ${TING_GROUPS[group]}: ${TING_FADER_TARGETS[target]}`}
        value={(d.get(targetId) - targetRow.min) / (targetRow.max - targetRow.min)}
        onChange={(n) => { const v = Math.round(targetRow.min + n * (targetRow.max - targetRow.min)); d.set(targetId, v); d.touch(`${TING_GROUPS[group]} ${targetRow.label}  ${v}`); }} />}
      {print(24, strip + knobRows * 45 - 5, 'Fader', { anchor: 'middle' })}
      {GROUP_KEYS.map((key, i) => (
        <Dial key={key} id={`group.${group}.${key}`} cx={48 + cell * (i % perRow) + cell / 2} cy={strip + 22 + Math.floor(i / perRow) * 45} r={10}
          look={key === 'effectSend' ? KNOB_ACCENT : key === 'level' ? KNOB_DARK : KNOB_WHITE} marked={i === target}
          label={key === 'effectSend' ? 'Send' : undefined}
          onLabel={() => { d.set(`group.${group}.faderTarget`, i); d.touch(`Fader of ${TING_GROUPS[group]}: ${TING_FADER_TARGETS[i]}`); }} />
      ))}
    </Plate>
  );
};

const BrandPlate: React.FC<{ width: number }> = ({ width }) => (
  <Plate width={width} height={150}>
    <UpRoughTingLogo x={8} y={3} width={30 * UP_ROUGH_TING_LOGO_RATIO} height={30} ink={DARK} accent={ACCENT} />
    {print(10, 41, 'Desktop view', { opacity: 0.7 })}
    <line x1={10} y1={50} x2={width - 10} y2={50} stroke={DARK} strokeWidth={0.75} opacity={0.4} />
    <SourceGlyph x={17} y={63} source={0} />{print(30, 67, 'Sample')}
    <SourceGlyph x={17} y={79} source={1} />{print(30, 83, 'Synth')}
    <ModeGlyph x={17} y={96} mode={3} />{print(30, 99, 'Loop')}
    <ChokeGlyph x={17} y={111} />{print(30, 115, 'Mute group')}
    <Ring x={17} y={127} />{print(30, 131, 'No sound yet')}
  </Plate>
);

const EffectPlate: React.FC<{ width: number }> = ({ width }) => {
  const d = useDesk();
  const kind = d.get('master.0.effect'), solo = d.get('master.0.effectSolo') === 1, kinds = UP_ROUGH_TING_PARAMS.master[2].options ?? [];
  const cw = (width - 16) / 7;
  return (
    <Plate width={width} height={150} title="Main effect">
      <KeyCap x={width - 118} y={5} width={50} height={18} text="Off" label="Main effect off" on={kind === 0} onPress={() => { d.set('master.0.effect', 0); d.touch('Main effect  Off'); }} />
      <KeyCap x={width - 60} y={5} width={50} height={18} text="Solo" label="Effect solo: hear only the effect" on={solo} quiet onPress={() => d.set('master.0.effectSolo', solo ? 0 : 1)} />
      {EFFECT_KNOBS.map(([a, aLabel, b, bLabel], i) => {
        const x = 8 + i * cw, on = kind === i + 1;
        return (
          <g key={a}>
            <KeyCap x={x + 1.5} y={28} width={cw - 3} height={26} text={kinds[i + 1]} on={on} quiet={i > 1} onPress={() => { d.set('master.0.effect', i + 1); d.touch(`Main effect  ${kinds[i + 1]}`); }} />
            <Dial id={`master.0.${a}`} cx={x + cw / 2} cy={72} r={10} label={aLabel} look={on ? KNOB_ACCENT : KNOB_WHITE} />
            <Dial id={`master.0.${b}`} cx={x + cw / 2} cy={116} r={10} label={bLabel} look={on ? KNOB_ACCENT : KNOB_WHITE} />
          </g>
        );
      })}
    </Plate>
  );
};

const OutputPlate: React.FC<{ width: number; padName: (pad: number) => string }> = ({ width, padName }) => {
  const d = useDesk();
  const targets = d.get('master.0.duckTargets'), step = Math.min(64, (width - 64) / 3), x0 = 8 + step / 2;
  return (
    <Plate width={width} height={150} title="Output">
      <Dial id="master.0.volume" cx={x0} cy={50} look={KNOB_DARK} />
      {print(x0 + step * 1.5, 30, 'Compressor', { anchor: 'middle', opacity: 0.7 })}
      <Dial id="master.0.masterDrive" cx={x0 + step} cy={50} label="Drive" />
      <Dial id="master.0.masterSpeed" cx={x0 + step * 2} cy={50} label="Speed" />
      {print(10, 92, 'Sidechain', { opacity: 0.7 })}
      <Dial id="master.0.duckSource" cx={x0} cy={112} r={10} label="Source" text={(v) => (v === 0 ? 'Off' : padName(v - 1))} />
      <Dial id="master.0.duckLength" cx={x0 + step} cy={112} r={10} label="Length" />
      <Dial id="master.0.duckShape" cx={x0 + step * 2} cy={112} r={10} label="Shape" />
      {print(width - 30, 92, 'Ducks', { anchor: 'middle', opacity: 0.7 })}
      {['A', 'B', 'C', 'D'].map((letter, g) => (
        <KeyCap key={letter} x={width - 52 + (g % 2) * 24} y={98 + Math.floor(g / 2) * 23} width={20} height={19} text={letter} label={`Sidechain ducks ${TING_GROUPS[g]}`}
          on={(targets & (1 << g)) !== 0} onPress={() => d.set('master.0.duckTargets', targets ^ (1 << g))} />
      ))}
    </Plate>
  );
};

const KeysPlate: React.FC<{ width: number; on: boolean; onToggle: () => void; padName: string }> = ({ width, on, onToggle, padName }) => {
  const d = useDesk();
  const [held, setHeld] = useState(-1);
  const scale = d.get('plan.0.scale'), key = d.get('plan.0.key'), octave = d.get('plan.0.octave');
  const tones = Array.from({ length: 12 }, (_, i) => key + SCALES[scale][i % SCALES[scale].length] + 12 * Math.floor(i / SCALES[scale].length));
  const left = 232, kw = (width - left - 10) / 21, WHITE_AT = [0, -1, 1, -1, 2, 3, -1, 4, -1, 5, -1, 6], BLACK_AFTER = [0, 0, 1, 1, 2, 3, 3, 4, 4, 5, 5, 6];
  const keyAt = (note: number) => {
    const o = Math.floor(note / 12), n = note % 12, black = WHITE_AT[n] < 0;
    return { black, x: left + (black ? (o * 7 + BLACK_AFTER[n] + 1) * kw - 4 : (o * 7 + WHITE_AT[n]) * kw) };
  };
  const notes = Array.from({ length: 36 }, (_, n) => n);
  const drawKey = (note: number) => {
    const { black, x } = keyAt(note), inScale = tones.includes(note), root = note % 12 === key, w = black ? 8 : kw - 1, h = black ? 36 : 60;
    return (
      <g key={note} role="button" aria-label={`${NOTE_NAMES[note % 12]} ${Math.floor(note / 12) + 1 + octave}`} style={{ cursor: 'pointer' }}
        onPointerDown={() => { setHeld(note); d.touch(`${padName}  ${NOTE_NAMES[note % 12]} ${Math.floor(note / 12) + 1 + octave}`); }} onPointerUp={() => setHeld(-1)} onPointerLeave={() => setHeld(-1)}>
        <title>{`${NOTE_NAMES[note % 12]}${inScale ? `: pad ${TING_PAD_LABELS[[9, 10, 11, 6, 7, 8, 3, 4, 5, 0, 1, 2][tones.indexOf(note)]]}` : ''}`}</title>
        <rect x={x} y={28} width={w} height={h} rx={1.5} fill={held === note ? ACCENT : black ? DARK : KEY} stroke={WELL} strokeWidth={0.75} />
        {inScale && <circle cx={x + w / 2} cy={28 + h - 8} r={black ? 2.5 : 3.2} fill={root ? ACCENT : black ? PALE : DARK} />}
      </g>
    );
  };
  return (
    <Plate width={width} height={120} title="Keys" quiet>
      <KeyCap x={10} y={30} width={56} height={28} text={on ? 'Keys on' : 'Keys off'} label="Keys: the chosen pad plays as notes over the twelve pads" on={on} onPress={onToggle} />
      <Dial id="plan.0.scale" cx={98} cy={44} r={11} />
      <Dial id="plan.0.key" cx={146} cy={44} r={11} />
      <Dial id="plan.0.octave" cx={194} cy={44} r={11} />
      {print(10, 96, padName, { weight: 500 })}
      {print(10, 109, `${NOTE_NAMES[key]} ${(rowOf('plan.0.scale')?.options?.[scale] ?? '').toLowerCase()}, octave ${octave}`)}
      <rect x={left - 3} y={25} width={21 * kw + 5} height={66} rx={2} fill={WELL} />
      {notes.filter((n) => !keyAt(n).black).map(drawKey)}
      {notes.filter((n) => keyAt(n).black).map(drawKey)}
      {print(left, 109, 'Dots: the tones of the twelve pads. Every key plays.', { opacity: 0.7 })}
    </Plate>
  );
};

const PunchPlate: React.FC<{ width: number }> = ({ width }) => {
  const d = useDesk();
  const [held, setHeld] = useState<readonly number[]>([]);
  const kw = (width - 20 - 25) / 6;
  return (
    <Plate width={width} height={120} title="Punch effects" quiet>
      {PUNCH.map((name, i) => {
        const x = 10 + (i % 6) * (kw + 5), y = 28 + Math.floor(i / 6) * 34;
        if (!name) return <g key={i}><TingKey x={x - 2} y={y - 2} width={kw + 4} height={33} color={KEY} />{print(x + kw / 2, y + 17.5, 'Empty', { anchor: 'middle', opacity: 0.45 })}<title>Empty: not described yet</title></g>;
        return <KeyCap key={i} x={x} y={y} width={kw} height={28} text={name} label={`${name}: hold, or right-click to keep it on`} on={held.includes(i)}
          onHold={(down) => { setHeld((h) => (down ? [...h, i] : h.filter((k) => k !== i))); if (down) d.touch(`Punch  ${name}`); }}
          onMenu={() => setHeld((h) => (h.includes(i) ? h.filter((k) => k !== i) : [...h, i]))} />;
      })}
      {print(10, 108, 'Hold a key to punch in. Right-click keeps it on.', { opacity: 0.7 })}
    </Plate>
  );
};

const ToolsPlate: React.FC<{ width: number; padName: string }> = ({ width, padName }) => {
  const d = useDesk();
  const [repeat, setRepeat] = useState(false);
  const [armed, setArmed] = useState('');
  const second = Math.max(168, width - 106);
  const arm = (what: string, say: string) => { setArmed((a) => (a === what ? '' : what)); d.touch(say); };
  return (
    <Plate width={width} height={120} title="Pad tools" quiet>
      <KeyCap x={10} y={30} width={92} height={26} text="Note Repeat" label="Note repeat: hold, then hold a pad" on={repeat} onHold={setRepeat} />
      <Dial id="plan.0.repeatRate" cx={130} cy={42} r={10} />
      <KeyCap x={second} y={30} width={96} height={26} text="Bounce to Pad" label={`Bounce ${padName} with its effect to a pad: then click the pad`} on={armed === 'bounce'} onPress={() => arm('bounce', 'Bounce: click a pad')} />
      <KeyCap x={10} y={78} width={92} height={26} text="Chop to Pads" label={`Chop ${padName} in equal parts onto the pads of its group`} on={armed === 'chop'} onPress={() => arm('chop', `Chop  ${d.get('plan.0.chopParts')} parts`)} />
      <Dial id="plan.0.chopParts" cx={130} cy={88} r={10} />
      {print(second, 88, 'A loop starts', { opacity: 0.7 })}
      {print(second, 100, 'at the next bar.', { opacity: 0.7 })}
    </Plate>
  );
};

/** The editor of the chosen pad. Source Sample: the wave with its handles. Source Synth: the whole voice. */
const EditorPlate: React.FC<Shared & { width: number }> = ({ width, chosen, soundOf, tick, lit }) => {
  const d = useDesk();
  const which = useRef(0);
  const sound = soundOf(chosen), group = Math.floor(chosen / 12), id = (key: string) => `pad.${chosen}.${key}`;
  const source = d.get(id('source')), preset = d.get(id('synthPreset'));
  const title = `Pad ${TING_GROUPS[group].slice(0, 1)} ${TING_PAD_LABELS[chosen % 12]}: ${sound ? (source === 1 && sound.source === 0 ? SYNTH_PRESETS[preset - 1] : sound.name) : 'Empty'}`;
  const sourceKeys = (
    <>
      {print(width - 150, 17, 'Source', { anchor: 'end', opacity: 0.7 })}
      <KeyCap x={width - 142} y={4} width={62} height={19} text="Sample" on={source === 0} onPress={() => d.set(id('source'), 0)} />
      <KeyCap x={width - 72} y={4} width={62} height={19} text="Synth" on={source === 1} quiet onPress={() => d.set(id('source'), 1)} />
    </>
  );
  const env = (x: number, y: number, w: number, h: number, a: number, dec: number, sus: number, r: number): { path: string; points: [number, number][] } => {
    const base = y + h - 8, top = y + 22, ax = x + 8 + a * w * 0.25, dx = ax + dec * w * 0.25, sy = top + (1 - sus) * (base - top), rx0 = x + w * 0.66, rx = rx0 + 4 + r * (w * 0.34 - 12);
    return { path: `M${x + 8} ${base}L${ax} ${top}L${dx} ${sy}L${rx0} ${sy}L${rx} ${base}`, points: [[ax, top], [dx, sy], [rx, base]] };
  };

  if (source === 1) {
    const patch = (key: string) => `patch.${preset}.${key}`, norm = (key: string) => { const p = rowOf(patch(key)); return p ? (d.get(patch(key)) - p.min) / (p.max - p.min) : 0; };
    const setNorm = (key: string, n: number) => { const p = rowOf(patch(key)); if (p) { const v = Math.round(p.min + clamp(n) * (p.max - p.min)); d.set(patch(key), v); d.touch(`${p.label}  ${valueText(p, v)}`); } };
    const sections: { title: string; ids: string[] }[] = [
      { title: `Pad ${TING_PAD_LABELS[chosen % 12]}`, ids: ['amplitude', 'pitch', 'pan', 'playMode', 'attack', 'release', 'rootNote', 'muteGroup'].map(id) },
      { title: 'Macro knobs', ids: [`plan.${preset}.x`, `plan.${preset}.y`, `synth.${preset}.knobX`, `synth.${preset}.knobY`] },
      { title: 'Pressure and age', ids: ['pressureToPitch', 'pressureToRate', 'pressureToCutoff', 'age'].map((k) => `synth.${preset}.${k}`) },
    ];
    for (const p of SYNTH_PATCH) {
      const name = PATCH_TITLES[p.group] ?? p.group, last = sections[sections.length - 1];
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
    const shape = (t: number): number => (wave === 0 ? 1 - 2 * t : wave === 1 ? (t < 0.5 ? 1 : -1) : wave === 2 ? 1 - 4 * Math.abs(t - 0.5) : wave === 4 ? noise(Math.floor(t * 40)) * 2 - 1 : Math.sin(t * Math.PI * 2));
    const wavePath = Array.from({ length: 81 }, (_, i) => `${i ? 'L' : 'M'}${gx(0) + 6 + (i / 80) * (gw - 12)} ${86 - shape((i / 40) % 1) * 26}`).join('');
    const fx = gx(1) + 6 + cutoff * (gw - 12), fy = 76 - resonance * 34;
    const adsr = env(gx(2), 28, gw, 94, norm('attack'), norm('decay'), norm('sustain'), norm('release'));
    return (
      <Plate width={width} height={top + rows * ch + 4} title={title}>
        {sourceKeys}
        {print(10, 40, 'Synth preset', { opacity: 0.7 })}<Ring x={82} y={36} />
        {SYNTH_PRESETS.map((name, i) => <KeyCap key={name} x={10 + (i % 6) * 82} y={48 + Math.floor(i / 6) * 32} width={77} height={26} text={name} on={preset === i + 1}
          onPress={() => { d.set(id('synthPreset'), i + 1); d.touch(`Synth preset  ${name}`); }} />)}
        <Plot x={gx(0)} y={28} width={gw} height={94} title="Oscillator" onDrag={() => {}}><path d={wavePath} fill="none" stroke={INK} strokeWidth={1.6} /></Plot>
        <Plot x={gx(1)} y={28} width={gw} height={94} title="Filter" onDrag={(x, y) => { setNorm('cutoff', x); setNorm('resonance', 1 - (y - 0.15) / 0.6); }}>
          <path d={`M${gx(1) + 6} 76H${fx - 14}Q${fx - 3} 76 ${fx} ${fy}Q${fx + 4} ${fy + 20} ${Math.min(gx(1) + gw - 4, fx + 30)} 116`} fill="none" stroke={INK} strokeWidth={1.6} />
          {grip(fx, fy)}
        </Plot>
        <Plot x={gx(2)} y={28} width={gw} height={94} title="Amplitude envelope" onDrag={(x, _y, first) => {
          if (first) which.current = x < 0.3 ? 0 : x < 0.6 ? 1 : 2;
          if (which.current === 0) setNorm('attack', x / 0.25); else if (which.current === 1) setNorm('decay', (x - 0.25 * norm('attack')) / 0.25); else setNorm('release', (x - 0.68) / 0.3);
        }}>
          <path d={adsr.path} fill="none" stroke={INK} strokeWidth={1.6} />{adsr.points.map(([x, y], i) => <React.Fragment key={i}>{grip(x, y)}</React.Fragment>)}
        </Plot>
        {placed.map(({ knob, heading, length, at: n }) => {
          const col = n % columns, x = 8 + col * cw, y = top + Math.floor(n / columns) * ch, run = Math.min(length, columns - col);
          return (
            <g key={knob}>
              {heading && <>{print(x + 4, y + 10, heading, { weight: 500 })}<line x1={x + 4} y1={y + 14} x2={x + run * cw - 6} y2={y + 14} stroke={DARK} strokeWidth={0.75} opacity={0.4} /></>}
              <Dial id={knob} cx={x + cw / 2} cy={y + 31} r={10} look={knob.startsWith('plan.') ? KNOB_ACCENT : KNOB_WHITE} />
            </g>
          );
        })}
      </Plate>
    );
  }

  const wg = width - 592, timeKey = wg >= 440 ? 57 : 47, gx = wg + 24, fx = gx + 184, px = fx + 184;
  const a = d.get(`trim.${chosen}.a`, 0) / 1000, b = d.get(`trim.${chosen}.b`, 1000) / 1000;
  const bars = Math.floor((wg - 8) / 3), loop = d.get(id('playMode')) === 3, slices = d.get(id('slices'));
  const running = LOOPS[chosen] !== undefined ? (tick % LOOPS[chosen]) / LOOPS[chosen] : lit.includes(chosen) ? 0.1 : -1;
  const attack = d.get(id('attack')) / 255, release = d.get(id('release')) / 255;
  const padEnv = env(gx, 28, 170, 118, attack, 0, 1, release);
  const lp = d.get(`group.${group}.lowPass`) / 255, hp = d.get(`group.${group}.highPass`) / 255;
  const fl = fx + 8 + hp * 150, fr = fx + 8 + lp * 154;
  const modes = UP_ROUGH_TING_PARAMS.pad[3].options ?? [], times = UP_ROUGH_TING_PARAMS.pad[9].options ?? [];
  return (
    <Plate width={width} height={214} title={title}>
      {sourceKeys}
      <Plot x={10} y={28} width={wg} height={118} title={sound ? `${(sound.seconds * (b - a)).toFixed(3)} seconds${sound.tempo ? `, ${sound.tempo} BPM` : ''}` : 'Drop a sound here'}
        onDrag={(x, _y, first) => {
          if (first) which.current = Math.abs(x - a) <= Math.abs(x - b) ? 0 : 1;
          if (which.current === 0) d.set(`trim.${chosen}.a`, Math.round(Math.min(x, b - 0.02) * 1000)); else d.set(`trim.${chosen}.b`, Math.round(Math.max(x, a + 0.02) * 1000));
          d.touch(which.current === 0 ? 'Trim Start' : 'Trim Length');
        }}>
        {sound && Array.from({ length: bars }, (_, i) => {
          const t = i / bars, n = noise(chosen * 131 + i);
          const amp = loop ? (0.25 + 0.7 * n) * (0.45 + 0.55 * Math.abs(Math.sin(t * Math.PI * 8))) : Math.exp(-t * (2.5 + (chosen % 5))) * (0.35 + 0.65 * n);
          return <rect key={i} x={14 + i * 3} y={92 - amp * 44} width={2} height={Math.max(1, amp * 88)} fill={INK} />;
        })}
        {slices > 0 && Array.from({ length: slices - 1 }, (_, i) => { const x = 10 + (a + ((i + 1) / slices) * (b - a)) * wg; return <line key={i} x1={x} y1={50} x2={x} y2={134} stroke={INK} strokeWidth={0.75} opacity={0.6} />; })}
        <rect x={10} y={28} width={a * wg} height={118} fill={INK} opacity={0.4} />
        <rect x={10 + b * wg} y={28} width={(1 - b) * wg} height={118} fill={INK} opacity={0.4} />
        {[a, b].map((f, i) => <g key={i} style={{ pointerEvents: 'none' }}><rect x={10 + f * wg - 1} y={28} width={2} height={118} fill={ACCENT} /><path d={`M${10 + f * wg} 146l${i ? -9 : 9} 0l${i ? 9 : -9} -11z`} fill={ACCENT} /></g>)}
        {running >= 0 && <rect x={10 + (a + running * (b - a)) * wg} y={28} width={1.5} height={118} fill={PALE} />}
      </Plot>
      {print(10, 163, 'Time mode', { opacity: 0.7 })}<Ring x={70} y={159} />
      {times.map((name, i) => <KeyCap key={name} x={10 + i * (timeKey + 5)} y={170} width={timeKey} text={name} on={d.get(id('timeMode')) === i} onPress={() => d.set(id('timeMode'), i)} />)}
      {['sampleTempo', 'bars', 'slices'].map((key, i) => <Dial key={key} id={id(key)} cx={4 * (timeKey + 5) + 44 + i * 52} cy={168} r={10} />)}

      <Plot x={gx} y={28} width={170} height={118} title="Envelope" onDrag={(x, _y, first) => {
        if (first) which.current = x < 0.5 ? 0 : 1;
        if (which.current === 0) d.set(id('attack'), Math.round(clamp(x / 0.25) * 255)); else d.set(id('release'), Math.round(clamp((x - 0.68) / 0.3) * 255));
        d.touch(which.current === 0 ? 'Attack' : 'Release');
      }}>
        <path d={padEnv.path} fill="none" stroke={INK} strokeWidth={1.6} />{grip(...padEnv.points[0])}{grip(...padEnv.points[2])}
      </Plot>
      {['attack', 'release', 'amplitude'].map((key, i) => <Dial key={key} id={id(key)} cx={gx + 30 + i * 55} cy={168} r={10} look={key === 'amplitude' ? KNOB_DARK : KNOB_WHITE} />)}

      <Plot x={fx} y={28} width={170} height={118} title={`Filter of ${TING_GROUPS[group]}`} onDrag={(x, _y, first) => {
        if (first) which.current = Math.abs(x - hp) <= Math.abs(x - lp) ? 0 : 1;
        d.set(`group.${group}.${which.current === 0 ? 'highPass' : 'lowPass'}`, Math.round(x * 255)); d.touch(which.current === 0 ? 'High Pass' : 'Low Pass');
      }}>
        <path d={`M${fx + 4} 136L${Math.max(fx + 4, fl - 16)} 136Q${fl - 4} 136 ${fl} 80H${fr}Q${fr + 4} 136 ${Math.min(fx + 166, fr + 16)} 136`} fill="none" stroke={INK} strokeWidth={1.6} />
        {grip(fl, 80)}{grip(fr, 80)}
      </Plot>
      <Ring x={fx + 160} y={38} />
      {['pitch', 'pan', 'rootNote'].map((key, i) => <Dial key={key} id={id(key)} cx={fx + 30 + i * 55} cy={168} r={10} />)}

      {print(px, 40, 'Play mode', { opacity: 0.7 })}
      {modes.map((name, i) => <KeyCap key={name} x={px + (i % 2) * 84} y={48 + Math.floor(i / 2) * 32} width={79} height={26} text={name} on={d.get(id('playMode')) === i} onPress={() => d.set(id('playMode'), i)} />)}
      <KeyCap x={px} y={126} width={79} height={26} text="Mute Group" label="Mute group: the pads of this group with the mark cut each other" on={d.get(id('muteGroup')) === 1} onPress={() => d.set(id('muteGroup'), d.get(id('muteGroup')) ? 0 : 1)} />
      <Dial id={id('synthPreset')} cx={px + 124} cy={134} r={10} text={(v) => SYNTH_PRESETS[v - 1]} />
    </Plate>
  );
};

/* ── The browser at the side: app tokens, the same sounds the list of the hardware view shows ── */
const Browser: React.FC<{ width: number | string; current: number; chosenName: string; onAssign: (sound: number) => void }> = ({ width, current, chosenName, onAssign }) => {
  const [find, setFind] = useState('');
  const shown = SOUNDS.map((sound, i) => ({ sound, number: i + 1 })).filter(({ sound }) => sound.source === 0 && sound.name.toLowerCase().includes(find.toLowerCase()));
  return (
    <div className="flex flex-col min-h-0 rounded border border-dark-border bg-dark-bgSecondary" style={{ width, maxHeight: 640 }}>
      <div className="p-2 flex flex-col gap-1.5 border-b border-dark-border">
        <div className="text-[11px] font-medium text-text-primary">Sounds of Yard Kit</div>
        <input className={`${INPUT_CLASS} w-full`} placeholder="Find a sound" value={find} onChange={(e) => setFind(e.target.value)} aria-label="Find a sound" />
        <div className="text-[10px] text-text-muted">Click to hear. Double-click or drag onto a pad: now {chosenName}.</div>
      </div>
      <div role="listbox" aria-label="Sounds" className="overflow-y-auto min-h-0 flex flex-wrap content-start">
        {shown.map(({ sound, number }) => (
          <div key={number} role="option" aria-selected={number === current} tabIndex={0} draggable
            onDragStart={(e) => e.dataTransfer.setData('text/plain', String(number))} onDoubleClick={() => onAssign(number)}
            onKeyDown={(e) => { if (e.key === 'Enter') onAssign(number); }}
            className={`flex items-center gap-2 px-2 h-6 text-[11px] cursor-pointer focus:outline-none focus:ring-1 focus:ring-accent-primary ${number === current ? 'bg-dark-bgActive text-text-primary' : 'text-text-secondary hover:bg-dark-bgHover'}`}
            style={{ width: typeof width === 'number' ? '100%' : 240 }}>
            <span className="font-mono text-text-muted w-6 text-right">{number}</span>
            <span className="flex-1 whitespace-nowrap">{sound.name}</span>
            {sound.mode === 3 && <span className="text-[10px] text-text-muted">Loop</span>}
            <span className="font-mono text-[10px] text-text-muted w-9 text-right">{sound.seconds.toFixed(2)}</span>
          </div>
        ))}
      </div>
    </div>
  );
};

type View = 'desktop' | 'hardware';
type WidthChoice = 'fit' | '1600' | '1200';

const UpRoughTingDesktopDraft: React.FC = () => {
  const [view, setView] = useState<View>('desktop');
  const [widthChoice, setWidthChoice] = useState<WidthChoice>(() => {
    const asked = new URLSearchParams(window.location.search).get('width');
    return asked === '1600' || asked === '1200' ? asked : 'fit';
  });
  const [values, setValues] = useState<Record<string, number>>(seed);
  const [chosen, setChosen] = useState(() => Number(new URLSearchParams(window.location.search).get('pad') ?? 0) || 0);
  const [pressed, setPressed] = useState<readonly number[]>([]);
  const [touched, setTouched] = useState('Turn a control: its value shows here');
  const [keys, setKeys] = useState(false);
  const [mode, setMode] = useState<TingMode>('sound');
  const [voice, setVoice] = useState({ preset: 0, slot: 1, playing: false, microphone: false, shaking: false, level: 1, handle: 0 });
  const [voiceConfig, setVoiceConfig] = useState<UpRoughTingConfig>({});
  const [measured, setMeasured] = useState(1300);
  const host = useRef<HTMLDivElement>(null);
  const tick = useDemoTick(true, 125);

  useEffect(() => {
    const el = host.current;
    if (!el) return;
    const observer = new ResizeObserver(([entry]) => setMeasured(Math.floor(entry.contentRect.width)));
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  const desk: Desk = {
    get: (id, fallback) => values[id] ?? rowOf(id)?.def ?? fallback ?? 0,
    set: (id, value) => setValues((v) => ({ ...v, [id]: value })),
    touch: setTouched,
  };
  const soundOf = (pad: number): DemoSound | undefined => SOUNDS[desk.get(`pad.${pad}.sound`) - 1];
  const padName = (pad: number): string => soundOf(pad)?.name ?? 'Empty';
  const step = tick % 16;
  const lit = [...pressed, ...Object.entries(PATTERN).filter(([, steps]) => steps.includes(step)).map(([pad]) => Number(pad))];
  const group = Math.floor(chosen / 12);
  const shared: Shared = {
    chosen, choose: setChosen, lit, tick, soundOf,
    press: (pad, down) => setPressed((p) => (down ? [...p, pad] : p.filter((k) => k !== pad))),
    drop: (pad, sound) => { desk.set(`pad.${pad}.sound`, sound); setChosen(pad); setTouched(`Pad ${TING_PAD_LABELS[pad % 12]}  ${SOUNDS[sound - 1].name}`); },
  };
  const target = desk.get(`group.${group}.faderTarget`), targetId = `group.${group}.${GROUP_KEYS[target]}`, targetRow = rowOf(targetId);
  const kinds = UP_ROUGH_TING_PARAMS.master[2].options ?? [];
  const display = {
    lines: [
      `${TING_GROUPS[group]}  pad ${TING_PAD_LABELS[chosen % 12]}  ${padName(chosen)}`, touched,
      `Fader ${TING_FADER_TARGETS[target]}   Effect ${kinds[desk.get('master.0.effect')]}`, `Playing${keys ? '   Keys' : ''}`,
    ],
    readout: String(desk.get(`pad.${chosen}.sound`)), readoutKind: 'Sound' as const, page: 0, pages: 1,
    groupLevels: [], groupSounding: [], loaded: true, noSoundYet: desk.get(`pad.${chosen}.source`) === 1,
  };
  const litInGroup = lit.filter((p) => Math.floor(p / 12) === group).map((p) => p % 12);
  const voiceProps = {
    ...voice, onPreset: () => setVoice((v) => ({ ...v, preset: (v.preset + 1) % 5 })), onSlot: () => setVoice((v) => ({ ...v, slot: (v.slot % 4) + 1 })),
    onPlay: (playing: boolean) => setVoice((v) => ({ ...v, playing })), onMicrophone: () => setVoice((v) => ({ ...v, microphone: !v.microphone })),
    onShake: (shaking: boolean) => setVoice((v) => ({ ...v, shaking })), onLevel: (level: number) => setVoice((v) => ({ ...v, level })), onHandle: (handle: number) => setVoice((v) => ({ ...v, handle })),
  };
  const voiceEditor = (
    <div className="rounded border border-dark-border bg-dark-bgSecondary p-2 min-w-0 flex-1">
      <div className="text-[11px] font-medium text-text-primary mb-1">Voice section</div>
      <UpRoughTingVoiceEditor config={voiceConfig} change={(edit) => setVoiceConfig((now) => edit(now))} />
    </div>
  );

  // the layout follows the width of the view, never the window
  const cw = widthChoice === 'fit' ? measured : Number(widthChoice);
  const side = cw >= 1500 ? 250 : cw >= 1150 ? 196 : 0;
  const W = cw - (side ? side + 10 : 0) - 28;
  const wide = W >= 1290;
  const columns = W >= 900 ? 4 : 2, bw = Math.floor((W - (columns - 1) * 8) / columns), pw = Math.floor((bw - 26) / 3);
  const effect = <EffectPlate width={wide ? 452 : Math.min(W, 460)} />;
  const hardwareVolume = desk.get('master.0.volume') / 255;

  return (
    <DeskContext.Provider value={desk}>
      <div ref={host} className="w-full min-w-0">
        <svg width={0} height={0} className="absolute" aria-hidden="true"><RealDefs /></svg>
        <div className="flex flex-wrap items-center gap-3 mb-2">
          <TabStrip<View> ariaLabel="View of Up Rough Ting" active={view} onChange={setView} tabs={[{ id: 'desktop', label: 'Desktop view' }, { id: 'hardware', label: 'Hardware view' }]} />
          <TabStrip<WidthChoice> ariaLabel="Width of the draft" active={widthChoice} onChange={setWidthChoice} tabs={[{ id: 'fit', label: 'Fit the window' }, { id: '1600', label: '1600 wide' }, { id: '1200', label: '1200 wide' }]} />
          <span className="text-[10px] text-text-muted">The width choice belongs to the draft only. Both views show one state: change a control, switch the view.</span>
        </div>

        {view === 'hardware' ? (
          <UpRoughTingHardware
            group={group} mode={mode} faderTarget={target} choosingTarget={false} keys={keys} fine={false} recording={false} playing volume={hardwareVolume}
            x={desk.get(`pad.${chosen}.amplitude`) / 200} y={(desk.get(`pad.${chosen}.pitch`) + 1200) / 2400}
            fader={targetRow ? (desk.get(targetId) - targetRow.min) / (targetRow.max - targetRow.min) : 0}
            litPads={litInGroup} chosenPad={chosen % 12} display={display}
            onGroup={(g) => setChosen(g * 12 + (chosen % 12))} onMode={setMode} onPad={(pad, down) => { setChosen(group * 12 + pad); shared.press(group * 12 + pad, down); }}
            onFaderTarget={(t) => desk.set(`group.${group}.faderTarget`, t)} onChoosingTarget={() => {}} onKeys={setKeys} onFine={() => {}} onRecord={() => {}} onPlay={() => {}}
            onStep={(direction) => desk.set(`pad.${chosen}.sound`, Math.max(1, Math.min(SOUNDS.length, desk.get(`pad.${chosen}.sound`) + direction)))}
            onVolume={(v) => desk.set('master.0.volume', Math.round(v * 255))}
            onX={(v) => desk.set(`pad.${chosen}.amplitude`, Math.round(v * 200))} onY={(v) => desk.set(`pad.${chosen}.pitch`, Math.round(v * 2400 - 1200))}
            onFader={(v) => { if (targetRow) desk.set(targetId, Math.round(targetRow.min + v * (targetRow.max - targetRow.min))); }}
            voice={voiceProps}
          >
            {voiceEditor}
          </UpRoughTingHardware>
        ) : (
          <div data-drawn-picture className="flex flex-col gap-2.5" style={{ width: cw, fontFamily: 'Inter, sans-serif', textTransform: 'none', '--theme-font-sans': 'Inter' } as React.CSSProperties}>
            <div className="flex items-start gap-2.5">
              {side > 0 && (
                <div className="flex flex-col gap-2.5 shrink-0" style={{ width: side }}>
                  <Browser width={side} current={desk.get(`pad.${chosen}.sound`)} chosenName={`pad ${TING_PAD_LABELS[chosen % 12]} of ${TING_GROUPS[group]}`} onAssign={(n) => shared.drop(chosen, n)} />
                  {side >= 250 && <UpRoughTingVoiceFront {...voiceProps} />}
                </div>
              )}
              <div className="flex flex-col gap-2 p-3.5 rounded-lg" style={{ width: W + 28, background: CASE, boxShadow: 'inset 0 1px 0 rgba(255,255,255,0.7), inset 0 -3px 0 rgba(0,0,0,0.14), 0 2px 6px rgba(0,0,0,0.45)' }}>
                <div className="flex flex-wrap gap-2">
                  <BrandPlate width={112} />
                  <svg width={526} height={150} viewBox="0 0 526 150" className="shrink-0 block" role="status" aria-label="Display">
                    <rect width={526} height={150} rx={3} fill="#1d1d1b" />
                    <RealGlass x={6} y={4} width={514} height={142} tint={GLASS}>
                      <UpRoughTingDisplay x={6} y={4} {...display} group={group} modes={[]} mode="" litPads={litInGroup} chosenPad={chosen % 12} recording={false} playing keys={keys} fine={false} choosingTarget={false} />
                    </RealGlass>
                  </svg>
                  {wide && effect}
                  <OutputPlate width={wide ? W - 112 - 526 - 452 - 24 : Math.max(208, W - 112 - 526 - 16)} padName={padName} />
                </div>
                <div className="flex flex-wrap gap-2">
                  {[0, 1, 2, 3].map((g) => <GroupPlate key={g} {...shared} group={g} width={bw} padWidth={pw} />)}
                </div>
                {wide ? (
                  <div className="flex flex-wrap gap-2">
                    <KeysPlate width={W - 500 - 270 - 16} on={keys} onToggle={() => setKeys((on) => !on)} padName={padName(chosen)} />
                    <PunchPlate width={500} />
                    <ToolsPlate width={270} padName={padName(chosen)} />
                  </div>
                ) : (
                  <>
                    <div className="flex flex-wrap gap-2">
                      {effect}
                      <KeysPlate width={Math.max(440, W - 460 - 8)} on={keys} onToggle={() => setKeys((on) => !on)} padName={padName(chosen)} />
                    </div>
                    <div className="flex flex-wrap gap-2">
                      <PunchPlate width={Math.max(500, W - 300 - 8)} />
                      <ToolsPlate width={300} padName={padName(chosen)} />
                    </div>
                  </>
                )}
                <EditorPlate {...shared} width={W} />
              </div>
            </div>
            {side === 0 && <Browser width="100%" current={desk.get(`pad.${chosen}.sound`)} chosenName={`pad ${TING_PAD_LABELS[chosen % 12]} of ${TING_GROUPS[group]}`} onAssign={(n) => shared.drop(chosen, n)} />}
            <div className="flex items-start gap-2.5">
              {side < 250 && <UpRoughTingVoiceFront {...voiceProps} />}
              {voiceEditor}
            </div>
          </div>
        )}
      </div>
    </DeskContext.Provider>
  );
};

export default UpRoughTingDesktopDraft;
