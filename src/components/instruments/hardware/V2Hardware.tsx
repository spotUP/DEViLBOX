/**
 * V2 Hardware UI - farbrausch V2 Synthesizer
 *
 * Demoscene-inspired dark panel with 3 oscillators, 2 filters, routing, envelopes.
 * German demo scene aesthetic — dark gray with cyan/orange accents.
 */

import React from 'react';
import { Knob } from '@components/controls/Knob';
import { PanelFill } from './PanelFill';

interface V2HardwareProps {
  parameters: Record<string, number>;
  onParamChange: (key: string, value: number) => void;
}

/** Thin wrapper that keeps V2Hardware's compact layout but delegates the actual
 *  knob rendering + interaction to the shared Knob component (single source of
 *  truth). Passes paramKey so MIDI-routed V2 params get the imperative fast path. */
const V2Knob: React.FC<{
  label: string;
  value: number;
  min?: number;
  max?: number;
  color?: string;
  onChange: (value: number) => void;
  paramKey?: string;
  /** The lane of this knob, for a macro or modulator. */
  lane?: string;
}> = ({ label, value, min = 0, max = 127, color = 'var(--color-accent-highlight)', onChange, paramKey, lane }) => (
  <div className="w-12">
    <Knob
      value={value}
      min={min}
      max={max}
      step={1}
      onChange={(v) => onChange(Math.round(v))}
      label={label}
      size="sm"
      color={color}
      formatValue={(v) => Math.round(v).toString()}
      paramKey={paramKey}
      modulationLane={lane}
    />
  </div>
);

const SectionLabel: React.FC<{ label: string; color?: string }> = ({ label, color = 'var(--color-accent-highlight)' }) => (
  <div className="text-[9px] font-bold uppercase tracking-[0.2em] mb-1 pb-0.5 border-b" style={{ color, borderColor: `color-mix(in srgb, ${color} 25%, transparent)` }}>
    {label}
  </div>
);

