/**
 * VitalControls - Custom tabbed panel for Vital Wavetable Synth
 *
 * Every parameter of the engine is on one tab: the sections below, and all that they do not draw on Other.
 * A list of names is a list and on/off is a switch, never a knob. The place of a control follows from the
 * parameter names, never from a value, so nothing moves while the sound is edited (same rule as SurgeControls).
 * Uses name→id lookup from WASM getParams() metadata.
 * Edits are stored on the instrument, see usePatchKnobs.
 */

import React, { useState } from 'react';
import { Knob } from '@components/controls/Knob';
import { Toggle } from '@components/controls/Toggle';
import { useInstrumentColors } from '@/hooks/useInstrumentColors';
import type { InstrumentConfig } from '@typedefs/instrument';
import type { VSTBridgeParam } from '@engine/vstbridge/synth-registry';
import { BridgeLoadStatus } from './BridgeLoadStatus';
import { PatchLoadButton } from './PatchLoadButton';
import { CustomSelect, type SelectOptionGroup } from '@components/common/CustomSelect';
import { VITAL_PRESETS } from '@constants/vitalPresetIndex';
import { VITAL_PATCH_PARAM_KEY, VITAL_PRESET_PARAM_KEY, findVitalPreset } from '@engine/vstbridge/vitalPreset';
import { usePatchKnobs } from './usePatchKnobs';
import { fmtHertz, fmtPercent, fmtSeconds, noteHertz } from '../curves/surgeCurves';

import { Button } from '../../ui/Button';
type VitalTab = 'osc' | 'filter' | 'env' | 'lfo' | 'fx' | 'master' | 'other';

const PRESET_GROUPS: SelectOptionGroup[] = Array.from(
  VITAL_PRESETS.reduce((map, p) => {
    const list = map.get(p.category) ?? [];
    list.push({ value: p.id, label: p.name });
    return map.set(p.category, list);
  }, new Map<string, { value: string; label: string }[]>()),
).sort(([a], [b]) => a.localeCompare(b)).map(([label, options]) => ({ label, options }));

const TABS: { id: VitalTab; label: string }[] = [
  { id: 'osc', label: 'Oscillators' },
  { id: 'filter', label: 'Filters' },
  { id: 'env', label: 'Envelopes' },
  { id: 'lfo', label: 'LFOs' },
  { id: 'fx', label: 'Effects' },
  { id: 'master', label: 'Global' },
  { id: 'other', label: 'Other' },
];

// ── Names of the list parameters (Vital: interface/look_and_feel/synth_strings.h) ─────────────────────────────────────

const SPECTRAL_MORPHS = ['None', 'Vocode', 'Formant Scale', 'Harmonic Stretch', 'Inharmonic Stretch', 'Smear', 'Random Amplitudes',
  'Low Pass', 'High Pass', 'Phase Disperse', 'Shepard Tone', 'Spectral Time Skew'];
const DESTINATIONS = ['Filter 1', 'Filter 2', 'Filter 1 + 2', 'Effects', 'Direct Out', 'Chorus', 'Compressor', 'Delay', 'Distortion',
  'Equalizer', 'Effects Filter', 'Flanger', 'Phaser', 'Reverb'];
const FILTER_MODELS = ['Analog', 'Dirty', 'Ladder', 'Digital', 'Diode', 'Formant', 'Comb', 'Phaser'];
const FILTER_STYLES = ['12 dB', '24 dB', 'Notch Blend', 'Notch Spread', 'Band / Peak / Notch'];
const FILTER_STYLES_BY_MODEL: Record<number, string[]> = {
  4: ['Low Shelf', 'Low Cut'],
  5: ['AOIE', 'AIUO', 'Vocal Tract'],
  6: ['Low High Comb', 'Low High Flange +', 'Low High Flange -', 'Band Spread Comb', 'Band Spread Flange +', 'Band Spread Flange -'],
  7: ['Positive', 'Negative'],
};
const TEMPOS = ['Freeze', '32/1', '16/1', '8/1', '4/1', '2/1', '1/1', '1/2', '1/4', '1/8', '1/16', '1/32', '1/64'];

