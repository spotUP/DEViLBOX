/**
 * ProTrekkrControls - dedicated editor for a ProTrekkr instrument (synthType ProTrekkrSynth).
 *
 * Follows the original ProTrekkr "Instrument Editor [Synth]" screen, read from
 * https://github.com/hitchhikr/protrekkr at commit a0b3a7c1cfe06e8e3bf1246cfc2e82a4a1720d03
 * (src/editors/editor_synth.cpp, src/editors/editor_instrument.cpp): the same sections in the
 * same three columns (Oscillator 1 / Oscillator 2, Filter / LFO 1 / LFO 2, Envelope 1 /
 * Envelope 2 / Miscellaneous), the same parameters in the same order, the same value ranges and
 * the same value readouts. The original pages each section through one slider with a parameter
 * selector; here every parameter of a section is on screen at once.
 *
 * Writes go through instrument.parameters (keys = the ptk_shim.cpp parameter names); the
 * instrument store forwards them to ProTrekkrEngine.setInstrumentParams.
 */

import React, { useCallback, useEffect, useRef } from 'react';
import { panelCols } from '../shared/panelGrid';
import { Knob } from '@components/controls/Knob';
import { Toggle } from '@components/controls/Toggle';
import { CustomSelect } from '@components/common/CustomSelect';
import { Button } from '@components/ui/Button';
import { ProTrekkrMidiPanel } from './ProTrekkrMidiPanel';
import { ProTrekkr303Editor } from './ProTrekkr303Editor';
import { ProTrekkrEffectsPanel } from './ProTrekkrEffectsPanel';
import {
  ParamSection, ParamKnobCell, PARAM_LABEL as LABEL,
  EnvelopeVisualization, FilterFrequencyResponse, WaveformThumbnail,
  type FilterType, type WaveformThumbnailProps,
} from '@components/instruments/shared';
import { LFOVisualizer } from '@components/visualization';
import { useThemeStore } from '@stores/useThemeStore';
import { useTransportStore } from '@stores/useTransportStore';
import type { InstrumentConfig } from '@/types';
import { ProTrekkrSamplePage } from './ProTrekkrSamplePage';

export interface ProTrekkrControlsProps {
  instrument: InstrumentConfig;
  onChange: (updates: Partial<InstrumentConfig>) => void;
}

/** One slider of the original editor. `scale` = stored units per slider step. */
interface SliderParam {
  key: string;
  label: string;
  /** Slider maximum (the original sliders run 0..128). */
  max: number;
  /** Stored units per slider step: 512 for envelope times, 4 for pulse phase. */
  scale?: number;
  /** Slider position the original "C" (center) button sets. */
  center: number;
  /** Mask the original randomize applies to the stored value; absent = randomize leaves it alone. */
  randomMask?: number;
  bipolar?: boolean;
  format: (stored: number) => string;
}

const percentOf128 = (v: number) => `${Math.floor((v * 100) / 128)}%`;
const timePercent = (v: number) => `${Math.floor((v * 100) / 512 / 128)}%`;
const aroundCenter = (v: number) => `${((v - 64) * 1.5625).toFixed(1)}%`;
const aroundCenterOrOff = (v: number) => (v === 64 ? 'Off' : aroundCenter(v));
const pulsePhase = (v: number) => (v === 256 ? 'Off' : `${(((v - 256) / 256) * 100).toFixed(1)}%`);

const time = (key: string, label: string): SliderParam =>
  ({ key, label, max: 128, scale: 512, center: 64, randomMask: 0xffff, format: timePercent });
const level = (key: string, label: string): SliderParam =>
  ({ key, label, max: 128, center: 64, randomMask: 0x7f, format: percentOf128 });
const phase = (key: string): SliderParam =>
  ({ key, label: 'Pulse Phase', max: 128, scale: 4, center: 64, randomMask: 0x1ff, bipolar: true, format: pulsePhase });

const envelopeTimes = (source: string): SliderParam[] => [
  time(`${source}_attack`, 'Attack'),
  time(`${source}_decay`, 'Decay'),
  level(`${source}_sustain`, 'Sustain Level'),
  time(`${source}_release`, 'Release'),
];

