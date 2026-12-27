/**
 * TalNoizeMakerControls.tsx - Visual UI for TAL-NoiseMaker virtual analog synth
 * 80 parameters organized into Oscillators, Filter, Envelopes, LFOs, Effects,
 * Performance, and Bitcrusher groups.
 */

import React, { useRef, useEffect, useCallback } from 'react';
import { panelCols } from '../shared/panelGrid';
import { ParamSection } from '../shared/ParamSection';
import { Knob } from '@components/controls/Knob';
import { SelectControl } from '@components/instruments/shared';
import {
  TAL_FILTER_TYPES, TAL_FREE_AD_DESTINATIONS, TAL_LFO1_DESTINATIONS, TAL_LFO2_DESTINATIONS, TAL_LFO_WAVES,
  TAL_OSC1_WAVES, TAL_OSC2_WAVES, TAL_PORTAMENTO_MODES,
} from '../curves/talNoizeMakerCurves';
import type { TalNoizeMakerConfig } from '@/engine/tal-noizemaker/TalNoizeMakerSynth';
import { DEFAULT_TAL_NOIZEMAKER } from '@/engine/tal-noizemaker/TalNoizeMakerSynth';

import { Button } from '../../ui/Button';
interface TalNoizeMakerControlsProps {
  config: Partial<TalNoizeMakerConfig>;
  onChange: (updates: Partial<TalNoizeMakerConfig>) => void;
}

/** The engine reads a choice as its place between the first item (0) and the last (1), so an item number names no item. */
const ChoiceControl: React.FC<{
  label: string; value: number; options: readonly string[];
  onChange: (v: number) => void;
}> = ({ label, value, options, onChange }) => (
  <SelectControl label={label} value={value * (options.length - 1)} options={[...options]}
    onChange={(i) => onChange(i / (options.length - 1))} />
);

const ToggleButton: React.FC<{
  label: string; value: number;
  onChange: (v: number) => void;
}> = ({ label, value, onChange }) => (
  <Button variant="default" size="sm"
    className={`px-2 py-0.5 rounded text-[10px] ${value > 0.5 ? 'bg-accent-success text-text-inverse' : 'bg-dark-bgHover text-text-muted'}`}
    onClick={() => onChange(value > 0.5 ? 0 : 1)}
  >{label}: {value > 0.5 ? 'ON' : 'OFF'}</Button>
);


