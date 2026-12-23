/**
 * Voice effect editors: Vocoder, AutoTune.
 *
 * Vocoder mirrors the DJ-view vocoder (preset dropdown, carrier-type buttons,
 * bands/filtersPerBand, formant, freq, reaction time) so the master/instrument
 * effect has full feature parity with the existing vocoder UI.
 *
 * AutoTune exposes key + scale + strength + speed for real-time pitch
 * correction, with a dedicated key/scale picker.
 */

import React from 'react';
import { Knob } from '@components/controls/Knob';
import { SectionHeader, getParam, type VisualEffectEditorProps } from './shared';
import { VOCODER_EFFECT_PRESETS } from '@engine/effects/VocoderEffect';
import type { CarrierType as StoreCarrierType } from '@/stores/useVocoderStore';
import { useEffectAnalyser } from '@hooks/useEffectAnalyser';
import { EffectOscilloscope } from '../EffectVisualizer';
import { Button } from '../../ui/Button';

// ============================================================================
// VOCODER
// ============================================================================

const CARRIER_LABELS = ['Saw', 'Square', 'Noise', 'Chord'];
const CARRIER_NAME_TO_INT: Record<StoreCarrierType, number> = {
  saw: 0, square: 1, noise: 2, chord: 3,
};

const SOURCE_LABELS = [
  { value: 'self', label: 'Chain' },
  { value: 'mic',  label: 'Mic' },
];

/** Get a string parameter with default */
function getStringParam(effect: { parameters: Record<string, number | string> }, key: string, def: string): string {
  const v = effect.parameters[key];
  return typeof v === 'string' ? v : def;
}

