/**
 * Mutable Instruments Clouds and Warps editors: the drawn faceplate, or every parameter as a knob.
 * The settings the modules hide behind button combinations stay beside both views.
 */
import React, { useEffect, useRef, useState } from 'react';
import { useEffectAnalyser } from '@hooks/useEffectAnalyser';
import { EffectOscilloscope } from '../EffectVisualizer';
import { Knob } from '@components/controls/Knob';
import { Toggle } from '@components/controls/Toggle';
import { CustomSelect } from '@components/common/CustomSelect';
import { Button } from '@components/ui/Button';
import { SectionHeader, getParam, type VisualEffectEditorProps } from './shared';
import { CloudsFaceplate, WarpsFaceplate, warpsKnobText, type FaceplateProps } from '../hardware/MutableFaceplates';
import {
  CLOUDS_MEMORIES, CLOUDS_MODES, CLOUDS_PARAMS, CLOUDS_PRESETS, CLOUDS_QUALITIES,
  WARPS_CARRIERS, WARPS_INPUTS, WARPS_OUTPUTS, WARPS_PARAMS, WARPS_PRESETS, WARPS_VOCODER_CARRIERS,
  type CloudsParamKey, type MutableParam, type WarpsParamKey,
} from '@constants/cloudsWarps';

const COLOR = 'var(--color-accent)';
const SECTION = 'rounded-xl p-4 border border-dark-border bg-dark-bgSecondary shadow-inner-dark w-full';
const SIDE = 'flex flex-col gap-2 w-64 shrink-0 p-2 bg-dark-bgSecondary border border-dark-border rounded';
/** Longer than one store write to the engine, so the module sees the press and the release. */
const PRESS_MS = 80;

const percent = (v: number) => `${Math.round(v * 100)}%`;
const semitones = (v: number) => `${v > 0 ? '+' : ''}${Number.isInteger(v) ? v : v.toFixed(1)}`;

type Preset<K extends string> = { name: string; params: Partial<Record<K, number>> };

/** What both editors share: typed access to the parameters, the momentary press, presets and the two views. */
function useModule<K extends string>(props: VisualEffectEditorProps, prefix: string, params: readonly MutableParam<K>[], presets: Preset<K>[]) {
  const latest = useRef(props);
  useEffect(() => { latest.current = props; });
  const timers = useRef(new Set<ReturnType<typeof setTimeout>>());
  useEffect(() => {
    const pending = timers.current;
    return () => pending.forEach(clearTimeout);
  }, []);
  const [plate, setPlate] = useState(true);

  const find = (key: K) => params.find((p) => p.key === key)!;
  const get = (key: K) => getParam(props.effect, key, find(key).def);
  const set = (key: K, value: number) => latest.current.onUpdateParameter(key, value);
  const setMany = (values: Record<string, number>) => {
    const { onUpdateParameters, onUpdateParameter } = latest.current;
    if (onUpdateParameters) onUpdateParameters(values);
    else for (const [key, value] of Object.entries(values)) onUpdateParameter(key, value);
  };
  /** Press now, release a moment later. `also` goes out with the press. */
  const pulse = (key: K, also: Record<string, number> = {}) => {
    setMany({ ...also, [key]: 1 });
    const timer = setTimeout(() => { timers.current.delete(timer); set(key, 0); }, PRESS_MS);
    timers.current.add(timer);
  };
  const applyPreset = (name: string) => {
    const preset = presets.find((x) => x.name === name);
    if (preset) setMany({ ...Object.fromEntries(params.map((p) => [p.key, p.def])), ...preset.params } as Record<string, number>);
  };

  const knob = (key: K, format: (v: number) => string = percent, label?: string) => {
    const p = find(key);
    return (
      <Knob key={key} value={get(key)} min={p.min} max={p.max} defaultValue={p.def} label={label ?? p.label} color={COLOR}
        paramKey={`${prefix}.${key}`} formatValue={format} onChange={(v) => set(key, p.step ? Math.round(v) : v)} />
    );
  };
  const select = (key: K, labels: readonly string[]) => (
    <label className="text-[10px] text-text-secondary">{find(key).label}
      <CustomSelect value={String(Math.round(get(key)))} options={labels.map((label, i) => ({ value: String(i), label }))}
        onChange={(v) => set(key, Number(v))} />
    </label>
  );
  const presetSelect = (
    <label className="text-[10px] text-text-secondary">Preset
      <CustomSelect value="" placeholder="Load preset" options={presets.map((x) => ({ value: x.name, label: x.name }))} onChange={applyPreset} />
    </label>
  );
  const viewButton = <Button size="sm" onClick={() => setPlate(!plate)}>{plate ? 'Show Knobs' : 'Show Faceplate'}</Button>;
  return { get, set, pulse, knob, select, presetSelect, viewButton, plate };
}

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
