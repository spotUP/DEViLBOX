/**
 * Tape Echo 2 editor — every upstream DSP parameter (Dusk Audio Tape Echo 2,
 * via athousanddetails/schwung-tape-echo2) as a Knob, Toggle or select.
 */
import React from 'react';
import { useEffectAnalyser } from '@hooks/useEffectAnalyser';
import { EffectOscilloscope } from '../EffectVisualizer';
import { Knob } from '@components/controls/Knob';
import { Toggle } from '@components/controls/Toggle';
import { CustomSelect } from '@components/common/CustomSelect';
import { SectionHeader, getParam, type VisualEffectEditorProps } from './shared';
import { getTapeEcho2Defaults, type TapeEcho2ParamKey } from '@constants/tapeEcho2Presets';
import { TAPE_ECHO_2_PRESETS } from '@constants/tapeEcho2Presets';

const COLOR = 'var(--color-accent)';
const MODE_OPTIONS = [
  'Head 1', 'Head 2', 'Head 3', 'Heads 2+3', 'Head 1 + Reverb', 'Head 2 + Reverb', 'Head 3 + Reverb',
  'Heads 1+2 + Reverb', 'Heads 2+3 + Reverb', 'Heads 1+3 + Reverb', 'Heads 1+2+3 + Reverb', 'Reverb Only',
].map((label, i) => ({ value: String(i + 1), label: `${i + 1}: ${label}` }));
const AGE_OPTIONS = ['New', 'Used', 'Old'].map((label, i) => ({ value: String(i), label }));
const PRESET_OPTIONS = TAPE_ECHO_2_PRESETS.map((p) => ({ value: p.name, label: p.name }));

const pct = (v: number) => `${Math.round(v * 100)}%`;
const bipolar = (v: number) => `${v > 0 ? '+' : ''}${Math.round(v * 100)}`;
const pan = (v: number) => (Math.abs(v - 0.5) < 0.01 ? 'Center' : v < 0.5 ? `Left ${Math.round((0.5 - v) * 200)}` : `Right ${Math.round((v - 0.5) * 200)}`);

export const TapeEcho2Editor: React.FC<VisualEffectEditorProps> = ({
  effect, onUpdateParameter, onUpdateParameters, onUpdateWet,
}) => {
  const defaults = getTapeEcho2Defaults();
  const p = (k: TapeEcho2ParamKey) => getParam(effect, k, defaults[k]);
  const set = (k: TapeEcho2ParamKey) => (v: number) => onUpdateParameter(k, v);
  const { pre, post } = useEffectAnalyser(effect.id, 'waveform');

  const applyPreset = (name: string) => {
    const preset = TAPE_ECHO_2_PRESETS.find((x) => x.name === name);
    if (!preset) return;
    const params = { ...defaults, ...preset.params };
    if (onUpdateParameters) onUpdateParameters(params);
    else for (const [k, v] of Object.entries(params)) onUpdateParameter(k, v);
  };

  const knob = (k: TapeEcho2ParamKey, label: string, fmt: (v: number) => string = pct, min = 0, max = 1) => (
    <Knob value={p(k)} min={min} max={max} onChange={set(k)} label={label} color={COLOR} formatValue={fmt} />
  );

  return (
    <div className="flex flex-col items-center space-y-4 w-full">
      <EffectOscilloscope pre={pre} post={post} color={COLOR} />
      <section className="rounded-xl p-4 border border-dark-border bg-dark-bgSecondary backdrop-blur-sm shadow-inner-dark w-full">
        <SectionHeader size="lg" color={COLOR} title="Tape Echo 2" />
        <div className="grid grid-cols-3 gap-2 items-center">
          <label className="text-[10px] font-mono text-text-secondary">Preset
            <CustomSelect value="" placeholder="Load preset" options={PRESET_OPTIONS} onChange={applyPreset} />
          </label>
          <label className="text-[10px] font-mono text-text-secondary">Mode
            <CustomSelect value={String(Math.round(p('mode')))} options={MODE_OPTIONS} onChange={(v) => onUpdateParameter('mode', Number(v))} />
          </label>
          <label className="text-[10px] font-mono text-text-secondary">Tape Age
            <CustomSelect value={String(Math.round(p('tapeAge')))} options={AGE_OPTIONS} onChange={(v) => onUpdateParameter('tapeAge', Number(v))} />
          </label>
        </div>
      </section>
      <section className="rounded-xl p-4 border border-dark-border bg-dark-bgSecondary backdrop-blur-sm shadow-inner-dark w-full">
        <SectionHeader size="lg" color={COLOR} title="Echo" />
        <div className="flex flex-wrap justify-center gap-6 items-end">
          {knob('repeatRate', 'Repeat Rate')}
          {knob('intensity', 'Intensity')}
          {knob('echoLevel', 'Echo Level')}
          {knob('reverbLevel', 'Reverb Level')}
          {knob('wowFlutter', 'Wow and Flutter')}
        </div>
      </section>
      <section className="rounded-xl p-4 border border-dark-border bg-dark-bgSecondary backdrop-blur-sm shadow-inner-dark w-full">
        <SectionHeader size="lg" color={COLOR} title="Tone and Stereo" />
        <div className="flex flex-wrap justify-center gap-6 items-end">
          {knob('bass', 'Bass', bipolar, -1, 1)}
          {knob('treble', 'Treble', bipolar, -1, 1)}
          {knob('echoPan', 'Echo Pan', pan)}
          {knob('reverbPan', 'Reverb Pan', pan)}
          {knob('stereoWidth', 'Stereo Width')}
          <Toggle label="Ping Pong" value={p('pingPong') >= 0.5} onChange={(v) => onUpdateParameter('pingPong', v ? 1 : 0)} color={COLOR} />
        </div>
      </section>
      <section className="rounded-xl p-4 border border-dark-border bg-dark-bgSecondary backdrop-blur-sm shadow-inner-dark w-full">
        <SectionHeader size="lg" color={COLOR} title="Levels" />
        <div className="flex flex-wrap justify-center gap-6 items-end">
          {knob('inputGain', 'Input Gain')}
          {knob('dryLevel', 'Dry Level')}
          {knob('mix', 'Mix')}
          {knob('outputVolume', 'Output Volume')}
          <Toggle label="Input Send" value={p('inputSend') >= 0.5} onChange={(v) => onUpdateParameter('inputSend', v ? 1 : 0)} color={COLOR} />
          <Knob value={effect.wet} min={0} max={100} onChange={onUpdateWet} label="Wet" color={COLOR} formatValue={(v) => `${Math.round(v)}%`} />
        </div>
      </section>
    </div>
  );
};
