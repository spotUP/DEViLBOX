/**
 * WaveSabre Falcon Hardware UI
 *
 * Blue-themed FM synth panel — 2-operator FM with dual envelopes.
 */

import React from 'react';
import { useKnobImperative } from '@components/controls/useKnobImperative';
import { PanelFill } from './PanelFill';

interface FalconHardwareProps {
  parameters: Record<string, number>;
  onParamChange: (key: string, value: number) => void;
}

const FKnob: React.FC<{
  label: string;
  value: number;
  color?: string;
  onChange: (value: number) => void;
  paramKey?: string;
}> = ({ label, value, color = 'var(--color-accent)', onChange, paramKey }) => {
  const angle = -135 + value * 270;
  const indicatorRef = useKnobImperative<HTMLDivElement>({ paramKey, transformOrigin: 'bottom center' });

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
        style={{ borderColor: color, background: 'var(--color-bg-secondary)', touchAction: 'none' }}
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

const Section: React.FC<{ label: string; color?: string; children: React.ReactNode }> = ({ label, color = 'var(--color-accent)', children }) => (
  <div className="bg-dark-bg/40 rounded p-2">
    <div className="text-[9px] font-bold uppercase tracking-[0.2em] mb-1 pb-0.5 border-b" style={{ color, borderColor: `color-mix(in srgb, ${color} 25%, transparent)` }}>{label}</div>
    <div className="flex flex-wrap gap-1 justify-center">{children}</div>
  </div>
);

export const FalconHardware: React.FC<FalconHardwareProps> = ({ parameters, onParamChange }) => {
  const p = (key: string, def = 0.5) => parameters[key] ?? def;
  const set = (key: string) => (v: number) => onParamChange(key, v);

  return (
    <PanelFill width={600} height={451}>
    <div className="rounded-lg overflow-hidden shadow-2xl" style={{ background: 'linear-gradient(180deg, var(--color-bg) 0%, var(--color-bg-tertiary) 50%, var(--color-bg) 100%)' }}>
      {/* Header */}
      <div className="px-4 py-2 flex items-center justify-between" style={{ background: 'var(--color-bg)', borderBottom: '2px solid color-mix(in srgb, var(--color-accent) 25%, transparent)' }}>
        <div className="text-[10px] text-accent-primary/30 tracking-[0.3em] uppercase font-light">WaveSabre</div>
        <div className="text-xl font-black tracking-wider text-accent-primary">FALCON</div>
        <div className="text-[10px] text-accent-primary/20 tracking-widest">FM SYNTHESIS</div>
      </div>

      <div className="p-3 space-y-3">
        {/* Oscillators */}
        <div className="grid grid-cols-2 gap-3">
          <Section label="OSCILLATOR 1" color="var(--color-accent-highlight)">
            <FKnob label="WAVE" value={p('osc1Waveform', 0)} color="var(--color-accent-highlight)" onChange={set('osc1Waveform')} />
            <FKnob label="COARSE" value={p('osc1Coarse')} color="var(--color-warning)" onChange={set('osc1Coarse')} />
            <FKnob label="FINE" value={p('osc1Fine')} color="var(--color-warning)" onChange={set('osc1Fine')} />
          </Section>
          <Section label="OSCILLATOR 2" color="var(--color-warning)">
            <FKnob label="WAVE" value={p('osc2Waveform', 0)} color="var(--color-warning)" onChange={set('osc2Waveform')} />
            <FKnob label="COARSE" value={p('osc2Coarse')} color="var(--color-warning)" onChange={set('osc2Coarse')} />
            <FKnob label="FINE" value={p('osc2Fine')} color="var(--color-warning)" onChange={set('osc2Fine')} />
          </Section>
        </div>

        {/* FM */}
        <Section label="FM MODULATION" color="var(--color-accent-secondary)">
          <FKnob label="AMT" value={p('fmAmount', 0.3)} color="var(--color-accent-secondary)" onChange={set('fmAmount')} />
          <FKnob label="RATIO" value={p('fmCoarse', 0.125)} color="var(--color-accent-secondary)" onChange={set('fmCoarse')} />
          <FKnob label="FINE" value={p('fmFine')} color="var(--color-accent-secondary)" onChange={set('fmFine')} />
          <FKnob label="FDBK" value={p('feedback', 0.1)} color="var(--color-accent-secondary)" onChange={set('feedback')} />
        </Section>

        {/* Envelopes */}
        <div className="grid grid-cols-2 gap-3">
          <Section label="AMP ENVELOPE" color="var(--color-success)">
            <FKnob label="ATK" value={p('attack1', 0.01)} color="var(--color-success)" onChange={set('attack1')} />
            <FKnob label="DEC" value={p('decay1', 0.3)} color="var(--color-success)" onChange={set('decay1')} />
            <FKnob label="SUS" value={p('sustain1')} color="var(--color-success)" onChange={set('sustain1')} />
            <FKnob label="REL" value={p('release1', 0.3)} color="var(--color-success)" onChange={set('release1')} />
          </Section>
          <Section label="MOD ENVELOPE" color="var(--color-warning)">
            <FKnob label="ATK" value={p('attack2', 0.01)} color="var(--color-warning)" onChange={set('attack2')} />
            <FKnob label="DEC" value={p('decay2', 0.2)} color="var(--color-warning)" onChange={set('decay2')} />
            <FKnob label="SUS" value={p('sustain2', 0.3)} color="var(--color-warning)" onChange={set('sustain2')} />
            <FKnob label="REL" value={p('release2', 0.2)} color="var(--color-warning)" onChange={set('release2')} />
          </Section>
        </div>

        {/* Output */}
        <div className="grid grid-cols-2 gap-3">
          <Section label="VOICE" color="var(--color-warning)">
            <FKnob label="VOICES" value={p('voices', 0.125)} color="var(--color-warning)" onChange={set('voices')} />
            <FKnob label="DETUNE" value={p('detune', 0.1)} color="var(--color-warning)" onChange={set('detune')} />
            <FKnob label="SPREAD" value={p('spread')} color="var(--color-warning)" onChange={set('spread')} />
          </Section>
          <Section label="OUTPUT" color="var(--color-success)">
            <FKnob label="GAIN" value={p('gain')} color="var(--color-success)" onChange={set('gain')} />
          </Section>
        </div>
      </div>

      <div className="px-4 py-1 text-center" style={{ background: 'var(--color-bg)', borderTop: '1px solid color-mix(in srgb, var(--color-accent) 13%, transparent)' }}>
        <div className="text-[8px] text-accent-primary/20 tracking-[0.3em] uppercase">WaveSabre Falcon • 2-Op FM Synthesis Engine</div>
      </div>
    </div>
    </PanelFill>
  );
};