export const VocoderEditor: React.FC<VisualEffectEditorProps> = ({
  effect,
  onUpdateParameter,
  onUpdateParameters,
  onUpdateWet,
}) => {
  const presetName = getStringParam(effect, 'preset', '');
  const source = getStringParam(effect, 'source', 'self');
  const bands = getParam(effect, 'bands', 32);
  const filtersPerBand = getParam(effect, 'filtersPerBand', 6);
  const carrierType = getParam(effect, 'carrierType', 3);
  const carrierFreq = getParam(effect, 'carrierFreq', 130.81);
  const formantShift = getParam(effect, 'formantShift', 1.0);
  const reactionTime = getParam(effect, 'reactionTime', 30); // stored as ms
  const { pre, post } = useEffectAnalyser(effect.id, 'waveform');

  /** When a preset is chosen, push all of its values into the effect params */
  const applyPreset = (name: string) => {
    const preset = VOCODER_EFFECT_PRESETS.find((p) => p.name === name);
    if (!preset) return;
    const p = preset.params;
    const allParams: Record<string, number | string> = {
      preset: name,
      bands: p.bands,
      filtersPerBand: p.filtersPerBand,
      carrierType: CARRIER_NAME_TO_INT[p.carrierType],
      carrierFreq: p.carrierFreq,
      formantShift: p.formantShift,
      reactionTime: Math.round(p.reactionTime * 1000),
    };
    if (onUpdateParameters) {
      onUpdateParameters(allParams);
    } else {
      Object.entries(allParams).forEach(([key, value]) => onUpdateParameter(key, value));
    }
  };

  /** Tweaking any individual param clears the preset name (custom). */
  const tweak = (key: string, value: number | string) => {
    if (presetName) onUpdateParameter('preset', '');
    onUpdateParameter(key, value);
  };

  return (
    <div className="space-y-4">
      <EffectOscilloscope pre={pre} post={post} color="var(--color-accent)" />
      {/* Preset + Source */}
      <section className="rounded-xl p-4 border border-dark-border bg-dark-bgSecondary backdrop-blur-sm shadow-inner-dark">
        <SectionHeader size="lg" tone="primary" title="Voice Preset" />
        <div className="grid grid-cols-4 gap-1 mb-3">
          {VOCODER_EFFECT_PRESETS.map((p) => (
            <Button variant="default" size="sm"
              key={p.name}
              onClick={() => applyPreset(p.name)}
              className={`px-2 py-1.5 text-[11px] font-bold rounded transition-colors ${
                presetName === p.name
                  ? 'bg-accent-secondary text-text-inverse'
                  : 'bg-dark-bgTertiary text-text-secondary hover:bg-dark-bgHover'
              }`}
            >
              {p.name}
            </Button>
          ))}
        </div>

        <SectionHeader size="lg" tone="primary" title="Modulator Source" />
        <div className="grid grid-cols-2 gap-1">
          {SOURCE_LABELS.map((s) => (
            <Button variant="default" size="sm"
              key={s.value}
              onClick={() => onUpdateParameter('source', s.value)}
              className={`px-2 py-1.5 text-xs font-medium rounded transition-colors ${
                source === s.value
                  ? 'bg-accent-secondary text-text-inverse'
                  : 'bg-dark-bgTertiary text-text-secondary hover:bg-dark-bgHover'
              }`}
              title={s.value === 'self' ? 'Chain audio modulates the carrier' : 'Microphone input modulates the carrier'}
            >
              {s.label}
            </Button>
          ))}
        </div>
      </section>

      {/* Carrier */}
      <section className="rounded-xl p-4 border border-dark-border bg-dark-bgSecondary backdrop-blur-sm shadow-inner-dark">
        <SectionHeader size="lg" tone="primary" title="Carrier" />
        <div className="grid grid-cols-4 gap-1 mb-3">
          {CARRIER_LABELS.map((name, i) => (
            <Button variant="default" size="sm"
              key={name}
              onClick={() => tweak('carrierType', i)}
              className={`px-2 py-1.5 text-xs font-medium rounded transition-colors ${
                Math.round(carrierType) === i
                  ? 'bg-accent-secondary text-text-inverse'
                  : 'bg-dark-bgTertiary text-text-secondary hover:bg-dark-bgHover'
              }`}
            >
              {name}
            </Button>
          ))}
        </div>
        <div className="flex justify-around items-end">
          <Knob
            value={carrierFreq}
            min={20}
            max={2000} logarithmic
            onChange={(v) => tweak('carrierFreq', v)}
            label="Freq"
            tone="primary"
            formatValue={(v) => v >= 1000 ? `${(v / 1000).toFixed(2)}k` : `${v.toFixed(1)}Hz`}
          />
          <Knob
            value={formantShift}
            min={0.25}
            max={4.0}
            onChange={(v) => tweak('formantShift', v)}
            label="Formant"
            tone="primary"
            formatValue={(v) => `${v.toFixed(2)}x`}
          />
        </div>
      </section>

      {/* Filterbank */}
      <section className="rounded-xl p-4 border border-dark-border bg-dark-bgSecondary backdrop-blur-sm shadow-inner-dark">
        <SectionHeader size="lg" tone="primary" title="Filterbank" />
        <div className="flex justify-around items-end">
          <Knob
            value={bands}
            min={12}
            max={64}
            onChange={(v) => tweak('bands', Math.round(v))}
            label="Bands"
            tone="primary"
            formatValue={(v) => `${Math.round(v)}`}
          />
          <Knob
            value={filtersPerBand}
            min={1}
            max={8}
            onChange={(v) => tweak('filtersPerBand', Math.round(v))}
            label="Order"
            tone="primary"
            formatValue={(v) => `${Math.round(v)}`}
          />
          <Knob
            value={reactionTime}
            min={2}
            max={500}
            onChange={(v) => tweak('reactionTime', Math.round(v))}
            label="Reaction"
            tone="primary"
            formatValue={(v) => `${Math.round(v)}ms`}
          />
        </div>
      </section>

      {/* Mix */}
      <section className="rounded-xl p-4 border border-dark-border bg-dark-bgSecondary backdrop-blur-sm shadow-inner-dark">
        <div className="flex justify-center">
          <Knob
            value={effect.wet}
            min={0}
            max={100}
            onChange={onUpdateWet}
            label="Mix"
            tone="secondary"
            formatValue={(v) => `${Math.round(v)}%`}
          />
        </div>
      </section>
    </div>
  );
};

