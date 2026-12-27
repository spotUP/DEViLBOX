/**
 * JX10Hardware.tsx - drawn front panel for the MDA JX10 (MdaJX10). The JX10 is a software synthesizer with no
 * hardware original, so this is an honest front in the look of the other drawn keyboards: a dark metal top with a
 * display window, two rows of knobs, six mode buttons and five octaves of keys. No maker's brand.
 * All 24 engine parameters are on it (thoughts/shared/research/mda-jx10-parameter-audit-2026-12-27.md); the plots of
 * the knob page (curves/jx10Curves.ts) show behind the glass.
 * Ranges and value texts come from the layout page (constants/synthLayouts/mdaJX10.ts).
 */
import React from 'react';
import { MDA_JX10_LAYOUT, JX10_GLIDE_MODES, jx10GlideMode } from '@constants/synthLayouts/mdaJX10';
import { DEFAULT_MDA_JX10 } from '@engine/mda-jx10/MdaJX10Synth';
import { CurveCanvas } from '../curves/CurveCanvas';
import { jx10Curves } from '../curves/jx10Curves';
import type { CurveDescriptor } from '@/types/synthPanel';
import { MODULE_PANEL_HOST, ModulePanel } from './eurorack/ModulePanel';
import { KeyBed, PanelRow, layoutKnob, rowWidth, type KeyboardPanelProps, type PanelGroup } from './keyboardPanelParts';
import { RealDefs, RealGlass, RealSurface, realKnob } from './realParts';

const knob = (key: string, name: string, label: string) => layoutKnob(MDA_JX10_LAYOUT, DEFAULT_MDA_JX10, key, name, label);

export const JX10_TOP_ROW: PanelGroup[] = [
  { title: 'Oscillators', controls: [
    knob('oscMix', 'Oscillator Mix', 'Mix'), knob('oscTune', 'Oscillator Tune', 'Tune'), knob('oscFine', 'Oscillator Fine Tune', 'Fine'),
    knob('noise', 'Noise', 'Noise'), knob('octave', 'Octave', 'Octave'), knob('tuning', 'Tuning', 'Tuning'),
  ] },
  { title: 'Glide', controls: [
    {
      kind: 'select', key: 'glide', name: 'Glide Mode', label: 'Mode', default: DEFAULT_MDA_JX10.glide ?? 0,
      options: JX10_GLIDE_MODES.map((m) => m.label), print: JX10_GLIDE_MODES.map((m) => m.label.replace(' ', '\n')), values: JX10_GLIDE_MODES.map((m) => m.value), indexOf: jx10GlideMode,
    },
    knob('glideRate', 'Glide Rate', 'Rate'), knob('glideBend', 'Glide Bend', 'Bend'),
  ] },
  { title: 'Modulation', controls: [knob('lfoRate', 'Low Frequency Oscillator Rate', 'Rate'), knob('vibrato', 'Vibrato or Pulse Width Modulation', 'Pulse Width\n/ Vibrato')] },
];
export const JX10_BOTTOM_ROW: PanelGroup[] = [
  { title: 'Filter', controls: [
    knob('vcfFreq', 'Filter Frequency', 'Frequency'), knob('vcfReso', 'Filter Resonance', 'Resonance'), knob('vcfEnv', 'Filter Envelope Amount', 'Envelope'),
    knob('vcfLfo', 'Filter Low Frequency Oscillator Amount', 'LFO'), knob('vcfVel', 'Filter Velocity Amount', 'Velocity'),
  ] },
  { title: 'Filter Envelope', controls: [
    knob('vcfAtt', 'Filter Envelope Attack', 'Attack'), knob('vcfDec', 'Filter Envelope Decay', 'Decay'),
    knob('vcfSus', 'Filter Envelope Sustain', 'Sustain'), knob('vcfRel', 'Filter Envelope Release', 'Release'),
  ] },
  { title: 'Amplifier Envelope', controls: [
    knob('envAtt', 'Amplifier Envelope Attack', 'Attack'), knob('envDec', 'Amplifier Envelope Decay', 'Decay'),
    knob('envSus', 'Amplifier Envelope Sustain', 'Sustain'), knob('envRel', 'Amplifier Envelope Release', 'Release'),
  ] },
];
export const JX10_GROUPS: PanelGroup[] = [...JX10_TOP_ROW, ...JX10_BOTTOM_ROW];

