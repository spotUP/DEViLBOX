/**
 * RhodesHardware.tsx - drawn front panel for the MDA electric piano (MdaEPiano), after photographs of the Rhodes Mark I
 * Stage Piano 73 seen from the player's side: black vinyl-covered case, the glossy black harp cover, the ribbed
 * aluminium name rail with its smooth control plate at the left, the red felt strip and the keys between two black
 * cheek blocks. Drawn with the shared realistic parts (realParts.tsx); no maker's logo. The real piano has two knobs
 * on the plate; the engine has twelve parameters, so the plate is as long as twelve knobs need
 * (thoughts/shared/research/mda-epiano-parameter-audit-2026-12-26.md).
 * Ranges and value texts come from the layout page (constants/synthLayouts/mdaEPiano.ts).
 */
import React from 'react';
import { MDA_EPIANO_LAYOUT } from '@constants/synthLayouts/mdaEPiano';
import { DEFAULT_MDA_EPIANO } from '@engine/mda-epiano/MdaEPianoSynth';
import { MODULE_PANEL_HOST, ModulePanel } from './eurorack/ModulePanel';
import { KeyBed, PanelRow, layoutKnob, rowWidth, type KeyboardPanelProps, type PanelGroup } from './keyboardPanelParts';
import { RealDefs, RealSurface, realKnob } from './realParts';

const knob = (key: string, name: string, label: string) => layoutKnob(MDA_EPIANO_LAYOUT, DEFAULT_MDA_EPIANO, key, name, label);

export const RHODES_GROUPS: PanelGroup[] = [
  { title: 'Envelope', controls: [knob('envelopeDecay', 'Envelope Decay', 'Decay'), knob('envelopeRelease', 'Envelope Release', 'Release')] },
  { title: 'Tone', controls: [knob('hardness', 'Hammer Hardness', 'Hardness'), knob('trebleBoost', 'Treble Boost', 'Treble'), knob('overdrive', 'Overdrive', 'Overdrive')] },
  { title: 'Vibrato', controls: [knob('modulation', 'Tremolo or Pan Modulation', 'Tremolo\n/ Pan'), knob('lfoRate', 'Modulation Speed', 'Speed'), knob('stereoWidth', 'Stereo Width', 'Width')] },
  { title: 'Touch', controls: [knob('velocitySense', 'Velocity Sensitivity', 'Velocity')] },
  { title: 'Tuning', controls: [knob('fineTuning', 'Fine Tuning', 'Fine'), knob('randomTuning', 'Random Tuning', 'Random')] },
  { title: 'Voices', controls: [knob('polyphony', 'Polyphony', 'Polyphony')] },
];

const WIDTH = 1000;
const HEIGHT = 400;
const KNOB_STEP = 60;
const RAIL = { x: 26, y: 136, width: WIDTH - 52, height: 122 };
const PLATE = { x: 32, y: 142, width: rowWidth(RHODES_GROUPS, KNOB_STEP) + 28, height: 110 };
/** The silver-topped black knobs of the control plate. */
const KNOB = realKnob({ cap: 'metal' });
const SILVER = '#c3c5ca';