/** The names of a list parameter by its engine value, or null when the parameter is no list. */
function listNames(name: string, valueOf: (name: string) => number): string[] | null {
  const osc = /^osc_(\d)_distortion_type$/.exec(name);
  if (osc) {
    const [first, second] = [1, 2, 3].filter((n) => n !== Number(osc[1]));
    return ['None', 'Sync', 'Formant', 'Quantize', 'Bend', 'Squeeze', 'Pulse', `FM from Oscillator ${first}`, `FM from Oscillator ${second}`,
      'FM from Sample', `RM from Oscillator ${first}`, `RM from Oscillator ${second}`, 'RM from Sample'];
  }
  if (/^osc_\d_spectral_morph_type$/.test(name)) return SPECTRAL_MORPHS;
  if (/^(osc_\d|sample)_destination$/.test(name)) return DESTINATIONS;
  if (/^filter_\w+_model$/.test(name)) return FILTER_MODELS;
  if (/^filter_\w+_style$/.test(name)) return FILTER_STYLES_BY_MODEL[Math.round(valueOf(name.replace('_style', '_model')))] ?? FILTER_STYLES;
  if (/^lfo_\d_sync_type$/.test(name)) return ['Trigger', 'Sync', 'Envelope', 'Sustain Envelope', 'Loop Point', 'Loop Hold'];
  if (/^lfo_\d_smooth_mode$/.test(name)) return ['Fade In', 'Smooth'];
  if (/^(lfo_\d|random_\d|chorus|delay|flanger|phaser)_sync$/.test(name)) return ['Seconds', 'Tempo', 'Tempo Dotted', 'Tempo Triplets', 'Keytrack'];
  if (/^(lfo_\d|random_\d|chorus|delay|flanger|phaser)_tempo$/.test(name)) return TEMPOS;
  if (name === 'delay_style') return ['Mono', 'Stereo', 'Ping Pong', 'Mid Ping Pong'];
  if (name === 'distortion_type') return ['Soft Clip', 'Hard Clip', 'Linear Fold', 'Sine Fold', 'Bit Crush', 'Down Sample'];
  if (name === 'distortion_filter_order') return ['None', 'Before', 'After'];
  if (name === 'oversampling') return ['1x', '2x', '4x', '8x'];
  return null;
}

const isSwitch = (name: string): boolean => /_(on|bypass|bipolar)$/.test(name) || /^modulation_\d+_stereo$/.test(name);

/** The text of a knob in the unit the engine gives the value (common/synth_parameters.cpp). */
function formatOf(name: string): ((v: number) => string) | undefined {
  if (/_cutoff$|^(flanger|phaser)_center$/.test(name)) return (v) => fmtHertz(noteHertz(v - 69)); // a MIDI note
  if (/^env_\d_(delay|attack|hold|decay|release)$/.test(name)) return (v) => fmtSeconds(v ** 4);
  if (/^lfo_\d_(fade|delay)_time$/.test(name)) return fmtSeconds;
  if (/_frequency$/.test(name)) return (v) => fmtHertz(2 ** v);
  if (/^(portamento_time|reverb_decay_time)$/.test(name)) return (v) => fmtSeconds(2 ** v);
  if (/^osc_\d_transpose$|^pitch_bend_range$/.test(name)) return (v) => `${Math.round(v)} st`;
  if (/^osc_\d_tune$/.test(name)) return (v) => `${Math.round(v * 100)} ct`;
  if (/_pan$/.test(name)) return (v) => (Math.round(v * 100) === 0 ? 'C' : `${v < 0 ? 'L' : 'R'}${Math.round(Math.abs(v) * 100)}`);
  if (/_voices$|^polyphony$|_wave_frame$/.test(name)) return (v) => `${Math.round(v)}`;
  if (/_(sustain|level|mix|dry_wet|resonance|amount|phase)$|^macro_control_/.test(name)) return fmtPercent;
  return undefined;
}

// ── The sections: [parameter, label] in reading order ─────────────────────────────────────────────────────────────────

type Field = [name: string, label: string];
interface Section { title: string; on?: string; fields: Field[] }

