/**
 * ZynAddSubFXControls.tsx - ZynAddSubFX controls
 *
 * Layout: Tabbed — ADDsynth / SUBsynth / PADsynth / Filter & Env / Effects
 */

import React, { useRef, useEffect, useCallback, useState } from 'react';
import { Knob } from '@components/controls/Knob';
import type { ZynAddSubFXConfig } from '@/engine/zynaddsubfx/ZynAddSubFXSynth';
import { DEFAULT_ZYNADDSUBFX, ZYN_START_PAD_VOLUME } from '@/engine/zynaddsubfx/ZynAddSubFXSynth';

interface ZynAddSubFXControlsProps {
  config: ZynAddSubFXConfig;
  onChange: (config: ZynAddSubFXConfig) => void;
}

const WAVE_LABELS = ZYN_BASE_FUNCTIONS.slice(0, 7);
const FILTER_LABELS = ZYN_FILTER_TYPES.slice(0, 6);
const MAG_LABELS = ['Linear', 'dB', '-40dB', '-60dB'];
/** The worklet reads an effect type or preset as number / 7 ('raw8'). */
const EFFECT_STEPS = 7;
const TAB_NAMES = ['ADDsynth', 'SUBsynth', 'PADsynth', 'Filter/Env', 'Effects'] as const;

import { SegmentButton } from '@components/instruments/shared';
import { ZYN_BASE_FUNCTIONS, ZYN_FILTER_TYPES } from '../curves/zynCurves';

import { Button } from '../../ui/Button';
// ============================================================================
// VoiceControls — a single additive voice
// ============================================================================

interface VoiceControlsProps {
  index: number;
  waveKey: keyof ZynAddSubFXConfig;
  volKey: keyof ZynAddSubFXConfig;
  detuneKey: keyof ZynAddSubFXConfig;
  octaveKey?: keyof ZynAddSubFXConfig;
  merged: Required<ZynAddSubFXConfig>;
  update: (key: keyof ZynAddSubFXConfig, value: number) => void;
}

const VoiceControls: React.FC<VoiceControlsProps> = React.memo(({
  index, waveKey, volKey, detuneKey, octaveKey, merged, update,
}) => (
  <div className="p-3 rounded-lg border border-dark-borderLight bg-dark-bgSecondary">
    <div className="text-[10px] text-text-muted font-bold mb-2">Voice {index + 1}</div>
    <div className="flex flex-wrap items-start gap-3">
      <div className="flex flex-col items-center gap-1">
        <span className="text-[10px] text-text-muted">Wave</span>
        <SegmentButton labels={WAVE_LABELS} value={merged[waveKey] as number}
          onChange={(v) => update(waveKey, v)} activeClass="bg-accent-success text-text-inverse" />
      </div>
      <Knob label="Volume" value={merged[volKey] as number} min={0} max={1} defaultValue={0}
        onChange={(v) => update(volKey, v)} color="var(--color-error)" />
      <Knob label="Detune" value={merged[detuneKey] as number} min={-1} max={1} defaultValue={0}
        onChange={(v) => update(detuneKey, v)} color="var(--color-error)" />
      {octaveKey && (
        <Knob label="Octave" value={merged[octaveKey] as number} min={-4} max={4} defaultValue={0}
          onChange={(v) => update(octaveKey, Math.round(v))} color="var(--color-error)" />
      )}
    </div>
  </div>
));
VoiceControls.displayName = 'VoiceControls';

// ============================================================================
// ZynAddSubFXControls — main component
// ============================================================================

