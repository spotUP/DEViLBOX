/**
 * MutableFaceplates.tsx - drawn front panels of the Mutable Instruments Clouds (18 HP) and Warps (10 HP) effects.
 * Original drawings on the shared Eurorack parts. The controls behind button combinations are not on the plate;
 * the editor shows them beside it.
 */
import React, { useState } from 'react';
import { EurorackKnob } from '@components/instruments/hardware/eurorack/EurorackKnob';
import { Jack, Led, ModulePanel, PANEL_INK, PanelLabel, PushButton } from '@components/instruments/hardware/eurorack/ModulePanel';
import {
  CLOUDS_BLEND, CLOUDS_PARAMS, WARPS_ALGORITHMS, WARPS_CARRIERS, WARPS_INPUTS, WARPS_OUTPUTS, WARPS_PARAMS,
  fromNormalized, type CloudsParamKey, type MutableParam, type WarpsParamKey,
} from '@constants/cloudsWarps';

export interface FaceplateProps<K extends string> {
  get: (key: K) => number;
  set: (key: K, value: number) => void;
  /** press and release a momentary parameter */
  pulse: (key: K) => void;
}

const find = <K extends string>(params: readonly MutableParam<K>[], key: K) => params.find((p) => p.key === key)!;

function PanelKnob<K extends string>({ prefix, params, param, get, set, cx, cy, radius, label, legend, formatValue }: {
  prefix: string; params: readonly MutableParam<K>[]; param: K; cx: number; cy: number; radius: number;
  /** accessible name; the parameter's own label when left out */
  label?: string; legend?: string; formatValue?: (value: number) => string;
} & Pick<FaceplateProps<K>, 'get' | 'set'>) {
  const p = find(params, param);
  const norm = (v: number) => (v - p.min) / (p.max - p.min);
  return (
    <>
      <EurorackKnob
        cx={cx} cy={cy} radius={radius} label={label ?? p.label} paramKey={`${prefix}.${p.key}`}
        value={norm(get(param))} defaultValue={norm(p.def)} onChange={(n) => set(param, fromNormalized(p, n))}
        formatValue={formatValue && ((n) => formatValue(fromNormalized(p, n)))}
      />
      <PanelLabel x={cx} y={cy + radius + 18} text={legend ?? p.label} />
    </>
  );
}

const GREEN = '#3ecf5a';
const semitones = (v: number) => `${v > 0 ? '+' : ''}${v.toFixed(1)} semitones`;