export const RhodesHardware: React.FC<KeyboardPanelProps> = ({ parameters, onParamChange, instrumentId }) => (
  <div className={`${MODULE_PANEL_HOST} w-full p-2`}>
    <ModulePanel bare fill width={WIDTH} height={HEIGHT} title="Electric Piano">
      <RealDefs />
      <defs>
        {/* the ribs pressed along the name rail */}
        <pattern id="rhodes-ribs" width={8} height={5} patternUnits="userSpaceOnUse">
          <rect width={8} height={1.2} fill="#fff" opacity={0.55} /><rect y={3} width={8} height={1.6} fill="#000" opacity={0.4} />
        </pattern>
      </defs>
      {/* the case: black vinyl with its grain */}
      <RealSurface width={WIDTH} height={HEIGHT} rx={6} material="plastic" color="#151517" />
      {/* the harp cover: glossy black, rounded away to the back, two soft reflections of the room */}
      <g data-harp-cover aria-hidden="true" style={{ pointerEvents: 'none' }}>
        <path d={`M14 ${RAIL.y} V34 Q14 10 40 10 H${WIDTH - 40} Q${WIDTH - 14} 10 ${WIDTH - 14} 34 V${RAIL.y} Z`} fill="#1b1b1e" />
        <path d={`M14 ${RAIL.y} V34 Q14 10 40 10 H${WIDTH - 40} Q${WIDTH - 14} 10 ${WIDTH - 14} 34 V${RAIL.y} Z`} fill="url(#rp-sheen-soft)" />
        <ellipse cx={300} cy={54} rx={190} ry={40} fill="url(#rp-lens)" opacity={0.14} />
        <ellipse cx={740} cy={50} rx={160} ry={34} fill="url(#rp-lens)" opacity={0.11} />
        <path d={`M16 34 Q16 12 40 12 H${WIDTH - 40}`} fill="none" stroke="#fff" strokeOpacity={0.3} />
        {/* the cover's front edge stands over the rail */}
        <rect x={14} y={RAIL.y - 9} width={WIDTH - 28} height={9} fill="#000" opacity={0.35} />
        <line x1={14} y1={RAIL.y - 9.5} x2={WIDTH - 14} y2={RAIL.y - 9.5} stroke="#fff" strokeOpacity={0.14} />
      </g>
      <text x={WIDTH - 44} y={112} fontSize={24} fontStyle="italic" textAnchor="end" fill={SILVER}>Seventy Three</text>
      <text x={44} y={112} fontSize={11} fill={SILVER} opacity={0.7}>MDA ePiano: a tine piano in the manner of the Rhodes Stage Piano</text>

      {/* the name rail: ribbed aluminium, and the smooth control plate with its black outline */}
      <g data-name-rail>
        <RealSurface x={RAIL.x} y={RAIL.y} width={RAIL.width} height={RAIL.height} rx={1} material="metal" color="#c9cbcf" />
        <rect x={RAIL.x} y={RAIL.y + 2} width={RAIL.width} height={RAIL.height - 4} fill="url(#rhodes-ribs)" style={{ pointerEvents: 'none' }} />
        <RealSurface x={PLATE.x} y={PLATE.y} width={PLATE.width} height={PLATE.height} rx={2} material="metal" color="#d6d7da" />
        <rect x={PLATE.x + 4.5} y={PLATE.y + 4.5} width={PLATE.width - 9} height={PLATE.height - 9} rx={1} fill="none" stroke="#1c1c1e" style={{ pointerEvents: 'none' }} />
        {/* the badge on the rail: plain type, no maker's mark */}
        <rect x={PLATE.x + PLATE.width + 12} y={RAIL.y + 46} width={88} height={28} rx={2} fill="#161618" stroke={SILVER} />
        <text x={PLATE.x + PLATE.width + 56} y={RAIL.y + 64} fontSize={11} fontWeight={500} textAnchor="middle" fill={SILVER}>Electric Piano</text>
      </g>
      <PanelRow groups={RHODES_GROUPS} x={PLATE.x + 14} y={192} titleRise={34} knobStep={KNOB_STEP} look={KNOB} prefix="mdaEPiano" parameters={parameters} onParamChange={onParamChange} />

      {/* the cheek blocks at both ends of the keys, and the front rail of the case below them */}
      <RealSurface x={26} y={260} width={24} height={116} rx={2} material="plastic" color="#1d1d20" />
      <RealSurface x={WIDTH - 50} y={260} width={24} height={116} rx={2} material="plastic" color="#1d1d20" />
      {/* 73 keys, E1 to E7, as on the Rhodes Mark I. */}
      <KeyBed x={52} y={262} width={WIDTH - 104} height={112} firstKey={28} lastKey={100} instrumentId={instrumentId} felt="#b3261a" />
      <line x1={0} y1={377.5} x2={WIDTH} y2={377.5} stroke="#000" strokeOpacity={0.6} />
      <line x1={0} y1={378.5} x2={WIDTH} y2={378.5} stroke="#fff" strokeOpacity={0.12} />
      {/* the metal corners of the case */}
      <path d={`M0 ${HEIGHT - 20} H14 Q20 ${HEIGHT - 20} 20 ${HEIGHT - 14} V${HEIGHT} H6 Q0 ${HEIGHT} 0 ${HEIGHT - 6} Z`} fill="url(#rp-metal)" stroke="#000" strokeOpacity={0.5} />
      <path d={`M${WIDTH} ${HEIGHT - 20} H${WIDTH - 14} Q${WIDTH - 20} ${HEIGHT - 20} ${WIDTH - 20} ${HEIGHT - 14} V${HEIGHT} H${WIDTH - 6} Q${WIDTH} ${HEIGHT} ${WIDTH} ${HEIGHT - 6} Z`} fill="url(#rp-metal)" stroke="#000" strokeOpacity={0.5} />
    </ModulePanel>
  </div>
);
