/**
 * RolandGPHardware.tsx - drawn front panel for the Roland TC6116 "GP" (MAMERolandGP, engine RolandGPSynth).
 * The chip has no panel of its own: this is an original rack unit with one control for each register field the program
 * of the instrument writes (thoughts/shared/research/rolandgp-parameter-audit-2026-12-25.md). Every control is a row of
 * CHIP_SYNTH_DEFS.MAMERolandGP, so ranges and defaults have one source.
 */
import React from 'react';
import { CHIP_SYNTH_DEFS, type ChipParameterDef } from '@constants/chipParameters';
import { RolandGpPlots } from '../curves/RolandGpPlots';
import { MODULE_PANEL_HOST, ModulePanel, PushButton } from './eurorack/ModulePanel';
import { EurorackKnob } from './eurorack/EurorackKnob';
import { RACK_KNOB, RealLabel, RealLamp, RealDisplayWell, RealRackCase } from './realParts';

interface Props {
  parameters: Record<string, number>;
  onParamChange: (key: string, value: number) => void;
}

const DEFS = new Map<string, ChipParameterDef>(CHIP_SYNTH_DEFS.MAMERolandGP.parameters.map((p) => [p.key, p]));
const def = (key: string): ChipParameterDef => {
  const d = DEFS.get(key);
  if (!d) throw new Error(`Roland GP panel: no chip parameter "${key}"`);
  return d;
};
const WIDTH = 1184;
const HEIGHT = 776;
/** Top edge of the display well, under the last row of controls */
const DISPLAY_Y = 618;
const STEP = 62;
/** Centre line of the four rows of controls */
const SAMPLE_Y = 130;
const ENVELOPE_Y = 268;
const FILTER_Y = 406;
const EFFECT_Y = 544;