/** The nine modulation targets, in the original's order. Envelopes show "Off" for a centred oscillator volume. */
const modulationTargets = (source: string, volumeOff: boolean): SliderParam[] => ([
  ['osc_1_pw', 'Oscillator 1 Pulse Phase'],
  ['osc_2_pw', 'Oscillator 2 Pulse Phase'],
  ['osc_1_pitch', 'Oscillator 1 Pitch'],
  ['osc_2_pitch', 'Oscillator 2 Pitch'],
  ['osc_1_volume', 'Oscillator 1 Volume'],
  ['osc_2_volume', 'Oscillator 2 Volume'],
  ['vcf_cutoff', 'Filter Cutoff'],
  ['vcf_resonance', 'Filter Resonance'],
  ['disto', 'Distortion'],
] as const).map(([target, label]) => ({
  key: `${source}_${target}`,
  label: `To ${label}`,
  max: 128,
  center: 64,
  randomMask: 0x7f,
  bipolar: true,
  format: volumeOff && target.endsWith('volume') ? aroundCenterOrOff : aroundCenter,
}));

const OSCILLATOR_1: SliderParam[] = [
  phase('osc_1_pw'),
  ...envelopeTimes('env_1'),
  { key: 'osc_3_volume', label: 'Sub Oscillator Volume', max: 128, center: 64, randomMask: 0x7f, bipolar: true, format: aroundCenter },
  // The original slider runs 0..128 and stores (slider / 128) * 12 semitones.
  { key: 'osc_3_interval', label: 'Sub Oscillator Interval', max: 12, center: 6, format: (v) => `${v} semitones` },
];

const OSCILLATOR_2: SliderParam[] = [
  phase('osc_2_pw'),
  { key: 'osc_2_detune', label: 'Detune', max: 128, center: 64, randomMask: 0x7f, bipolar: true, format: (v) => `${v - 64}` },
  { key: 'osc_2_finetune', label: 'Finetune', max: 127, center: 64, randomMask: 0x7f, format: percentOf128 },
  ...envelopeTimes('env_2'),
];

const FILTER: SliderParam[] = [
  { key: 'vcf_cutoff', label: 'Cutoff', max: 127, center: 64, randomMask: 0x7f, format: (v) => `${v * 172} Hz` },
  { key: 'vcf_resonance', label: 'Resonance', max: 127, center: 64, randomMask: 0x7f, format: percentOf128 },
];

const lfo = (source: string): SliderParam[] => [
  { key: `${source}_period`, label: 'Period', max: 128, center: 64, randomMask: 0x7f, format: (v) => `${(v * 2).toFixed(1)} ticks` },
  ...modulationTargets(source, false),
  ...envelopeTimes(source),
];

const MISCELLANEOUS: SliderParam[] = [
  { key: 'ptc_glide', label: 'Glide', max: 128, center: 64, randomMask: 0x7f, format: (v) => (v === 0 ? 'Off' : `${(v * 0.78125).toFixed(1)}%`) },
  // The original randomize leaves the global volume alone.
  { key: 'glb_volume', label: 'Global Volume', max: 128, center: 64, format: (v) => `${(v * 0.0078125).toFixed(2)} dB` },
  { key: 'disto', label: 'Distortion', max: 128, center: 64, randomMask: 0x7f, bipolar: true, format: aroundCenter },
];

