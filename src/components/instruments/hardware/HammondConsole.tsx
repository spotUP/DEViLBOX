/**
 * HammondConsole.tsx - one drawn console for both tonewheel organs: setBfree (SetBfree) and the JUCE
 * tonewheel organ (TonewheelOrgan). In the manner of a Hammond B-3: drawbars on top, rocker tablets below,
 * and a row of service knobs for what the real console keeps inside the cabinet and the Leslie.
 * Original drawing, not a copy of the maker's artwork. Audits:
 * thoughts/shared/research/setbfree-parameter-audit-2026-12-26.md and tonewheel-organ-parameter-audit-2026-12-26.md.
 */
import React from 'react';
import { SETBFREE_LAYOUT } from '@constants/synthLayouts/setbfree';
import { DEFAULT_SETBFREE } from '@engine/setbfree/SetBfreeSynth';
import { MODULE_PANEL_HOST, ModulePanel } from './eurorack/ModulePanel';
import {
  PanelRow, layoutKnob, rowWidth,
  type DrawbarControl, type KeyboardPanelProps, type KnobControl, type PanelGroup, type TabletControl,
} from './keyboardPanelParts';

const BROWN = '#8b4513';
const WHITE = '#f3f1ec';
const BLACK = '#101012';
/** The nine footages of a manual, in console order, with the real drawbar colours. */
const FOOTAGES = [
  ['16', "16'", BROWN], ['513', "5\u2153'", BROWN], ['8', "8'", WHITE], ['4', "4'", WHITE], ['223', "2\u2154'", BLACK],
  ['2', "2'", WHITE], ['135', "1\u2157'", BLACK], ['113', "1\u2153'", BLACK], ['1', "1'", WHITE],
] as const;

const drawbars = (prefix: string, manual: string, defaults: Record<string, number | undefined>): DrawbarControl[] =>
  FOOTAGES.map(([suffix, label, color]) => ({
    kind: 'drawbar', key: `${prefix}${suffix}`, name: `${manual} Drawbar ${label}`.trim(), label, color,
    default: defaults[`${prefix}${suffix}`] ?? 0,
  }));

const tablet = (key: string, name: string, label: string, states: readonly [string, string], fallback: number): TabletControl =>
  ({ kind: 'tablet', key, name, label, states, default: fallback });
const OFF_ON = ['Off', 'On'] as const;

export interface ConsoleSpec {
  title: string;
  subtitle: string;
  /** MIDI route prefix of the knobs. */
  prefix: string;
  drawbars: PanelGroup[];
  tablets: PanelGroup[];
  knobs: PanelGroup[];
}

const B = DEFAULT_SETBFREE as Record<string, number | undefined>;
const bKnob = (key: string, name: string, label: string) => layoutKnob(SETBFREE_LAYOUT, DEFAULT_SETBFREE, key, name, label);
const bTablet = (key: string, name: string, label: string, states: readonly [string, string] = OFF_ON) =>
  tablet(key, name, label, states, B[key] ?? 0);

export const SETBFREE_CONSOLE: ConsoleSpec = {
  title: 'B-3',
  subtitle: 'setBfree: tonewheel organ with rotary speaker',
  prefix: 'setBfree',
  drawbars: [
    { title: 'Upper Manual', controls: drawbars('upper', 'Upper', B) },
    { title: 'Lower Manual', controls: drawbars('lower', 'Lower', B) },
    { title: 'Pedal', controls: drawbars('pedal', 'Pedal', B) },
  ],
  tablets: [
    { title: 'Keyboard', controls: [{ kind: 'select', key: 'manual', name: 'Played Manual', label: 'Manual', options: ['Upper', 'Lower', 'Pedal'], default: B.manual ?? 0 }] },
    {
      title: 'Percussion',
      controls: [
        bTablet('percEnable', 'Percussion', 'Percussion'),
        bTablet('percVolume', 'Percussion Volume', 'Volume', ['Soft', 'Normal']),
        bTablet('percDecay', 'Percussion Decay', 'Decay', ['Slow', 'Fast']),
        bTablet('percHarmonic', 'Percussion Harmonic', 'Harmonic', ['Second', 'Third']),
      ],
    },
    {
      title: 'Vibrato and Chorus',
      controls: [
        { kind: 'knob', key: 'vibratoType', name: 'Vibrato and Chorus Type', label: 'Type', min: 0, max: 6, options: ['Off', 'V1', 'C1', 'V2', 'C2', 'V3', 'C3'], default: B.vibratoType ?? 0 },
        bTablet('vibratoUpper', 'Vibrato on Upper Manual', 'Upper'),
        bTablet('vibratoLower', 'Vibrato on Lower Manual', 'Lower'),
      ],
    },
    {
      title: 'Rotary Speaker',
      controls: [
        { kind: 'select', key: 'leslieSpeed', name: 'Rotary Speaker Speed', label: 'Speed', options: ['Slow', 'Stop', 'Fast'], default: B.leslieSpeed ?? 0 },
        bTablet('leslieBrake', 'Rotary Speaker Brake', 'Brake'),
      ],
    },
    { title: 'Overdrive', controls: [bTablet('overdriveEnable', 'Overdrive', 'Overdrive')] },
    { title: 'Key Click', controls: [bTablet('keyClick', 'Key Click', 'Click')] },
  ],
  knobs: [
    { title: 'Percussion', controls: [bKnob('percGain', 'Percussion Gain', 'Gain')] },
    { title: 'Vibrato', controls: [bKnob('vibratoFreq', 'Vibrato Frequency', 'Frequency')] },
    { title: 'Horn', controls: [bKnob('hornSlowRpm', 'Horn Slow Speed', 'Slow'), bKnob('hornFastRpm', 'Horn Fast Speed', 'Fast'), bKnob('hornAccel', 'Horn Acceleration', 'Ramp')] },
    { title: 'Drum', controls: [bKnob('drumSlowRpm', 'Drum Slow Speed', 'Slow'), bKnob('drumFastRpm', 'Drum Fast Speed', 'Fast'), bKnob('drumAccel', 'Drum Acceleration', 'Ramp')] },
    {
      title: 'Overdrive',
      controls: [
        bKnob('overdriveCharacter', 'Overdrive Character', 'Character'), bKnob('overdriveInputGain', 'Overdrive Input Gain', 'Input'),
        bKnob('overdriveOutputGain', 'Overdrive Output Gain', 'Output'), bKnob('overdriveFeedback', 'Overdrive Feedback', 'Feedback'),
      ],
    },
    { title: 'Key Click', controls: [bKnob('keyClickLevel', 'Key Click Level', 'Level')] },
    { title: 'Reverb', controls: [bKnob('reverbMix', 'Reverb Mix', 'Mix')] },
    { title: 'Output', controls: [bKnob('volume', 'Volume', 'Volume'), bKnob('outputLevel', 'Output Level', 'Level'), bKnob('swellPedal', 'Swell Pedal', 'Swell')] },
  ],
};