export const TalNoizeMakerControls: React.FC<TalNoizeMakerControlsProps> = ({ config, onChange }) => {
  const configRef = useRef(config);
  useEffect(() => { configRef.current = config; }, [config]);

  const update = useCallback((key: keyof TalNoizeMakerConfig, value: number) => {
    onChange({ ...configRef.current, [key]: value });
  }, [onChange]);

  const m = { ...DEFAULT_TAL_NOIZEMAKER, ...config } as Required<TalNoizeMakerConfig>;

  return (
    <div className="p-4 text-xs">
      {/* ── Oscillators ── */}
      <ParamSection title="Oscillators" className="break-inside-avoid mb-3">
        <div className="grid gap-3" style={panelCols(2, 11, 0.75)}>
          {/* Osc 1 */}
          <div className="p-2 rounded bg-dark-bgHover">
            <span className="text-text-muted font-semibold text-[11px]">OSC 1</span>
            <div className="flex flex-wrap gap-2 mt-1 items-end">
              <Knob label="Volume" value={m.osc1Volume} min={0} max={1} color="var(--color-success)" onChange={(v) => update('osc1Volume', v)} />
              <Knob label="Tune" value={m.osc1Tune} min={0} max={1} color="var(--color-warning)" bipolar onChange={(v) => update('osc1Tune', v)} />
              <Knob label="Fine" value={m.osc1FineTune} min={0} max={1} color="var(--color-warning)" bipolar onChange={(v) => update('osc1FineTune', v)} />
              <Knob label="PW" value={m.osc1PW} min={0} max={1} color="var(--color-accent)" onChange={(v) => update('osc1PW', v)} />
              <Knob label="Phase" value={m.osc1Phase} min={0} max={1} color="var(--color-accent)" onChange={(v) => update('osc1Phase', v)} />
              <ChoiceControl label="Wave" value={m.osc1Waveform} options={TAL_OSC1_WAVES} onChange={(v) => update('osc1Waveform', v)} />
              <ToggleButton label="Sync" value={m.oscSync} onChange={(v) => update('oscSync', v)} />
            </div>
          </div>

          {/* Osc 2 */}
          <div className="p-2 rounded bg-dark-bgHover">
            <span className="text-text-muted font-semibold text-[11px]">OSC 2</span>
            <div className="flex flex-wrap gap-2 mt-1 items-end">
              <Knob label="Volume" value={m.osc2Volume} min={0} max={1} color="var(--color-success)" onChange={(v) => update('osc2Volume', v)} />
              <Knob label="Tune" value={m.osc2Tune} min={0} max={1} color="var(--color-warning)" bipolar onChange={(v) => update('osc2Tune', v)} />
              <Knob label="Fine" value={m.osc2FineTune} min={0} max={1} color="var(--color-warning)" bipolar onChange={(v) => update('osc2FineTune', v)} />
              <Knob label="Phase" value={m.osc2Phase} min={0} max={1} color="var(--color-accent)" onChange={(v) => update('osc2Phase', v)} />
              <Knob label="FM" value={m.osc2FM} min={0} max={1} color="var(--color-accent-secondary)" onChange={(v) => update('osc2FM', v)} />
              <ChoiceControl label="Wave" value={m.osc2Waveform} options={TAL_OSC2_WAVES} onChange={(v) => update('osc2Waveform', v)} />
            </div>
          </div>
        </div>

        {/* Sub / Ring / Misc */}
        <div className="flex flex-wrap gap-3 mt-2 items-end">
          <Knob label="Osc 3 Vol" value={m.osc3Volume} min={0} max={1} color="var(--color-success)" onChange={(v) => update('osc3Volume', v)} />
          <Knob label="Master Tune" value={m.masterTune} min={0} max={1} color="var(--color-warning)" bipolar onChange={(v) => update('masterTune', v)} />
          <Knob label="Ring Mod" value={m.ringModulation} min={0} max={1} color="var(--color-warning)" onChange={(v) => update('ringModulation', v)} />
          <Knob label="Transpose" value={m.transpose} min={0} max={1} color="var(--color-warning)" bipolar onChange={(v) => update('transpose', v)} />
          <Knob label="Vintage Noise" value={m.vintageNoise} min={0} max={1} color="var(--color-text-secondary)" onChange={(v) => update('vintageNoise', v)} />
        </div>
      </ParamSection>

      {/* ── Filter ── */}
      <ParamSection title="Filter" className="break-inside-avoid mb-3">
        <div className="flex flex-wrap gap-3 items-end">
          <Knob label="Cutoff" value={m.cutoff} min={0} max={1} color="var(--color-accent-secondary)" onChange={(v) => update('cutoff', v)} />
          <Knob label="Reso" value={m.resonance} min={0} max={1} color="var(--color-accent-secondary)" onChange={(v) => update('resonance', v)} />
          <Knob label="Drive" value={m.filterDrive} min={0} max={1} color="var(--color-error)" onChange={(v) => update('filterDrive', v)} />
          <Knob label="Key Follow" value={m.keyFollow} min={0} max={1} color="var(--color-accent)" onChange={(v) => update('keyFollow', v)} />
          <Knob label="Contour" value={m.filterContour} min={0} max={1} color="var(--color-accent-secondary)" onChange={(v) => update('filterContour', v)} />
          <Knob label="Vel Cutoff" value={m.velocityCutoff} min={0} max={1} color="var(--color-accent-secondary)" onChange={(v) => update('velocityCutoff', v)} />
          <Knob label="High Pass" value={m.highPass} min={0} max={1} color="var(--color-accent-secondary)" onChange={(v) => update('highPass', v)} />
          <ChoiceControl label="Type" value={m.filterType} options={TAL_FILTER_TYPES} onChange={(v) => update('filterType', v)} />
        </div>
      </ParamSection>

      {/* ── Envelopes ── */}
      <ParamSection title="Envelopes" className="break-inside-avoid mb-3">
        <div className="grid gap-3" style={panelCols(2, 11, 0.75)}>
          {/* Amp Envelope */}
          <div className="p-2 rounded bg-dark-bgHover">
            <span className="text-text-muted font-semibold text-[11px]">AMP</span>
            <div className="flex flex-wrap gap-2 mt-1 items-end">
              <Knob label="A" value={m.ampAttack} min={0} max={1} color="var(--color-error)" onChange={(v) => update('ampAttack', v)} />
              <Knob label="D" value={m.ampDecay} min={0} max={1} color="var(--color-error)" onChange={(v) => update('ampDecay', v)} />
              <Knob label="S" value={m.ampSustain} min={0} max={1} color="var(--color-error)" onChange={(v) => update('ampSustain', v)} />
              <Knob label="R" value={m.ampRelease} min={0} max={1} color="var(--color-error)" onChange={(v) => update('ampRelease', v)} />
              <Knob label="Vel" value={m.velocityVolume} min={0} max={1} color="var(--color-error)" onChange={(v) => update('velocityVolume', v)} />
            </div>
          </div>

          {/* Filter Envelope */}
          <div className="p-2 rounded bg-dark-bgHover">
            <span className="text-text-muted font-semibold text-[11px]">FILTER</span>
            <div className="flex flex-wrap gap-2 mt-1 items-end">
              <Knob label="A" value={m.filterAttack} min={0} max={1} color="var(--color-accent-secondary)" onChange={(v) => update('filterAttack', v)} />
              <Knob label="D" value={m.filterDecay} min={0} max={1} color="var(--color-accent-secondary)" onChange={(v) => update('filterDecay', v)} />
              <Knob label="S" value={m.filterSustain} min={0} max={1} color="var(--color-accent-secondary)" onChange={(v) => update('filterSustain', v)} />
              <Knob label="R" value={m.filterRelease} min={0} max={1} color="var(--color-accent-secondary)" onChange={(v) => update('filterRelease', v)} />
              <Knob label="Vel Cont" value={m.velocityContour} min={0} max={1} color="var(--color-accent-secondary)" onChange={(v) => update('velocityContour', v)} />
            </div>
          </div>
        </div>

        {/* Free AD Envelope */}
        <div className="p-2 rounded bg-dark-bgHover mt-3">
          <span className="text-text-muted font-semibold text-[11px]">FREE AD</span>
          <div className="flex flex-wrap gap-2 mt-1 items-end">
            <Knob label="A" value={m.freeAdAttack} min={0} max={1} color="var(--color-warning)" onChange={(v) => update('freeAdAttack', v)} />
            <Knob label="D" value={m.freeAdDecay} min={0} max={1} color="var(--color-warning)" onChange={(v) => update('freeAdDecay', v)} />
            <Knob label="Amount" value={m.freeAdAmount} min={0} max={1} color="var(--color-warning)" onChange={(v) => update('freeAdAmount', v)} />
            <ChoiceControl label="Dest" value={m.freeAdDestination} options={TAL_FREE_AD_DESTINATIONS} onChange={(v) => update('freeAdDestination', v)} />
          </div>
        </div>
      </ParamSection>

      {/* ── LFOs ── */}
      <ParamSection title="LFOs" className="break-inside-avoid mb-3">
        <div className="grid gap-3" style={panelCols(2, 11, 0.75)}>
          {/* LFO 1 */}
          <div className="p-2 rounded bg-dark-bgHover">
            <span className="text-text-muted font-semibold text-[11px]">LFO 1</span>
            <div className="flex flex-wrap gap-2 mt-1 items-end">
              <Knob label="Rate" value={m.lfo1Rate} min={0} max={1} color="var(--color-accent-highlight)" onChange={(v) => update('lfo1Rate', v)} />
              <ChoiceControl label="Wave" value={m.lfo1Waveform} options={TAL_LFO_WAVES} onChange={(v) => update('lfo1Waveform', v)} />
              <Knob label="Amount" value={m.lfo1Amount} min={0} max={1} color="var(--color-accent-highlight)" onChange={(v) => update('lfo1Amount', v)} />
              <ChoiceControl label="Dest" value={m.lfo1Destination} options={TAL_LFO1_DESTINATIONS} onChange={(v) => update('lfo1Destination', v)} />
              <Knob label="Phase" value={m.lfo1Phase} min={0} max={1} color="var(--color-accent-highlight)" onChange={(v) => update('lfo1Phase', v)} />
              <ToggleButton label="Sync" value={m.lfo1Sync} onChange={(v) => update('lfo1Sync', v)} />
              <ToggleButton label="Key Trig" value={m.lfo1KeyTrigger} onChange={(v) => update('lfo1KeyTrigger', v)} />
            </div>
          </div>

          {/* LFO 2 */}
          <div className="p-2 rounded bg-dark-bgHover">
            <span className="text-text-muted font-semibold text-[11px]">LFO 2</span>
            <div className="flex flex-wrap gap-2 mt-1 items-end">
              <Knob label="Rate" value={m.lfo2Rate} min={0} max={1} color="var(--color-accent-highlight)" onChange={(v) => update('lfo2Rate', v)} />
              <ChoiceControl label="Wave" value={m.lfo2Waveform} options={TAL_LFO_WAVES} onChange={(v) => update('lfo2Waveform', v)} />
              <Knob label="Amount" value={m.lfo2Amount} min={0} max={1} color="var(--color-accent-highlight)" onChange={(v) => update('lfo2Amount', v)} />
              <ChoiceControl label="Dest" value={m.lfo2Destination} options={TAL_LFO2_DESTINATIONS} onChange={(v) => update('lfo2Destination', v)} />
              <Knob label="Phase" value={m.lfo2Phase} min={0} max={1} color="var(--color-accent-highlight)" onChange={(v) => update('lfo2Phase', v)} />
              <ToggleButton label="Sync" value={m.lfo2Sync} onChange={(v) => update('lfo2Sync', v)} />
              <ToggleButton label="Key Trig" value={m.lfo2KeyTrigger} onChange={(v) => update('lfo2KeyTrigger', v)} />
            </div>
          </div>
        </div>
      </ParamSection>

      {/* ── Effects ── */}
      <ParamSection title="Effects" className="break-inside-avoid mb-3">
        <div className="grid gap-3" style={panelCols(3, 11, 0.75)}>
          {/* Chorus */}
          <div className="p-2 rounded bg-dark-bgHover">
            <span className="text-text-muted font-semibold text-[11px]">CHORUS</span>
            <div className="flex flex-wrap gap-2 mt-1 items-end">
              <ToggleButton label="Chorus 1" value={m.chorus1Enable} onChange={(v) => update('chorus1Enable', v)} />
              <ToggleButton label="Chorus 2" value={m.chorus2Enable} onChange={(v) => update('chorus2Enable', v)} />
            </div>
          </div>

          {/* Reverb */}
          <div className="p-2 rounded bg-dark-bgHover">
            <span className="text-text-muted font-semibold text-[11px]">REVERB</span>
            <div className="flex flex-wrap gap-2 mt-1 items-end">
              <Knob label="Wet" value={m.reverbWet} min={0} max={1} color="var(--color-accent-secondary)" onChange={(v) => update('reverbWet', v)} />
              <Knob label="Decay" value={m.reverbDecay} min={0} max={1} color="var(--color-accent-secondary)" onChange={(v) => update('reverbDecay', v)} />
              <Knob label="Pre-Dly" value={m.reverbPreDelay} min={0} max={1} color="var(--color-accent-secondary)" onChange={(v) => update('reverbPreDelay', v)} />
              <Knob label="Hi Cut" value={m.reverbHighCut} min={0} max={1} color="var(--color-accent-secondary)" onChange={(v) => update('reverbHighCut', v)} />
              <Knob label="Lo Cut" value={m.reverbLowCut} min={0} max={1} color="var(--color-accent-secondary)" onChange={(v) => update('reverbLowCut', v)} />
            </div>
          </div>

          {/* Delay */}
          <div className="p-2 rounded bg-dark-bgHover">
            <span className="text-text-muted font-semibold text-[11px]">DELAY</span>
            <div className="flex flex-wrap gap-2 mt-1 items-end">
              <Knob label="Wet" value={m.delayWet} min={0} max={1} color="var(--color-warning)" onChange={(v) => update('delayWet', v)} />
              <Knob label="Time" value={m.delayTime} min={0} max={1} color="var(--color-warning)" onChange={(v) => update('delayTime', v)} />
              <Knob label="Feedback" value={m.delayFeedback} min={0} max={1} color="var(--color-warning)" onChange={(v) => update('delayFeedback', v)} />
              <ToggleButton label="Sync" value={m.delaySync} onChange={(v) => update('delaySync', v)} />
              <Knob label="Factor L" value={m.delayFactorL} min={0} max={1} color="var(--color-warning)" onChange={(v) => update('delayFactorL', v)} />
              <Knob label="Factor R" value={m.delayFactorR} min={0} max={1} color="var(--color-warning)" onChange={(v) => update('delayFactorR', v)} />
              <Knob label="Hi Shelf" value={m.delayHighShelf} min={0} max={1} color="var(--color-warning)" onChange={(v) => update('delayHighShelf', v)} />
              <Knob label="Lo Shelf" value={m.delayLowShelf} min={0} max={1} color="var(--color-warning)" onChange={(v) => update('delayLowShelf', v)} />
            </div>
          </div>
        </div>
      </ParamSection>

      {/* ── Performance ── */}
      <ParamSection title="Performance" className="break-inside-avoid mb-3">
        <div className="flex flex-wrap gap-3 items-end">
          <Knob label="Volume" value={m.volume} min={0} max={1} color="var(--color-success)" onChange={(v) => update('volume', v)} />
          <Knob label="Porta" value={m.portamento} min={0} max={1} color="var(--color-accent)" onChange={(v) => update('portamento', v)} />
          <ChoiceControl label="Porta Mode" value={m.portamentoMode} options={TAL_PORTAMENTO_MODES} onChange={(v) => update('portamentoMode', v)} />
          <Knob label="Voices" value={m.voices} min={0} max={1} color="var(--color-text)"
            formatValue={(v) => String(Math.max(1, Math.round(v * 15) + 1))}
            onChange={(v) => update('voices', v)} />
          <Knob label="PB Pitch" value={m.pitchwheelPitch} min={0} max={1} color="var(--color-warning)"
            formatValue={(v) => String(Math.round(v * 24))}
            onChange={(v) => update('pitchwheelPitch', v)} />
          <Knob label="PB Cutoff" value={m.pitchwheelCutoff} min={0} max={1} color="var(--color-warning)" onChange={(v) => update('pitchwheelCutoff', v)} />
          <Knob label="Detune" value={m.detune} min={0} max={1} color="var(--color-accent-secondary)" onChange={(v) => update('detune', v)} />
          <Knob label="Bitcrusher" value={m.oscBitcrusher} min={0} max={1} color="var(--color-warning)" onChange={(v) => update('oscBitcrusher', v)} />
        </div>
      </ParamSection>
    </div>
  );
};

export default TalNoizeMakerControls;