const section = (prefix: string, title: string, on: boolean, fields: Field[]): Section =>
  ({ title, on: on ? `${prefix}_on` : undefined, fields: fields.map(([name, label]) => [`${prefix}_${name}`, label]) });

const OSCILLATORS = [1, 2, 3].map((n) => section(`osc_${n}`, `Oscillator ${n}`, true, [
  ['destination', 'Output'], ['level', 'Level'], ['pan', 'Pan'],
  ['transpose', 'Transpose'], ['tune', 'Tune'], ['unison_voices', 'Voices'], ['unison_detune', 'Detune'],
  ['spectral_morph_type', 'Spectral Morph Type'], ['spectral_morph_amount', 'Spectral Morph'], ['wave_frame', 'Frame'],
  ['distortion_type', 'Distortion Type'], ['distortion_amount', 'Distortion'], ['phase', 'Phase'],
]));
const FILTERS = ['1', '2', 'fx'].map((n) => section(`filter_${n}`, n === 'fx' ? 'Effects Filter' : `Filter ${n}`, true, [
  ['model', 'Model'], ['style', 'Style'],
  ['cutoff', 'Cutoff'], ['resonance', 'Resonance'], ['drive', 'Drive'], ['blend', 'Blend'],
  ['keytrack', 'Keytrack'], ['mix', 'Mix'],
]));
const ENVELOPES = [1, 2, 3, 4, 5, 6].map((n) => section(`env_${n}`, n === 1 ? 'Envelope 1 (Amplitude)' : `Envelope ${n}`, false, [
  ['delay', 'Delay'], ['attack', 'Attack'], ['hold', 'Hold'], ['decay', 'Decay'],
  ['sustain', 'Sustain'], ['release', 'Release'],
  ['attack_power', 'Attack Curve'], ['decay_power', 'Decay Curve'], ['release_power', 'Release Curve'],
]));
const LFOS = [1, 2, 3, 4, 5, 6, 7, 8].map((n) => section(`lfo_${n}`, `LFO ${n}`, false, [
  ['sync', 'Rate Unit'], ['tempo', 'Tempo'],
  ['sync_type', 'Play Mode'], ['smooth_mode', 'Smooth Mode'],
  ['frequency', 'Frequency'], ['phase', 'Phase'], ['delay_time', 'Delay'], ['fade_time', 'Fade In'],
  ['smooth_time', 'Smooth'], ['stereo', 'Stereo'],
]));
const RATE: Field[] = [['sync', 'Rate Unit'], ['tempo', 'Tempo'], ['frequency', 'Frequency']];
const EFFECTS = [
  section('chorus', 'Chorus', true, [...RATE, ['voices', 'Voices'], ['feedback', 'Feedback'], ['mod_depth', 'Depth'], ['dry_wet', 'Mix']]),
  section('delay', 'Delay', true, [...RATE, ['feedback', 'Feedback'], ['dry_wet', 'Mix'], ['style', 'Style'], ['filter_cutoff', 'Filter Cutoff'], ['filter_spread', 'Filter Spread']]),
  section('distortion', 'Distortion', true, [['type', 'Type'], ['filter_order', 'Filter'], ['drive', 'Drive'], ['mix', 'Mix'], ['filter_cutoff', 'Filter Cutoff'], ['filter_resonance', 'Resonance']]),
  section('reverb', 'Reverb', true, [['size', 'Size'], ['decay_time', 'Decay'], ['chorus_amount', 'Chorus'], ['dry_wet', 'Mix'], ['pre_low_cutoff', 'Low Cutoff'], ['pre_high_cutoff', 'High Cutoff']]),
  section('compressor', 'Compressor', true, [['attack', 'Attack'], ['release', 'Release'], ['mix', 'Mix'], ['low_gain', 'Low Gain'], ['band_gain', 'Band Gain'], ['high_gain', 'High Gain']]),
  section('flanger', 'Flanger', true, [...RATE, ['feedback', 'Feedback'], ['center', 'Center'], ['mod_depth', 'Depth'], ['dry_wet', 'Mix']]),
  section('phaser', 'Phaser', true, [...RATE, ['feedback', 'Feedback'], ['center', 'Center'], ['mod_depth', 'Depth'], ['dry_wet', 'Mix']]),
  section('eq', 'Equalizer', true, [['low_cutoff', 'Low Cutoff'], ['low_gain', 'Low Gain'], ['band_cutoff', 'Band Cutoff'], ['band_gain', 'Band Gain'], ['high_cutoff', 'High Cutoff'], ['high_gain', 'High Gain']]),
];
const GLOBAL: Section[] = [
  { title: 'Global', fields: [['oversampling', 'Oversampling'], ['volume', 'Volume'], ['polyphony', 'Polyphony'], ['portamento_time', 'Glide Time'], ['pitch_bend_range', 'Pitch Bend'], ['velocity_track', 'Velocity']] },
  { title: 'Macros', fields: [1, 2, 3, 4].map((n): Field => [`macro_control_${n}`, `Macro ${n}`]) },
];