export const V2Hardware: React.FC<V2HardwareProps> = ({ parameters, onParamChange }) => {
  const p = (key: string, def = 64) => parameters[key] ?? def;
  const set = (key: string) => (v: number) => onParamChange(key, v);

  return (
    <PanelFill width={680} height={660}>
    <div className="rounded-lg overflow-hidden shadow-2xl" style={{ background: 'linear-gradient(180deg, var(--color-bg-secondary) 0%, var(--color-bg-hover) 50%, var(--color-bg-secondary) 100%)' }}>
      {/* Header */}
      <div className="px-4 py-2 flex items-center justify-between" style={{ background: 'linear-gradient(90deg, var(--color-bg-secondary) 0%, var(--color-bg-hover) 50%, var(--color-bg-secondary) 100%)', borderBottom: '2px solid color-mix(in srgb, var(--color-accent-highlight) 25%, transparent)' }}>
        <div className="text-[10px] text-accent-highlight tracking-[0.4em] uppercase font-light">farbrausch</div>
        <div className="text-xl font-black tracking-wider" style={{ color: 'var(--color-accent-highlight)' }}>V2</div>
        <div className="text-[10px] text-accent-highlight/30 tracking-widest">SYNTHESIZER</div>
      </div>

      <div className="p-3 space-y-3">
        {/* Oscillators Row */}
        <div className="grid grid-cols-3 gap-3">
          {([['OSC 1', 'osc1', 'var(--color-accent-highlight)'], ['OSC 2', 'osc2', 'var(--color-warning)'], ['OSC 3', 'osc3', 'var(--color-accent-secondary)']] as const).map(([label, prefix, color]) => (
            <div key={prefix} className="bg-dark-bg/30 rounded p-2">
              <SectionLabel label={label} color={color} />
              <div className="flex flex-wrap gap-1 justify-center">
                <V2Knob label="MODE" value={p(`${prefix}.mode`, prefix === 'osc1' ? 1 : 0)} min={0} max={7} color={color} onChange={set(`${prefix}.mode`)} lane={`v2.${prefix}.mode`} />
                <V2Knob label="TRANS" value={p(`${prefix}.transpose`, 64)} color="var(--color-warning)" onChange={set(`${prefix}.transpose`)} lane={`v2.${prefix}.transpose`} />
                <V2Knob label="DETUNE" value={p(`${prefix}.detune`, prefix === 'osc2' ? 74 : prefix === 'osc3' ? 54 : 64)} color="var(--color-warning)" onChange={set(`${prefix}.detune`)} lane={`v2.${prefix}.detune`} />
                <V2Knob label="COLOR" value={p(`${prefix}.color`, 64)} color="var(--color-warning)" onChange={set(`${prefix}.color`)} lane={`v2.${prefix}.color`} />
                <V2Knob label="VOL" value={p(`${prefix}.level`, prefix === 'osc1' ? 127 : 0)} color="var(--color-success)" onChange={set(`${prefix}.level`)} lane={`v2.${prefix}.level`} paramKey={prefix === 'osc1' ? 'v2.osc1Level' : undefined} />
              </div>
            </div>
          ))}
        </div>

        {/* Filters + Routing Row */}
        <div className="grid grid-cols-3 gap-3">
          <div className="bg-dark-bg/30 rounded p-2">
            <SectionLabel label="FILTER 1" color="var(--color-warning)" />
            <div className="flex gap-1 justify-center">
              <V2Knob label="MODE" value={p('filter1.mode', 1)} min={0} max={7} color="var(--color-warning)" onChange={set('filter1.mode')} lane="v2.filter1.mode" />
              <V2Knob label="CUT" value={p('filter1.cutoff', 127)} color="var(--color-warning)" onChange={set('filter1.cutoff')} lane="v2.filter1.cutoff" paramKey="v2.filter1Cutoff" />
              <V2Knob label="RES" value={p('filter1.resonance', 0)} color="var(--color-warning)" onChange={set('filter1.resonance')} lane="v2.filter1.resonance" paramKey="v2.filter1Reso" />
            </div>
          </div>
          <div className="bg-dark-bg/30 rounded p-2">
            <SectionLabel label="FILTER 2" color="var(--color-accent-highlight)" />
            <div className="flex gap-1 justify-center">
              <V2Knob label="MODE" value={p('filter2.mode', 0)} min={0} max={7} color="var(--color-accent-highlight)" onChange={set('filter2.mode')} lane="v2.filter2.mode" />
              <V2Knob label="CUT" value={p('filter2.cutoff', 64)} color="var(--color-accent-highlight)" onChange={set('filter2.cutoff')} lane="v2.filter2.cutoff" />
              <V2Knob label="RES" value={p('filter2.resonance', 0)} color="var(--color-accent-highlight)" onChange={set('filter2.resonance')} lane="v2.filter2.resonance" />
            </div>
          </div>
          <div className="bg-dark-bg/30 rounded p-2">
            <SectionLabel label="ROUTING" color="var(--color-accent-secondary)" />
            <div className="flex gap-1 justify-center">
              <V2Knob label="MODE" value={p('routing.mode', 0)} min={0} max={2} color="var(--color-accent-secondary)" onChange={set('routing.mode')} lane="v2.routing.mode" />
              <V2Knob label="BAL" value={p('routing.balance', 64)} color="var(--color-accent-secondary)" onChange={set('routing.balance')} lane="v2.routing.balance" />
            </div>
          </div>
        </div>

        {/* Envelopes Row */}
        <div className="grid grid-cols-2 gap-3">
          <div className="bg-dark-bg/30 rounded p-2">
            <SectionLabel label="AMP ENV" color="var(--color-success)" />
            <div className="flex gap-1 justify-center">
              <V2Knob label="ATK" value={p('envelope.attack', 0)} color="var(--color-success)" onChange={set('envelope.attack')} lane="v2.envelope.attack" paramKey="v2.envAttack" />
              <V2Knob label="DEC" value={p('envelope.decay', 64)} color="var(--color-success)" onChange={set('envelope.decay')} lane="v2.envelope.decay" paramKey="v2.envDecay" />
              <V2Knob label="SUS" value={p('envelope.sustain', 127)} color="var(--color-success)" onChange={set('envelope.sustain')} lane="v2.envelope.sustain" paramKey="v2.envSustain" />
              <V2Knob label="REL" value={p('envelope.release', 32)} color="var(--color-success)" onChange={set('envelope.release')} lane="v2.envelope.release" paramKey="v2.envRelease" />
            </div>
          </div>
          <div className="bg-dark-bg/30 rounded p-2">
            <SectionLabel label="MOD ENV" color="var(--color-warning)" />
            <div className="flex gap-1 justify-center">
              <V2Knob label="ATK" value={p('envelope2.attack', 0)} color="var(--color-warning)" onChange={set('envelope2.attack')} lane="v2.envelope2.attack" />
              <V2Knob label="DEC" value={p('envelope2.decay', 64)} color="var(--color-warning)" onChange={set('envelope2.decay')} lane="v2.envelope2.decay" />
              <V2Knob label="SUS" value={p('envelope2.sustain', 127)} color="var(--color-warning)" onChange={set('envelope2.sustain')} lane="v2.envelope2.sustain" />
              <V2Knob label="REL" value={p('envelope2.release', 32)} color="var(--color-warning)" onChange={set('envelope2.release')} lane="v2.envelope2.release" />
            </div>
          </div>
        </div>

        {/* LFO Row */}
        <div className="grid grid-cols-2 gap-3">
          <div className="bg-dark-bg/30 rounded p-2">
            <SectionLabel label="LFO 1" color="var(--color-warning)" />
            <div className="flex gap-1 justify-center">
              <V2Knob label="RATE" value={p('lfo1.rate', 64)} color="var(--color-warning)" onChange={set('lfo1.rate')} lane="v2.lfo1.rate" />
              <V2Knob label="DEPTH" value={p('lfo1.depth', 0)} color="var(--color-warning)" onChange={set('lfo1.depth')} lane="v2.lfo1.depth" />
            </div>
          </div>
          <div className="bg-dark-bg/30 rounded p-2">
            <SectionLabel label="LFO 2" color="var(--color-error)" />
            <div className="flex gap-1 justify-center">
              <V2Knob label="RATE" value={p('lfo2.rate', 64)} color="var(--color-error)" onChange={set('lfo2.rate')} lane="v2.lfo2.rate" />
              <V2Knob label="AMP" value={p('lfo2.amplify', 127)} color="var(--color-error)" onChange={set('lfo2.amplify')} lane="v2.lfo2.amplify" />
            </div>
          </div>
        </div>
      </div>

      {/* Footer */}
      <div className="px-4 py-1 text-center" style={{ background: 'var(--color-bg-secondary)', borderTop: '1px solid color-mix(in srgb, var(--color-accent-highlight) 13%, transparent)' }}>
        <div className="text-[8px] text-accent-highlight/20 tracking-[0.3em] uppercase">farbrausch Synthesizer System • V2M Engine</div>
      </div>
    </div>
    </PanelFill>
  );
};
