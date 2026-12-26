/**
 * RhodesHardware.tsx - drawn front panel for the MDA electric piano (MdaEPiano), in the manner of a Rhodes
 * suitcase piano: black harp cover, a brushed name rail that carries the controls, and the keys below.
 * Original drawing, not a copy of the maker's artwork. The real piano has four controls; the engine has
 * twelve parameters, and every one is on the rail (thoughts/shared/research/mda-epiano-parameter-audit-2026-12-26.md).
 * Ranges and value texts come from the layout page (constants/synthLayouts/mdaEPiano.ts).
 */
import React from 'react';
import { MDA_EPIANO_LAYOUT } from '@constants/synthLayouts/mdaEPiano';
import { DEFAULT_MDA_EPIANO } from '@engine/mda-epiano/MdaEPianoSynth';
import { MODULE_PANEL_HOST, ModulePanel } from './eurorack/ModulePanel';
import { KeyBed, PanelRow, layoutKnob, rowWidth, type KeyboardPanelProps, type PanelGroup } from './keyboardPanelParts';

const knob = (key: string, name: string, label: string) => layoutKnob(MDA_EPIANO_LAYOUT, DEFAULT_MDA_EPIANO, key, name, label);

export const RHODES_GROUPS: PanelGroup[] = [
  { title: 'Envelope', controls: [knob('envelopeDecay', 'Envelope Decay', 'Decay'), knob('envelopeRelease', 'Envelope Release', 'Release')] },
  { title: 'Tone', controls: [knob('hardness', 'Hammer Hardness', 'Hardness'), knob('trebleBoost', 'Treble Boost', 'Treble'), knob('overdrive', 'Overdrive', 'Overdrive')] },
  { title: 'Vibrato', controls: [knob('modulation', 'Tremolo or Pan Modulation', 'Tremolo / Pan'), knob('lfoRate', 'Modulation Speed', 'Speed'), knob('stereoWidth', 'Stereo Width', 'Width')] },
  { title: 'Touch', controls: [knob('velocitySense', 'Velocity Sensitivity', 'Velocity')] },
  { title: 'Tuning', controls: [knob('fineTuning', 'Fine Tuning', 'Fine'), knob('randomTuning', 'Random Tuning', 'Random')] },
  { title: 'Voices', controls: [knob('polyphony', 'Polyphony', 'Polyphony')] },
];

const WIDTH = 1000;
const HEIGHT = 330;

export const RhodesHardware: React.FC<KeyboardPanelProps> = ({ parameters, onParamChange }) => (
  <div className={`${MODULE_PANEL_HOST} w-full p-2`}>
    <ModulePanel width={WIDTH} height={HEIGHT} title="Electric Piano" subtitle="MDA ePiano: a tine piano in the manner of the Rhodes">
      <rect x={24} y={66} width={WIDTH - 48} height={HEIGHT - 86} rx={8} fill="#17181a" stroke="#0c0c0e" />
      <rect x={36} y={78} width={WIDTH - 72} height={128} rx={3} fill="#c9cbd0" stroke="#8f9197" />
      <line x1={36} y1={200} x2={WIDTH - 36} y2={200} stroke="#8f9197" />
      <PanelRow groups={RHODES_GROUPS} x={(WIDTH - rowWidth(RHODES_GROUPS)) / 2} y={148} prefix="mdaEPiano" parameters={parameters} onParamChange={onParamChange} />
      <KeyBed x={48} y={222} width={WIDTH - 96} height={78} whiteKeys={43} />
    </ModulePanel>
  </div>
);