const WIDTH = 1000;
const HEIGHT = 524;
const KNOB_STEP = 64;
const GLASS = { x: 36, y: 46, width: WIDTH - 72, height: 96 };
const KNOB = realKnob({ skirt: true });
const PRINT = '#d9d6cc';
const STRIPE = '#c9682a';
const CURVES: CurveDescriptor[] = Object.values(jx10Curves());
const DEFAULTS = DEFAULT_MDA_JX10 as Record<string, number | undefined>;

export const JX10Hardware: React.FC<KeyboardPanelProps> = ({ parameters, onParamChange, instrumentId }) => {
  const get = (key: string): number => parameters[key] ?? DEFAULTS[key] ?? 0;
  const range = (d: CurveDescriptor['xDomain']) => (typeof d === 'function' ? d(get) : d);
  const row = { prefix: 'mdaJX10', inverse: true, knobStep: KNOB_STEP, look: KNOB, parameters, onParamChange };
  return (
    <div className={`${MODULE_PANEL_HOST} w-full p-2`}>
      <ModulePanel bare fill width={WIDTH} height={HEIGHT} title="Polyphonic Synthesizer">
        <RealDefs />
        {/* the case: dark painted metal, one orange line under the name */}
        <RealSurface width={WIDTH} height={HEIGHT} rx={6} material="paint" color="#232529" />
        <g data-top-panel aria-hidden="true" style={{ pointerEvents: 'none' }}>
          <text x={36} y={30} fontSize={18} fontWeight={500} fill={PRINT}>Polyphonic Synthesizer</text>
          <text x={WIDTH - 36} y={30} fontSize={11} textAnchor="end" fill={PRINT} opacity={0.7}>MDA JX10: two oscillators, eight voices</text>
          <rect x={36} y={36} width={WIDTH - 72} height={2} fill={STRIPE} />
          {/* the line between the two rows of controls */}
          <line x1={36} y1={276.5} x2={WIDTH - 36} y2={276.5} stroke="#000" strokeOpacity={0.5} />
          <line x1={36} y1={277.5} x2={WIDTH - 36} y2={277.5} stroke="#fff" strokeOpacity={0.08} />
        </g>
        {/* the display: oscillator, filter, both envelopes and the two modulation plots, behind one glass */}
        <RealGlass x={GLASS.x} y={GLASS.y} width={GLASS.width} height={GLASS.height} tint="#0c0d0f">
          <foreignObject x={GLASS.x + 6} y={GLASS.y + 4} width={GLASS.width - 12} height={GLASS.height - 8}>
            <div className="grid grid-flow-col auto-cols-fr gap-2 h-full">
              {CURVES.map((curve) => (
                <CurveCanvas
                  key={curve.label}
                  curve={{ ...curve, xDomain: range(curve.xDomain), yDomain: range(curve.yDomain) }}
                  series={curve.series(get)}
                  readout={curve.readout?.(get)}
                  accent="var(--color-accent-primary)"
                  get={get}
                  instrumentId={instrumentId}
                  fill
                  darkScreen
                />
              ))}
            </div>
          </foreignObject>
        </RealGlass>
        <PanelRow groups={JX10_TOP_ROW} x={(WIDTH - rowWidth(JX10_TOP_ROW, KNOB_STEP)) / 2} y={214} {...row} />
        <PanelRow groups={JX10_BOTTOM_ROW} x={(WIDTH - rowWidth(JX10_BOTTOM_ROW, KNOB_STEP)) / 2} y={334} {...row} />

        {/* the cheek blocks at both ends of the keys */}
        <RealSurface x={26} y={384} width={24} height={118} rx={2} material="plastic" color="#1a1b1e" />
        <RealSurface x={WIDTH - 50} y={384} width={24} height={118} rx={2} material="plastic" color="#1a1b1e" />
        {/* 61 keys, C2 to C7 */}
        <KeyBed x={52} y={386} width={WIDTH - 104} height={114} firstKey={36} lastKey={96} instrumentId={instrumentId} felt={STRIPE} />
        <line x1={0} y1={503.5} x2={WIDTH} y2={503.5} stroke="#000" strokeOpacity={0.6} />
        <line x1={0} y1={504.5} x2={WIDTH} y2={504.5} stroke="#fff" strokeOpacity={0.1} />
      </ModulePanel>
    </div>
  );
};
