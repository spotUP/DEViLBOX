/**
 * WaveSabre Slaughter Hardware UI
 *
 * Aggressive red-themed demoscene synth panel.
 * Subtractive synthesis with oscillator, filter, and dual envelopes.
 */

import React from 'react';
import { useKnobImperative } from '@components/controls/useKnobImperative';
import { PanelFill } from './PanelFill';

interface SlaughterHardwareProps {
  parameters: Record<string, number>;
  onParamChange: (key: string, value: number) => void;
}

const WSKnob: React.FC<{
  label: string;
  value: number;
  color?: string;
  onChange: (value: number) => void;
  paramKey?: string;
}> = ({ label, value, color = 'var(--color-error)', onChange, paramKey }) => {
  const angle = -135 + value * 270;
  const indicatorRef = useKnobImperative<HTMLDivElement>({ paramKey });

  const handleWheel = (e: React.WheelEvent) => {
    e.preventDefault();
    onChange(Math.round(Math.max(0, Math.min(1, value + (e.deltaY < 0 ? 0.02 : -0.02))) * 100) / 100);
  };

  const handlePointerDown = (e: React.PointerEvent) => {
    e.preventDefault();
    const startY = e.clientY;
    const startVal = value;
    const onMove = (ev: PointerEvent) => {
      onChange(Math.round(Math.max(0, Math.min(1, startVal + (startY - ev.clientY) / 150)) * 100) / 100);
    };
    const onUp = () => {
      document.removeEventListener('pointermove', onMove);
      document.removeEventListener('pointerup', onUp);
      document.removeEventListener('pointercancel', onUp);
    };
    document.addEventListener('pointermove', onMove);
    document.addEventListener('pointerup', onUp);
    document.addEventListener('pointercancel', onUp);
  };

  return (
    <div className="flex flex-col items-center gap-0.5 w-12">
      <div
        className="w-8 h-8 rounded-full border-2 cursor-pointer relative"
        style={{ borderColor: color, background: 'var(--color-bg-secondary)' , touchAction: 'none' }}
        onWheel={handleWheel}
        onPointerDown={handlePointerDown}
        title={`${label}: ${Math.round(value * 100)}%`}
      >
        <div
          ref={indicatorRef}
          className="absolute w-0.5 h-3 rounded-full"
          style={{ background: color, top: '2px', left: '50%', transform: `translateX(-50%) rotate(${angle}deg)`, transformOrigin: 'bottom center' }}
        />
      </div>
      <div className="text-[7px] font-bold uppercase tracking-wide text-center" style={{ color }}>{label}</div>
    </div>
  );
};

const Section: React.FC<{ label: string; color?: string; children: React.ReactNode }> = ({ label, color = 'var(--color-error)', children }) => (
  <div className="bg-dark-bg/40 rounded p-2">
    <div className="text-[9px] font-bold uppercase tracking-[0.2em] mb-1 pb-0.5 border-b" style={{ color, borderColor: `color-mix(in srgb, ${color} 25%, transparent)` }}>{label}</div>
    <div className="flex flex-wrap gap-1 justify-center">{children}</div>
  </div>
);

