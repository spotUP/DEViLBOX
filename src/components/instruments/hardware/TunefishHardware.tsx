/**
 * Tunefish4 Hardware UI - Brain Control Tunefish 4 Synthesizer
 *
 * Clean demoscene synth aesthetic — dark with warm amber/orange accents.
 * Full parameter control across generator, filters, and effects.
 */

import React from 'react';
import { useKnobImperative } from '@components/controls/useKnobImperative';

interface TunefishHardwareProps {
  parameters: Record<string, number>;
  onParamChange: (key: string, value: number) => void;
}

const TFKnob: React.FC<{
  label: string;
  value: number;
  color?: string;
  onChange: (value: number) => void;
  paramKey?: string;
}> = ({ label, value, color = 'var(--color-warning)', onChange, paramKey }) => {
  const angle = -135 + value * 270;
  const indicatorRef = useKnobImperative<HTMLDivElement>({ paramKey });

  const handleWheel = (e: React.WheelEvent) => {
    e.preventDefault();
    const newVal = Math.max(0, Math.min(1, value + (e.deltaY < 0 ? 0.02 : -0.02)));
    onChange(Math.round(newVal * 100) / 100);
  };

  const handlePointerDown = (e: React.PointerEvent) => {
    e.preventDefault();
    const startY = e.clientY;
    const startVal = value;
    const onMove = (ev: PointerEvent) => {
      const delta = (startY - ev.clientY) / 150;
      onChange(Math.round(Math.max(0, Math.min(1, startVal + delta)) * 100) / 100);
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
    <div className="flex flex-col items-center gap-0.5 w-11">
      <div
        className="w-7 h-7 rounded-full border-2 cursor-pointer relative"
        style={{ borderColor: color, background: 'var(--color-bg-secondary)' , touchAction: 'none' }}
        onWheel={handleWheel}
        onPointerDown={handlePointerDown}
        title={`${label}: ${Math.round(value * 100)}%`}
      >
        <div
          ref={indicatorRef}
          className="absolute w-0.5 h-2.5 rounded-full"
          style={{ background: color, top: '2px', left: '50%', transform: `translateX(-50%) rotate(${angle}deg)`, transformOrigin: 'bottom center' }}
        />
      </div>
      <div className="text-[6px] font-bold uppercase tracking-wide text-center leading-tight" style={{ color }}>{label}</div>
    </div>
  );
};

const Section: React.FC<{ label: string; color?: string; children: React.ReactNode }> = ({ label, color = 'var(--color-warning)', children }) => (
  <div className="bg-dark-bg/30 rounded p-1.5">
    <div className="text-[8px] font-bold uppercase tracking-[0.15em] mb-1 pb-0.5 border-b" style={{ color, borderColor: `color-mix(in srgb, ${color} 19%, transparent)` }}>{label}</div>
    <div className="flex flex-wrap gap-0.5 justify-center">{children}</div>
  </div>
);

export const TunefishHardware: React.FC<TunefishHardwareProps> = ({ parameters, onParamChange }) => {
  const p = (key: string, def = 0.5) => parameters[key] ?? def;
  const set = (key: string) => (v: number) => onParamChange(key, v);

  return (
    <div className="rounded-lg overflow-hidden shadow-2xl" style={{ background: 'linear-gradient(180deg, var(--color-bg-secondary) 0%, var(--color-bg-tertiary) 50%, var(--color-bg-secondary) 100%)', maxWidth: '700px' }}>
      {/* Header */}
      <div className="px-4 py-2 flex items-center justify-between" style={{ background: 'var(--color-bg)', borderBottom: '2px solid color-mix(in srgb, var(--color-warning) 25%, transparent)' }}>
        <div className="text-[10px] tracking-[0.3em] uppercase font-light" style={{ color: 'var(--color-warning)' }}>Brain Control</div>
        <div className="text-xl font-black tracking-wider" style={{ color: 'var(--color-warning)' }}>TUNEFISH 4</div>
        <div className="text-[10px] tracking-widest" style={{ color: 'color-mix(in srgb, var(--color-warning) 50%, transparent)' }}>DEMOSCENE SYNTH</div>
      </div>

      <div className="p-2 space-y-2">
        {/* Generator Row */}
        <div className="grid grid-cols-2 gap-2">
          <Section label="GENERATOR" color="var(--color-warning)">
            <TFKnob label="BW" value={p('genBandwidth')} onChange={set('genBandwidth')} />
            <TFKnob label="HARM" value={p('genNumHarmonics')} onChange={set('genNumHarmonics')} />
            <TFKnob label="DAMP" value={p('genDamp')} onChange={set('genDamp')} />
            <TFKnob label="MOD" value={p('genModulation', 0)} onChange={set('genModulation')} />
            <TFKnob label="DRIVE" value={p('genDrive', 0)} color="var(--color-warning)" onChange={set('genDrive')} />
            <TFKnob label="OCT" value={p('genOctave')} color="var(--color-warning)" onChange={set('genOctave')} />
          </Section>
          <Section label="VOICE" color="var(--color-warning)">
            <TFKnob label="VOL" value={p('genVolume', 0.8)} color="var(--color-success)" onChange={set('genVolume')} />
            <TFKnob label="PAN" value={p('genPanning')} color="var(--color-success)" onChange={set('genPanning')} />
            <TFKnob label="GAIN" value={p('globalGain', 0.7)} color="var(--color-success)" onChange={set('globalGain')} />
            <TFKnob label="FREQ" value={p('genFreq')} color="var(--color-warning)" onChange={set('genFreq')} />
            <TFKnob label="DETUNE" value={p('genDetune', 0)} color="var(--color-warning)" onChange={set('genDetune')} />
            <TFKnob label="GLIDE" value={p('genGlide', 0)} color="var(--color-warning)" onChange={set('genGlide')} />
          </Section>
        </div>

        {/* Polyphony + Noise */}
        <div className="grid grid-cols-2 gap-2">
          <Section label="POLY / UNISON" color="var(--color-accent-secondary)">
            <TFKnob label="POLY" value={p('genPolyphony', 1)} color="var(--color-accent-secondary)" onChange={set('genPolyphony')} />
            <TFKnob label="UNI" value={p('genUnisono', 0)} color="var(--color-accent-secondary)" onChange={set('genUnisono')} />
            <TFKnob label="SPREAD" value={p('genSpread')} color="var(--color-accent-secondary)" onChange={set('genSpread')} />
            <TFKnob label="SLOP" value={p('genSlop', 0)} color="var(--color-accent-secondary)" onChange={set('genSlop')} />
          </Section>
          <Section label="NOISE" color="var(--color-text-secondary)">
            <TFKnob label="AMT" value={p('noiseAmount', 0)} color="var(--color-text-secondary)" onChange={set('noiseAmount')} />
            <TFKnob label="FREQ" value={p('noiseFreq')} color="var(--color-text-secondary)" onChange={set('noiseFreq')} />
            <TFKnob label="BW" value={p('noiseBandwidth')} color="var(--color-text-secondary)" onChange={set('noiseBandwidth')} />
          </Section>
        </div>

        {/* Filters */}
        <div className="grid grid-cols-4 gap-2">
          <Section label="LP FILTER" color="var(--color-warning)">
            <TFKnob label="CUT" value={p('lpFilterCutoff', 1)} color="var(--color-warning)" onChange={set('lpFilterCutoff')} />
            <TFKnob label="RES" value={p('lpFilterResonance', 0)} color="var(--color-warning)" onChange={set('lpFilterResonance')} />
          </Section>
          <Section label="HP FILTER" color="var(--color-accent-highlight)">
            <TFKnob label="CUT" value={p('hpFilterCutoff', 0)} color="var(--color-accent-highlight)" onChange={set('hpFilterCutoff')} />
            <TFKnob label="RES" value={p('hpFilterResonance', 0)} color="var(--color-accent-highlight)" onChange={set('hpFilterResonance')} />
          </Section>
          <Section label="BP FILTER" color="var(--color-warning)">
            <TFKnob label="CUT" value={p('bpFilterCutoff')} color="var(--color-warning)" onChange={set('bpFilterCutoff')} />
            <TFKnob label="Q" value={p('bpFilterQ')} color="var(--color-warning)" onChange={set('bpFilterQ')} />
          </Section>
          <Section label="NOTCH" color="var(--color-accent-secondary)">
            <TFKnob label="CUT" value={p('ntFilterCutoff')} color="var(--color-accent-secondary)" onChange={set('ntFilterCutoff')} />
            <TFKnob label="Q" value={p('ntFilterQ')} color="var(--color-accent-secondary)" onChange={set('ntFilterQ')} />
          </Section>
        </div>

        {/* Effects */}
        <div className="grid grid-cols-3 gap-2">
          <Section label="DISTORTION" color="var(--color-error)">
            <TFKnob label="AMT" value={p('distortionAmount', 0)} color="var(--color-error)" onChange={set('distortionAmount')} />
            <TFKnob label="GAIN" value={p('distortionGain', 0)} color="var(--color-error)" onChange={set('distortionGain')} />
          </Section>
          <Section label="DELAY" color="var(--color-accent-highlight)">
            <TFKnob label="LEFT" value={p('delayLeft', 0)} color="var(--color-accent-highlight)" onChange={set('delayLeft')} />
            <TFKnob label="RIGHT" value={p('delayRight', 0)} color="var(--color-accent-highlight)" onChange={set('delayRight')} />
            <TFKnob label="DECAY" value={p('delayDecay', 0)} color="var(--color-accent-highlight)" onChange={set('delayDecay')} />
          </Section>
          <Section label="CHORUS / FLANGE" color="var(--color-success)">
            <TFKnob label="RATE" value={p('chorusFreq', 0)} color="var(--color-success)" onChange={set('chorusFreq')} />
            <TFKnob label="DEPTH" value={p('chorusDepth', 0)} color="var(--color-success)" onChange={set('chorusDepth')} />
            <TFKnob label="GAIN" value={p('chorusGain', 0)} color="var(--color-success)" onChange={set('chorusGain')} />
          </Section>
        </div>
      </div>

      {/* Footer */}
      <div className="px-4 py-1 text-center" style={{ background: 'var(--color-bg)', borderTop: '1px solid color-mix(in srgb, var(--color-warning) 13%, transparent)' }}>
        <div className="text-[8px] tracking-[0.3em] uppercase" style={{ color: 'color-mix(in srgb, var(--color-warning) 38%, transparent)' }}>Tunefish 4 • Additive Synthesis Engine</div>
      </div>
    </div>
  );
};