export const ZynAddSubFXControls: React.FC<ZynAddSubFXControlsProps> = ({ config, onChange }) => {
  const configRef = useRef(config);
  useEffect(() => { configRef.current = config; }, [config]);

  const [activeTab, setActiveTab] = useState(0);

  const updateParam = useCallback((key: keyof ZynAddSubFXConfig, value: number) => {
    onChange({ ...configRef.current, [key]: value });
  }, [onChange]);

  const merged = { ...DEFAULT_ZYNADDSUBFX, ...config } as Required<ZynAddSubFXConfig>;

  return (
    <div className="flex flex-col gap-2 p-2 overflow-y-auto text-xs">
      {/* Tab Bar: a row of its own. Inside the card flow it got one column, and the buttons ran over the tab beside it. */}
      <div role="tablist" aria-label="Synth part" className="flex flex-wrap gap-1 border-b border-dark-borderLight pb-1">
        {TAB_NAMES.map((name, i) => (
          <Button variant="danger" size="sm"
            key={name}
            role="tab" aria-selected={activeTab === i}
            onClick={() => setActiveTab(i)}
            className={`px-3 py-1.5 text-xs rounded-t transition-all ${
              activeTab === i
                ? 'bg-accent-error text-text-inverse'
                : 'bg-dark-bgTertiary text-text-secondary hover:bg-dark-bgHover'
            }`}
          >
            {name}
          </Button>
        ))}
      </div>

      {/* TAB: ADDsynth */}
      {activeTab === 0 && (
        <div className="flex flex-col gap-3">
          <div className="p-2 rounded-lg border bg-dark-bgTertiary border-accent-error/20">
            <div className="flex items-center gap-4 mb-3">
              <h3 className="font-bold uppercase tracking-tight text-sm text-accent-error">ADDsynth</h3>
              <Button variant="danger" size="sm"
                onClick={() => updateParam('addEnable', merged.addEnable ? 0 : 1)}
                className={`px-3 py-1 text-xs rounded transition-all ${
                  merged.addEnable ? 'bg-accent-error text-text-inverse' : 'bg-dark-bgTertiary text-text-secondary'
                }`}
              >
                {merged.addEnable ? 'ON' : 'OFF'}
              </Button>
            </div>
            <div className="flex flex-wrap gap-4 mb-3">
              <Knob label="Volume" value={merged.addVolume} min={0} max={1} defaultValue={0.8}
                onChange={(v) => updateParam('addVolume', v)} color="var(--color-error)" />
              <Knob label="Pan" value={merged.addPanning} min={-1} max={1} defaultValue={0}
                onChange={(v) => updateParam('addPanning', v)} color="var(--color-error)" />
              <Knob label="Detune" value={merged.addDetune} min={-1} max={1} defaultValue={0}
                onChange={(v) => updateParam('addDetune', v)} color="var(--color-error)" />
              <Knob label="Octave" value={merged.addOctave} min={-4} max={4} defaultValue={0}
                onChange={(v) => updateParam('addOctave', Math.round(v))} color="var(--color-error)" />
            </div>
            <div className="synth-controls-flow flex flex-col gap-2">
              <VoiceControls index={0} waveKey="addVoice1Wave" volKey="addVoice1Volume"
                detuneKey="addVoice1Detune" merged={merged} update={updateParam} />
              <VoiceControls index={1} waveKey="addVoice2Wave" volKey="addVoice2Volume"
                detuneKey="addVoice2Detune" octaveKey="addVoice2Octave" merged={merged} update={updateParam} />
              <VoiceControls index={2} waveKey="addVoice3Wave" volKey="addVoice3Volume"
                detuneKey="addVoice3Detune" octaveKey="addVoice3Octave" merged={merged} update={updateParam} />
              <VoiceControls index={3} waveKey="addVoice4Wave" volKey="addVoice4Volume"
                detuneKey="addVoice4Detune" octaveKey="addVoice4Octave" merged={merged} update={updateParam} />
            </div>
          </div>
        </div>
      )}

      {/* TAB: SUBsynth */}
      {activeTab === 1 && (
        <div className="p-2 rounded-lg border bg-dark-bgTertiary border-accent-error/20">
          <div className="flex items-center gap-4 mb-3">
            <h3 className="font-bold uppercase tracking-tight text-sm text-accent-error">SUBsynth</h3>
            <Button variant="danger" size="sm"
              onClick={() => updateParam('subEnable', merged.subEnable ? 0 : 1)}
              className={`px-3 py-1 text-xs rounded transition-all ${
                merged.subEnable ? 'bg-accent-error text-text-inverse' : 'bg-dark-bgTertiary text-text-secondary'
              }`}
            >
              {merged.subEnable ? 'ON' : 'OFF'}
            </Button>
          </div>
          <div className="flex flex-wrap gap-4 mb-3">
            <Knob label="Volume" value={merged.subVolume} min={0} max={1} defaultValue={0.8}
              onChange={(v) => updateParam('subVolume', v)} color="var(--color-error)" />
            <Knob label="Pan" value={merged.subPanning} min={-1} max={1} defaultValue={0}
              onChange={(v) => updateParam('subPanning', v)} color="var(--color-error)" />
            <Knob label="Octave" value={merged.subOctave} min={-4} max={4} defaultValue={0}
              onChange={(v) => updateParam('subOctave', Math.round(v))} color="var(--color-error)" />
            <Knob label="Detune" value={merged.subDetune} min={-1} max={1} defaultValue={0}
              onChange={(v) => updateParam('subDetune', v)} color="var(--color-error)" />
          </div>
          <div className="flex flex-wrap gap-4 mb-3">
            <Knob label="Bandwidth" value={merged.subBandwidth} min={0} max={1} defaultValue={0.5}
              onChange={(v) => updateParam('subBandwidth', v)} color="var(--color-error)" />
            <Knob label="Bandwidth Scale" value={merged.subBandwidthScale} min={0} max={1} defaultValue={0.5}
              onChange={(v) => updateParam('subBandwidthScale', v)} color="var(--color-error)" />
            <Knob label="Filter Stages" value={merged.subNumHarmonics} min={1} max={5} step={1} defaultValue={5}
              onChange={(v) => updateParam('subNumHarmonics', Math.round(v))} color="var(--color-error)" />
          </div>
          <div className="flex flex-col gap-1 mb-2">
            <span className="text-[10px] text-text-muted">Magnitude Type</span>
            <SegmentButton labels={MAG_LABELS} value={merged.subMagType}
              onChange={(v) => updateParam('subMagType', v)} />
          </div>
          <div className="flex flex-wrap gap-4 mt-3">
            {(['subHarmonic1', 'subHarmonic2', 'subHarmonic3', 'subHarmonic4', 'subHarmonic5', 'subHarmonic6'] as const).map((key, i) => (
              <Knob key={key} label={`H${i + 1}`} value={merged[key]} min={0} max={1}
                defaultValue={DEFAULT_ZYNADDSUBFX[key] ?? 0}
                onChange={(v) => updateParam(key, v)} color="var(--color-error)" />
            ))}
          </div>
        </div>
      )}

      {/* TAB: PADsynth */}
      {activeTab === 2 && (
        <div className="p-2 rounded-lg border bg-dark-bgTertiary border-accent-error/20">
          <div className="flex items-center gap-4 mb-3">
            <h3 className="font-bold uppercase tracking-tight text-sm text-accent-error">PADsynth</h3>
            <Button variant="danger" size="sm"
              onClick={() => updateParam('padEnable', merged.padEnable ? 0 : 1)}
              className={`px-3 py-1 text-xs rounded transition-all ${
                merged.padEnable ? 'bg-accent-error text-text-inverse' : 'bg-dark-bgTertiary text-text-secondary'
              }`}
            >
              {merged.padEnable ? 'ON' : 'OFF'}
            </Button>
          </div>
          <div className="flex flex-wrap gap-4 mb-3">
            <Knob label="Volume" value={merged.padVolume} min={0} max={1} defaultValue={ZYN_START_PAD_VOLUME}
              onChange={(v) => updateParam('padVolume', v)} color="var(--color-error)" />
            <Knob label="Pan" value={merged.padPanning} min={-1} max={1} defaultValue={0}
              onChange={(v) => updateParam('padPanning', v)} color="var(--color-error)" />
            <Knob label="Octave" value={merged.padOctave} min={-4} max={4} defaultValue={0}
              onChange={(v) => updateParam('padOctave', Math.round(v))} color="var(--color-error)" />
            <Knob label="Detune" value={merged.padDetune} min={-1} max={1} defaultValue={0}
              onChange={(v) => updateParam('padDetune', v)} color="var(--color-error)" />
          </div>
          <div className="flex flex-wrap gap-4 mb-3">
            <Knob label="Bandwidth" value={merged.padBandwidth} min={0} max={1} defaultValue={0.5}
              onChange={(v) => updateParam('padBandwidth', v)} color="var(--color-error)" />
            <Knob label="Bandwidth Scale" value={merged.padBandwidthScale} min={0} max={1} defaultValue={0.5}
              onChange={(v) => updateParam('padBandwidthScale', v)} color="var(--color-error)" />
          </div>
          <div className="flex flex-col gap-1">
            <span className="text-[10px] text-text-muted">Quality</span>
            <SegmentButton labels={['Low', 'Medium', 'High', 'Ultra']} value={merged.padQuality}
              onChange={(v) => updateParam('padQuality', v)} />
          </div>
        </div>
      )}

      {/* TAB: Filter & Envelope */}
      {activeTab === 3 && (
        <div className="synth-controls-flow flex flex-col gap-3">
          <div className="p-2 rounded-lg border bg-dark-bgTertiary border-accent-error/20">
            <h3 className="font-bold uppercase tracking-tight text-sm mb-3 text-accent-error">Filter</h3>
            <div className="flex flex-col gap-1 mb-3">
              <span className="text-[10px] text-text-muted">Type</span>
              <SegmentButton labels={FILTER_LABELS} value={merged.filterType}
                onChange={(v) => updateParam('filterType', v)} activeClass="bg-accent-primary text-text-inverse" />
            </div>
            <div className="flex flex-wrap gap-4">
              <Knob label="Cutoff" value={merged.filterCutoff} min={0} max={1} defaultValue={0.8}
                onChange={(v) => updateParam('filterCutoff', v)} color="var(--color-error)" />
              <Knob label="Resonance" value={merged.filterResonance} min={0} max={1} defaultValue={0.2}
                onChange={(v) => updateParam('filterResonance', v)} color="var(--color-error)" />
              <Knob label="Envelope Amount" value={merged.filterEnvAmount} min={0} max={1} defaultValue={0}
                onChange={(v) => updateParam('filterEnvAmount', v)} color="var(--color-error)" />
              <Knob label="Velocity" value={merged.filterVelocity} min={0} max={1} defaultValue={0.5}
                onChange={(v) => updateParam('filterVelocity', v)} color="var(--color-error)" />
              <Knob label="Key Tracking" value={merged.filterKeyTrack} min={0} max={1} defaultValue={0.5}
                onChange={(v) => updateParam('filterKeyTrack', v)} color="var(--color-error)" />
            </div>
          </div>
          <div className="p-2 rounded-lg border bg-dark-bgTertiary border-accent-error/20">
            <h3 className="font-bold uppercase tracking-tight text-sm mb-3 text-accent-error">Filter Envelope</h3>
            <div className="flex flex-wrap gap-4 justify-center">
              <Knob label="Attack" value={merged.filterAttack} min={0} max={1} defaultValue={0.01}
                onChange={(v) => updateParam('filterAttack', v)} color="var(--color-error)" />
              <Knob label="Decay" value={merged.filterDecay} min={0} max={1} defaultValue={0.3}
                onChange={(v) => updateParam('filterDecay', v)} color="var(--color-error)" />
              <Knob label="Sustain" value={merged.filterSustain} min={0} max={1} defaultValue={0.7}
                onChange={(v) => updateParam('filterSustain', v)} color="var(--color-error)" />
              <Knob label="Release" value={merged.filterRelease} min={0} max={1} defaultValue={0.3}
                onChange={(v) => updateParam('filterRelease', v)} color="var(--color-error)" />
            </div>
          </div>
          <div className="p-2 rounded-lg border bg-dark-bgTertiary border-accent-error/20">
            <h3 className="font-bold uppercase tracking-tight text-sm mb-3 text-accent-error">Amp Envelope</h3>
            <div className="flex flex-wrap gap-4 justify-center">
              <Knob label="Attack" value={merged.ampAttack} min={0} max={1} defaultValue={0.01}
                onChange={(v) => updateParam('ampAttack', v)} color="var(--color-error)" />
              <Knob label="Decay" value={merged.ampDecay} min={0} max={1} defaultValue={0.1}
                onChange={(v) => updateParam('ampDecay', v)} color="var(--color-error)" />
              <Knob label="Sustain" value={merged.ampSustain} min={0} max={1} defaultValue={1.0}
                onChange={(v) => updateParam('ampSustain', v)} color="var(--color-error)" />
              <Knob label="Release" value={merged.ampRelease} min={0} max={1} defaultValue={0.2}
                onChange={(v) => updateParam('ampRelease', v)} color="var(--color-error)" />
            </div>
          </div>
        </div>
      )}

      {/* TAB: Effects */}
      {activeTab === 4 && (
        <div className="synth-controls-flow flex flex-col gap-3">
          <div className="p-2 rounded-lg border bg-dark-bgTertiary border-accent-error/20">
            <h3 className="font-bold uppercase tracking-tight text-sm mb-3 text-accent-error">Reverb</h3>
            <div className="flex flex-wrap gap-4 justify-center">
              <Knob label="Mix" value={merged.reverbWet} min={0} max={1} defaultValue={0}
                onChange={(v) => updateParam('reverbWet', v)} color="var(--color-error)" />
              <Knob label="Preset" value={merged.reverbSize * EFFECT_STEPS} min={0} max={7} defaultValue={1}
                onChange={(v) => updateParam('reverbSize', Math.round(v) / EFFECT_STEPS)} color="var(--color-error)"
                formatValue={(v) => `${Math.round(v)}`} />
            </div>
          </div>
          <div className="p-2 rounded-lg border bg-dark-bgTertiary border-accent-error/20">
            <h3 className="font-bold uppercase tracking-tight text-sm mb-3 text-accent-error">Chorus</h3>
            <div className="flex flex-wrap gap-4 justify-center">
              <Knob label="Type" value={merged.chorusWet * EFFECT_STEPS} min={0} max={8} defaultValue={0}
                onChange={(v) => updateParam('chorusWet', Math.round(v) / EFFECT_STEPS)} color="var(--color-error)"
                formatValue={(v) => `${Math.round(v)}`} />
              <Knob label="Preset" value={merged.chorusRate * EFFECT_STEPS} min={0} max={7} defaultValue={0}
                onChange={(v) => updateParam('chorusRate', Math.round(v) / EFFECT_STEPS)} color="var(--color-error)"
                formatValue={(v) => `${Math.round(v)}`} />
            </div>
          </div>
          <div className="p-2 rounded-lg border bg-dark-bgTertiary border-accent-error/20">
            <h3 className="font-bold uppercase tracking-tight text-sm mb-3 text-accent-error">Distortion</h3>
            <div className="flex flex-wrap items-start gap-4 justify-center">
              <Knob label="Type" value={merged.distortionWet * EFFECT_STEPS} min={0} max={8} defaultValue={0}
                onChange={(v) => updateParam('distortionWet', Math.round(v) / EFFECT_STEPS)} color="var(--color-error)"
                formatValue={(v) => `${Math.round(v)}`} />
              <Knob label="Preset" value={merged.distortionDrive * EFFECT_STEPS} min={0} max={7} defaultValue={0}
                onChange={(v) => updateParam('distortionDrive', Math.round(v) / EFFECT_STEPS)} color="var(--color-error)"
                formatValue={(v) => `${Math.round(v)}`} />
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

export default ZynAddSubFXControls;
