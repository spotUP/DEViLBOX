/**
 * WasmParamEditor.tsx — Generic interactive editor for WASM replayer formats
 *
 * All Phase 2 WASM replayer formats (FutureComposer, ActivisionPro, Actionamics,
 * SoundControl, FaceTheMusic, QuadraComposer, etc.) share the same string-based
 * instrument parameter API: _xxx_get_instrument_param(handle, inst, "paramName")
 *
 * This component takes a list of parameter descriptors and renders knobs/selectors
 * for each, pushing changes to the WASM engine in real-time.
 */

import { CustomSelect } from '@components/common/CustomSelect';
import { Toggle } from '@components/controls/Toggle';
import React, { useState, useEffect } from 'react';
import { Knob } from '@components/controls/Knob';
import { ParamSection, ParamKnobCell, PARAM_LABEL } from '@components/instruments/shared';

// ── Param descriptor types ──────────────────────────────────────────────

export interface WasmParamDescriptor {
  /** WASM param name string (e.g. "volume", "vibSpeed") */
  key: string;
  /** Display label */
  label: string;
  /** Minimum value */
  min: number;
  /** Maximum value */
  max: number;
  /** Step increment (default 1) */
  step?: number;
  /** Display type: 'knob' (default) or 'select' with options */
  type?: 'knob' | 'select' | 'checkbox';
  /** Options for 'select' type */
  options?: { value: number; label: string }[];
  /** Starts a new section with this title; the params after it belong to it */
  section?: string;
  /** Unit shown after the knob's value readout (only where the replayer's unit is known) */
  unit?: string;
  /** Value readout of the knob; overrides the default (signed for a range below zero) */
  format?: (value: number) => string;
  /** Shown only when this returns true; reads the other params of the same instrument */
  visibleWhen?: (get: (key: string) => number | undefined) => boolean;
}

export interface WasmFormatDescriptor {
  /** Format display name */
  name: string;
  /** Brand color for the editor */
  brandColor: string;
  /** Parameter descriptors */
  params: WasmParamDescriptor[];
  /** Number of instruments (if known statically) */
  numInstruments?: number;
}

// ── Engine interface for string-param formats ───────────────────────────

export interface WasmParamEngine {
  /** Send a param request to the worklet */
  requestParam(inst: number, param: string): void;
  /** Set a param value */
  setParam(inst: number, param: string, value: number): void;
  /** Subscribe to param value responses */
  onParamValue(callback: (inst: number, param: string, value: number) => void): () => void;
}

// ── Component ───────────────────────────────────────────────────────────

interface WasmParamEditorProps {
  descriptor: WasmFormatDescriptor;
  /** Number of instruments in the loaded module */
  instrumentCount: number;
  /** Get a param value (cached) */
  getParam: (inst: number, param: string) => number | undefined;
  /** Set a param value (pushes to WASM) */
  setParam: (inst: number, param: string, value: number) => void;
  /** Request all params for an instrument from WASM */
  requestAllParams: (inst: number) => void;
  /** Instrument names (optional) */
  instrumentNames?: string[];
}

export const WasmParamEditor: React.FC<WasmParamEditorProps> = ({
  descriptor,
  instrumentCount,
  getParam,
  setParam,
  requestAllParams,
  instrumentNames,
}) => {
  const [selectedInst, setSelectedInst] = useState(0);
  // The count can shrink under the selection when another song loads.
  const inst = Math.min(selectedInst, Math.max(0, instrumentCount - 1));

  // Request params when instrument changes
  useEffect(() => {
    if (instrumentCount > 0) {
      requestAllParams(inst);
    }
  }, [inst, instrumentCount, requestAllParams]);

  if (instrumentCount === 0) {
    return (
      <div className="p-2 bg-dark-bg">
        <ParamSection title={descriptor.name}>
          <span className={PARAM_LABEL}>No instrument data. Load a {descriptor.name} file first.</span>
        </ParamSection>
      </div>
    );
  }

  const sections = groupSections(descriptor.params, (key) => getParam(inst, key));

  return (
    <div className="flex flex-col gap-2 p-2 bg-dark-bg text-text-primary">
      <ParamSection className="!flex-row flex-wrap items-center !gap-4">
        <span className="text-[10px] font-mono uppercase tracking-widest text-accent-primary">{descriptor.name}</span>
        <label className="flex items-center gap-2">
          <span className={PARAM_LABEL}>Instrument</span>
          <CustomSelect
            value={String(inst)}
            onChange={(v) => setSelectedInst(Number(v))}
            options={Array.from({ length: instrumentCount }, (_, i) => ({ value: String(i), label: instrumentNames?.[i] || `Instrument ${i}` }))}
            className={SELECT_CLASS}
          />
        </label>
        <span className="text-[10px] font-mono text-text-muted">{inst + 1} of {instrumentCount}</span>
      </ParamSection>

      {/* As many columns as the panel has room for; each section is one card */}
      <div className="grid grid-cols-[repeat(auto-fit,minmax(260px,1fr))] gap-2 items-start">
        {sections.map((section, i) => {
          const selects = section.params.filter((p) => p.type === 'select' && p.options);
          const toggles = section.params.filter((p) => p.type === 'checkbox');
          const knobs = section.params.filter((p) => !selects.includes(p) && !toggles.includes(p));
          const value = (p: WasmParamDescriptor) => getParam(inst, p.key) ?? p.min;
          return (
            <ParamSection key={`${i}-${section.title}`} title={section.title}>
              {selects.map((p) => (
                <label key={p.key} className="flex items-center gap-2">
                  <span className={`${PARAM_LABEL} w-24 shrink-0`}>{p.label}</span>
                  <CustomSelect
                    value={String(value(p))}
                    onChange={(v) => setParam(inst, p.key, Number(v))}
                    options={p.options!.map((o) => ({ value: String(o.value), label: o.label }))}
                    className={`${SELECT_CLASS} flex-1 min-w-0`}
                  />
                </label>
              ))}
              {toggles.length > 0 && (
                <div className="flex flex-wrap gap-x-3 gap-y-2">
                  {toggles.map((p) => (
                    <Toggle key={p.key} label={p.label} value={value(p) !== 0} tone="primary" size="sm"
                      onChange={(on) => setParam(inst, p.key, on ? 1 : 0)} />
                  ))}
                </div>
              )}
              {knobs.length > 0 && (
                <div className="flex flex-wrap gap-x-1 gap-y-2">
                  {knobs.map((p) => (
                    <ParamKnobCell key={p.key} label={p.label}>
                      <Knob
                        value={value(p)}
                        min={p.min}
                        max={p.max}
                        step={p.step ?? 1}
                        size="sm"
                        tone="primary"
                        bipolar={p.min < 0}
                        unit={p.unit}
                        title={`${p.label} (${p.min} to ${p.max})`}
                        formatValue={p.format ?? (p.min < 0 ? signed : whole)}
                        onChange={(v) => setParam(inst, p.key, Math.round(v))}
                      />
                    </ParamKnobCell>
                  ))}
                </div>
              )}
            </ParamSection>
          );
        })}
      </div>
    </div>
  );
};

