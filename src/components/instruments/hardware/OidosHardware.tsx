/**
 * Oidos Hardware UI - Oidos Additive Synthesizer
 *
 * Green-themed minimalist additive synth panel from 4k/64k intro scene.
 * Random seed generation, modal synthesis, and spectral filtering.
 */

import React from 'react';
import { useKnobImperative } from '@components/controls/useKnobImperative';
import { PanelFill } from './PanelFill';

interface OidosHardwareProps {
  parameters: Record<string, number>;
  onParamChange: (key: string, value: number) => void;
}

const OKnob: React.FC<{
  label: string;
  value: number;
  color?: string;
  onChange: (value: number) => void;
  paramKey?: string;
}> = ({ label, value, color = 'var(--color-success)', onChange, paramKey }) => {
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
    <div className="flex flex-col items-center gap-0.5 w-14">
      <div
        className="w-9 h-9 rounded-full border-2 cursor-pointer relative"
        style={{ borderColor: color, background: 'var(--color-bg-secondary)' , touchAction: 'none' }}
        onWheel={handleWheel}
        onPointerDown={handlePointerDown}
        title={`${label}: ${Math.round(value * 100)}%`}
      >
        <div
          ref={indicatorRef}
          className="absolute w-0.5 h-3.5 rounded-full"
          style={{ background: color, top: '2px', left: '50%', transform: `translateX(-50%) rotate(${angle}deg)`, transformOrigin: 'bottom center' }}
        />
      </div>
      <div className="text-[7px] font-bold uppercase tracking-wide text-center" style={{ color }}>{label}</div>
      <div className="text-[7px] text-accent-success/30 font-mono">{Math.round(value * 100)}%</div>
    </div>
  );
};

const Section: React.FC<{ label: string; color?: string; children: React.ReactNode }> = ({ label, color = 'var(--color-success)', children }) => (
  <div className="bg-dark-bg/30 rounded p-2">
    <div className="text-[9px] font-bold uppercase tracking-[0.2em] mb-1.5 pb-0.5 border-b" style={{ color, borderColor: `color-mix(in srgb, ${color} 19%, transparent)` }}>{label}</div>
    <div className="flex flex-wrap gap-1 justify-center">{children}</div>
  </div>
);

export const OidosHardware: React.FC<OidosHardwareProps> = ({ parameters, onParamChange }) => {
  const p = (key: string, def = 0.5) => parameters[key] ?? def;
  const set = (key: string) => (v: number) => onParamChange(key, v);

  return (
    <PanelFill width={580} height={637}>
    <div className="rounded-lg overflow-hidden shadow-2xl" style={{ background: 'linear-gradient(180deg, var(--color-bg) 0%, var(--color-bg-secondary) 50%, var(--color-bg) 100%)' }}>
      {/* Header */}
      <div className="px-4 py-2 flex items-center justify-between" style={{ background: 'var(--color-bg)', borderBottom: '2px solid color-mix(in srgb, var(--color-success) 25%, transparent)' }}>
        <div className="text-[10px] text-accent-success/30 tracking-[0.3em] uppercase font-light">Additive</div>
        <div className="text-xl font-black tracking-wider" style={{ color: 'var(--color-success)' }}>OIDOS</div>
        <div className="text-[10px] text-accent-success/20 tracking-widest">4K SYNTH</div>
      </div>

      <div className="p-3 space-y-3">
        {/* Sound Generation */}
        <Section label="GENERATION" color="var(--color-warning)">
          <OKnob label="SEED" value={p('seed')} color="var(--color-warning)" onChange={set('seed')} />
          <OKnob label="MODES" value={p('modes', 0.4)} color="var(--color-warning)" onChange={set('modes')} />
          <OKnob label="FAT" value={p('fat', 0.1)} color="var(--color-warning)" onChange={set('fat')} />
          <OKnob label="WIDTH" value={p('width', 0.34)} color="var(--color-warning)" onChange={set('width')} />
        </Section>

        {/* Harmonics */}
        <Section label="HARMONICS" color="var(--color-accent-highlight)">
          <OKnob label="OVERT" value={p('overtones', 0.27)} color="var(--color-accent-highlight)" onChange={set('overtones')} />
          <OKnob label="SHARP" value={p('sharpness', 0.9)} color="var(--color-accent-highlight)" onChange={set('sharpness')} />
          <OKnob label="HARM" value={p('harmonicity', 1.0)} color="var(--color-accent-highlight)" onChange={set('harmonicity')} />
        </Section>

        {/* Decay */}
        <Section label="DECAY" color="var(--color-success)">
          <OKnob label="LOW" value={p('decayLow', 1.0)} color="var(--color-success)" onChange={set('decayLow')} />
          <OKnob label="HIGH" value={p('decayHigh', 1.0)} color="var(--color-success)" onChange={set('decayHigh')} />
        </Section>

        {/* Filters */}
        <div className="grid grid-cols-2 gap-3">
          <Section label="LOW FILTER" color="var(--color-warning)">
            <OKnob label="CUT" value={p('filterLow', 0)} color="var(--color-warning)" onChange={set('filterLow')} />
            <OKnob label="SLOPE" value={p('filterSlopeLow', 0)} color="var(--color-warning)" onChange={set('filterSlopeLow')} />
            <OKnob label="SWEEP" value={p('filterSweepLow')} color="var(--color-warning)" onChange={set('filterSweepLow')} />
          </Section>
          <Section label="HIGH FILTER" color="var(--color-accent-secondary)">
            <OKnob label="CUT" value={p('filterHigh', 1.0)} color="var(--color-accent-secondary)" onChange={set('filterHigh')} />
            <OKnob label="SLOPE" value={p('filterSlopeHigh', 0)} color="var(--color-accent-secondary)" onChange={set('filterSlopeHigh')} />
            <OKnob label="SWEEP" value={p('filterSweepHigh')} color="var(--color-accent-secondary)" onChange={set('filterSweepHigh')} />
          </Section>
        </div>

        {/* Output */}
        <Section label="OUTPUT" color="var(--color-warning)">
          <OKnob label="GAIN" value={p('gain', 0.25)} color="var(--color-success)" onChange={set('gain')} />
          <OKnob label="ATK" value={p('attack', 0.25)} color="var(--color-warning)" onChange={set('attack')} />
          <OKnob label="REL" value={p('release')} color="var(--color-warning)" onChange={set('release')} />
        </Section>
      </div>

      <div className="px-4 py-1 text-center" style={{ background: 'var(--color-bg)', borderTop: '1px solid color-mix(in srgb, var(--color-success) 13%, transparent)' }}>
        <div className="text-[8px] text-accent-success/20 tracking-[0.3em] uppercase">Oidos • Additive Synthesis • 4k/64k Intros</div>
      </div>
    </div>
    </PanelFill>
  );
};