/** Start values of the tonewheel organ, as PARAM_DEFAULTS in juce-wasm/tonewheel/TonewheelOrganSynth.cpp. */
const T: Record<string, number> = {
  drawbar16: 8, drawbar513: 8, drawbar8: 8, percussion: 0, percussionFast: 1, percussionSoft: 0,
  click: 0.3, vibratoType: 2, vibratoDepth: 0.5, overdrive: 0, volume: 0.8,
};
const tKnob = (key: string, name: string, label: string): KnobControl => ({ kind: 'knob', key, name, label, min: 0, max: 1, default: T[key] ?? 0 });

export const TONEWHEEL_CONSOLE: ConsoleSpec = {
  title: 'Tonewheel Organ',
  subtitle: 'Drawbar organ in the manner of the Hammond B-3',
  prefix: 'tonewheel',
  drawbars: [{ title: 'Drawbars', controls: drawbars('drawbar', '', T) }],
  tablets: [
    {
      title: 'Percussion',
      controls: [
        { kind: 'select', key: 'percussion', name: 'Percussion Harmonic', label: 'Harmonic', options: ['Off', 'Second', 'Third'], default: T.percussion },
        tablet('percussionFast', 'Percussion Decay', 'Decay', ['Slow', 'Fast'], T.percussionFast),
        tablet('percussionSoft', 'Percussion Volume', 'Volume', ['Normal', 'Soft'], T.percussionSoft),
      ],
    },
    {
      title: 'Vibrato and Chorus',
      controls: [{ kind: 'knob', key: 'vibratoType', name: 'Vibrato and Chorus Type', label: 'Type', min: 0, max: 5, options: ['V1', 'V2', 'V3', 'C1', 'C2', 'C3'], default: T.vibratoType }],
    },
  ],
  knobs: [
    { title: 'Vibrato', controls: [tKnob('vibratoDepth', 'Vibrato Depth', 'Depth')] },
    { title: 'Key Click', controls: [tKnob('click', 'Key Click', 'Click')] },
    { title: 'Amplifier', controls: [tKnob('overdrive', 'Overdrive', 'Overdrive'), tKnob('volume', 'Volume', 'Volume')] },
  ],
};

export const consoleControls = (spec: ConsoleSpec) => [...spec.drawbars, ...spec.tablets, ...spec.knobs].flatMap((g) => g.controls);

const WIDTH = 1200;
const KNOB_STEP = 58;
const HEIGHT = 560;

const Console: React.FC<KeyboardPanelProps & { spec: ConsoleSpec }> = ({ spec, parameters, onParamChange }) => {
  const row = (groups: PanelGroup[]) => ({ groups, x: (WIDTH - rowWidth(groups, KNOB_STEP)) / 2, knobStep: KNOB_STEP, prefix: spec.prefix, parameters, onParamChange });
  return (
    <div className={`${MODULE_PANEL_HOST} w-full p-2`}>
      <ModulePanel width={WIDTH} height={HEIGHT} title={spec.title} subtitle={spec.subtitle}>
        <rect x={20} y={62} width={WIDTH - 40} height={HEIGHT - 78} rx={6} fill="#5a3a22" stroke="#2f1d10" />
        <rect x={32} y={72} width={WIDTH - 64} height={190} rx={3} className="fill-dark-bg stroke-dark-border" />
        <rect x={32} y={272} width={WIDTH - 64} height={130} rx={3} fill="#17181a" stroke="#0c0c0e" />
        <rect x={32} y={412} width={WIDTH - 64} height={122} rx={3} fill="#17181a" stroke="#0c0c0e" />
        <PanelRow {...row(spec.drawbars)} y={176} titleRise={88} inverse />
        <PanelRow {...row(spec.tablets)} y={342} inverse />
        <PanelRow {...row(spec.knobs)} y={478} titleRise={46} inverse />
      </ModulePanel>
    </div>
  );
};

export const SetBfreeHardware: React.FC<KeyboardPanelProps> = (props) => <Console spec={SETBFREE_CONSOLE} {...props} />;
export const TonewheelOrganHardware: React.FC<KeyboardPanelProps> = (props) => <Console spec={TONEWHEEL_CONSOLE} {...props} />;
