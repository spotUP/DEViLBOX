/**
 * MelodicaHardware.tsx - drawn front for the Melodica (juce-wasm/melodica/MelodicaSynth.cpp), seen from the player's
 * side: a plastic body with a mouthpiece at the left end and 37 keys, F3 to F6, as on a common alto melodica. No
 * maker's logo. A real melodica has no knobs; the engine has ten parameters, so the body carries a strip with ten
 * (thoughts/shared/research/melodica-parameter-audit-2026-12-27.md).
 * Ranges and start values as PARAM_DEFAULTS and the knob page (controls/MelodicaControls.tsx); keys as
 * MELODICA_PARAMETER_ORDER, stored in instrument.parameters.
 */
import React from 'react';
import { MODULE_PANEL_HOST, ModulePanel } from './eurorack/ModulePanel';
import { KeyBed, PanelRow, rowWidth, type KeyboardPanelProps, type KnobControl, type PanelGroup } from './keyboardPanelParts';
import { RealDefs, RealSurface, realKnob } from './realParts';

const knob = (key: string, name: string, label: string, start: number, min = 0, max = 1, format?: (v: number) => string): KnobControl =>
  ({ kind: 'knob', key, name, label, default: start, min, max, format: format ?? ((v) => `${Math.round(v * 100)}%`) });
const milliseconds = (v: number) => `${Math.round(v * 1000)} ms`;

export const MELODICA_GROUPS: PanelGroup[] = [
  { title: 'Breath', controls: [knob('breath', 'Breath', 'Breath', 0.7), knob('attack', 'Attack', 'Attack', 0.15, 0, 1, milliseconds), knob('release', 'Release', 'Release', 0.2, 0, 1, milliseconds)] },
  { title: 'Tone', controls: [
    knob('brightness', 'Brightness', 'Brightness', 0.5), knob('noise', 'Breath Noise', 'Noise', 0.15),
    knob('detune', 'Reed Detune', 'Detune', 5, -50, 50, (v) => `${v > 0 ? '+' : ''}${Math.round(v)} cents`),
  ] },
  { title: 'Vibrato', controls: [knob('vibratoRate', 'Vibrato Rate', 'Rate', 4.5, 0, 10, (v) => `${v.toFixed(1)} Hz`), knob('vibratoDepth', 'Vibrato Depth', 'Depth', 0.2)] },
  { title: 'Playing', controls: [knob('portamento', 'Portamento', 'Portamento', 0.1), knob('volume', 'Volume', 'Volume', 0.8)] },
];

const WIDTH = 1000;
const HEIGHT = 330;
const KNOB_STEP = 70;
const BODY = { x: 84, y: 14, width: WIDTH - 98, height: HEIGHT - 28 };
const TEAL = '#1f7f86';
const KNOB = realKnob({ cap: 'metal' });

export const MelodicaHardware: React.FC<KeyboardPanelProps> = ({ parameters, onParamChange, instrumentId }) => (
  <div className={`${MODULE_PANEL_HOST} w-full p-2`}>
    <ModulePanel bare fill width={WIDTH} height={HEIGHT} title="Melodica">
      <RealDefs />
      {/* the mouthpiece: a short black tube into the end of the body */}
      <g data-mouthpiece aria-hidden="true" style={{ pointerEvents: 'none' }}>
        <path d={`M4 ${HEIGHT / 2 - 9} Q4 ${HEIGHT / 2 - 14} 12 ${HEIGHT / 2 - 14} H50 L${BODY.x + 6} ${HEIGHT / 2 - 24} V${HEIGHT / 2 + 24} L50 ${HEIGHT / 2 + 14} H12 Q4 ${HEIGHT / 2 + 14} 4 ${HEIGHT / 2 + 9} Z`} fill="#141416" />
        <path d={`M4 ${HEIGHT / 2 - 9} Q4 ${HEIGHT / 2 - 14} 12 ${HEIGHT / 2 - 14} H50 L${BODY.x + 6} ${HEIGHT / 2 - 24} V${HEIGHT / 2 + 24} L50 ${HEIGHT / 2 + 14} H12 Q4 ${HEIGHT / 2 + 14} 4 ${HEIGHT / 2 + 9} Z`} fill="url(#rp-sheen-soft)" />
        <line x1={12} y1={HEIGHT / 2 - 12.5} x2={50} y2={HEIGHT / 2 - 12.5} stroke="#fff" strokeOpacity={0.25} />
      </g>
      {/* the body: coloured plastic, rounded at both ends */}
      <RealSurface x={BODY.x} y={BODY.y} width={BODY.width} height={BODY.height} rx={26} material="plastic" color={TEAL} />
      {/* the strip the knobs stand on */}
      <RealSurface x={BODY.x + 22} y={BODY.y + 12} width={BODY.width - 44} height={128} rx={6} material="plastic" color="#e7e3d6" />
      <text x={BODY.x + 40} y={BODY.y + 36} fontSize={18} fontWeight={500} fill="#23353a" style={{ pointerEvents: 'none' }}>Melodica</text>
      <text x={BODY.x + 40} y={BODY.y + 54} fontSize={11} fill="#23353a" opacity={0.75} style={{ pointerEvents: 'none' }}>Blown reeds, 37 keys</text>
      <PanelRow
        groups={MELODICA_GROUPS} x={BODY.x + BODY.width - 40 - rowWidth(MELODICA_GROUPS, KNOB_STEP)} y={BODY.y + 78} titleRise={46}
        knobStep={KNOB_STEP} look={KNOB} prefix="melodica" parameters={parameters} onParamChange={onParamChange}
      />
      {/* 37 keys, F3 to F6 */}
      <KeyBed x={BODY.x + 30} y={BODY.y + 154} width={BODY.width - 60} height={126} firstKey={53} lastKey={89} instrumentId={instrumentId} />
    </ModulePanel>
  </div>
);