export const CloudsFaceplate: React.FC<FaceplateProps<CloudsParamKey>> = ({ get, set, pulse }) => {
  const [blend, setBlend] = useState(0);
  const blendKey = CLOUDS_BLEND[blend];
  const blendLabel = find<CloudsParamKey>(CLOUDS_PARAMS, blendKey).label;
  const knob = { prefix: 'clouds', params: CLOUDS_PARAMS as readonly MutableParam<CloudsParamKey>[], get, set };
  const frozen = get('freeze') > 0.5;
  const toggleFreeze = () => set('freeze', frozen ? 0 : 1);
  const jack = (cx: number, cy: number, text: string, onClick?: () => void, patched = false, detail?: string) => (
    <>
      <Jack cx={cx} cy={cy} label={`${text} Jack`} patched={patched} onClick={onClick} detail={detail} />
      <PanelLabel x={cx} y={cy + 28} text={text} />
    </>
  );
  return (
    <ModulePanel width={424} height={540} title="Clouds" credit="Design: Emilie Gillet, Mutable Instruments (MIT)">
      <PushButton cx={160} cy={36} label="Freeze" detail={frozen ? 'Freeze: on' : 'Freeze: off'} onClick={toggleFreeze} />
      <Led cx={182} cy={36} color={frozen ? '#ff4a3d' : undefined} />
      <PanelLabel x={166} y={64} text="Freeze" />
      {CLOUDS_BLEND.map((key, i) => <Led key={key} cx={222 + i * 18} cy={36} color={i === blend ? GREEN : undefined} />)}
      <PanelLabel x={249} y={64} text={blendLabel} />
      <PushButton cx={322} cy={36} label="Mode" detail={`Mode: the Blend knob sets ${blendLabel}`} onClick={() => setBlend((blend + 1) % 4)} />
      <PanelLabel x={322} y={64} text="Mode" />
      <PushButton cx={376} cy={36} label="Load Recording" detail={`Load memory ${get('memory') + 1}`} onClick={() => pulse('load')} />
      <PanelLabel x={376} y={64} text="Load" />

      <PanelKnob {...knob} param="position" cx={80} cy={128} radius={34} />
      <PanelKnob {...knob} param="size" cx={212} cy={128} radius={34} />
      <PanelKnob {...knob} param="pitch" cx={344} cy={128} radius={34} formatValue={semitones} />
      <PanelKnob {...knob} param="inputGain" cx={62} cy={232} radius={22} />
      <PanelKnob {...knob} param="density" cx={162} cy={232} radius={22} />
      <PanelKnob {...knob} param="texture" cx={262} cy={232} radius={22} />
      <PanelKnob {...knob} key={blendKey} param={blendKey} cx={362} cy={232} radius={22} label={`Blend: ${blendLabel}`} legend="Blend" />

      {jack(62, 316, 'Freeze', toggleFreeze, frozen)}
      {jack(137, 316, 'Trigger', () => pulse('trigger'))}
      {jack(212, 316, 'Position')}
      {jack(287, 316, 'Size')}
      {jack(362, 316, 'V/Oct', undefined, get('transpose') !== 0, `Transpose ${get('transpose')} semitones`)}
      {jack(62, 384, 'Blend')}
      {jack(137, 384, 'Density')}
      {jack(212, 384, 'Texture')}
      {jack(62, 458, 'Left In', undefined, true)}
      {jack(137, 458, 'Right In', undefined, true)}
      <rect x={252} y={436} width={145} height={58} rx={4} fill={PANEL_INK} />
      <Jack cx={287} cy={456} label="Left Out Jack" patched />
      <Jack cx={362} cy={456} label="Right Out Jack" patched />
      <PanelLabel x={287} y={485} text="Left Out" inverse />
      <PanelLabel x={362} y={485} text="Right Out" inverse />
    </ModulePanel>
  );
};

/** Main LED colours: warps/ui.cc palette_ and easter_egg_palette_, mixed between two of the nine zones. */
const PALETTE = [[0, 192, 64], [64, 255, 0], [255, 255, 0], [255, 64, 0], [255, 0, 0], [255, 0, 64], [255, 0, 255], [0, 0, 255], [0, 255, 192], [0, 255, 192]];
const SHIFTER_PALETTE = [[0, 0, 64], [0, 0, 255], [0, 255, 192], [0, 192, 64], [64, 255, 0], [255, 255, 0], [255, 192, 0], [255, 64, 0], [255, 0, 0], [255, 0, 0]];
const zoneColor = (palette: number[][], algorithm: number) => {
  const zone = Math.floor(algorithm * 8);
  return `rgb(${palette[zone].map((a, i) => Math.round(a + (palette[zone + 1][i] - a) * (algorithm * 8 - zone))).join(', ')})`;
};