/** Waveform buttons in the original's order (sin, saw, pul, whit, tri, instr, off) with their stored values. */
const WAVEFORMS: ReadonlyArray<readonly [number, string]> = [
  [0, 'Sine'], [1, 'Sawtooth'], [2, 'Pulse'], [3, 'White Noise'], [6, 'Triangle'], [5, 'Instrument'], [4, 'Off'],
];
/** Combine buttons, original "+", "-", "*", "/". */
const COMBINE: ReadonlyArray<readonly [number, string]> = [[0, 'Add'], [1, 'Subtract'], [2, 'Multiply'], [3, 'Divide']];
/** Filter types, original "Lo", "Hi", "N/A", "Moog Lo", "Moog Band". */
const FILTER_TYPES = [
  { value: '0', label: 'Low Pass' },
  { value: '1', label: 'High Pass' },
  { value: '2', label: 'No Filter' },
  { value: '3', label: 'Moog Low Pass' },
  { value: '4', label: 'Moog Band Pass' },
];
/** Synth sample source, original "Off" / "Curr" / instrument number. */
const SOURCE_OPTIONS = [
  { value: '0', label: 'Off' },
  { value: '1', label: 'Current Instrument' },
  ...Array.from({ length: 128 }, (_, i) => ({ value: String(i + 2), label: `Instrument ${i}` })),
];

/** Waveform picture per stored waveform value; Instrument (5) and Off (4) have none. */
const WAVEFORM_SHAPE: Record<number, Extract<WaveformThumbnailProps, { type: string }>['type']> = {
  0: 'sine', 1: 'saw', 2: 'square', 3: 'noise', 6: 'triangle',
};
/** Response curve per filter type; No Filter (2) has none. */
const FILTER_SHAPE: Record<number, { type: FilterType; poles: 2 | 4 }> = {
  0: { type: 'lowpass', poles: 2 }, 1: { type: 'highpass', poles: 2 },
  3: { type: 'lowpass', poles: 4 }, 4: { type: 'bandpass', poles: 4 },
};
/** Full envelope time: slider 128 * 512 stored units per step. */
const TIME_FULL = 128 * 512;

const NOTE_NAMES = ['C-', 'C#', 'D-', 'D#', 'E-', 'F-', 'F#', 'G-', 'G#', 'A-', 'A#', 'B-'];
const noteName = (n: number) => `${NOTE_NAMES[n % 12]}${Math.floor(n / 12)}`;


type Write = (updates: Record<string, number>) => void;
type ReadParam = (key: string) => number;

const SliderKnobs: React.FC<{ params: SliderParam[]; read: ReadParam; write: Write }> = ({ params, read, write }) => (
  <div className="flex flex-wrap gap-x-1 gap-y-2">
    {params.map((p) => {
      const scale = p.scale ?? 1;
      return (
        <ParamKnobCell key={p.key} label={p.label}>
          <Knob
            value={read(p.key) / scale}
            min={0}
            max={p.max}
            step={1}
            size="sm"
            tone="primary"
            bipolar={p.bipolar}
            defaultValue={p.center}
            title={p.label}
            formatValue={(v) => p.format(Math.round(v) * scale)}
            onChange={(v) => write({ [p.key]: Math.round(v) * scale })}
          />
        </ParamKnobCell>
      );
    })}
  </div>
);

interface SectionProps {
  title: string;
  params: SliderParam[];
  read: ReadParam;
  write: Write;
  /** Extra values the original randomize of this section also rolls (waveform, filter type). */
  randomExtra?: () => Record<string, number>;
  children?: React.ReactNode;
}

/** One section of the original screen: title, Center and Randomize buttons, then its sliders. */
const Section: React.FC<SectionProps> = ({ title, params, read, write, randomExtra, children }) => {
  const center = () => write(Object.fromEntries(params.map((p) => [p.key, p.center * (p.scale ?? 1)])));
  const randomize = () => {
    const updates: Record<string, number> = randomExtra ? randomExtra() : {};
    for (const p of params) {
      if (p.randomMask !== undefined) updates[p.key] = Math.floor(Math.random() * (p.randomMask + 1));
    }
    // The original rolls the sub oscillator interval as a 0..127 slider position mapped to 0..12 semitones.
    if (params.some((p) => p.key === 'osc_3_interval')) updates.osc_3_interval = Math.floor((Math.floor(Math.random() * 128) / 128) * 12);
    write(updates);
  };
  return (
    <ParamSection
      title={title}
      actions={<>
        <Button variant="ghost" size="sm" title={`Center every ${title} parameter`} onClick={center}>Center</Button>
        <Button variant="ghost" size="sm" title={`Randomize ${title}`} onClick={randomize}>Randomize</Button>
      </>}
    >
      {children}
      <SliderKnobs params={params} read={read} write={write} />
    </ParamSection>
  );
};

