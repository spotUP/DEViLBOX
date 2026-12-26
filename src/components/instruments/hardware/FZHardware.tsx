/**
 * FZHardware.tsx - drawn front panel for the Casio FZ PCM chip (MAMEFZPCM, engine FZSynth).
 * An original rack unit, not a copy of the FZ-1 (its panel is a display with menus). Each control is a row of
 * CHIP_SYNTH_DEFS.MAMEFZPCM. Inventory: thoughts/shared/research/fzpcm-parameter-audit-2026-12-25.md
 */
import React from 'react';
import { CHIP_SYNTH_DEFS, type ChipParameterDef } from '@constants/chipParameters';
import { FzPcmPlots } from '../curves/FzPcmPlots';
import { MODULE_PANEL_HOST, ModulePanel, PanelLabel, Led, PushButton } from './eurorack/ModulePanel';
import { EurorackKnob } from './eurorack/EurorackKnob';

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
/** A lit lamp takes the accent of the theme (the panel's `text-accent-primary`) */
const LED_ON = 'currentColor';
const WIDTH = 860;
const HEIGHT = 360;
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
          paramKey={`mamefzpcm.${key}`}
          defaultValue={(d.default - min) / span}
          steps={whole ? span : undefined}
          formatValue={(n) => (whole ? String(toChip(n)) : `${(toChip(n) * 1000).toFixed(1)} ms`)}
        />
        <PanelLabel x={cx} y={VOICE_Y + 38} text={d.label} />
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
          <Led cx={cx - 17} cy={y} r={3} color={chosen === option.value ? LED_ON : undefined} />
          <PushButton cx={cx} cy={y} label={`${d.label}: ${option.label}`} onClick={() => onParamChange(key, option.value)} />
          <PanelLabel x={cx} y={y + 22} text={option.label} />
        </g>
      );
    });
  };

  const title = (text: string, x: number, cy: number) => <PanelLabel x={x} y={cy - 46} text={text} size="section" />;

  return (
    <div className={`${MODULE_PANEL_HOST} w-full p-2`}>
      <ModulePanel themed fill width={WIDTH} height={HEIGHT} title="Casio FZ PCM" subtitle="8 voices of 16-bit samples, and waves made of 48 harmonics">
        {[WAVE_Y, VOICE_Y].map((cy) => (
          <rect key={cy} x={24} y={cy - 66} width={WIDTH - 48} height={128} rx={4} className="fill-dark-bgTertiary stroke-dark-border" />
        ))}
        {title('Wave', WIDTH / 2, WAVE_Y)}
        {choice('wave', 100, WAVE_Y - 16)}
        {title('Envelope', 141, VOICE_Y)}
        {knob('attack', 100)}
        {knob('release', 182)}
        {title('Loop', 496, VOICE_Y)}
        {choice('loop_mode', 364, VOICE_Y)}
        {title('Output', 760, VOICE_Y)}
        {knob('volume', 760)}
      </ModulePanel>
      <div className="mt-2"><FzPcmPlots parameters={parameters} /></div>
    </div>
  );
};