const SELECT_CLASS = 'bg-dark-bgTertiary border border-dark-borderLight rounded text-text-primary font-mono text-xs';
const whole = (v: number) => `${Math.round(v)}`;
const signed = (v: number) => (v > 0 ? `+${Math.round(v)}` : `${Math.round(v)}`);

/** The shown params grouped under their section titles; a section whose params are all hidden is left out. */
export function groupSections(
  params: WasmParamDescriptor[],
  get: (key: string) => number | undefined,
): Array<{ title: string; params: WasmParamDescriptor[] }> {
  const out: Array<{ title: string; params: WasmParamDescriptor[] }> = [];
  let current = 'General';
  for (const p of params) {
    if (p.section) current = p.section;
    if (p.visibleWhen && !p.visibleWhen(get)) continue;
    const last = out[out.length - 1];
    if (last?.title === current) last.params.push(p);
    else out.push({ title: current, params: [p] });
  }
  return out;
}

// ── Format descriptors ──────────────────────────────────────────────────

// ProTrekkr synth: keys are the Synth_Parameters field names the shim reads and writes (ptk_shim.cpp).
// Ranges follow CSynth::ChangeParameters: modulation amounts centre on 64; envelope times are samples,
// the original editor's slider is samples / 512 over 0..128, so 65536 at the top.
// Synthprg decides sample versus synth as the replayer does: 0 plays the sample only (synth parameters
// hidden), 1 runs the synth on this instrument's sample, n runs it on the sample of instrument n - 2.
const PTK_WAVES = ['Sine', 'Sawtooth', 'Pulse', 'White Noise', 'Off', 'Sample', 'Triangle'].map((label, value) => ({ value, label }));
const PTK_MOD_TARGETS: Array<[string, string]> = [
  ['osc_1_pw', 'Oscillator 1 Pulse Width'], ['osc_2_pw', 'Oscillator 2 Pulse Width'],
  ['osc_1_pitch', 'Oscillator 1 Pitch'], ['osc_2_pitch', 'Oscillator 2 Pitch'],
  ['osc_1_volume', 'Oscillator 1 Volume'], ['osc_2_volume', 'Oscillator 2 Volume'],
  ['vcf_cutoff', 'Filter Cutoff'], ['vcf_resonance', 'Filter Resonance'],
];
const ptkModulation = (src: string, title: string): WasmParamDescriptor[] => PTK_MOD_TARGETS.map(([t, label], i) => (
  { key: `${src}_${t}`, label, min: 0, max: 128, section: i === 0 ? `${title} Modulation` : undefined }));
