/**
 * AeolusControls.tsx - Aeolus pipe organ controls
 * The stops are those of the wasm (aeolusStops.ts)
 */

import React, { useRef, useEffect, useCallback } from 'react';
import { Knob } from '@components/controls/Knob';
import type { AeolusConfig } from '@/engine/aeolus/AeolusSynth';
import { DEFAULT_AEOLUS } from '@/engine/aeolus/AeolusSynth';
import { CustomSelect } from '@components/common/CustomSelect';
import { AEOLUS_STOPS, AEOLUS_TEMPERAMENTS, type AeolusStop } from '@/engine/aeolus/aeolusStops';

import { Button } from '../../ui/Button';
interface AeolusControlsProps {
  config: AeolusConfig;
  onChange: (config: AeolusConfig) => void;
}

const StopToggle: React.FC<{ label: string; active: boolean; onChange: (on: boolean) => void }> = ({ label, active, onChange }) => (
  <Button variant="default" size="sm"
    className={`px-3 py-1.5 rounded text-xs uppercase transition-all ${
      active ? 'bg-accent-warning text-text-inverse shadow-lg shadow-accent-warning/25' : 'bg-dark-bgHover text-text-muted hover:text-text-secondary'
    }`}
    onClick={() => onChange(!active)}
  >
    {label}
  </Button>
);

const StopBank: React.FC<{
  title: string; stops: readonly AeolusStop[];
  config: Required<AeolusConfig>;
  onUpdate: (key: keyof AeolusConfig, value: number) => void;
}> = ({ title, stops, config, onUpdate }) => (
  <div className="p-3 rounded-xl border bg-dark-bgTertiary border-accent-warning/20 break-inside-avoid">
    <h3 className="font-bold uppercase tracking-tight text-sm mb-2 text-accent-warning">{title}</h3>
    <div className="flex flex-wrap gap-2">
      {stops.map(s => (
        <StopToggle key={s.key} label={s.name} active={config[s.key as keyof AeolusConfig] === 1}
          onChange={(on) => onUpdate(s.key as keyof AeolusConfig, on ? 1 : 0)} />
      ))}
    </div>
  </div>
);

const TEMPERAMENT_OPTIONS = AEOLUS_TEMPERAMENTS.map((label, value) => ({ value: String(value), label }));
/** The engine parameters the page lacked until 2026-12-27; ranges 0-1, start values as DEFAULT_AEOLUS. */
const MORE_KNOBS: Array<[title: string, knobs: Array<[key: keyof AeolusConfig, label: string]>]> = [
  ['Reverb Times', [['reverbDelay', 'Delay'], ['reverbBassTime', 'Bass Time'], ['reverbTrebleTime', 'Treble Time']]],
  ['Audio', [['azimuth', 'Position'], ['stereoWidth', 'Stereo Width'], ['directLevel', 'Direct Sound'], ['reflectLevel', 'Reflections'], ['pedalExpression', 'Pedal Expression']]],
];