/** All that the sections draw; Other shows the rest, so no parameter is out of reach. */
const DRAWN = new Set([...OSCILLATORS, ...FILTERS, ...ENVELOPES, ...LFOS, ...EFFECTS, ...GLOBAL]
  .flatMap((s) => [...s.fields.map(([name]) => name), ...(s.on ? [s.on] : [])]));

const OFF = 'Off. Its controls are heard when it is switched on.';

function oscillatorNote(n: number, valueOf: (name: string) => number): string {
  if (valueOf(`osc_${n}_on`) < 0.5) return OFF;
  const idle = [['spectral_morph', 'Spectral Morph'], ['distortion', 'Distortion']].filter(([key]) => Math.round(valueOf(`osc_${n}_${key}_type`)) === 0);
  return idle.length ? `On. ${idle.map(([, label]) => label).join(' and ')} waits for a type other than None.` : 'On.';
}

function filterNote(n: string, valueOf: (name: string) => number): string {
  if (valueOf(`filter_${n}_on`) < 0.5) return OFF;
  if (n === 'fx') return 'On, after the effects.';
  const reaches = (source: string) => valueOf(`${source}_on`) > 0.5 && [Number(n) - 1, 2].includes(Math.round(valueOf(`${source}_destination`)));
  const sources = [1, 2, 3].filter((osc) => reaches(`osc_${osc}`)).map((osc) => `Oscillator ${osc}`);
  if (reaches('sample')) sources.push('Sample');
  if (valueOf(`filter_${n}_filter_input`) > 0.5) sources.push(`Filter ${n === '1' ? 2 : 1}`);
  return sources.length ? `On, fed by ${sources.join(', ')}.` : 'On, but nothing is sent here. Choose it as Output of an oscillator.';
}

// ── Controls ──────────────────────────────────────────────────────────────────────────────────────────────────────────

const ROW_HEIGHT = 88;
const SECTIONS: React.CSSProperties = { gridTemplateColumns: 'repeat(auto-fill, minmax(min(320px, 100%), 1fr))' };
const HEADING = 'text-[11px] font-medium truncate';
const NOTE = 'text-[10px] text-text-muted';

interface PanelContext {
  paramByName: Map<string, VSTBridgeParam>;
  paramValues: Map<number, number>;
  setParam: (id: number, value: number) => void;
  valueOf: (name: string) => number;
  knobColor: string;
  accentColor: string;
  panelBg: string;
  panelStyle: React.CSSProperties;
}

