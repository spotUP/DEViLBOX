/**
 * SID3 instrument panel: every field of Furnace's DivInstrumentSID3 (instrument.h), with the defaults and ranges of
 * its instrument editor. All four filters are always shown.
 */
import React, { useCallback, useEffect, useRef } from 'react';
import type { FurnaceConfig, FurnaceSID3Config, FurnaceSID3Filter } from '@typedefs/instrument';
import { Knob } from '@components/controls/Knob';
import { Toggle } from '@components/controls/Toggle';
import { CustomSelect } from '@components/common/CustomSelect';
import { furnaceNoteName } from '@/lib/furnace/noteMap';

const FILTER_COUNT = 4;
/** Bits of a filter's mode field. */
const MODE_LOW = 1, MODE_HIGH = 2, MODE_BAND = 4, MODE_INPUT = 16, MODE_OUTPUT = 32;

const filterDefaults = (index: number): FurnaceSID3Filter => ({
  enabled: false, init: false, absoluteCutoff: false,
  bindCutoffToNote: false, bindCutoffToNoteDir: false, bindCutoffOnNote: false,
  bindResonanceToNote: false, bindResonanceToNoteDir: false, bindResonanceOnNote: false,
  cutoff: 0, resonance: 0, outputVolume: index === 0 ? 255 : 0, distortion: 0,
  mode: index === 0 ? MODE_INPUT | MODE_OUTPUT : 0, filterMatrix: 0,
  bindCutoffToNoteStrength: 0, bindCutoffToNoteCenter: 0,
  bindResonanceToNoteStrength: 0, bindResonanceToNoteCenter: 0,
});

/** The record of a new Furnace SID3 instrument: what the chip plays while the instrument has no record of its own. */
const SID3_DEFAULTS: Omit<FurnaceSID3Config, 'filters'> = {
  triOn: false, sawOn: true, pulseOn: false, noiseOn: false,
  dutyIsAbs: true, a: 0, d: 64, s: 0, sr: 0, r: 0,
  mixMode: 0, duty: 32768, ringMod: false, oscSync: false, phaseMod: false,
  specialWaveOn: false, oneBitNoise: false, separateNoisePitch: false,
  doWavetable: false, resetDuty: false,
  phaseModSource: 0, ringModSource: 0, syncSource: 0, specialWave: 0,
  phaseInv: 0, feedback: 0,
};

const readSid3 = (sid3: FurnaceSID3Config | undefined): FurnaceSID3Config => ({
  ...SID3_DEFAULTS, ...sid3,
  filters: Array.from({ length: FILTER_COUNT }, (_, i) => ({ ...filterDefaults(i), ...sid3?.filters?.[i] })),
});

const options = (names: string[]) => names.map((label, i) => ({ value: String(i), label }));

const MIX_MODES = options(['8580 SID', 'Bitwise AND', 'Bitwise OR', 'Bitwise XOR', 'Sum of the Signals']);
const CHANNELS = ['Channel 1', 'Channel 2', 'Channel 3', 'Channel 4', 'Channel 5', 'Channel 6', 'Wave Channel'];
const SOURCES = options(CHANNELS);
const RING_SOURCES = options([...CHANNELS, 'Self']);

/** The shapes the chip derives from a sine and from a triangle, in chip order. */
const derived = (shape: string): string[] => [
  `Rectified ${shape}`, `Absolute ${shape}`, `Quarter ${shape}`, `Squished ${shape}`, `Absolute Squished ${shape}`,
];
const cubed = (shape: string): string[] => [
  `Cubed ${shape}`, `Rectified Cubed ${shape}`, `Absolute Cubed ${shape}`, `Quarter Cubed ${shape}`,
  `Squished Cubed ${shape}`, `Squished Absolute Cubed ${shape}`,
];
const PLAIN_WAVES = [
  'Sine', ...derived('Sine'),
  'Rectified Saw', 'Absolute Saw', 'Cubed Saw', 'Rectified Cubed Saw', 'Absolute Cubed Saw',
  ...cubed('Sine'), ...derived('Triangle'), ...cubed('Triangle'),
];
const SID3_SPECIAL_WAVES = [...PLAIN_WAVES, ...PLAIN_WAVES.map((n) => `Clipped ${n}`), 'Clipped Triangle', 'Clipped Saw'];

const PANEL = 'bg-dark-bgSecondary border border-dark-border rounded p-3 mb-3';
const TITLE = 'text-[11px] font-medium text-text-secondary mb-2';
const LABEL = 'text-[10px] text-text-secondary mb-1';
const HINT = 'text-[10px] text-text-muted leading-snug mt-2';
const ROW = 'flex flex-wrap items-start gap-4';

