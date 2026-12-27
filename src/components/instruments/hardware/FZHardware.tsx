/**
 * FZHardware.tsx - drawn front panel for the Casio FZ PCM chip (MAMEFZPCM, engine FZSynth).
 * An original rack unit, not a copy of the FZ-1 (its panel is a display with menus). Each control is a row of
 * CHIP_SYNTH_DEFS.MAMEFZPCM. Inventory: thoughts/shared/research/fzpcm-parameter-audit-2026-12-25.md
 */
import React from 'react';
import { CHIP_SYNTH_DEFS, type ChipParameterDef } from '@constants/chipParameters';
import { FzPcmPlots } from '../curves/FzPcmPlots';
import { MODULE_PANEL_HOST, ModulePanel, PushButton } from './eurorack/ModulePanel';
import { EurorackKnob } from './eurorack/EurorackKnob';
import { RACK_KNOB, RealLabel, RealLamp, RealDisplayWell, RealRackCase } from './realParts';

interface Props {
  parameters: Record<string, number>;
  onParamChange: (key: string, value: number) => void;
}

const DEFS = new Map<string, ChipParameterDef>(CHIP_SYNTH_DEFS.MAMEFZPCM.parameters.map((p) => [p.key, p]));
const def = (key: string): ChipParameterDef => {
  const d = DEFS.get(key);
  if (!d) throw new Error(`Casio FZ panel: no chip parameter "${key}"`);
  return d;
};
const WIDTH = 860;
const HEIGHT = 498;
/** Top edge of the display well, under the last row of controls */
const DISPLAY_Y = 340;
const WAVE_Y = 130;
const VOICE_Y = 268;
const STEP = 132;

export const FZHardware: React.FC<Props> = ({ parameters, onParamChange }) => {
  const stored = (key: string): number => parameters[key] ?? def(key).default;

  const knob = (key: string, cx: number) => {
    const d = def(key);
    const min = d.min ?? 0;
    const span = (d.max ?? 1) - min;
    const whole = (d.step ?? 0) >= 1;
    const toChip = (n: number): number => (whole ? Math.round(min + n * span) : min + n * span);
    return (
      <g key={key}>
        <EurorackKnob
          cx={cx} cy={VOICE_Y} radius={17}
          value={(stored(key) - min) / span}
          onChange={(n) => onParamChange(key, toChip(n))}
          label={d.label}
          look={RACK_KNOB}
          paramKey={`mamefzpcm.${key}`}
          defaultValue={(d.default - min) / span}
          steps={whole ? span : undefined}
          formatValue={(n) => (whole ? String(toChip(n)) : `${(toChip(n) * 1000).toFixed(1)} ms`)}
        />
        <RealLabel x={cx} y={VOICE_Y + 38} text={d.label} />
      </g>
    );
  };

  /** Rows of six buttons, one for each choice. */
  const choice = (key: string, x: number, top: number) => {
    const d = def(key);
    const chosen = Math.round(stored(key));
    return (d.options ?? []).map((option, i) => {
      const cx = x + (i % 6) * STEP;
      const y = top + Math.floor(i / 6) * 48;
      return (
        <g key={option.value}>
          <RealLamp cx={cx - 17} cy={y} r={3} lit={chosen === option.value} />
          <PushButton cx={cx} cy={y} label={`${d.label}: ${option.label}`} onClick={() => onParamChange(key, option.value)} />
          <RealLabel x={cx} y={y + 22} text={option.label} />
        </g>
      );
    });
  };

  const title = (text: string, x: number, cy: number) => <RealLabel x={x} y={cy - 46} text={text} head />;

  return (
    <div className={`${MODULE_PANEL_HOST} w-full p-2`}>
      <ModulePanel bare fill width={WIDTH} height={HEIGHT} title="Casio FZ PCM">
        <RealRackCase width={WIDTH} height={HEIGHT} title="Casio FZ PCM" subtitle="8 voices of 16-bit samples, and waves made of 48 harmonics" wells={[...[WAVE_Y, VOICE_Y].map((cy) => cy - 66), DISPLAY_Y]} wellHeight={128} />
        {title('Wave', WIDTH / 2, WAVE_Y)}
        {choice('wave', 100, WAVE_Y - 16)}
        {title('Envelope', 141, VOICE_Y)}
        {knob('attack', 100)}
        {knob('release', 182)}
        {title('Loop', 496, VOICE_Y)}
        {choice('loop_mode', 364, VOICE_Y)}
        {title('Output', 760, VOICE_Y)}
        {knob('volume', 760)}
        <RealDisplayWell width={WIDTH} y={DISPLAY_Y} height={128}><FzPcmPlots parameters={parameters} screen /></RealDisplayWell>
      </ModulePanel>
    </div>
  );
};
