/**
 * Odin2Controls - panel for the real Odin2 synth (OdinAudioProcessor compiled to WASM).
 *
 * Every knob is looked up by engine parameter NAME from getParams() (osc1_vol, fil1_freq, ...), with the
 * engine's own ranges. Oscillator and filter type selectors are ValueTree properties, driven through the
 * 'setValueTreeProperty' command. Presets are the plugin's native .odin state, loaded through 'loadPreset'
 * (bundled picker and file import share one path, see engine/vstbridge/odin2Preset.ts).
 * Falls back to VSTBridgePanel while the synth is not loaded.
 */

import React from 'react';
import { Knob } from '@components/controls/Knob';
import { Toggle } from '@components/controls/Toggle';
import { Loader } from 'lucide-react';
import { useInstrumentColors } from '@/hooks/useInstrumentColors';
import type { InstrumentConfig } from '@typedefs/instrument';
import type { VSTBridgeParam } from '@engine/vstbridge/synth-registry';
import { VSTBridgePanel } from './VSTBridgePanel';
import { PatchLoadButton } from './PatchLoadButton';
import { CustomSelect } from '@components/common/CustomSelect';
import { groupPresets, presetGroupToSelectOptions } from '@lib/presets/presetGroups';
import { odin2PresetGroupKey } from '@constants/factoryPresets';
import { ODIN2_PRESETS } from '@constants/odin2PresetIndex';
import { ODIN2_PATCH_PARAM_KEY, ODIN2_PRESET_PARAM_KEY, findOdin2Preset, type Odin2SelectorTree } from '@engine/vstbridge/odin2Preset';
import { dx7SysexToBase64 as bytesToBase64 } from '@engine/dx7/dx7sysex';
import { usePatchKnobs } from './usePatchKnobs';

/** Pack, then category: Factory > Bass, Lukas Lundh, PSY-LION. */
const PRESET_GROUPS = presetGroupToSelectOptions(
  groupPresets(ODIN2_PRESETS, odin2PresetGroupKey),
  p => ({ value: p.id, label: p.name }),
);

/** Selector values are the engine's enum numbers (GlobalIncludes.h), not list positions. */
const OSC_TYPES = [
  { value: '2', label: 'Analog' }, { value: '3', label: 'Wavetable' }, { value: '4', label: 'Multi' },
  { value: '5', label: 'Vector' }, { value: '6', label: 'Chiptune' }, { value: '7', label: 'FM' },
  { value: '8', label: 'Phase Modulation' }, { value: '15', label: 'Noise' }, { value: '20', label: 'Wave Draw' },
  { value: '21', label: 'Chip Draw' }, { value: '22', label: 'Spectral Draw' },
];
const FILTER_TYPES = [
  { value: '1', label: 'Off' }, { value: '2', label: 'Low Pass 24' }, { value: '3', label: 'Low Pass 12' },
  { value: '4', label: 'Band Pass 24' }, { value: '5', label: 'Band Pass 12' }, { value: '6', label: 'High Pass 24' },
  { value: '7', label: 'High Pass 12' }, { value: '15', label: 'SEM 12' }, { value: '19', label: 'Diode' },
  { value: '24', label: 'Korg Low Pass' }, { value: '25', label: 'Korg High Pass' }, { value: '30', label: 'Comb' },
  { value: '35', label: 'Formant' }, { value: '40', label: 'Ring Modulator' },
];

interface KnobSpec { name: string; label: string; min?: number; max?: number; bipolar?: boolean; logarithmic?: boolean; unit?: string; step?: number }
interface ToggleSpec { name: string; label: string }

const k = (name: string, label: string, extra: Partial<KnobSpec> = {}): KnobSpec => ({ name, label, ...extra });

const oscKnobs = (n: number): KnobSpec[] => [
  k(`osc${n}_vol`, 'Volume', { unit: 'dB' }), k(`osc${n}_oct`, 'Octave', { step: 1 }), k(`osc${n}_semi`, 'Semitone', { bipolar: true, step: 1 }),
  k(`osc${n}_fine`, 'Fine', { bipolar: true, unit: 'ct' }), k(`osc${n}_position`, 'Position'), k(`osc${n}_pulsewidth`, 'Pulse Width'),
  k(`osc${n}_detune`, 'Detune'), k(`osc${n}_spread`, 'Spread'), k(`osc${n}_fm`, 'FM Amount'), k(`osc${n}_drift`, 'Drift'),
];
const filKnobs = (n: number): KnobSpec[] => [
  k(`fil${n}_freq`, 'Frequency', { logarithmic: true, unit: 'Hz' }), k(`fil${n}_res`, 'Resonance'), k(`fil${n}_gain`, 'Gain', { unit: 'dB' }),
  k(`fil${n}_env`, 'Envelope', { bipolar: true }), k(`fil${n}_kbd`, 'Key Track'), k(`fil${n}_vel`, 'Velocity'), k(`fil${n}_saturation`, 'Saturation'),
];
const envKnobs = (n: number): KnobSpec[] => [
  k(`env${n}_attack`, 'Attack', { logarithmic: true, unit: 's' }), k(`env${n}_decay`, 'Decay', { logarithmic: true, unit: 's' }),
  k(`env${n}_sustain`, 'Sustain'), k(`env${n}_release`, 'Release', { logarithmic: true, unit: 's' }),
];