/** What the four knobs do: the module, and its hidden frequency shifter. */
// eslint-disable-next-line react-refresh/only-export-components
export const warpsKnobText = (shifter: boolean): Record<'algorithm' | 'timbre' | 'level1' | 'level2', { detail: string; format: (v: number) => string }> => {
  const percent = (v: number) => `${Math.round(v * 100)}%`;
  return shifter ? {
    algorithm: { detail: 'Frequency Shift', format: (v) => (Math.abs(v - 0.5) < 0.005 ? 'None' : `${v < 0.5 ? 'Down' : 'Up'} ${Math.round(Math.abs(v - 0.5) * 200)}%`) },
    timbre: { detail: 'Up and Down Balance', format: percent },
    level1: { detail: 'Feedback', format: percent },
    level2: { detail: 'Dry/Wet', format: percent },
  } : {
    algorithm: { detail: 'Algorithm', format: (v) => WARPS_ALGORITHMS[Math.min(8, Math.round(v * 8))] },
    timbre: { detail: 'Timbre', format: percent },
    level1: { detail: 'Carrier Drive or Oscillator Pitch', format: percent },
    level2: { detail: 'Modulator Drive', format: percent },
  };
};

export const WarpsFaceplate: React.FC<FaceplateProps<WarpsParamKey>> = ({ get, set }) => {
  const shifter = get('frequencyShifter') > 0.5;
  const shape = Math.round(get('carrierShape'));
  const input = Math.round(get('inputRouting'));
  const output = Math.round(get('outputRouting'));
  const text = warpsKnobText(shifter);
  const knob = (param: keyof typeof text, cx: number, cy: number, radius: number) => (
    <PanelKnob prefix="warps" params={WARPS_PARAMS as readonly MutableParam<WarpsParamKey>[]} get={get} set={set}
      param={param} cx={cx} cy={cy} radius={radius} formatValue={(v) => `${text[param].detail}, ${text[param].format(v)}`} />
  );
  const cv = (cx: number, label: string) => (
    <><Jack cx={cx} cy={378} label={`${label} Jack`} patched={false} /><PanelLabel x={cx} y={406} text={label} /></>
  );
  const nextInput = () => set('inputRouting', (input + 1) % 2);
  const nextOutput = () => set('outputRouting', (output + 1) % 3);
  return (
    <ModulePanel width={236} height={540} title="Warps" credit={'Design: Emilie Gillet,\nMutable Instruments (MIT)'}>
      <Led cx={196} cy={36} r={9} color={zoneColor(shifter ? SHIFTER_PALETTE : PALETTE, get('algorithm'))} />
      {knob('algorithm', 118, 122, 44)}
      <PushButton cx={50} cy={228} label="Internal Oscillator" detail={`Internal Oscillator: ${WARPS_CARRIERS[shape]}`} onClick={() => set('carrierShape', (shape + 1) % 4)} />
      <Led cx={74} cy={228} color={[undefined, GREEN, '#f2b33d', '#ff4a3d'][shape]} />
      <PanelLabel x={62} y={256} text={'Internal\nOscillator'} />
      {knob('timbre', 174, 228, 22)}
      {knob('level1', 62, 308, 22)}
      {knob('level2', 174, 308, 22)}
      {cv(34, 'Level 1')}{cv(90, 'Level 2')}{cv(146, 'Algorithm')}{cv(202, 'Timbre')}
      <Jack cx={34} cy={448} label="Carrier Input Jack" patched={input === 1} detail={WARPS_INPUTS[input]} onClick={nextInput} />
      <Jack cx={90} cy={448} label="Modulator Input Jack" patched detail={WARPS_INPUTS[input]} onClick={nextInput} />
      <PanelLabel x={34} y={476} text="Carrier" /><PanelLabel x={90} y={476} text="Modulator" />
      <rect x={118} y={428} width={112} height={58} rx={4} fill={PANEL_INK} />
      <Jack cx={146} cy={448} label="Modulator Output Jack" patched={output !== 1} detail={WARPS_OUTPUTS[output]} onClick={nextOutput} />
      <Jack cx={202} cy={448} label="Auxiliary Output Jack" patched={output !== 0} detail={WARPS_OUTPUTS[output]} onClick={nextOutput} />
      <PanelLabel x={146} y={476} text="Modulator" inverse /><PanelLabel x={202} y={476} text="Auxiliary" inverse />
    </ModulePanel>
  );
};