const Choice: React.FC<{
  label: string;
  options: ReadonlyArray<readonly [number, string]>;
  value: number;
  onPick: (value: number) => void;
}> = ({ label, options, value, onPick }) => (
  <div className="flex items-center gap-1 flex-wrap">
    <span className={`${LABEL} w-16`}>{label}</span>
    {options.map(([v, name]) => (
      <Button
        key={v}
        variant="default"
        size="sm"
        aria-pressed={value === v}
        className={value === v ? 'bg-accent-primary text-text-inverse' : 'bg-dark-bgTertiary text-text-secondary hover:bg-dark-bgHover'}
        onClick={() => onPick(v)}
      >
        {name}
      </Button>
    ))}
  </div>
);

/** A "303 Unit" slot (metadata.protrekkr303Unit) edits that 303 unit; every other ProTrekkr slot is a synth instrument. */
export const ProTrekkrControls: React.FC<ProTrekkrControlsProps> = (props) => {
  const unit = props.instrument.metadata?.protrekkr303Unit;
  return unit === undefined ? <ProTrekkrSynthControls {...props} /> : <ProTrekkr303Editor key={unit} unit={unit} />;
};

const ProTrekkrSynthControls: React.FC<ProTrekkrControlsProps> = ({ instrument, onChange }) => {
  const params = (instrument.parameters ?? {}) as Record<string, number>;

  // docs/CONTROL_PATTERNS.md: callbacks read the current parameters from a ref, never from a closure.
  const paramsRef = useRef(params);
  useEffect(() => { paramsRef.current = params; }, [params]);
  const write = useCallback<Write>((updates) => {
    const next = { ...paramsRef.current, ...updates };
    paramsRef.current = next; // two writes before the next render must both land
    onChange({ parameters: next });
  }, [onChange]);

  const read: ReadParam = (key) => Number(params[key] ?? 0);
  const section = { read, write };

  const accent = useThemeStore((s) => s.getCurrentTheme().colors.accent);
  const lfoColor = useThemeStore((s) => s.getCurrentTheme().colors.accentSecondary);
  const bpm = useTransportStore((s) => s.bpm);

  // The visualizers draw the same parameters the knobs edit.
  const waveform = (key: string) => {
    const shape = WAVEFORM_SHAPE[read(key)];
    return shape ? <WaveformThumbnail type={shape} width={240} height={36} color={accent} /> : null;
  };
  const envelope = (source: string) => (
    <EnvelopeVisualization
      mode="linear"
      attack={read(`${source}_attack`) / TIME_FULL}
      decay={read(`${source}_decay`) / TIME_FULL}
      sustain={read(`${source}_sustain`) / 128}
      release={read(`${source}_release`) / TIME_FULL}
      color={accent}
      width="auto"
      height={48}
    />
  );
  // synth.cpp: one sine cycle = 360 * SamplesPerTick * 0.000277 * (period * 2 + 1) samples.
  // shortcut: assumes the default 4 ticks per beat, read the song's value if a song changes it.
  const lfoScope = (source: string, label: string) => (
    <LFOVisualizer
      instrumentId={instrument.id}
      waveform="sine"
      rate={4 / (360 * 0.000277 * (read(`${source}_period`) * 2 + 1))}
      syncToBPM
      bpm={bpm}
      depth={100}
      width="auto"
      height={40}
      color={lfoColor}
      backgroundColor="var(--color-bg)"
      label={label}
    />
  );
  const filterShape = FILTER_SHAPE[read('vcf_type')];
  // Synthprg 0: the replayer never runs the synth for this slot (Sp_Player plays the samples), so its controls are hidden.
  const synthOn = read('synthprg') !== 0;

  return (
    <div className="flex flex-col gap-2 p-2 bg-dark-bg text-text-primary">
      {/* Top row of the original: Instrument (sample source), VCF Type */}
      <ParamSection className="!flex-row flex-wrap items-center !gap-4">
        <label className="flex items-center gap-2">
          <span className={LABEL}>Instrument</span>
          <CustomSelect
            value={String(read('synthprg'))}
            onChange={(v) => write({ synthprg: Number(v) })}
            options={SOURCE_OPTIONS}
            title="Sample the synth plays: off, this instrument, or another instrument"
            className="bg-dark-bgTertiary border border-dark-borderLight rounded text-text-primary font-mono text-xs"
          />
        </label>
        {synthOn && <label className="flex items-center gap-2">
          <span className={LABEL}>Filter Type</span>
          <CustomSelect
            value={String(read('vcf_type'))}
            onChange={(v) => write({ vcf_type: Number(v) })}
            options={FILTER_TYPES}
            className="bg-dark-bgTertiary border border-dark-borderLight rounded text-text-primary font-mono text-xs"
          />
        </label>}
        {synthOn && <Choice label="Combine" options={COMBINE} value={read('osc_combine')} onPick={(v) => write({ osc_combine: v })} />}
        {!synthOn && <span className={LABEL}>Synth off: this instrument plays its samples only.</span>}
      </ParamSection>

      {synthOn && <div className="grid gap-2 items-start" style={panelCols(3, 14, 0.5)}>
        <div className="flex flex-col gap-2">
          <Section title="Oscillator 1" params={OSCILLATOR_1} {...section}
            randomExtra={() => ({ osc_1_waveform: Math.floor(Math.random() * 7) })}>
            <Choice label="Waveform" options={WAVEFORMS} value={read('osc_1_waveform')} onPick={(v) => write({ osc_1_waveform: v })} />
            {waveform('osc_1_waveform')}
            {envelope('env_1')}
            <Toggle label="Sub Oscillator" value={read('osc_3_switch') !== 0} tone="primary" size="sm"
              onChange={(on) => write({ osc_3_switch: on ? 1 : 0 })} />
          </Section>
          <Section title="Oscillator 2" params={OSCILLATOR_2} {...section}
            randomExtra={() => ({ osc_2_waveform: Math.floor(Math.random() * 7) })}>
            <Choice label="Waveform" options={WAVEFORMS} value={read('osc_2_waveform')} onPick={(v) => write({ osc_2_waveform: v })} />
            {waveform('osc_2_waveform')}
            {envelope('env_2')}
            <Toggle label="Sync" value={read('osc_sync') !== 0} tone="primary" size="sm"
              onChange={(on) => write({ osc_sync: on ? 1 : 0 })} />
          </Section>
        </div>

        <div className="flex flex-col gap-2">
          <Section title="Filter" params={FILTER} {...section}
            randomExtra={() => ({ vcf_type: Math.floor(Math.random() * 5) })}>
            {filterShape && (
              <FilterFrequencyResponse
                filterType={filterShape.type} poles={filterShape.poles}
                cutoff={read('vcf_cutoff') / 127} resonance={read('vcf_resonance') / 127}
                color={accent} width={280} height={56}
              />
            )}
          </Section>
          <Section title="LFO 1" params={lfo('lfo_1')} {...section}>
            {lfoScope('lfo_1', 'LFO 1')}
            {envelope('lfo_1')}
          </Section>
          <Section title="LFO 2" params={lfo('lfo_2')} {...section}>
            {lfoScope('lfo_2', 'LFO 2')}
            {envelope('lfo_2')}
          </Section>
        </div>

        <div className="flex flex-col gap-2">
          <Section title="Envelope 1" params={modulationTargets('env_1', true)} {...section} />
          <Section title="Envelope 2" params={modulationTargets('env_2', true)} {...section} />
          <Section title="Miscellaneous" params={MISCELLANEOUS} {...section} />
        </div>
      </div>}

      {/* Sample side of the original instrument editor: splits, waveform, loops, tune, volume, beat sync */}
      <ProTrekkrSamplePage slot={instrument.id - 1} read={read} write={write} noteName={noteName} />


      <ProTrekkrMidiPanel slot={instrument.id - 1} />
      <ProTrekkrEffectsPanel />
    </div>
  );
};

export default ProTrekkrControls;
