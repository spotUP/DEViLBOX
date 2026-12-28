/**
 * Mutable Instruments Clouds and Warps editors: the drawn faceplate, or every parameter as a knob.
 * The settings the modules hide behind button combinations stay beside both views.
 */
import React from 'react';
import { useEffectAnalyser } from '@hooks/useEffectAnalyser';
import { EffectOscilloscope } from '../EffectVisualizer';
import { Knob } from '@components/controls/Knob';
import { Toggle } from '@components/controls/Toggle';
import { Button } from '@components/ui/Button';
import { SectionHeader, type VisualEffectEditorProps } from './shared';
import { MODULE_COLOR as COLOR, useModule } from './useModule';
import { CloudsFaceplate, WarpsFaceplate, warpsKnobText, type FaceplateProps } from '../hardware/MutableFaceplates';
import {
  CLOUDS_MEMORIES, CLOUDS_MODES, CLOUDS_PARAMS, CLOUDS_PRESETS, CLOUDS_QUALITIES,
  WARPS_CARRIERS, WARPS_INPUTS, WARPS_OUTPUTS, WARPS_PARAMS, WARPS_PRESETS, WARPS_VOCODER_CARRIERS,
  type CloudsParamKey, type WarpsParamKey,
} from '@constants/cloudsWarps';

const SECTION = 'rounded-xl p-4 border border-dark-border bg-dark-bgSecondary shadow-inner-dark w-full';
const SIDE = 'flex flex-col gap-2 w-64 shrink-0 p-2 bg-dark-bgSecondary border border-dark-border rounded';
const semitones = (v: number) => `${v > 0 ? '+' : ''}${Number.isInteger(v) ? v : v.toFixed(1)}`;

const ModuleLayout: React.FC<{ props: VisualEffectEditorProps; title: string; main: React.ReactNode; side: React.ReactNode }> = ({ props, title, main, side }) => {
  const { pre, post } = useEffectAnalyser(props.effect.id, 'waveform');
  return (
    <div className="flex flex-col items-center space-y-4 w-full">
      <EffectOscilloscope pre={pre} post={post} color={COLOR} />
      <section className={SECTION}>
        <SectionHeader size="lg" color={COLOR} title={title} />
        <div className="flex items-start gap-3 overflow-auto">
          {main}
          <div className={SIDE}>
            {side}
            <div className="flex justify-center">
              <Knob value={props.effect.wet} min={0} max={100} onChange={props.onUpdateWet} label="Mix" color={COLOR} formatValue={(v) => `${Math.round(v)}%`} />
            </div>
          </div>
        </div>
      </section>
    </div>
  );
};

const KnobGroup: React.FC<{ children: React.ReactNode }> = ({ children }) => (
  <div className="flex flex-wrap justify-center content-start gap-6 flex-1 min-w-64">{children}</div>
);

/** Mode and quality of each saved recording, by effect and memory: loading one puts the module in that state. */
const savedModes = new Map<string, { quality: number; playbackMode: number }>();

export const CloudsEditor: React.FC<VisualEffectEditorProps> = (props) => {
  const m = useModule<CloudsParamKey>(props, 'clouds', CLOUDS_PARAMS, CLOUDS_PRESETS);
  const slot = `${props.effect.id}:${m.get('memory')}`;
  const save = () => {
    savedModes.set(slot, { quality: m.get('quality'), playbackMode: m.get('playbackMode') });
    m.pulse('save');
  };
  const load = () => {
    const saved = savedModes.get(slot);
    m.pulse('load', saved && { ...saved, freeze: 1 }); // the module comes back frozen; the switches follow
  };
  const face: FaceplateProps<CloudsParamKey> = { get: m.get, set: m.set, pulse: (key) => (key === 'load' ? load() : m.pulse(key)) };
  return (
    <ModuleLayout
      props={props} title="Clouds"
      main={m.plate ? <CloudsFaceplate {...face} /> : (
        <KnobGroup>
          {m.knob('position')}{m.knob('size')}{m.knob('pitch', semitones)}{m.knob('density')}{m.knob('texture')}
          {m.knob('dryWet')}{m.knob('stereoSpread')}{m.knob('feedback')}{m.knob('reverb')}{m.knob('inputGain')}
        </KnobGroup>
      )}
      side={<>
        {m.viewButton}
        {m.presetSelect}
        {m.select('playbackMode', CLOUDS_MODES)}
        {m.select('quality', CLOUDS_QUALITIES)}
        <div className="flex items-center justify-between gap-2">
          <Toggle label="Freeze" value={m.get('freeze') > 0.5} onChange={(on) => m.set('freeze', on ? 1 : 0)} color={COLOR} />
          <Button size="sm" onClick={() => m.pulse('trigger')}>Trigger</Button>
          {m.knob('transpose', semitones)}
        </div>
        {m.select('memory', CLOUDS_MEMORIES)}
        <div className="flex gap-2">
          <Button size="sm" onClick={save}>Save</Button>
          <Button size="sm" onClick={load}>Load</Button>
        </div>
        <p className="text-[10px] text-text-muted">A memory keeps the recording until the effect is removed or the page is closed. It is not saved in the song.</p>
      </>}
    />
  );
};

export const WarpsEditor: React.FC<VisualEffectEditorProps> = (props) => {
  const m = useModule<WarpsParamKey>(props, 'warps', WARPS_PARAMS, WARPS_PRESETS);
  const shifter = m.get('frequencyShifter') > 0.5;
  const text = warpsKnobText(shifter);
  const vocoder = !shifter && m.get('algorithm') >= 0.7;
  return (
    <ModuleLayout
      props={props} title="Warps"
      main={m.plate ? <WarpsFaceplate get={m.get} set={m.set} pulse={m.pulse} /> : (
        <KnobGroup>
          {m.knob('algorithm', text.algorithm.format)}{m.knob('timbre')}{m.knob('level1')}{m.knob('level2')}
        </KnobGroup>
      )}
      side={<>
        {m.viewButton}
        {m.presetSelect}
        <p className="text-[10px] text-text-secondary">
          {(['algorithm', 'timbre', 'level1', 'level2'] as const).map((key) => (
            <span key={key} className="block">
              {WARPS_PARAMS.find((p) => p.key === key)!.label}: {text[key].detail}, <span className="font-mono">{text[key].format(m.get(key))}</span>
            </span>
          ))}
        </p>
        {m.select('carrierShape', vocoder ? WARPS_VOCODER_CARRIERS : WARPS_CARRIERS)}
        {m.select('inputRouting', WARPS_INPUTS)}
        {m.select('outputRouting', WARPS_OUTPUTS)}
        <div className="flex items-center justify-between gap-2">
          <Toggle label="Frequency Shifter" value={shifter} onChange={(on) => m.set('frequencyShifter', on ? 1 : 0)} color={COLOR} />
          {m.knob('transpose', semitones)}
        </div>
      </>}
    />
  );
};