export const SlaughterHardware: React.FC<SlaughterHardwareProps> = ({ parameters, onParamChange }) => {
  const p = (key: string, def = 0.5) => parameters[key] ?? def;
  const set = (key: string) => (v: number) => onParamChange(key, v);

  return (
    <PanelFill width={600} height={451}>
    <div className="rounded-lg overflow-hidden shadow-2xl" style={{ background: 'linear-gradient(180deg, var(--color-bg-secondary) 0%, var(--color-bg-tertiary) 50%, var(--color-bg-secondary) 100%)' }}>
      {/* Header */}
      <div className="px-4 py-2 flex items-center justify-between" style={{ background: 'var(--color-bg)', borderBottom: '2px solid color-mix(in srgb, var(--color-error) 25%, transparent)' }}>
        <div className="text-[10px] text-accent-error/30 tracking-[0.3em] uppercase font-light">WaveSabre</div>
        <div className="text-xl font-black tracking-wider text-accent-error">SLAUGHTER</div>
        <div className="text-[10px] text-accent-error/20 tracking-widest">SUBTRACTIVE</div>
      </div>

      <div className="p-3 space-y-3">
        {/* Oscillator */}
        <Section label="OSCILLATOR" color="var(--color-accent-highlight)">
          <WSKnob label="WAVE" value={p('waveform', 0)} color="var(--color-accent-highlight)" onChange={set('waveform')} />
          <WSKnob label="PW" value={p('pulseWidth')} color="var(--color-accent-highlight)" onChange={set('pulseWidth')} />
          <WSKnob label="COARSE" value={p('coarse')} color="var(--color-warning)" onChange={set('coarse')} />
          <WSKnob label="FINE" value={p('fine')} color="var(--color-warning)" onChange={set('fine')} />
          <WSKnob label="VOICES" value={p('voices', 0.125)} color="var(--color-warning)" onChange={set('voices')} />
          <WSKnob label="DETUNE" value={p('detune', 0.1)} color="var(--color-warning)" onChange={set('detune')} />
          <WSKnob label="SPREAD" value={p('spread')} color="var(--color-warning)" onChange={set('spread')} />
        </Section>

        {/* Filter */}
        <Section label="FILTER" color="var(--color-warning)">
          <WSKnob label="TYPE" value={p('filterType', 0)} color="var(--color-warning)" onChange={set('filterType')} />
          <WSKnob label="CUTOFF" value={p('cutoff')} color="var(--color-warning)" onChange={set('cutoff')} />
          <WSKnob label="RESO" value={p('resonance', 0.3)} color="var(--color-warning)" onChange={set('resonance')} />
          <WSKnob label="ENV" value={p('filterEnvAmount')} color="var(--color-warning)" onChange={set('filterEnvAmount')} />
        </Section>

        {/* Envelopes */}
        <div className="grid grid-cols-2 gap-3">
          <Section label="AMP ENVELOPE" color="var(--color-success)">
            <WSKnob label="ATK" value={p('ampAttack', 0.01)} color="var(--color-success)" onChange={set('ampAttack')} />
            <WSKnob label="DEC" value={p('ampDecay', 0.3)} color="var(--color-success)" onChange={set('ampDecay')} />
            <WSKnob label="SUS" value={p('ampSustain', 0.7)} color="var(--color-success)" onChange={set('ampSustain')} />
            <WSKnob label="REL" value={p('ampRelease', 0.3)} color="var(--color-success)" onChange={set('ampRelease')} />
          </Section>
          <Section label="FILTER ENVELOPE" color="var(--color-accent-secondary)">
            <WSKnob label="ATK" value={p('filterAttack', 0.01)} color="var(--color-accent-secondary)" onChange={set('filterAttack')} />
            <WSKnob label="DEC" value={p('filterDecay', 0.2)} color="var(--color-accent-secondary)" onChange={set('filterDecay')} />
            <WSKnob label="SUS" value={p('filterSustain', 0.3)} color="var(--color-accent-secondary)" onChange={set('filterSustain')} />
            <WSKnob label="REL" value={p('filterRelease', 0.2)} color="var(--color-accent-secondary)" onChange={set('filterRelease')} />
          </Section>
        </div>

        {/* Output */}
        <Section label="OUTPUT" color="var(--color-success)">
          <WSKnob label="GAIN" value={p('gain')} color="var(--color-success)" onChange={set('gain')} />
        </Section>
      </div>

      <div className="px-4 py-1 text-center" style={{ background: 'var(--color-bg)', borderTop: '1px solid color-mix(in srgb, var(--color-error) 13%, transparent)' }}>
        <div className="text-[8px] text-accent-error/20 tracking-[0.3em] uppercase">WaveSabre Slaughter • Subtractive Synth Engine</div>
      </div>
    </div>
    </PanelFill>
  );
};