const ptkShape = (src: string, title: string, maxTime: number): WasmParamDescriptor[] => [
  { key: `${src}_attack`, label: 'Attack', min: 0, max: maxTime, section: title },
  { key: `${src}_decay`, label: 'Decay', min: 0, max: maxTime },
  { key: `${src}_sustain`, label: 'Sustain', min: 0, max: 128 },
  { key: `${src}_release`, label: 'Release', min: 0, max: maxTime },
  { key: `${src}_disto`, label: 'Distortion', min: 0, max: 128 },
];
const PTK_SYNTH_PARAMS: WasmParamDescriptor[] = [
  { key: 'osc_1_waveform', label: 'Oscillator 1 Waveform', min: 0, max: 6, type: 'select', options: PTK_WAVES, section: 'Oscillators' },
  { key: 'osc_2_waveform', label: 'Oscillator 2 Waveform', min: 0, max: 6, type: 'select', options: PTK_WAVES },
  { key: 'osc_combine', label: 'Combine', min: 0, max: 3, type: 'select', options: ['Add', 'Subtract', 'Multiply', 'Divide'].map((label, value) => ({ value, label })) },
  { key: 'osc_1_pw', label: 'Oscillator 1 Pulse Width', min: 0, max: 512 },
  { key: 'osc_2_pw', label: 'Oscillator 2 Pulse Width', min: 0, max: 512 },
  { key: 'osc_2_detune', label: 'Oscillator 2 Detune', min: 0, max: 128 },
  { key: 'osc_2_finetune', label: 'Oscillator 2 Finetune', min: 0, max: 127 },
  { key: 'osc_sync', label: 'Oscillator Sync', min: 0, max: 1, type: 'checkbox' },
  { key: 'osc_3_volume', label: 'Sub Oscillator Volume', min: 0, max: 128 },
  { key: 'osc_3_switch', label: 'Sub Oscillator', min: 0, max: 1, type: 'checkbox' },
  { key: 'osc_3_interval', label: 'Sub Oscillator Interval', min: 0, max: 24 },
  { key: 'vcf_type', label: 'Filter Type', min: 0, max: 4, type: 'select', options: ['Low Pass', 'High Pass', 'Off', 'Moog Low Pass', 'Moog Band Pass'].map((label, value) => ({ value, label })), section: 'Filter' },
  { key: 'vcf_cutoff', label: 'Cutoff', min: 0, max: 127 },
  { key: 'vcf_resonance', label: 'Resonance', min: 0, max: 127 },
  ...ptkShape('env_1', 'Envelope 1', 65536),
  ...ptkShape('env_2', 'Envelope 2', 65536),
  { key: 'lfo_1_period', label: 'LFO 1 Period', min: 0, max: 128, section: 'LFO Rates' },
  { key: 'lfo_2_period', label: 'LFO 2 Period', min: 0, max: 128 },
  ...ptkShape('lfo_1', 'LFO 1 Envelope', 65536),
  ...ptkShape('lfo_2', 'LFO 2 Envelope', 65536),
  ...ptkModulation('env_1', 'Envelope 1'),
  ...ptkModulation('env_2', 'Envelope 2'),
  ...ptkModulation('lfo_1', 'LFO 1'),
  ...ptkModulation('lfo_2', 'LFO 2'),
  { key: 'ptc_glide', label: 'Glide', min: 0, max: 128, section: 'Global' },
  { key: 'disto', label: 'Distortion', min: 0, max: 128 },
  { key: 'glb_volume', label: 'Volume', min: 0, max: 128 },
];
const PROTREKKR_DESCRIPTOR: WasmFormatDescriptor = {
  name: 'ProTrekkr Synth',
  brandColor: '#44aaff',
  params: [
    { key: 'synthprg', label: 'Synth', min: 0, max: 129, type: 'select', section: 'Instrument', options: [
      { value: 0, label: 'Off (Sample Only)' }, { value: 1, label: 'On (This Instrument Sample)' },
      ...Array.from({ length: 128 }, (_, n) => ({ value: n + 2, label: `On (Instrument ${n.toString(16).toUpperCase().padStart(2, '0')} Sample)` })),
    ] },
    { key: 'sample_vol', label: 'Sample Volume', min: 0, max: 128 },
    ...Array.from({ length: 16 }, (_, s): WasmParamDescriptor => ({
      key: `basenote_${s}`, label: `Split ${s + 1} Base Note`, min: 0, max: 119, section: s === 0 ? 'Sample Splits' : undefined,
      visibleWhen: (get) => (get(`sample_type_${s}`) ?? 0) !== 0,
    })),
    ...PTK_SYNTH_PARAMS.map((p): WasmParamDescriptor => ({ ...p, visibleWhen: (get) => (get('synthprg') ?? 1) !== 0 })),
  ],
};