type NumberField<T> = { [K in keyof T]: T[K] extends number ? K : never }[keyof T];
type SwitchField<T> = { [K in keyof T]: T[K] extends boolean ? K : never }[keyof T];

export const SID3Panel: React.FC<{ config: FurnaceConfig; onChange: (u: Partial<FurnaceConfig>) => void }> = ({ config, onChange }) => {
  // Knob callbacks read the newest config through the ref (docs/CONTROL_PATTERNS.md).
  const configRef = useRef(config);
  useEffect(() => { configRef.current = config; }, [config]);

  const update = useCallback((updates: Partial<FurnaceSID3Config>) => {
    onChange({ sid3: { ...readSid3(configRef.current.sid3), ...updates } });
  }, [onChange]);
  const updateFilter = useCallback((index: number, change: (f: FurnaceSID3Filter) => Partial<FurnaceSID3Filter>) => {
    const { filters } = readSid3(configRef.current.sid3);
    update({ filters: filters.map((f, i) => (i === index ? { ...f, ...change(f) } : f)) });
  }, [update]);

  const sid3 = readSid3(config.sid3);

  const knob = (field: NumberField<FurnaceSID3Config>, label: string, max: number, title: string) => (
    <Knob key={field} label={label} value={sid3[field]} min={0} max={max} step={1} defaultValue={SID3_DEFAULTS[field]}
      size="md" tone="primary" title={title} onChange={(v) => update({ [field]: Math.round(v) })} />
  );
  const toggle = (field: SwitchField<FurnaceSID3Config>, label: string) => (
    <Toggle key={field} label={label} value={sid3[field]} onChange={(v) => update({ [field]: v })} size="sm" />
  );
  const select = (field: NumberField<FurnaceSID3Config>, label: string, list: Array<{ value: string; label: string }>) => (
    <div key={field} className="min-w-[160px]">
      <div className={LABEL}>{label}</div>
      <CustomSelect value={String(sid3[field])} onChange={(v) => update({ [field]: Number(v) })} options={list} title={label} />
    </div>
  );

  return (
    <>
      <div className={PANEL}>
        <h3 className={TITLE}>SID3 Waveform</h3>
        <div className={ROW}>
          {toggle('triOn', 'Triangle')}
          {toggle('sawOn', 'Saw')}
          {toggle('pulseOn', 'Pulse')}
          {toggle('noiseOn', 'Noise')}
          {toggle('specialWaveOn', 'Special Wave')}
          {select('specialWave', 'Special Wave Shape', options(SID3_SPECIAL_WAVES))}
          {select('mixMode', 'Waveform Mix Mode', MIX_MODES)}
        </div>
        <div className={`${ROW} mt-3`}>
          {knob('duty', 'Pulse Width', 65535, 'Width of the pulse wave. 32768 is a square.')}
          {knob('feedback', 'Feedback', 255, 'How much the channel modulates itself.')}
          {toggle('resetDuty', 'Reset Pulse Width on New Note')}
          {toggle('dutyIsAbs', 'Absolute Pulse Width Macro')}
          {toggle('oneBitNoise', '1-bit Noise')}
          {toggle('separateNoisePitch', 'Separate Noise Pitch')}
          {toggle('doWavetable', 'Wavetable Channel')}
        </div>
        <p className={HINT}>
          Wavetable Channel plays the instrument&apos;s wavetable on the seventh channel, the only one of the chip that has a wavetable.
        </p>
      </div>

      <div className={PANEL}>
        <h3 className={TITLE}>SID3 Envelope</h3>
        <div className={ROW}>
          {knob('a', 'Attack', 255, 'Time to full volume. 0 is instant.')}
          {knob('d', 'Decay', 255, 'Time from full volume to the sustain level.')}
          {knob('s', 'Sustain', 255, 'The level where the decay stops.')}
          {knob('sr', 'Sustain Rate', 255, 'How the sound fades while the key stays held. 0 holds the level.')}
          {knob('r', 'Release', 255, 'Time to silence after the key is released.')}
        </div>
      </div>

      <div className={PANEL}>
        <h3 className={TITLE}>SID3 Modulation</h3>
        <div className={ROW}>
          {toggle('ringMod', 'Ring Modulation')}
          {select('ringModSource', 'Ring Modulation Source', RING_SOURCES)}
          {toggle('oscSync', 'Oscillator Sync')}
          {select('syncSource', 'Oscillator Sync Source', SOURCES)}
          {toggle('phaseMod', 'Phase Modulation')}
          {select('phaseModSource', 'Phase Modulation Source', SOURCES)}
          <Toggle label="Invert Left" value={(sid3.phaseInv & 2) !== 0} onChange={() => update({ phaseInv: readSid3(configRef.current.sid3).phaseInv ^ 2 })} size="sm" />
          <Toggle label="Invert Right" value={(sid3.phaseInv & 1) !== 0} onChange={() => update({ phaseInv: readSid3(configRef.current.sid3).phaseInv ^ 1 })} size="sm" />
        </div>
        <p className={HINT}>A source is another channel of the chip: it is heard here only while that channel plays a note.</p>
      </div>

      {sid3.filters.map((f, i) => {
        const name = `Filter ${i + 1}`;
        const filterKnob = (field: NumberField<FurnaceSID3Filter>, label: string, max: number, format?: (v: number) => string) => (
          <Knob key={field} label={label} value={f[field]} min={0} max={max} step={1} defaultValue={filterDefaults(i)[field]}
            size="md" tone="secondary" title={`${name}: ${label}`} formatValue={format}
            onChange={(v) => updateFilter(i, () => ({ [field]: Math.round(v) }))} />
        );
        const filterToggle = (field: SwitchField<FurnaceSID3Filter>, label: string) => (
          <Toggle key={field} label={`${name} ${label}`} value={f[field]} onChange={(v) => updateFilter(i, () => ({ [field]: v }))} size="sm" />
        );
        const modeToggle = (bit: number, label: string) => (
          <Toggle key={bit} label={`${name} ${label}`} value={(f.mode & bit) !== 0}
            onChange={(v) => updateFilter(i, (now) => ({ mode: v ? now.mode | bit : now.mode & ~bit }))} size="sm" />
        );
        return (
          <div key={i} className={PANEL}>
            <h3 className={TITLE}>SID3 {name}</h3>
            <div className={ROW}>
              {/* The chip takes a filter's settings from the instrument only while Initialize is on (sid3.cpp). */}
              <Toggle label={`${name} Enabled`} value={f.enabled} size="sm"
                onChange={(v) => updateFilter(i, (now) => ({ enabled: v, init: v || now.init }))} />
              {filterToggle('init', 'Initialize')}
              {modeToggle(MODE_LOW, 'Low Pass')}
              {modeToggle(MODE_BAND, 'Band Pass')}
              {modeToggle(MODE_HIGH, 'High Pass')}
              {modeToggle(MODE_INPUT, 'Channel Input')}
              {modeToggle(MODE_OUTPUT, 'Channel Output')}
              {filterToggle('absoluteCutoff', 'Absolute Cutoff Macro')}
            </div>
            <div className={`${ROW} mt-3`}>
              {filterKnob('cutoff', 'Cutoff', 65535)}
              {filterKnob('resonance', 'Resonance', 255)}
              {filterKnob('outputVolume', 'Output Volume', 255)}
              {filterKnob('distortion', 'Distortion', 255)}
            </div>
            <div className={`${ROW} mt-3`}>
              {filterToggle('bindCutoffToNote', 'Cutoff Follows Pitch')}
              {filterToggle('bindCutoffToNoteDir', 'Cutoff Falls with Pitch')}
              {filterToggle('bindCutoffOnNote', 'Cutoff Only on New Note')}
              {filterKnob('bindCutoffToNoteCenter', 'Cutoff Center Note', 179, (v) => furnaceNoteName(Math.round(v)))}
              {filterKnob('bindCutoffToNoteStrength', 'Cutoff Strength', 255)}
            </div>
            <div className={`${ROW} mt-3`}>
              {filterToggle('bindResonanceToNote', 'Resonance Follows Pitch')}
              {filterToggle('bindResonanceToNoteDir', 'Resonance Falls with Pitch')}
              {filterToggle('bindResonanceOnNote', 'Resonance Only on New Note')}
              {filterKnob('bindResonanceToNoteCenter', 'Resonance Center Note', 179, (v) => furnaceNoteName(Math.round(v)))}
              {filterKnob('bindResonanceToNoteStrength', 'Resonance Strength', 255)}
            </div>
            <div className={`${ROW} mt-3`}>
              {sid3.filters.map((_, from) => (
                <Toggle key={from} label={`${name} Input from Filter ${from + 1}`} value={(f.filterMatrix & (1 << from)) !== 0}
                  onChange={(v) => updateFilter(i, (now) => ({ filterMatrix: v ? now.filterMatrix | (1 << from) : now.filterMatrix & ~(1 << from) }))} size="sm" />
              ))}
            </div>
          </div>
        );
      })}
    </>
  );
};