const ParamCell: React.FC<{ ctx: PanelContext; name: string; label: string }> = ({ ctx, name, label }) => {
  const p = ctx.paramByName.get(name);
  if (!p) return null;
  const value = ctx.paramValues.get(p.id) ?? p.defaultValue;
  const list = listNames(name, ctx.valueOf);
  if (list) {
    const options = list.map((text, i) => ({ value: String(i), label: text })).filter((_, i) => i >= p.min && i <= p.max);
    return (
      <div data-vital-param={name} data-vital-kind="list" className="col-span-2 min-w-0 flex flex-col justify-center gap-1">
        <span className="text-[10px] text-text-secondary truncate">{label}</span>
        <CustomSelect
          value={String(Math.round(value))}
          onChange={(picked) => ctx.setParam(p.id, Number(picked))}
          options={options}
          title={label}
          className="w-full h-6 text-left bg-dark-bgTertiary border border-dark-borderLight rounded text-text-primary text-[11px]"
        />
      </div>
    );
  }
  if (isSwitch(name)) {
    return (
      <div data-vital-param={name} data-vital-kind="switch" className="min-w-0 flex justify-center">
        <Toggle label={label} value={value > 0.5} onChange={(on) => ctx.setParam(p.id, on ? 1 : 0)} size="sm" />
      </div>
    );
  }
  return (
    <div data-vital-param={name} data-vital-kind="knob" className="min-w-0 flex justify-center">
      <Knob
        label={label}
        value={value}
        min={p.min}
        max={p.max}
        defaultValue={p.defaultValue}
        onChange={(v) => ctx.setParam(p.id, v)}
        size="sm"
        color={ctx.knobColor}
        bipolar={p.min < 0 && p.max === -p.min}
        formatValue={formatOf(name)}
      />
    </div>
  );
};

const SectionCard: React.FC<{ ctx: PanelContext; section: Section; note?: string }> = ({ ctx, section: { title, on, fields }, note }) => (
  <div data-vital-card={title} className={`p-2 rounded-lg border ${ctx.panelBg}`} style={ctx.panelStyle}>
    <div className="flex items-center justify-between gap-2 h-10">
      <h3 className={HEADING} style={{ color: ctx.accentColor }}>{title}</h3>
      {on && <ParamCell ctx={ctx} name={on} label="On" />}
    </div>
    {note !== undefined && <p className={`${NOTE} h-8 overflow-hidden`}>{note}</p>}
    <div className="grid grid-cols-4 grid-flow-row-dense gap-x-2 items-center" style={{ gridAutoRows: ROW_HEIGHT }}>
      {fields.map(([name, label]) => <ParamCell key={name} ctx={ctx} name={name} label={label} />)}
    </div>
  </div>
);

interface VitalControlsProps {
  instrument: InstrumentConfig;
  onChange: (updates: Partial<InstrumentConfig>) => void;
}

export const VitalControls: React.FC<VitalControlsProps> = ({
  instrument,
  onChange,
}) => {
  const [activeTab, setActiveTab] = useState<VitalTab>('osc');
  const { synthReady, load, allParams, paramByName, paramValues, setParam, patchBusy, loadPatch } = usePatchKnobs(instrument, onChange);

  const { accent: accentColor, knob: knobColor, panelBg, panelStyle } = useInstrumentColors('#b84eff');

  const stored = instrument.parameters as Record<string, unknown> | undefined;
  // An imported file is no bundled preset
  const presetId = typeof stored?.[VITAL_PATCH_PARAM_KEY] === 'string' ? '' : String(stored?.[VITAL_PRESET_PARAM_KEY] ?? '');

  const handlePickPreset = (id: string) => {
    const entry = findVitalPreset(id);
    if (entry) void loadPatch(entry.name, { [VITAL_PRESET_PARAM_KEY]: id });
  };

  const handleImportFile = (bytes: Uint8Array, fileName: string) =>
    loadPatch(fileName, { [VITAL_PATCH_PARAM_KEY]: new TextDecoder().decode(bytes) });

  const valueOf = (name: string): number => {
    const p = paramByName.get(name);
    return p ? paramValues.get(p.id) ?? p.defaultValue : 0;
  };
  const ctx: PanelContext = { paramByName, paramValues, setParam, valueOf, knobColor, accentColor, panelBg, panelStyle };

  if (!synthReady) return <BridgeLoadStatus name="Vital" load={load} />;


  const tabBarBg = 'bg-dark-bg';

  return (
    <div className="flex flex-col gap-0 overflow-y-auto">
      {/* Preset bar */}
      <div className="flex items-center gap-2 px-4 py-2 border-b border-dark-border">
        <CustomSelect
          value={presetId}
          onChange={handlePickPreset}
          options={PRESET_GROUPS}
          placeholder="Select Preset"
          disabled={patchBusy}
          className="w-64"
        />
        <PatchLoadButton synthType="Vital" label="Import Preset File" busy={patchBusy} onLoad={(buffer, name) => handleImportFile(new Uint8Array(buffer), name)} />
      </div>

      {/* Tab bar */}
      <div className={`flex gap-1 px-4 py-2 ${tabBarBg} border-b border-dark-border`}>
        {TABS.map(tab => (
          <Button variant="default" size="sm" role="tab" aria-selected={activeTab === tab.id}
            key={tab.id}
            onClick={() => setActiveTab(tab.id)}
            className={`px-3 py-1.5 text-xs rounded transition-all ${
              activeTab === tab.id
                ? 'bg-accent-primary text-text-inverse'
                : 'bg-dark-bgTertiary text-text-secondary hover:bg-dark-bgHover'
            }`}
          >
            {tab.label}
          </Button>
        ))}
      </div>

      {/* Tab content */}
      <div className="p-4 flex flex-col gap-4">
        {activeTab === 'lfo' && <LfoTabContent ctx={ctx} />}
        {activeTab === 'other' && <OtherParamsTab ctx={ctx} allParams={allParams} />}
        {activeTab !== 'lfo' && activeTab !== 'other' && (
          <div className="grid gap-4 items-start" style={SECTIONS}>
            {activeTab === 'osc' && OSCILLATORS.map((s, i) => <SectionCard key={s.title} ctx={ctx} section={s} note={oscillatorNote(i + 1, valueOf)} />)}
            {activeTab === 'filter' && ['1', '2', 'fx'].map((n, i) => <SectionCard key={n} ctx={ctx} section={FILTERS[i]} note={filterNote(n, valueOf)} />)}
            {activeTab === 'env' && ENVELOPES.map((s) => <SectionCard key={s.title} ctx={ctx} section={s} />)}
            {activeTab === 'fx' && EFFECTS.map((s) => <SectionCard key={s.title} ctx={ctx} section={s} note={valueOf(s.on!) > 0.5 ? 'On.' : OFF} />)}
            {activeTab === 'master' && GLOBAL.map((s) => <SectionCard key={s.title} ctx={ctx} section={s} />)}
          </div>
        )}
      </div>
    </div>
  );
};