export const WASM_FORMAT_DESCRIPTORS: Record<string, WasmFormatDescriptor> = {
  ProTrekkrSynth: PROTREKKR_DESCRIPTOR,
  ActivisionProWasmSynth: {
    name: 'Activision Pro',
    brandColor: '#ff4466',
    params: [
      { key: 'volume', label: 'Volume', min: 0, max: 64, section: 'Sample' },
      { key: 'sampleNumber', label: 'Sample Number', min: 0, max: 255 },
      { key: 'sampleNumber2', label: 'Sample Number 2', min: 0, max: 255 },
      { key: 'sampleStartOffset', label: 'Start Offset', min: 0, max: 65535 },
      { key: 'fineTune', label: 'Fine Tune', min: -128, max: 127 },
      { key: 'envelopeNumber', label: 'Envelope', min: 0, max: 255, section: 'Envelope' },
      { key: 'portamentoAdd', label: 'Portamento', min: 0, max: 255, section: 'Effects' },
      { key: 'enabledEffectFlags', label: 'Effect Flags', min: 0, max: 255 },
      { key: 'stopResetEffectDelay', label: 'Effect Delay', min: 0, max: 255 },
      { key: 'arpeggioTable0', label: 'Arpeggio 0', min: -128, max: 127, section: 'Arpeggio' },
      { key: 'arpeggioTable1', label: 'Arpeggio 1', min: -128, max: 127 },
      { key: 'arpeggioTable2', label: 'Arpeggio 2', min: -128, max: 127 },
      { key: 'arpeggioTable3', label: 'Arpeggio 3', min: -128, max: 127 },
      { key: 'fixedOrTransposedNote', label: 'Fixed Note', min: 0, max: 255, section: 'Pitch' },
      { key: 'transpose', label: 'Transpose', min: -128, max: 127 },
      { key: 'vibratoNumber', label: 'Vibrato Number', min: 0, max: 255, section: 'Vibrato' },
      { key: 'vibratoDelay', label: 'Vibrato Delay', min: 0, max: 255 },
    ],
  },

  FutureComposerWasmSynth: {
    name: 'Future Composer',
    brandColor: '#44aaff',
    params: [
      { key: 'speed', label: 'Speed', min: 0, max: 255, section: 'Voice' },
      { key: 'frqNumber', label: 'Frequency Table', min: 0, max: 255 },
      { key: 'vibSpeed', label: 'Vibrato Speed', min: -128, max: 127, section: 'Vibrato' },
      { key: 'vibDepth', label: 'Vibrato Depth', min: -128, max: 127 },
      { key: 'vibDelay', label: 'Vibrato Delay', min: 0, max: 255 },
    ],
  },

  ActionamicsWasmSynth: {
    name: 'Actionamics',
    brandColor: '#ff8844',
    params: [
      { key: 'noteTranspose', label: 'Transpose', min: -128, max: 127, section: 'Pitch' },
      { key: 'portamentoIncrement', label: 'Portamento Increment', min: 0, max: 255 },
      { key: 'portamentoDelay', label: 'Portamento Delay', min: 0, max: 255 },
      { key: 'attackEndVolume', label: 'Attack End Volume', min: 0, max: 255, section: 'ADSR' },
      { key: 'attackSpeed', label: 'Attack Speed', min: 0, max: 255 },
      { key: 'decayEndVolume', label: 'Decay End Volume', min: 0, max: 255 },
      { key: 'decaySpeed', label: 'Decay Speed', min: 0, max: 255 },
      { key: 'sustainDelay', label: 'Sustain Delay', min: 0, max: 255 },
      { key: 'releaseEndVolume', label: 'Release End Volume', min: 0, max: 255 },
      { key: 'releaseSpeed', label: 'Release Speed', min: 0, max: 255 },
      { key: 'sampleNumberListNumber', label: 'Sample List', min: 0, max: 255, section: 'Lists' },
      { key: 'arpeggioListNumber', label: 'Arpeggio List', min: 0, max: 255 },
      { key: 'frequencyListNumber', label: 'Frequency List', min: 0, max: 255 },
    ],
  },

  // Bank presets (soundMonPresets): sm_set_instrument_param keys, written into instrument.parameters.
  SoundMonWasmSynth: {
    name: 'SoundMon',
    brandColor: '#44aaff',
    params: [
      { key: 'volume', label: 'Volume', min: 0, max: 64, section: 'Wave' },
      { key: 'waveTable', label: 'Wave Table', min: 0, max: 255 },
      { key: 'waveLength', label: 'Wave Length', min: 0, max: 255 },
      { key: 'adsrControl', label: 'Envelope Control', min: 0, max: 255, section: 'Envelope' },
      { key: 'adsrTable', label: 'Envelope Table', min: 0, max: 255 },
      { key: 'adsrLength', label: 'Envelope Length', min: 0, max: 255 },
      { key: 'adsrSpeed', label: 'Envelope Speed', min: 0, max: 255 },
      { key: 'lfoControl', label: 'LFO Control', min: 0, max: 255, section: 'LFO' },
      { key: 'lfoTable', label: 'LFO Table', min: 0, max: 255 },
      { key: 'lfoDepth', label: 'LFO Depth', min: 0, max: 255 },
      { key: 'lfoLength', label: 'LFO Length', min: 0, max: 255 },
      { key: 'lfoDelay', label: 'LFO Delay', min: 0, max: 255 },
      { key: 'lfoSpeed', label: 'LFO Speed', min: 0, max: 255 },
      { key: 'egControl', label: 'Wave Envelope Control', min: 0, max: 255, section: 'Wave Envelope' },
      { key: 'egTable', label: 'Wave Envelope Table', min: 0, max: 255 },
      { key: 'egLength', label: 'Wave Envelope Length', min: 0, max: 255 },
      { key: 'egDelay', label: 'Wave Envelope Delay', min: 0, max: 255 },
      { key: 'egSpeed', label: 'Wave Envelope Speed', min: 0, max: 255 },
      { key: 'fxControl', label: 'Effect Control', min: 0, max: 255, section: 'Effect' },
      { key: 'fxSpeed', label: 'Effect Speed', min: 0, max: 255 },
      { key: 'fxDelay', label: 'Effect Delay', min: 0, max: 255 },
      { key: 'modControl', label: 'Modulation Control', min: 0, max: 255, section: 'Modulation' },
      { key: 'modTable', label: 'Modulation Table', min: 0, max: 255 },
      { key: 'modSpeed', label: 'Modulation Speed', min: 0, max: 255 },
      { key: 'modDelay', label: 'Modulation Delay', min: 0, max: 255 },
      { key: 'modLength', label: 'Modulation Length', min: 0, max: 255 },
    ],
  },
  SoundControlWasmSynth: {
    name: 'Sound Control',
    brandColor: '#66cc44',
    params: [
      { key: 'attackSpeed', label: 'Attack Speed', min: 0, max: 255, section: 'Envelope' },
      { key: 'attackIncrement', label: 'Attack Increment', min: 0, max: 255 },
      { key: 'decaySpeed', label: 'Decay Speed', min: 0, max: 255 },
      { key: 'decayDecrement', label: 'Decay Decrement', min: 0, max: 255 },
      { key: 'decayValue', label: 'Decay Value', min: 0, max: 65535 },
      { key: 'releaseSpeed', label: 'Release Speed', min: 0, max: 255 },
      { key: 'releaseDecrement', label: 'Release Decrement', min: 0, max: 255 },
      { key: 'sampleCommandCount', label: 'Command Count', min: 0, max: 255, section: 'Script' },
    ],
  },

  FaceTheMusicWasmSynth: {
    name: 'Face The Music',
    brandColor: '#cc44ff',
    params: [
      { key: 'oneshotLength', label: 'Oneshot Length', min: 0, max: 65535, section: 'Sample' },
      { key: 'loopStart', label: 'Loop Start', min: 0, max: 65535 },
      { key: 'loopLength', label: 'Loop Length', min: 0, max: 65535 },
      { key: 'totalLength', label: 'Total Length', min: 0, max: 65535 },
    ],
  },

  QuadraComposerWasmSynth: {
    name: 'QuadraComposer',
    brandColor: '#44ffaa',
    params: [
      { key: 'volume', label: 'Volume', min: 0, max: 64, section: 'Sample' },
      { key: 'length', label: 'Length', min: 0, max: 131072 },
      { key: 'loopStart', label: 'Loop Start', min: 0, max: 131072 },
      { key: 'loopLength', label: 'Loop Length', min: 0, max: 131072 },
      { key: 'fineTune', label: 'Fine Tune', min: 0, max: 15 },
      { key: 'controlByte', label: 'Control', min: 0, max: 255 },
    ],
  },

  // ArtOfNoise, MusicAssembler, BenDaglish don't have string-param API
  // They'll get minimal editors showing what's available

  MusicAssemblerSynth: {
    name: 'Music-Assembler',
    brandColor: '#aaaa44',
    params: [
      { key: 'sampleNumber', label: 'Sample Number', min: 0, max: 255, section: 'Sample' },
      { key: 'attack', label: 'Attack', min: 0, max: 255, section: 'ADSR' },
      { key: 'decaySustain', label: 'Decay/Sustain', min: 0, max: 255 },
      { key: 'release', label: 'Release', min: 0, max: 255 },
      { key: 'hold', label: 'Hold', min: 0, max: 255 },
      { key: 'vibratoDelay', label: 'Vibrato Delay', min: 0, max: 255, section: 'Vibrato' },
      { key: 'vibratoSpeed', label: 'Vibrato Speed', min: 0, max: 255 },
      { key: 'vibratoLevel', label: 'Vibrato Level', min: 0, max: 255 },
      { key: 'arpeggio', label: 'Arpeggio', min: 0, max: 255, section: 'Effects' },
      { key: 'fxArpSpdlp', label: 'Effect/Arpeggio Speed', min: 0, max: 255 },
      { key: 'keyWaveRate', label: 'Key/Wave', min: 0, max: 255 },
      { key: 'waveLevelSpeed', label: 'Wave Level/Speed', min: 0, max: 255 },
    ],
  },

  BenDaglishSynth: {
    name: 'Ben Daglish',
    brandColor: '#44aaaa',
    params: [
      { key: 'sampleNumber', label: 'Sample Number', min: -32768, max: 32767, section: 'Sample' },
      { key: 'length', label: 'Length', min: 0, max: 65535 },
      { key: 'loopOffset', label: 'Loop Offset', min: 0, max: 131072 },
      { key: 'loopLength', label: 'Loop Length', min: 0, max: 65535 },
      { key: 'volume', label: 'Volume', min: 0, max: 64 },
      { key: 'volumeFadeSpeed', label: 'Volume Fade', min: -32768, max: 32767, section: 'Volume' },
      { key: 'portamentoDuration', label: 'Portamento Duration', min: -32768, max: 32767, section: 'Portamento' },
      { key: 'portamentoAddValue', label: 'Portamento Add', min: -32768, max: 32767 },
      { key: 'vibratoDepth', label: 'Vibrato Depth', min: 0, max: 65535, section: 'Vibrato' },
      { key: 'vibratoAddValue', label: 'Vibrato Add', min: 0, max: 65535 },
      { key: 'noteTranspose', label: 'Transpose', min: -32768, max: 32767, section: 'Pitch' },
      { key: 'fineTunePeriod', label: 'Fine Tune', min: 0, max: 65535 },
    ],
  },

  ArtOfNoiseSynth: {
    name: 'Art of Noise',
    brandColor: '#aa44aa',
    params: [
      { key: 'type', label: 'Type', min: 0, max: 1, type: 'select', section: 'General',
        options: [{ value: 0, label: 'Sample' }, { value: 1, label: 'Synth' }] },
      { key: 'volume', label: 'Volume', min: 0, max: 64 },
      { key: 'fineTune', label: 'Fine Tune', min: 0, max: 15 },
      { key: 'waveform', label: 'Waveform', min: 0, max: 255 },
      { key: 'envelopeStart', label: 'Envelope Start', min: 0, max: 255, section: 'Envelope' },
      { key: 'envelopeAdd', label: 'Envelope Add', min: 0, max: 255 },
      { key: 'envelopeEnd', label: 'Envelope End', min: 0, max: 255 },
      { key: 'envelopeSub', label: 'Envelope Sub', min: 0, max: 255 },
      { key: 'startOffset', label: 'Start Offset', min: 0, max: 131072, section: 'Sample' },
      { key: 'length', label: 'Length', min: 0, max: 131072 },
      { key: 'loopStart', label: 'Loop Start', min: 0, max: 131072 },
      { key: 'loopLength', label: 'Loop Length', min: 0, max: 131072 },
      { key: 'synthLength', label: 'Synth Length', min: 0, max: 255, section: 'Synth' },
      { key: 'vibParam', label: 'Vibrato Parameter', min: 0, max: 255 },
      { key: 'vibDelay', label: 'Vibrato Delay', min: 0, max: 255 },
      { key: 'vibWave', label: 'Vibrato Wave', min: 0, max: 3, type: 'select',
        options: [{ value: 0, label: 'Sine' }, { value: 1, label: 'Triangle' }, { value: 2, label: 'Rectangle' }, { value: 3, label: 'Off' }] },
      { key: 'waveSpeed', label: 'Wave Speed', min: 0, max: 255, section: 'Wavetable' },
      { key: 'waveLength', label: 'Wave Length', min: 0, max: 255 },
      { key: 'waveLoopStart', label: 'Wave Loop', min: 0, max: 255 },
      { key: 'waveLoopLength', label: 'Wave Repeat', min: 0, max: 255 },
      { key: 'waveLoopControl', label: 'Loop Control', min: 0, max: 2, type: 'select',
        options: [{ value: 0, label: 'Normal' }, { value: 1, label: 'Backwards' }, { value: 2, label: 'Ping-Pong' }] },
    ],
  },

  DssWasmSynth: {
    name: 'Digital Sound Studio',
    brandColor: '#66aacc',
    params: [
      { key: 'volume', label: 'Volume', min: 0, max: 64, section: 'Sample' },
      { key: 'length', label: 'Length', min: 0, max: 131072 },
      { key: 'loopStart', label: 'Loop Start', min: 0, max: 131072 },
      { key: 'loopLength', label: 'Loop Length', min: 0, max: 131072 },
      { key: 'fineTune', label: 'Fine Tune', min: -8, max: 7 },
      { key: 'frequency', label: 'Frequency', min: 0, max: 65535 },
      { key: 'startOffset', label: 'Start Offset', min: 0, max: 65535 },
    ],
  },

  SynthesisWasmSynth: {
    name: 'Synthesis',
    brandColor: '#cc66aa',
    params: [
      { key: 'volume', label: 'Volume', min: 0, max: 64, section: 'Sample' },
      { key: 'waveformNumber', label: 'Waveform', min: 0, max: 255 },
      { key: 'waveformLength', label: 'Wave Length', min: 0, max: 65535 },
      { key: 'synthesisEnabled', label: 'Synth On', min: 0, max: 1, type: 'checkbox' },
      { key: 'adsrEnabled', label: 'ADSR On', min: 0, max: 1, type: 'checkbox', section: 'ADSR' },
      { key: 'adsrTableNumber', label: 'ADSR Table', min: 0, max: 255 },
      { key: 'adsrTableLength', label: 'ADSR Length', min: 0, max: 255 },
      { key: 'egcMode', label: 'EGC Mode', min: 0, max: 3, section: 'EGC' },
      { key: 'egcTableNumber', label: 'EGC Table', min: 0, max: 255 },
      { key: 'egcTableLength', label: 'EGC Length', min: 0, max: 255 },
      { key: 'egcOffset', label: 'EGC Offset', min: 0, max: 255 },
      { key: 'arpeggioStart', label: 'Arpeggio Start', min: 0, max: 255, section: 'Arpeggio' },
      { key: 'arpeggioLength', label: 'Arpeggio Length', min: 0, max: 255 },
      { key: 'arpeggioRepeatLength', label: 'Arpeggio Repeat', min: 0, max: 255 },
      { key: 'vibratoSpeed', label: 'Vibrato Speed', min: 0, max: 255, section: 'Vibrato' },
      { key: 'vibratoLevel', label: 'Vibrato Level', min: 0, max: 255 },
      { key: 'vibratoDelay', label: 'Vibrato Delay', min: 0, max: 255 },
      { key: 'portamentoSpeed', label: 'Portamento', min: 0, max: 255, section: 'Effects' },
      { key: 'effect', label: 'Effect', min: 0, max: 255 },
      { key: 'effectArg1', label: 'Effect Argument 1', min: 0, max: 255 },
      { key: 'effectArg2', label: 'Effect Argument 2', min: 0, max: 255 },
      { key: 'effectArg3', label: 'Effect Argument 3', min: 0, max: 255 },
    ],
  },

  // T0AST (BeRo): field order and ranges of t0ast_set_instrument_param over struct Instrument.
  // Envelope rates are per-sample steps (decay and release count down, so they are negative).
  T0astWasmSynth: {
    name: 'T0AST',
    brandColor: '#66bbdd',
    params: [
      { key: 'wave', label: 'Waveform', min: 0, max: 6, type: 'select', section: 'Oscillator', options: [
        { value: 0, label: 'Sine' }, { value: 1, label: 'Triangle' }, { value: 2, label: 'Square' },
        { value: 3, label: 'Saw Up' }, { value: 4, label: 'Saw Down' }, { value: 5, label: 'Noise' },
        { value: 6, label: 'TB-303' },
      ] },
      { key: 'level', label: 'Output Level', min: 0, max: 2, step: 0.01 },
      { key: 'startVol', label: 'Start Volume', min: 0, max: 2, step: 0.01 },
      { key: 'volFactor', label: 'Volume Factor', min: 0.99, max: 1.01, step: 0.0001 },
      { key: 'pitchFactor', label: 'Pitch Factor', min: 0, max: 2, step: 0.0001 },
      { key: 'link', label: 'Link Byte', min: 0, max: 255, section: 'Link' },
      { key: 'linkAmount', label: 'Link Amount', min: 0, max: 4, step: 0.01 },
      { key: 'attack', label: 'Attack', min: 0, max: 0.1, step: 0.0001, section: 'Envelope' },
      { key: 'decay', label: 'Decay', min: -0.1, max: 0, step: 0.0001 },
      { key: 'sustain', label: 'Sustain', min: 0, max: 1, step: 0.01 },
      { key: 'release', label: 'Release', min: -0.1, max: 0, step: 0.0001 },
      { key: 'sustainFlag', label: 'Hold Sustain', min: 0, max: 1, type: 'checkbox' },
    ],
  },
  // AXS (Luigi Auriemma's AXS synth): each key is the instrument MIDI controller number that
  // axs_set_instrument_param drives (0..127, same path as the song's controller commands).
  // BeRoTracker (IT-like): keys are brt_set_instrument_param numbers on the song's instrument
  // (sample-mode songs: the sample). Filter values 0..127; 128 turns the instrument filter off.
  // Ron Klaren: keys are the rk_set_instrument_param names. The envelope climbs from 0 through four
  // points (level, step per tick); the last point is the held level. Values are bytes; levels top at 63.
  RonKlarenWasmSynth: {
    name: 'Ron Klaren',
    brandColor: '#cc4466',
    params: [
      { key: 'adsrPoint0', label: 'Attack Level', min: 0, max: 63, section: 'Envelope' },
      { key: 'adsrIncrement0', label: 'Attack Step', min: 0, max: 63 },
      { key: 'adsrPoint1', label: 'Decay Level', min: 0, max: 63 },
      { key: 'adsrIncrement1', label: 'Decay Step', min: 0, max: 63 },
      { key: 'adsrPoint2', label: 'Second Decay Level', min: 0, max: 63 },
      { key: 'adsrIncrement2', label: 'Second Decay Step', min: 0, max: 63 },
      { key: 'adsrPoint3', label: 'Sustain Level', min: 0, max: 63 },
      { key: 'adsrIncrement3', label: 'Sustain Step', min: 0, max: 63 },
      { key: 'vibratoSpeed', label: 'Vibrato Speed', min: 0, max: 255, section: 'Vibrato' },
      { key: 'vibratoDepth', label: 'Vibrato Depth', min: 0, max: 255 },
      { key: 'vibratoDelay', label: 'Vibrato Delay', min: 0, max: 255 },
      { key: 'phaseSpeed', label: 'Phase Speed', min: 0, max: 255, section: 'Phasing' },
      { key: 'phaseLengthInWords', label: 'Phase Length', min: 0, max: 255 },
    ],
  },
  BeRoTrackerWasmSynth: {
    name: 'BeRoTracker',
    brandColor: '#4488cc',
    params: [
      { key: '0', label: 'Volume', min: 0, max: 128, section: 'Instrument' },
      { key: '1', label: 'Fadeout', min: 0, max: 1024 },
      { key: '2', label: 'Filter Cutoff', min: 0, max: 128, section: 'Filter' },
      { key: '3', label: 'Filter Resonance', min: 0, max: 128 },
    ],
  },
  AxsWasmSynth: {
    name: 'AXS',
    brandColor: '#cc8844',
    params: [
      { key: '7', label: 'Volume', min: 0, max: 127, section: 'Oscillator' },
      { key: '30', label: 'Wave 1', min: 0, max: 11 },
      { key: '31', label: 'Wave 2', min: 0, max: 11 },
      { key: '78', label: 'Pulse Width 1', min: 0, max: 127 },
      { key: '79', label: 'Pulse Width 2', min: 0, max: 127 },
      { key: '33', label: 'Detune', min: 0, max: 127 },
      { key: '77', label: 'Oscillator 2 Coarse', min: 0, max: 127 },
      { key: '8', label: 'Mix', min: 0, max: 127 },
      { key: '9', label: 'Drive', min: 0, max: 127 },
      { key: '73', label: 'Amp Attack', min: 0, max: 127, section: 'Amp Envelope' },
      { key: '36', label: 'Amp Decay', min: 0, max: 127 },
      { key: '37', label: 'Amp Sustain', min: 0, max: 127 },
      { key: '72', label: 'Amp Release', min: 0, max: 127 },
      { key: '75', label: 'Filter Type', min: 0, max: 4, section: 'Filter' },
      { key: '74', label: 'Cutoff', min: 0, max: 127 },
      { key: '71', label: 'Resonance', min: 0, max: 127 },
      { key: '43', label: 'Filter Envelope Amount', min: 0, max: 127 },
      { key: '38', label: 'Filter Attack', min: 0, max: 127, section: 'Filter Envelope' },
      { key: '39', label: 'Filter Decay', min: 0, max: 127 },
      { key: '40', label: 'Filter Sustain', min: 0, max: 127 },
      { key: '41', label: 'Filter Release', min: 0, max: 127 },
      { key: '94', label: 'Send', min: 0, max: 127, section: 'Output' },
    ],
  },
  SoundFactory2WasmSynth: {
    name: 'Sound Factory',
    brandColor: '#aacc66',
    params: [
      { key: 'instrumentNumber', label: 'Instrument Number', min: 0, max: 255, section: 'General' },
      { key: 'octave', label: 'Octave', min: 0, max: 7 },
      { key: 'sampleLength', label: 'Sample Length', min: 0, max: 65535 },
      { key: 'samplingPeriod', label: 'Sampling Period', min: 0, max: 65535 },
      { key: 'attackTime', label: 'Attack', min: 0, max: 255, section: 'ADSR' },
      { key: 'decayTime', label: 'Decay', min: 0, max: 255 },
      { key: 'sustainLevel', label: 'Sustain', min: 0, max: 255 },
      { key: 'releaseTime', label: 'Release', min: 0, max: 255 },
      { key: 'dasrSustainOffset', label: 'Sustain Offset', min: 0, max: 255 },
      { key: 'dasrReleaseOffset', label: 'Release Offset', min: 0, max: 255 },
      { key: 'vibratoSpeed', label: 'Vibrato Speed', min: 0, max: 255, section: 'Vibrato' },
      { key: 'vibratoAmount', label: 'Vibrato Amount', min: 0, max: 255 },
      { key: 'vibratoDelay', label: 'Vibrato Delay', min: 0, max: 255 },
      { key: 'vibratoStep', label: 'Vibrato Step', min: 0, max: 255 },
      { key: 'tremoloSpeed', label: 'Tremolo Speed', min: 0, max: 255, section: 'Tremolo' },
      { key: 'tremoloRange', label: 'Tremolo Range', min: 0, max: 255 },
      { key: 'tremoloStep', label: 'Tremolo Step', min: 0, max: 255 },
      { key: 'portamentoSpeed', label: 'Portamento Speed', min: 0, max: 255, section: 'Effects' },
      { key: 'portamentoStep', label: 'Portamento Step', min: 0, max: 255 },
      { key: 'arpeggioSpeed', label: 'Arpeggio Speed', min: 0, max: 255 },
      { key: 'filterFrequency', label: 'Filter Frequency', min: 0, max: 255, section: 'Filter' },
      { key: 'filterSpeed', label: 'Filter Speed', min: 0, max: 255 },
      { key: 'filterEnd', label: 'Filter End', min: 0, max: 255 },
      { key: 'phasingStart', label: 'Phasing Start', min: 0, max: 255, section: 'Phasing' },
      { key: 'phasingEnd', label: 'Phasing End', min: 0, max: 255 },
      { key: 'phasingSpeed', label: 'Phasing Speed', min: 0, max: 255 },
      { key: 'phasingStep', label: 'Phasing Step', min: 0, max: 255 },
      { key: 'waveCount', label: 'Wave Count', min: 0, max: 255 },
      { key: 'effectByte', label: 'Effect Flags', min: 0, max: 255 },
    ],
  },

  OktalyzerWasmSynth: {
    name: 'Oktalyzer',
    brandColor: '#cc8844',
    params: [
      { key: 'volume', label: 'Volume', min: 0, max: 64, section: 'Sample' },
      { key: 'length', label: 'Length', min: 0, max: 131072 },
      { key: 'repeatStart', label: 'Repeat Start', min: 0, max: 131072 },
      { key: 'repeatLength', label: 'Repeat Length', min: 0, max: 131072 },
      { key: 'mode', label: 'Mode', min: 0, max: 3 },
    ],
  },

  FredReplayerWasmSynth2: {
    name: 'Fred Editor',
    brandColor: '#ff6644',
    params: [
      { key: 'envVol', label: 'Volume', min: 0, max: 64, section: 'Sample' },
      { key: 'instrumentNumber', label: 'Instrument Number', min: 0, max: 255 },
      { key: 'instType', label: 'Type', min: 0, max: 3, type: 'select', options: [
        { value: 0, label: 'Sample' }, { value: 1, label: 'Synth' },
        { value: 2, label: 'Hybrid' }, { value: 3, label: 'Sync' },
      ]},
      { key: 'period', label: 'Period', min: 0, max: 65535 },
      { key: 'sampleSize', label: 'Sample Size', min: 0, max: 65535 },
      { key: 'repeatLen', label: 'Repeat Length', min: 0, max: 65535 },
      { key: 'length', label: 'Length', min: 0, max: 65535 },
      { key: 'attackSpeed', label: 'Attack Speed', min: 0, max: 255, section: 'ADSR' },
      { key: 'attackVolume', label: 'Attack Volume', min: 0, max: 255 },
      { key: 'decaySpeed', label: 'Decay Speed', min: 0, max: 255 },
      { key: 'decayVolume', label: 'Decay Volume', min: 0, max: 255 },
      { key: 'sustainDelay', label: 'Sustain Delay', min: 0, max: 255 },
      { key: 'releaseSpeed', label: 'Release Speed', min: 0, max: 255 },
      { key: 'releaseVolume', label: 'Release Volume', min: 0, max: 255 },
      { key: 'vibDelay', label: 'Vibrato Delay', min: 0, max: 255, section: 'Vibrato' },
      { key: 'vibSpeed', label: 'Vibrato Speed', min: 0, max: 255 },
      { key: 'vibAmpl', label: 'Vibrato Amplitude', min: 0, max: 255 },
      { key: 'arpSpeed', label: 'Arpeggio Speed', min: 0, max: 255, section: 'Arpeggio' },
      { key: 'arpCount', label: 'Arpeggio Count', min: 0, max: 255 },
      { key: 'pulseStart', label: 'Pulse Start', min: 0, max: 255, section: 'Pulse' },
      { key: 'pulseEnd', label: 'Pulse End', min: 0, max: 255 },
      { key: 'pulseSpeed', label: 'Pulse Speed', min: 0, max: 255 },
      { key: 'pulseDelay', label: 'Pulse Delay', min: 0, max: 255 },
      { key: 'pulseRateMin', label: 'Rate Minimum', min: 0, max: 255 },
      { key: 'pulseRatePlus', label: 'Rate Plus', min: 0, max: 255 },
      { key: 'pulseShotCounter', label: 'Shot Count', min: 0, max: 255 },
      { key: 'blend', label: 'Blend', min: 0, max: 255, section: 'Blend' },
      { key: 'blendDelay', label: 'Blend Delay', min: 0, max: 255 },
      { key: 'blendShotCounter', label: 'Blend Shot', min: 0, max: 255 },
      { key: 'instSync', label: 'Sync', min: 0, max: 1, type: 'checkbox', section: 'Miscellaneous' },
      { key: 'fineTune', label: 'Fine Tune', min: -128, max: 127 },
    ],
  },

  GmcWasmSynth: {
    name: 'Game Music Creator',
    brandColor: '#88aa44',
    params: [
      { key: 'volume', label: 'Volume', min: 0, max: 64, section: 'Sample' },
      { key: 'length', label: 'Length', min: 0, max: 131072 },
      { key: 'loopStart', label: 'Loop Start', min: 0, max: 131072 },
      { key: 'loopLength', label: 'Loop Length', min: 0, max: 131072 },
    ],
  },

  SoundFxWasmSynth: {
    name: 'SoundFX',
    brandColor: '#44aa88',
    params: [
      { key: 'volume', label: 'Volume', min: 0, max: 64, section: 'Sample' },
      { key: 'length', label: 'Length', min: 0, max: 131072 },
      { key: 'loopStart', label: 'Loop Start', min: 0, max: 131072 },
      { key: 'loopLength', label: 'Loop Length', min: 0, max: 131072 },
    ],
  },

  VoodooWasmSynth: {
    name: 'Voodoo Supreme',
    brandColor: '#aa4488',
    params: [
      { key: 'volume', label: 'Volume', min: 0, max: 64, section: 'Voice' },
      { key: 'isSample', label: 'Is Sample', min: 0, max: 1, type: 'checkbox', section: 'Waveform' },
      { key: 'dataLength', label: 'Data Length', min: 0, max: 65535 },
      { key: 'sampleLength', label: 'Sample Length', min: 0, max: 65535 },
      { key: 'offset', label: 'Offset', min: 0, max: 65535 },
    ],
  },

  BuzWasmSynth: {
    name: 'Buzzic',
    brandColor: '#4488aa',
    params: [
      { key: 'volume', label: 'Key Volume', min: 0, max: 100, section: 'Keyboard' },
    ],
  },
};