// ============================================================================
// AUTO-TUNE
// ============================================================================

const KEY_NAMES = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];
const SCALE_OPTIONS = ['major', 'minor', 'chromatic', 'pentatonic', 'blues'] as const;

export const AutoTuneEditor: React.FC<VisualEffectEditorProps> = ({
  effect,
  onUpdateParameter,
  onUpdateWet,
}) => {
  const key = getParam(effect, 'key', 0);
  const scale = getStringParam(effect, 'scale', 'major');
  const strength = getParam(effect, 'strength', 100);
  const speed = getParam(effect, 'speed', 70);
  const { pre: atPre, post: atPost } = useEffectAnalyser(effect.id, 'waveform');

  return (
    <div className="space-y-4">
      <EffectOscilloscope pre={atPre} post={atPost} color="var(--color-accent)" />
      {/* Key */}
      <section className="rounded-xl p-4 border border-dark-border bg-dark-bgSecondary backdrop-blur-sm shadow-inner-dark">
        <SectionHeader size="lg" tone="primary" title="Key" />
        <div className="grid grid-cols-6 gap-1">
          {KEY_NAMES.map((name, i) => (
            <Button variant="default" size="sm"
              key={name}
              onClick={() => onUpdateParameter('key', i)}
              className={`px-2 py-1.5 text-xs font-medium rounded transition-colors ${
                Math.round(key) === i
                  ? 'bg-accent-secondary text-text-inverse'
                  : 'bg-dark-bgTertiary text-text-secondary hover:bg-dark-bgHover'
              }`}
            >
              {name}
            </Button>
          ))}
        </div>
      </section>

      {/* Scale */}
      <section className="rounded-xl p-4 border border-dark-border bg-dark-bgSecondary backdrop-blur-sm shadow-inner-dark">
        <SectionHeader size="lg" tone="primary" title="Scale" />
        <div className="grid grid-cols-5 gap-1">
          {SCALE_OPTIONS.map((s) => (
            <Button variant="default" size="sm"
              key={s}
              onClick={() => onUpdateParameter('scale', s)}
              className={`px-2 py-1.5 text-[11px] font-bold uppercase rounded transition-colors ${
                scale === s
                  ? 'bg-accent-secondary text-text-inverse'
                  : 'bg-dark-bgTertiary text-text-secondary hover:bg-dark-bgHover'
              }`}
            >
              {s}
            </Button>
          ))}
        </div>
      </section>

      {/* Correction */}
      <section className="rounded-xl p-4 border border-dark-border bg-dark-bgSecondary backdrop-blur-sm shadow-inner-dark">
        <SectionHeader size="lg" tone="primary" title="Correction" />
        <div className="flex justify-around items-end">
          <Knob
            value={strength}
            min={0}
            max={100}
            onChange={(v) => onUpdateParameter('strength', v)}
            label="Strength"
            tone="primary"
            formatValue={(v) => `${Math.round(v)}%`}
          />
          <Knob
            value={speed}
            min={0}
            max={100}
            onChange={(v) => onUpdateParameter('speed', v)}
            label="Speed"
            tone="primary"
            formatValue={(v) => `${Math.round(v)}%`}
          />
        </div>
      </section>

      {/* Mix */}
      <section className="rounded-xl p-4 border border-dark-border bg-dark-bgSecondary backdrop-blur-sm shadow-inner-dark">
        <div className="flex justify-center">
          <Knob
            value={effect.wet}
            min={0}
            max={100}
            onChange={onUpdateWet}
            label="Mix"
            tone="secondary"
            formatValue={(v) => `${Math.round(v)}%`}
          />
        </div>
      </section>
    </div>
  );
};