const MASTER_KNOBS: KnobSpec[] = [
  k('master', 'Master', { unit: 'dB' }), k('amp_gain', 'Amp Gain', { unit: 'dB' }), k('amp_pan', 'Amp Pan', { bipolar: true }),
  k('amp_velocity', 'Amp Velocity'), k('glide', 'Glide'), k('unison_detune', 'Unison Detune'), k('unison_width', 'Unison Width'),
  k('dist_boost', 'Distortion Boost'), k('dist_drywet', 'Distortion Mix'),
];
const LFO_KNOBS: KnobSpec[] = [1, 2, 3, 4].map((n) => k(`lfo${n}_freq`, `LFO ${n} Rate`, { logarithmic: true, unit: 'Hz' }));
const FX_GROUPS: { title: string; on: string; knobs: KnobSpec[] }[] = [
  { title: 'Delay', on: 'delay_on', knobs: [k('delay_time', 'Time', { unit: 's' }), k('delay_feedback', 'Feedback'), k('delay_hp', 'High Pass'), k('delay_ducking', 'Ducking'), k('delay_dry', 'Dry'), k('delay_wet', 'Wet')] },
  { title: 'Reverb', on: 'reverb_on', knobs: [k('rev_delay', 'Pre Delay'), k('rev_mid_hall', 'Hall'), k('rev_hf_damp', 'Damping'), k('rev_eqgain', 'EQ Gain'), k('rev_eqfreq', 'EQ Frequency'), k('rev_drywet', 'Mix')] },
  { title: 'Phaser', on: 'phaser_on', knobs: [k('phaser_freq', 'Frequency'), k('phaser_feedback', 'Feedback'), k('phaser_rate', 'Rate'), k('phaser_mod', 'Depth'), k('phaser_drywet', 'Mix')] },
  { title: 'Flanger', on: 'flanger_on', knobs: [k('flanger_rate', 'Rate'), k('flanger_feedback', 'Feedback'), k('flanger_amount', 'Amount'), k('flanger_drywet', 'Mix')] },
  { title: 'Chorus', on: 'chorus_on', knobs: [k('chorus_rate', 'Rate'), k('chorus_amount', 'Amount'), k('chorus_feedback', 'Feedback'), k('chorus_drywet', 'Mix')] },
];

interface ControlsContext {
  paramByName: Map<string, VSTBridgeParam>;
  values: Map<number, number>;
  setParam: (id: number, value: number) => void;
  knobColor: string;
}

const NamedKnobs: React.FC<{ specs: KnobSpec[]; ctx: ControlsContext }> = ({ specs, ctx }) => (
  <>
    {specs.map((s) => {
      const p = ctx.paramByName.get(s.name);
      if (!p) return null;
      const unit = s.unit;
      return (
        <Knob
          key={s.name}
          label={s.label}
          value={ctx.values.get(p.id) ?? p.defaultValue}
          min={s.min ?? p.min}
          max={s.max ?? p.max}
          defaultValue={p.defaultValue}
          step={s.step}
          onChange={(v) => ctx.setParam(p.id, s.step ? Math.round(v) : v)}
          color={ctx.knobColor}
          bipolar={s.bipolar}
          logarithmic={s.logarithmic}
          formatValue={unit ? (v) => `${v >= 100 ? v.toFixed(0) : v.toFixed(2)} ${unit}` : undefined}
        />
      );
    })}
  </>
);

const NamedToggle: React.FC<{ spec: ToggleSpec; ctx: ControlsContext }> = ({ spec, ctx }) => {
  const p = ctx.paramByName.get(spec.name);
  if (!p) return null;
  return (
    <Toggle label={spec.label} value={(ctx.values.get(p.id) ?? p.defaultValue) > 0.5} onChange={(on) => ctx.setParam(p.id, on ? 1 : 0)} />
  );
};

interface Odin2ControlsProps {
  instrument: InstrumentConfig;
  onChange: (updates: Partial<InstrumentConfig>) => void;
}