export const RolandGPHardware: React.FC<Props> = ({ parameters, onParamChange }) => {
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
          paramKey={`mamerolandgp.${key}`}
          defaultValue={(d.default - min) / span}
          steps={whole ? span : undefined}
          formatValue={(n) => (whole ? String(toChip(n)) : key === 'chorusRate' ? `${toChip(n).toFixed(2)} Hz` : `${Math.round(n * 100)}%`)}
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

  /** A row of buttons, one for each choice. */
  const choice = (key: string, x: number, cy: number) => {
    const d = def(key);
    const chosen = Math.round(stored(key));
    return (d.options ?? []).map((option, i) => {
      const cx = x + i * STEP;
      return (
        <g key={option.value}>
          <RealLamp cx={cx} cy={cy - 22} r={3.5} lit={chosen === option.value} />
          <PushButton cx={cx} cy={cy} label={`${d.label}: ${option.label}`} onClick={() => onParamChange(key, option.value)} />
          <RealLabel x={cx} y={cy + 38} text={option.label} />
        </g>
      );
    });
  };

  const title = (text: string, x: number, cy: number) => <RealLabel x={x} y={cy - 46} text={text} head />;

  return (
    <div className={`${MODULE_PANEL_HOST} w-full p-2`}>
      <ModulePanel bare fill width={WIDTH} height={HEIGHT} title="Roland GP">
        <RealRackCase width={WIDTH} height={HEIGHT} title="Roland GP" subtitle="28 voices from the JV-880 wave ROMs: the registers of the TC6116" wells={[...[SAMPLE_Y, ENVELOPE_Y, FILTER_Y, EFFECT_Y].map((cy) => cy - 66), DISPLAY_Y]} wellHeight={128} />

        {title('Wave Bank', 151, SAMPLE_Y)}
        {choice('bank', 58, SAMPLE_Y)}
        {title('Start', 350, SAMPLE_Y)}
        {knob('startCoarse', 'Coarse', 312, SAMPLE_Y)}
        {knob('startFine', 'Fine', 388, SAMPLE_Y)}
        {title('Loop', 502, SAMPLE_Y)}
        {knob('loopCoarse', 'Coarse', 464, SAMPLE_Y)}
        {knob('loopFine', 'Fine', 540, SAMPLE_Y)}
        {title('End', 654, SAMPLE_Y)}
        {knob('endCoarse', 'Coarse', 616, SAMPLE_Y)}
        {knob('endFine', 'Fine', 692, SAMPLE_Y)}
        {title('Playback', 806, SAMPLE_Y)}
        {bit('loopMode', 768, SAMPLE_Y)}
        {bit('reverse', 844, SAMPLE_Y)}
        {title('Pitch', 1034, SAMPLE_Y)}
        {knob('rootKey', 'Root Key', 958, SAMPLE_Y)}
        {knob('transpose', 'Transpose', 1034, SAMPLE_Y)}
        {knob('fineTune', 'Fine Tune', 1110, SAMPLE_Y)}

        {title('Attack', 112, ENVELOPE_Y)}
        {knob('attackSpeed', 'Speed', 74, ENVELOPE_Y)}
        {bit('attackCurve', 150, ENVELOPE_Y)}
        {title('Decay', 290, ENVELOPE_Y)}
        {knob('decaySpeed', 'Speed', 252, ENVELOPE_Y)}
        {bit('decayCurve', 328, ENVELOPE_Y)}
        {title('Sustain', 430, ENVELOPE_Y)}
        {knob('sustainLevel', 'Level', 430, ENVELOPE_Y)}
        {title('Release', 570, ENVELOPE_Y)}
        {knob('releaseSpeed', 'Speed', 532, ENVELOPE_Y)}
        {bit('releaseCurve', 608, ENVELOPE_Y)}
        {title('Second Level', 796, ENVELOPE_Y)}
        {knob('level2', 'Level', 720, ENVELOPE_Y)}
        {knob('level2Speed', 'Speed', 796, ENVELOPE_Y)}
        {bit('level2Curve', 872, ENVELOPE_Y)}
        {title('Output', 1072, ENVELOPE_Y)}
        {knob('volume', 'Volume', 1072, ENVELOPE_Y)}

        {title('Filter', 284, FILTER_Y)}
        {bit('filterMode', 74, FILTER_Y)}
        {knob('cutoffStart', 'Start', 158, FILTER_Y)}
        {knob('cutoff', 'Cutoff', 242, FILTER_Y)}
        {knob('cutoffSpeed', 'Speed', 326, FILTER_Y)}
        {bit('cutoffCurve', 410, FILTER_Y)}
        {knob('resonance', 'Resonance', 494, FILTER_Y)}
        {title('Voice Volume', 690, FILTER_Y)}
        {knob('volumeLeft', 'Left', 648, FILTER_Y)}
        {knob('volumeRight', 'Right', 732, FILTER_Y)}
        {title('Voice Send', 914, FILTER_Y)}
        {knob('reverbSend', 'Reverb', 872, FILTER_Y)}
        {knob('chorusSend', 'Chorus', 956, FILTER_Y)}
        {title('Effect Link', 1080, FILTER_Y)}
        {knob('effectLink', 'To Chorus / To Reverb', 1080, FILTER_Y)}

        {title('Reverb', 242, EFFECT_Y)}
        {knob('reverbLevel', 'Level', 74, EFFECT_Y)}
        {knob('reverbDecay', 'Decay', 158, EFFECT_Y)}
        {knob('reverbSize', 'Size', 242, EFFECT_Y)}
        {knob('reverbDamping', 'Damping', 326, EFFECT_Y)}
        {knob('reverbInputDamping', 'Input', 410, EFFECT_Y)}
        {title('Chorus', 858, EFFECT_Y)}
        {knob('chorusLevel', 'Level', 648, EFFECT_Y)}
        {knob('chorusRate', 'Rate', 732, EFFECT_Y)}
        {knob('chorusDepth', 'Depth', 816, EFFECT_Y)}
        {knob('chorusDelay', 'Delay', 900, EFFECT_Y)}
        {knob('chorusFeedback', 'Feedback', 984, EFFECT_Y)}
        {knob('chorusInputDamping', 'Input', 1068, EFFECT_Y)}
        <RealDisplayWell width={WIDTH} y={DISPLAY_Y} height={128}><RolandGpPlots parameters={parameters} screen /></RealDisplayWell>
      </ModulePanel>
    </div>
  );
};
