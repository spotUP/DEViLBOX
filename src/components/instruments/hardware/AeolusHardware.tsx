/**
 * AeolusHardware.tsx - drawn console for the Aeolus pipe organ (aeolus-wasm). Aeolus itself has no hardware: its
 * window is rows of stop buttons, one row per division, with the tremulant beside them, and separate windows for the
 * audio section and the tuning. Drawn here as an organ console: a jamb of tilting stop tabs grouped by division, a
 * row of knobs for expression, tremulant, reverb, audio and tuning, and one manual of 61 keys (the engine plays
 * MIDI 36 to 96). No maker's logo. All 32 engine parameters (AEOLUS_ENGINE_PARAM); the couplers and the wind pressure
 * have no engine parameter and are not drawn (thoughts/shared/research/aeolus-parameter-audit-2026-12-27.md).
 * Ranges and value texts come from the knob page's layout (AEOLUS_LAYOUT); values are stored in instrument.aeolus.
 */
import React from 'react';
import { AEOLUS_LAYOUT } from '@constants/synthLayouts/aeolus';
import { DEFAULT_AEOLUS } from '@engine/aeolus/AeolusSynth';
import { AEOLUS_STOPS, AEOLUS_TEMPERAMENTS, type AeolusStop } from '@engine/aeolus/aeolusStops';
import { MODULE_PANEL_HOST, ModulePanel } from './eurorack/ModulePanel';
import { KeyBed, PanelRow, layoutKnob, rowWidth, type KeyboardPanelProps, type KnobControl, type PanelGroup } from './keyboardPanelParts';
import { RealDefs, RealLamp, RealSurface, realKnob } from './realParts';

export interface StopTab { key: string; name: string; default: number }
export interface StopDivision { title: string; step: number; tabs: StopTab[] }

const tabs = (division: string, stops: readonly AeolusStop[]): StopTab[] =>
  stops.map(({ key, name, on }) => ({ key, name: `${division} ${name}`, default: on }));

/** The stop jamb, left to right. `step` is the width a tab takes: the pedal names are the longest. */
export const AEOLUS_DIVISIONS: StopDivision[] = [
  { title: 'Great', step: 64, tabs: tabs('Great', AEOLUS_STOPS.great) },
  { title: 'Swell', step: 76, tabs: tabs('Swell', AEOLUS_STOPS.swell) },
  { title: 'Pedal', step: 84, tabs: tabs('Pedal', AEOLUS_STOPS.pedal) },
  { title: 'Tremulant', step: 76, tabs: [{ key: 'tremulantOn', name: 'Tremulant On', default: DEFAULT_AEOLUS.tremulantOn ?? 0 }] },
];

const knob = (key: string, name: string, label: string): KnobControl => layoutKnob(AEOLUS_LAYOUT, DEFAULT_AEOLUS, key, name, label);

export const AEOLUS_KNOBS: PanelGroup[] = [
  { title: 'Great', controls: [knob('greatExpression', 'Great Expression', 'Expression')] },
  { title: 'Swell', controls: [knob('swellExpression', 'Swell Expression', 'Expression')] },
  { title: 'Pedal', controls: [knob('pedalExpression', 'Pedal Expression', 'Expression')] },
  { title: 'Tremulant', controls: [knob('tremulantSpeed', 'Tremulant Speed', 'Speed'), knob('tremulantDepth', 'Tremulant Depth', 'Depth')] },
  {
    title: 'Reverb',
    controls: [
      knob('reverbAmount', 'Reverb Amount', 'Amount'), knob('reverbDelay', 'Reverb Delay', 'Delay'), knob('reverbSize', 'Reverb Time', 'Time'),
      knob('reverbBassTime', 'Reverb Bass Time', 'Bass'), knob('reverbTrebleTime', 'Reverb Treble Time', 'Treble'),
    ],
  },
  {
    title: 'Audio',
    controls: [
      knob('azimuth', 'Position', 'Position'), knob('stereoWidth', 'Stereo Width', 'Width'),
      knob('directLevel', 'Direct Sound', 'Direct'), knob('reflectLevel', 'Reflections', 'Reflections'),
    ],
  },
  {
    title: 'Instrument',
    controls: [
      knob('tuning', 'Tuning', 'Tuning'),
      { kind: 'knob', key: 'temperament', name: 'Temperament', label: 'Temperament', min: 0, max: AEOLUS_TEMPERAMENTS.length - 1, options: AEOLUS_TEMPERAMENTS, default: DEFAULT_AEOLUS.temperament ?? 5 },
      knob('volume', 'Volume', 'Volume'),
    ],
  },
];

/** Every stored key the console holds. */
export const aeolusConsoleKeys = (): string[] => [...AEOLUS_DIVISIONS.flatMap((d) => d.tabs), ...AEOLUS_KNOBS.flatMap((g) => g.controls)].map((c) => c.key);

