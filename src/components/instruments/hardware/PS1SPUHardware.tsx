/**
 * PS1SPUHardware.tsx - drawn front panel for the PlayStation SPU (MAMEPS1SPU, engine PS1SPUSynth).
 * The chip never had a panel of its own, so this is an original rack unit with one control for each register field
 * a game writes (thoughts/shared/research/ps1spu-parameter-audit-2026-12-25.md). Every control is a row of
 * CHIP_SYNTH_DEFS.MAMEPS1SPU, so ranges and defaults have one source.
 */
import React from 'react';
import { CHIP_SYNTH_DEFS, type ChipParameterDef } from '@constants/chipParameters';
import { Ps1SpuPlots } from '../curves/Ps1SpuPlots';
import { MODULE_PANEL_HOST, ModulePanel, PushButton } from './eurorack/ModulePanel';
import { EurorackKnob } from './eurorack/EurorackKnob';
import { RACK_KNOB, RealLabel, RealLamp, RealDisplayWell, RealRackCase } from './realParts';

interface Props {
  parameters: Record<string, number>;
  onParamChange: (key: string, value: number) => void;
}

const DEFS = new Map<string, ChipParameterDef>(CHIP_SYNTH_DEFS.MAMEPS1SPU.parameters.map((p) => [p.key, p]));
const def = (key: string): ChipParameterDef => {
  const d = DEFS.get(key);
  if (!d) throw new Error(`PlayStation SPU panel: no chip parameter "${key}"`);
  return d;
};
const WIDTH = 1184;
const HEIGHT = 638;
/** Top edge of the display well, under the last row of controls */
const DISPLAY_Y = 480;
const STEP = 62;
/** Centre line of the three rows of controls */
const VOICE_Y = 130;
const ENVELOPE_Y = 268;
const EXTRA_Y = 406;

export const PS1SPUHardware: React.FC<Props> = ({ parameters, onParamChange }) => {
  const stored = (key: string): number => parameters[key] ?? def(key).default;

  const knob = (key: string, legend: string, cx: number, cy: number) => {
    const d = def(key);
    const min = d.min ?? 0;
    const span = (d.max ?? 1) - min;
    const whole = (d.step ?? 0) >= 1;
    const toChip = (n: number): number => (whole ? Math.round(min + n * span) : min + n * span);
    return (
      <g key={key}>
        <EurorackKnob
          cx={cx} cy={cy} radius={17}
          value={(stored(key) - min) / span}
          onChange={(n) => onParamChange(key, toChip(n))}
          label={d.label}
          look={RACK_KNOB}
          paramKey={`mameps1spu.${key}`}
          defaultValue={(d.default - min) / span}
          steps={whole ? span : undefined}
          formatValue={(n) => (whole ? String(toChip(n)) : `${Math.round(n * 100)}%`)}
        />
        <RealLabel x={cx} y={cy + 38} text={legend} />
      </g>
    );
  };

  /** One button for a register bit; the legend names the state it is in. */
  const bit = (key: string, cx: number, cy: number) => {
    const d = def(key);
    const on = stored(key) >= 0.5;
    const state = d.options?.[on ? 1 : 0].label ?? (on ? 'On' : 'Off');
    return (
      <g key={key}>
        <RealLamp cx={cx} cy={cy - 22} r={3.5} lit={on} />
        <PushButton cx={cx} cy={cy} label={d.label} detail={`${d.label}: ${state}`} onClick={() => onParamChange(key, on ? 0 : 1)} />
        <RealLabel x={cx} y={cy + 38} text={state} />
      </g>
    );
  };

  /** Two rows of buttons, one for each choice. */
  const choice = (key: string, x: number, cy: number) => {
    const d = def(key);
    const chosen = Math.round(stored(key));
    return (d.options ?? []).map((option, i) => {
      const cx = x + (i % 4) * STEP;
      const y = cy - 16 + Math.floor(i / 4) * 48;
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
      <ModulePanel bare fill width={WIDTH} height={HEIGHT} title="PlayStation SPU">
        <RealRackCase width={WIDTH} height={HEIGHT} title="PlayStation SPU" subtitle="24 voices of ADPCM: the sound registers of the console" wells={[...[VOICE_Y, ENVELOPE_Y, EXTRA_Y].map((cy) => cy - 66), DISPLAY_Y]} wellHeight={128} />

        {title('Wave', 163, VOICE_Y)}
        {choice('wave', 70, VOICE_Y)}
        {title('Pitch', 441, VOICE_Y)}
        {knob('transpose', 'Transpose', 400, VOICE_Y)}
        {knob('fineTune', 'Fine Tune', 482, VOICE_Y)}
        {title('Noise', 681, VOICE_Y)}
        {bit('noise', 640, VOICE_Y)}
        {knob('noiseClock', 'Clock', 722, VOICE_Y)}
        {title('Volume', 1032, VOICE_Y)}
        {knob('volumeLeft', 'Left', 950, VOICE_Y)}
        {knob('volumeRight', 'Right', 1032, VOICE_Y)}
        {knob('volume', 'Output', 1114, VOICE_Y)}

        {title('Attack', 121, ENVELOPE_Y)}
        {bit('attackMode', 80, ENVELOPE_Y)}
        {knob('attackRate', 'Rate', 162, ENVELOPE_Y)}
        {title('Decay', 330, ENVELOPE_Y)}
        {knob('decayRate', 'Rate', 330, ENVELOPE_Y)}
        {title('Sustain', 623, ENVELOPE_Y)}
        {knob('sustainLevel', 'Level', 500, ENVELOPE_Y)}
        {bit('sustainMode', 582, ENVELOPE_Y)}
        {bit('sustainDirection', 664, ENVELOPE_Y)}
        {knob('sustainRate', 'Rate', 746, ENVELOPE_Y)}
        {title('Release', 991, ENVELOPE_Y)}
        {bit('releaseMode', 950, ENVELOPE_Y)}
        {knob('releaseRate', 'Rate', 1032, ENVELOPE_Y)}

        {title('Pitch Modulation', 312, EXTRA_Y)}
        {bit('pitchModulation', 70, EXTRA_Y)}
        {choice('modulatorWave', 160, EXTRA_Y)}
        {knob('modulatorPitch', 'Pitch', 432, EXTRA_Y)}
        {knob('modulatorLevel', 'Level', 514, EXTRA_Y)}
        {title('Reverb', 892, EXTRA_Y)}
        {bit('reverb', 650, EXTRA_Y)}
        {choice('reverbType', 750, EXTRA_Y)}
        {knob('reverbLeft', 'Left', 1032, EXTRA_Y)}
        {knob('reverbRight', 'Right', 1114, EXTRA_Y)}
        <RealDisplayWell width={WIDTH} y={DISPLAY_Y} height={128}><Ps1SpuPlots parameters={parameters} screen /></RealDisplayWell>
      </ModulePanel>
    </div>
  );
};