export const Odin2Controls: React.FC<Odin2ControlsProps> = ({ instrument, onChange }) => {
  const { synthReady, paramByName, paramValues: values, selectors, setParam, setSelector, patchBusy, loadPatch } = usePatchKnobs(instrument, onChange);

  const { accent: accentColor, knob: knobColor, panelBg, panelStyle } = useInstrumentColors('#4a9eff');

  const stored = instrument.parameters as Record<string, unknown> | undefined;
  // An imported file is no bundled preset
  const presetId = typeof stored?.[ODIN2_PATCH_PARAM_KEY] === 'string' ? '' : String(stored?.[ODIN2_PRESET_PARAM_KEY] ?? '');

  const handlePickPreset = (id: string) => {
    const entry = findOdin2Preset(id);
    if (entry) void loadPatch(entry.name, { [ODIN2_PRESET_PARAM_KEY]: id }, entry.gainTrimDb);
  };

  const handleImportFile = (bytes: Uint8Array, fileName: string) =>
    loadPatch(fileName, { [ODIN2_PATCH_PARAM_KEY]: bytesToBase64(bytes) }, 0);

  if (!synthReady) {
    return (
      <div className="grid grid-cols-4 gap-2 p-2">
        <div className="flex items-center justify-center gap-2 p-4 text-text-secondary">
          <Loader size={16} className="animate-spin" />
          <span className="text-sm">Loading Odin2...</span>
        </div>
        <VSTBridgePanel instrument={instrument} onChange={onChange} />
      </div>
    );
  }

  const ctx: ControlsContext = { paramByName, values, setParam, knobColor };
  const section = (title: string, children: React.ReactNode, extra?: React.ReactNode) => (
    <div key={title} className={`p-2 rounded-lg border ${panelBg} break-inside-avoid`} style={panelStyle}>
      <div className="flex items-center gap-2 mb-2">
        <h3 className="font-bold uppercase tracking-tight text-sm" style={{ color: accentColor }}>{title}</h3>
        {extra}
      </div>
      <div className="flex gap-2 flex-wrap">{children}</div>
    </div>
  );
  const selector = (tree: Odin2SelectorTree, property: string, options: { value: string; label: string }[]) => (
    <CustomSelect
      value={String(selectors[`${tree}.${property}`] ?? '')}
      onChange={(v) => setSelector(`${tree}.${property}`, Number(v))}
      options={options}
      placeholder="Type"
      className="w-40"
    />
  );

  return (
    <div className="flex flex-col gap-0 overflow-y-auto">
      <div className="flex items-center gap-2 px-4 py-2 border-b border-dark-border">
        <CustomSelect
          value={presetId}
          onChange={handlePickPreset}
          options={PRESET_GROUPS}
          placeholder="Select Preset"
          disabled={patchBusy}
          className="w-72"
        />
        <PatchLoadButton synthType="Odin2" label="Import Preset File" busy={patchBusy} onLoad={(buffer, name) => handleImportFile(new Uint8Array(buffer), name)} />
      </div>
      <div className="p-4 grid grid-cols-1 xl:grid-cols-2 gap-3">
        {section('Master', <NamedKnobs specs={MASTER_KNOBS} ctx={ctx} />)}
        {[1, 2, 3].map((n) => section(
          `Oscillator ${n}`,
          <>
            <NamedKnobs specs={oscKnobs(n)} ctx={ctx} />
            <NamedToggle spec={{ name: `osc${n}_reset`, label: 'Reset' }} ctx={ctx} />
            {n > 1 && <NamedToggle spec={{ name: `osc${n}_sync`, label: 'Sync' }} ctx={ctx} />}
          </>,
          selector('osc', `osc${n}_type`, OSC_TYPES),
        ))}
        {[1, 2].map((n) => section(
          `Filter ${n}`,
          <NamedKnobs specs={filKnobs(n)} ctx={ctx} />,
          selector('misc', `fil${n}_type`, FILTER_TYPES),
        ))}
        {[1, 2, 3, 4].map((n) => section(`Envelope ${n}`, <>
          <NamedKnobs specs={envKnobs(n)} ctx={ctx} />
          <NamedToggle spec={{ name: `env${n}_loop`, label: 'Loop' }} ctx={ctx} />
        </>))}
        {section('LFOs', <NamedKnobs specs={LFO_KNOBS} ctx={ctx} />)}
        {section('Arpeggiator', <>
          <NamedToggle spec={{ name: 'arp_on', label: 'Arpeggiator' }} ctx={ctx} />
          <NamedToggle spec={{ name: 'arp_one_shot', label: 'One Shot' }} ctx={ctx} />
        </>)}
        {FX_GROUPS.map((fx) => section(fx.title, <NamedKnobs specs={fx.knobs} ctx={ctx} />, <NamedToggle spec={{ name: fx.on, label: 'On' }} ctx={ctx} />))}
      </div>
    </div>
  );
};