/** LFO 1-8, one at a time. */
const LfoTabContent: React.FC<{ ctx: PanelContext }> = ({ ctx }) => {
  const [activeLfo, setActiveLfo] = useState(1);
  return (
    <>
      <div className="flex flex-wrap gap-1">
        {LFOS.map((lfo, i) => (
          <Button variant="default" size="sm" aria-pressed={activeLfo === i + 1} data-ui="button"
            key={lfo.title}
            onClick={() => setActiveLfo(i + 1)}
            className={`px-2.5 py-1 text-xs rounded transition-all ${
              activeLfo === i + 1
                ? 'bg-accent-primary text-text-inverse'
                : 'bg-dark-bgTertiary text-text-secondary hover:bg-dark-bgHover'
            }`}
          >
            {lfo.title}
          </Button>
        ))}
      </div>
      <div className="grid gap-4 items-start" style={SECTIONS}>
        <SectionCard ctx={ctx} section={LFOS[activeLfo - 1]}
          note="Heard only when the preset sends this LFO to a control. Frequency counts in Seconds, Tempo in the tempo units." />
      </div>
    </>
  );
};

/** Every parameter that no section draws, grouped by the first two words of its name. */
const OtherParamsTab: React.FC<{ ctx: PanelContext; allParams: VSTBridgeParam[] }> = ({ ctx, allParams }) => {
  const groups = new Map<string, VSTBridgeParam[]>();
  for (const p of allParams) {
    if (DRAWN.has(p.name)) continue;
    const prefix = p.name.split('_').slice(0, 2).join('_');
    groups.set(prefix, [...(groups.get(prefix) ?? []), p]);
  }
  const words = (name: string) => name.replace(/_/g, ' ').replace(/\b[a-z]/g, (c) => c.toUpperCase());
  return (
    <div className="grid gap-4 items-start" style={SECTIONS}>
      {Array.from(groups, ([prefix, params]) => (
        <SectionCard key={prefix} ctx={ctx}
          section={{ title: words(prefix), fields: params.map((p): Field => [p.name, words(p.name.replace(`${prefix}_`, ''))]) }} />
      ))}
    </div>
  );
};