export const AeolusControls: React.FC<AeolusControlsProps> = ({ config, onChange }) => {
  const configRef = useRef(config);
  useEffect(() => { configRef.current = config; }, [config]);

  const updateParam = useCallback((key: keyof AeolusConfig, value: number) => {
    onChange({ ...configRef.current, [key]: value });
  }, [onChange]);

  const merged = { ...DEFAULT_AEOLUS, ...config } as Required<AeolusConfig>;

  return (
    <div className="flex flex-col gap-3 p-4 max-w-2xl mx-auto">
      <StopBank title="Great" stops={AEOLUS_STOPS.great} config={merged} onUpdate={updateParam} />
      <StopBank title="Swell" stops={AEOLUS_STOPS.swell} config={merged} onUpdate={updateParam} />
      <StopBank title="Pedal" stops={AEOLUS_STOPS.pedal} config={merged} onUpdate={updateParam} />

      {/* Couplers */}
      <div className="p-3 rounded-xl border bg-dark-bgTertiary border-accent-warning/20 break-inside-avoid">
        <h3 className="font-bold uppercase tracking-tight text-sm mb-2 text-accent-warning">Couplers</h3>
        <div className="flex flex-wrap gap-2">
          <StopToggle label="Swell→Great" active={merged.couplerSwellGreat === 1}
            onChange={(on) => updateParam('couplerSwellGreat', on ? 1 : 0)} />
          <StopToggle label="Great→Pedal" active={merged.couplerGreatPedal === 1}
            onChange={(on) => updateParam('couplerGreatPedal', on ? 1 : 0)} />
          <StopToggle label="Swell→Pedal" active={merged.couplerSwellPedal === 1}
            onChange={(on) => updateParam('couplerSwellPedal', on ? 1 : 0)} />
          <StopToggle label="Swell 16'" active={merged.couplerSwellOctave === 1}
            onChange={(on) => updateParam('couplerSwellOctave', on ? 1 : 0)} />
        </div>
      </div>

      {/* Tremulant */}
      <div className="p-3 rounded-xl border bg-dark-bgTertiary border-accent-warning/20 break-inside-avoid">
        <h3 className="font-bold uppercase tracking-tight text-sm mb-2 text-accent-warning">Tremulant</h3>
        <div className="flex flex-wrap gap-4 items-center justify-center">
          <StopToggle label="Enable" active={merged.tremulantOn === 1}
            onChange={(on) => updateParam('tremulantOn', on ? 1 : 0)} />
          <Knob label="Speed" value={merged.tremulantSpeed ?? 0.5} min={0} max={1} defaultValue={0.5}
            onChange={(v) => updateParam('tremulantSpeed', v)} color="var(--color-warning)" />
          <Knob label="Depth" value={merged.tremulantDepth ?? 0.5} min={0} max={1} defaultValue={0.5}
            onChange={(v) => updateParam('tremulantDepth', v)} color="var(--color-warning)" />
        </div>
      </div>

      {/* Reverb */}
      <div className="p-3 rounded-xl border bg-dark-bgTertiary border-accent-warning/20 break-inside-avoid">
        <h3 className="font-bold uppercase tracking-tight text-sm mb-2 text-accent-warning">Reverb</h3>
        <div className="flex flex-wrap gap-4 justify-center">
          <Knob label="Amount" value={merged.reverbAmount ?? 0.3} min={0} max={1} defaultValue={0.3}
            onChange={(v) => updateParam('reverbAmount', v)} color="var(--color-warning)" />
          <Knob label="Size" value={merged.reverbSize ?? 0.5} min={0} max={1} defaultValue={0.5}
            onChange={(v) => updateParam('reverbSize', v)} color="var(--color-warning)" />
        </div>
      </div>

      {MORE_KNOBS.map(([title, knobs]) => (
        <div key={title} className="p-3 rounded-xl border bg-dark-bgTertiary border-accent-warning/20 break-inside-avoid">
          <h3 className="text-[11px] font-medium mb-2 text-accent-warning">{title}</h3>
          <div className="flex flex-wrap gap-4 justify-center">
            {knobs.map(([key, label]) => (
              <Knob key={key} label={label} value={merged[key]} min={0} max={1} defaultValue={DEFAULT_AEOLUS[key]}
                onChange={(v) => updateParam(key, v)} color="var(--color-warning)" />
            ))}
          </div>
        </div>
      ))}

      <div className="p-3 rounded-xl border bg-dark-bgTertiary border-accent-warning/20 break-inside-avoid">
        <h3 className="text-[11px] font-medium mb-2 text-accent-warning">Temperament</h3>
        <CustomSelect value={String(merged.temperament)} options={TEMPERAMENT_OPTIONS}
          onChange={(v) => updateParam('temperament', Number(v))} title="The temperament the pipes are tuned in" />
      </div>

      {/* Master */}
      <div className="p-3 rounded-xl border bg-dark-bgTertiary border-accent-warning/20 break-inside-avoid">
        <h3 className="font-bold uppercase tracking-tight text-sm mb-2 text-accent-warning">Master</h3>
        <div className="flex flex-wrap gap-4 justify-center">
          <Knob label="Volume" value={merged.volume ?? 0.8} min={0} max={1} defaultValue={0.8}
            onChange={(v) => updateParam('volume', v)} color="var(--color-warning)" />
          <Knob label="Tuning" value={merged.tuning ?? 440} min={415} max={466} defaultValue={440}
            onChange={(v) => updateParam('tuning', v)} color="var(--color-warning)" />
          <Knob label="Wind" value={merged.windPressure ?? 0.5} min={0} max={1} defaultValue={0.5}
            onChange={(v) => updateParam('windPressure', v)} color="var(--color-warning)" />
          <Knob label="Swell Expr" value={merged.swellExpression ?? 0.7} min={0} max={1} defaultValue={0.7}
            onChange={(v) => updateParam('swellExpression', v)} color="var(--color-warning)" />
          <Knob label="Great Expr" value={merged.greatExpression ?? 1} min={0} max={1} defaultValue={1}
            onChange={(v) => updateParam('greatExpression', v)} color="var(--color-warning)" />
        </div>
      </div>
    </div>
  );
};

export default AeolusControls;
