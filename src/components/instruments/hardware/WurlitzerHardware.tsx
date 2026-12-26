/**
 * WurlitzerHardware.tsx - drawn front panel for the Wurlitzer 200A reed piano (OpenWurli): the rounded
 * plastic lid, the two knobs left of the keys (Volume, Vibrato) and the keys. Original drawing, not a copy
 * of the maker's artwork. The engine has five parameters; all five are here
 * (thoughts/shared/research/openwurli-parameter-audit-2026-12-26.md).
 */
import React from 'react';
import { OPENWURLI_LAYOUT } from '@constants/synthLayouts/openwurli';
import { DEFAULT_OPENWURLI } from '@typedefs/instrument/defaults';
import { MODULE_PANEL_HOST, ModulePanel } from './eurorack/ModulePanel';
import { KeyBed, PanelRow, layoutKnob, type KeyboardPanelProps, type PanelGroup } from './keyboardPanelParts';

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
const HEIGHT = 330;

export const WurlitzerHardware: React.FC<KeyboardPanelProps> = ({ parameters, onParamChange }) => (
  <div className={`${MODULE_PANEL_HOST} w-full p-2`}>
    <ModulePanel width={WIDTH} height={HEIGHT} title="200A" subtitle="OpenWurli: the Wurlitzer 200A reed piano">
      <rect x={24} y={66} width={WIDTH - 48} height={HEIGHT - 86} rx={26} fill="#d8ccb0" stroke="#a39878" />
      <rect x={24} y={206} width={WIDTH - 48} height={HEIGHT - 226} rx={12} fill="#2a2b2e" />
      <PanelRow groups={WURLITZER_GROUPS} x={70} y={142} prefix="openwurli" parameters={parameters} onParamChange={onParamChange} />
      {/* The lid's speaker grille, right of the controls. */}
      <g aria-hidden="true">
        {Array.from({ length: 9 }, (_, i) => (
          <rect key={i} x={560} y={92 + i * 11} width={370} height={5} rx={2.5} fill="#a39878" />
        ))}
      </g>
      <KeyBed x={48} y={222} width={WIDTH - 96} height={78} whiteKeys={38} />
    </ModulePanel>
  </div>
);