const WIDTH = 1200;
const HEIGHT = 494;
const KNOB_STEP = 58;
const GAP = 18;
const KNOB = realKnob();
const CREAM = '#e9dfc4';
const IVORY = '#efe8d4';
const INK = '#2a2018';
const TAB_TOP = 96;
const TAB_HEIGHT = 84;

/** A tilting stop tab: the name engraved on it in two lines (name, then footage or rank count), a lamp when it is on. */
const Tab: React.FC<{ tab: StopTab; x: number; width: number; on: boolean; onFlip: () => void }> = ({ tab, x, width, on, onFlip }) => {
  const print = tab.name.replace(/^(Great|Swell|Pedal) /, '');
  const cut = print.lastIndexOf(' ');
  const lines = tab.key === 'tremulantOn' ? ['Tremulant'] : [print.slice(0, cut), print.slice(cut + 1)];
  return (
    <g
      transform={`translate(${x} ${TAB_TOP + (on ? 4 : 0)})`} role="button" tabIndex={0} aria-label={tab.name} aria-pressed={on}
      onClick={onFlip} onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); onFlip(); } }}
      style={{ cursor: 'pointer' }}
    >
      <title>{`${tab.name}: ${on ? 'On' : 'Off'}`}</title>
      <RealSurface x={2} y={0} width={width - 4} height={TAB_HEIGHT} rx={5} material="plastic" color={on ? '#fbf6e6' : IVORY} />
      {/* the tilt: a drawn stop shows its lower edge */}
      {on && <rect x={2} y={TAB_HEIGHT - 6} width={width - 4} height={6} rx={3} fill="#000" opacity={0.28} />}
      <RealLamp cx={width / 2} cy={13} r={4} lit={on} />
      {lines.map((line, i) => (
        <text key={line} x={width / 2} y={40 + i * 18} fontSize={11} textAnchor="middle" fill={INK} style={{ pointerEvents: 'none' }}>{line}</text>
      ))}
    </g>
  );
};

export const AeolusHardware: React.FC<KeyboardPanelProps> = ({ parameters, onParamChange, instrumentId }) => {
  const jambWidth = AEOLUS_DIVISIONS.reduce((w, d) => w + d.step * d.tabs.length, 0) + GAP * (AEOLUS_DIVISIONS.length - 1);
  const lefts = AEOLUS_DIVISIONS.map((_, i) => (WIDTH - jambWidth) / 2 + AEOLUS_DIVISIONS.slice(0, i).reduce((w, d) => w + d.step * d.tabs.length + GAP, 0));
  return (
    <div className={`${MODULE_PANEL_HOST} w-full p-2`}>
      <ModulePanel bare fill width={WIDTH} height={HEIGHT} title="Pipe Organ">
        <RealDefs />
        {/* the oak case, with the music-desk rail on top */}
        <g data-wood-case>
          <RealSurface width={WIDTH} height={HEIGHT} rx={8} material="wood" color="#5d4126" />
          <RealSurface width={WIDTH} height={52} rx={8} material="wood" color="#6b4b2c" />
        </g>
        <text x={36} y={36} fontSize={22} fill={CREAM}>Pipe Organ</text>
        <text x={WIDTH - 36} y={34} fontSize={12} textAnchor="end" fill={CREAM} opacity={0.8}>Aeolus: three divisions, fourteen stops</text>
        {/* the stop jamb */}
        <RealSurface x={32} y={62} width={WIDTH - 64} height={130} rx={3} material="paint" color="#141415" raised={false} />
        {AEOLUS_DIVISIONS.map((division, d) => {
          const left = lefts[d];
          return (
            <g key={division.title} data-division={division.title}>
              <text x={left + (division.step * division.tabs.length) / 2} y={84} fontSize={12} textAnchor="middle" fill={CREAM}>{division.title}</text>
              {division.tabs.map((tab, i) => {
                const on = (parameters[tab.key] ?? tab.default) >= 0.5;
                return <Tab key={tab.key} tab={tab} x={left + i * division.step} width={division.step} on={on} onFlip={() => onParamChange(tab.key, on ? 0 : 1)} />;
              })}
            </g>
          );
        })}
        {/* expression, tremulant, reverb, audio and tuning */}
        <RealSurface x={32} y={202} width={WIDTH - 64} height={122} rx={3} material="paint" color="#141415" raised={false} />
        <PanelRow
          groups={AEOLUS_KNOBS} x={(WIDTH - rowWidth(AEOLUS_KNOBS, KNOB_STEP)) / 2} y={268} titleRise={46} knobStep={KNOB_STEP}
          look={KNOB} inverse prefix="aeolus" parameters={parameters} onParamChange={onParamChange}
        />
        {/* one manual of 61 keys, C2 to C7: the engine plays all three divisions from it */}
        <rect x={32} y={334} width={WIDTH - 64} height={132} rx={3} fill="#0a0a0b" />
        <KeyBed x={40} y={340} width={WIDTH - 80} height={120} firstKey={36} lastKey={96} instrumentId={instrumentId} />
      </ModulePanel>
    </div>
  );
};
