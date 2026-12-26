/**
 * WurlitzerHardware.tsx - drawn front panel for the Wurlitzer 200A reed piano (OpenWurli), after photographs of the
 * 200A (Museum of Making Music): the black textured plastic lid with a perforated speaker grille at each end, the raised
 * middle with the brushed aluminium plate that carries the chrome-ringed knobs and the red lamp, the keys in the lid's
 * recess and the front rail with its two bright lines. Drawn with the shared realistic parts (realParts.tsx); no
 * maker's logo. The real plate has two knobs (Volume, Vibrato); the engine has five parameters, all five are on it
 * (thoughts/shared/research/openwurli-parameter-audit-2026-12-26.md).
 */
import React from 'react';
import { OPENWURLI_LAYOUT } from '@constants/synthLayouts/openwurli';
import { DEFAULT_OPENWURLI } from '@typedefs/instrument/defaults';
import { MODULE_PANEL_HOST, ModulePanel } from './eurorack/ModulePanel';
import { KeyBed, PanelRow, layoutKnob, type KeyboardPanelProps, type PanelGroup } from './keyboardPanelParts';
import { RealDefs, RealLamp, RealScrew, RealSurface, realKnob, type KnobLook } from './realParts';

const knob = (key: string, name: string, label: string) => layoutKnob(OPENWURLI_LAYOUT, DEFAULT_OPENWURLI, key, name, label);

export const WURLITZER_GROUPS: PanelGroup[] = [
  { title: 'Amplifier', controls: [knob('volume', 'Volume', 'Volume'), knob('tremoloDepth', 'Vibrato Depth', 'Vibrato')] },
  { title: 'Speaker', controls: [knob('speakerCharacter', 'Speaker Character', 'Character')] },
  {
    title: 'Touch',
    controls: [{ ...knob('velocityCurve', 'Velocity Curve', 'Velocity Curve'), options: ['Linear', 'Soft', 'Medium', 'Hard', 'Fixed'] }],
  },
  {
    title: 'Reeds',
    controls: [{
      kind: 'tablet', key: 'mlpEnabled', name: 'Reed Model Correction', label: 'Correction',
      states: ['Off', 'On'], default: DEFAULT_OPENWURLI.mlpEnabled === false ? 0 : 1,
    }],
  },
];

const WIDTH = 1000;
const HEIGHT = 410;
const PLATE = { x: 216, y: 78, width: 568, height: 136 };
const ROW = { x: 236, y: 152 };
const SILVER = '#c3c5ca';
const INK = '#1c1c1e';
const MOULDED = realKnob();
/** The 200A knob: black, in a chromed ring. */
const KNOB: KnobLook = (radius) => {
  const knob = MOULDED(radius);
  return { body: <><circle r={radius + 3.5} fill="url(#rp-metal)" stroke="#000" strokeOpacity={0.5} strokeWidth={0.75} />{knob.body}</>, pointer: knob.pointer };
};

const Grille: React.FC<{ x: number }> = ({ x }) => (
  <g data-speaker-grille aria-hidden="true" style={{ pointerEvents: 'none' }}>
    <rect x={x} y={70} width={150} height={132} rx={4} fill="#2b2b2e" />
    <rect x={x} y={70} width={150} height={132} rx={4} fill="url(#wurli-holes)" />
    <rect x={x + 0.5} y={70.5} width={149} height={131} rx={4} fill="none" stroke="#fff" strokeOpacity={0.08} />
  </g>
);

export const WurlitzerHardware: React.FC<KeyboardPanelProps> = ({ parameters, onParamChange, instrumentId }) => (
  <div className={`${MODULE_PANEL_HOST} w-full p-2`}>
    <ModulePanel bare fill width={WIDTH} height={HEIGHT} title="200A">
      <RealDefs />
      <defs>
        <pattern id="wurli-holes" width={6} height={6} patternUnits="userSpaceOnUse">
          <circle cx={3} cy={3} r={1.5} fill="#000" /><circle cx={2.6} cy={2.5} r={1.6} fill="none" stroke="#fff" strokeOpacity={0.12} strokeWidth={0.5} />
        </pattern>
      </defs>
      {/* the lid: one black moulding with a leather grain, round at the back, falling to the keys */}
      {/* taller than the picture: its round lower corners lie outside */}
      <RealSurface width={WIDTH} height={HEIGHT + 40} rx={30} material="plastic" color="#1b1b1d" />
      <g aria-hidden="true" style={{ pointerEvents: 'none' }}>
        <rect x={0} y={232} width={WIDTH} height={30} fill="#fff" opacity={0.035} />
        <line x1={8} y1={232} x2={WIDTH - 8} y2={232} stroke="#fff" strokeOpacity={0.12} />
      </g>
      <Grille x={34} />
      <Grille x={WIDTH - 184} />
      <RealScrew cx={400} cy={18} r={3.5} turn={20} cross />
      <RealScrew cx={600} cy={18} r={3.5} turn={70} cross />
      {/* the raised middle of the lid and its aluminium plate */}
      <RealSurface x={200} y={36} width={600} height={192} rx={12} material="plastic" color="#212123" />
      <g data-control-plate>
        <RealSurface x={PLATE.x} y={PLATE.y} width={PLATE.width} height={PLATE.height} rx={3} material="metal" color="#d2d3d5" />
        <g aria-hidden="true" style={{ pointerEvents: 'none' }}>
          <line x1={PLATE.x + 420} y1={PLATE.y + 120} x2={PLATE.x + 440} y2={PLATE.y + 16} stroke={INK} />
          <text x={PLATE.x + 452} y={PLATE.y + 62} fontSize={28} fontWeight={300} fill={INK}>200A</text>
          <line x1={PLATE.x + 436} y1={PLATE.y + 74} x2={PLATE.x + 552} y2={PLATE.y + 74} stroke={INK} />
          <text x={PLATE.x + 448} y={PLATE.y + 96} fontSize={14} fontStyle="italic" fill={INK}>electronic piano</text>
        </g>
      </g>
      <PanelRow groups={WURLITZER_GROUPS} x={ROW.x} y={ROW.y} titleRise={54} look={KNOB} prefix="openwurli" parameters={parameters} onParamChange={onParamChange} />
      {/* the power lamp between Volume and Vibrato */}
      <RealLamp cx={ROW.x + 66} cy={ROW.y} r={3} lit />
      <text x={34} y={251} fontSize={11} fill={SILVER} opacity={0.7}>OpenWurli: the Wurlitzer 200A reed piano</text>

      {/* 64 keys, A1 to C7, as on the 200A, in the recess of the lid. */}
      <rect x={52} y={262} width={WIDTH - 104} height={124} rx={3} fill="#0a0a0b" />
      <KeyBed x={58} y={268} width={WIDTH - 116} height={112} firstKey={33} lastKey={96} instrumentId={instrumentId} />
      {/* the front rail with its two bright lines */}
      <RealSurface y={HEIGHT - 30} width={WIDTH} height={30} rx={3} material="plastic" color="#161617" />
      <rect x={4} y={HEIGHT - 21} width={WIDTH - 8} height={2} fill="#d8d9db" />
      <rect x={4} y={HEIGHT - 14} width={WIDTH - 8} height={2} fill="#d8d9db" />
    </ModulePanel>
  </div>
);
