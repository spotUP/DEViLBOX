/**
 * StartrekkerAMControls.tsx - the StarTrekker AM synthesis editor.
 *
 * Every parameter word of the instrument's .nt block (startrekker_am.c mt_amhandler / mt_playvoice)
 * has a control. An edit updates the instrument config: the keyboard voice rebuilds its
 * one-instrument module from it, export writes it, and a native StarTrekker song playing now gets
 * the word through setNtParam. Works for a StarTrekker song's instrument and for one made on its own.
 */

import React, { useCallback, useMemo, useRef, useEffect } from 'react';
import { panelCols } from '../shared/panelGrid';
import type { StartrekkerAMConfig } from '@typedefs/instrument/exotic';
import { StartrekkerAMEngine } from '@/engine/startrekker-am/StartrekkerAMEngine';
import { STAM_NT_OFFSETS, type StamNumericKey } from '@/engine/startrekker-am/stamNtBlock';
import { applyAMEditToSong } from '@/engine/startrekker-am/amLiveEdit';
import { useFormatStore } from '@/stores/useFormatStore';
import { Knob } from '@components/controls/Knob';
import { CustomSelect } from '@components/common/CustomSelect';
import { useInstrumentColors } from '@/hooks/useInstrumentColors';
import { Waves, Activity, Radio, FileCode } from 'lucide-react';
import { Button } from '@components/ui/Button';

export interface StartrekkerAMControlsProps {
  config: StartrekkerAMConfig;
  instrumentId?: number;
  onChange?: (config: StartrekkerAMConfig) => void;
}

const WAVEFORM_OPTIONS = ['Sine', 'Sawtooth', 'Square', 'Noise'].map((label, i) => ({ value: String(i), label }));

/** Amplitude per 50 Hz tick as the replayer's envelope moves it (volume = amplitude / 4, 0..64). */
export function simulateAMEnvelope(c: StartrekkerAMConfig, heldTicks: number): number[] {
  const out: number[] = [];
  let ampl = c.basePeriod;
  const toward = (target: number, rate: number): boolean => {
    const step = Math.abs(rate);
    if (step === 0) return true;
    if (ampl < target) ampl = Math.min(target, ampl + step);
    else ampl = Math.max(target, ampl - step);
    return ampl === target;
  };
  const phases: [number, number][] = [
    [c.attackTarget, c.attackRate], [c.attack2Target, c.attack2Rate], [c.decayTarget, c.decayRate],
  ];
  for (const [target, rate] of phases) {
    for (let t = 0; t < 512; t++) { out.push(ampl); if (toward(target, rate)) break; }
  }
  for (let t = 0; t < Math.max(c.sustainCount, heldTicks); t++) out.push(ampl);
  const rel = Math.abs(c.releaseRate);
  for (let t = 0; t < 512 && ampl > 0 && rel > 0; t++) { out.push(ampl); ampl = Math.max(0, ampl - rel); }
  out.push(Math.max(0, ampl));
  return out;
}

const EnvelopeView: React.FC<{ config: StartrekkerAMConfig; color: string }> = ({ config, color }) => {
  const path = useMemo(() => {
    const pts = simulateAMEnvelope(config, 8);
    const w = 600, h = 120;
    const xs = w / Math.max(1, pts.length - 1);
    const y = (a: number) => h - 4 - (Math.max(0, Math.min(256, a)) / 256) * (h - 8);
    return pts.map((a, i) => `${i === 0 ? 'M' : 'L'} ${(i * xs).toFixed(1)} ${y(a).toFixed(1)}`).join(' ');
  }, [config]);
  return (
    <svg viewBox="0 0 600 120" preserveAspectRatio="none" className="w-full h-32 rounded bg-dark-bg border border-dark-border">
      <path d={`${path} L 600 120 L 0 120 Z`} fill={color} fillOpacity={0.12} />
      <path d={path} fill="none" stroke={color} strokeWidth={2} strokeLinejoin="round" />
    </svg>
  );
};

const Section: React.FC<{ title: string; icon: React.ReactNode; children: React.ReactNode }> = ({ title, icon, children }) => (
  <div className="p-3 rounded border border-dark-borderLight bg-dark-bgSecondary flex flex-col gap-3">
    <div className="flex items-center gap-2 text-[10px] font-mono text-text-secondary">{icon}<span>{title}</span></div>
    {children}
  </div>
);

export const StartrekkerAMControls: React.FC<StartrekkerAMControlsProps> = ({ config, instrumentId, onChange }) => {
  const configRef = useRef(config);
  useEffect(() => { configRef.current = config; }, [config]);
  const { accent, knob } = useInstrumentColors('#00cccc', { knob: '#00dddd' });

  const updateParam = useCallback((key: StamNumericKey, value: number) => {
    const updated = { ...configRef.current, [key]: value };
    configRef.current = updated;
    // A native StarTrekker song playing now takes the word at once (MOD instruments 1-31 only).
    if (instrumentId && instrumentId <= 31 && useFormatStore.getState().startrekkerAMNtData
        && StartrekkerAMEngine.hasInstance()) {
      const v = key === 'waveform' ? value & 0x03 : value & 0xFFFF;
      StartrekkerAMEngine.getInstance().setNtParam(instrumentId, STAM_NT_OFFSETS[key], v);
    }
    // The running song (UADE) reads the AM block from chip RAM; the song's companion carries it to the next play.
    if (instrumentId) void applyAMEditToSong(instrumentId, updated);
    onChange?.(updated);
  }, [instrumentId, onChange]);

  const setMacroText = useCallback((macroText: string) => {
    const updated = { ...configRef.current, macroText };
    configRef.current = updated;
    onChange?.(updated);
  }, [onChange]);
  const macroFileRef = useRef<HTMLInputElement>(null);
  const saveMacros = () => {
    const url = URL.createObjectURL(new Blob([config.macroText ?? ''], { type: 'text/plain' }));
    const a = document.createElement('a');
    a.href = url;
    a.download = `macros-${instrumentId ?? 0}.txt`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 10_000);
  };

  const k = (key: StamNumericKey, label: string, min: number, max: number, title: string) => (
    <Knob
      value={config[key] ?? 0} min={min} max={max} step={1} bipolar={min < 0}
      onChange={(v) => updateParam(key, Math.round(v))}
      label={label} title={title} color={knob} formatValue={(v) => `${Math.round(v)}`}
    />
  );

  return (
    <div className="flex flex-wrap gap-3 p-3 items-start">
      <div className="flex-[2_1_24rem] min-w-0">
      <Section title="Amplitude Envelope (per 50 Hz tick, volume = amplitude / 4)" icon={<Activity size={14} />}>
        <EnvelopeView config={config} color={accent} />
        <div className="grid gap-2" style={panelCols(5, 4.5, 0.5)}>
          <div className="flex flex-col items-center gap-2">
            <span className="text-[10px] font-mono text-text-muted">Start</span>
            {k('basePeriod', 'Start Level', 0, 256, 'Amplitude at note start (.nt word 6)')}
          </div>
          <div className="flex flex-col items-center gap-2">
            <span className="text-[10px] font-mono text-text-muted">Attack 1</span>
            {k('attackTarget', 'Target', -256, 256, 'Level the first attack moves to (.nt word 8)')}
            {k('attackRate', 'Rate', 0, 256, 'Amplitude change per tick (.nt word 10)')}
          </div>
          <div className="flex flex-col items-center gap-2">
            <span className="text-[10px] font-mono text-text-muted">Attack 2</span>
            {k('attack2Target', 'Target', -256, 256, 'Level the second attack moves to (.nt word 12)')}
            {k('attack2Rate', 'Rate', 0, 256, 'Amplitude change per tick (.nt word 14)')}
          </div>
          <div className="flex flex-col items-center gap-2">
            <span className="text-[10px] font-mono text-text-muted">Decay and Sustain</span>
            {k('decayTarget', 'Sustain Level', -256, 256, 'Level the decay moves to and holds (.nt word 16)')}
            {k('decayRate', 'Decay Rate', 0, 256, 'Amplitude change per tick (.nt word 18)')}
            {k('sustainCount', 'Sustain Ticks', 0, 999, 'Ticks the level holds; a held key holds longer (.nt word 20)')}
          </div>
          <div className="flex flex-col items-center gap-2">
            <span className="text-[10px] font-mono text-text-muted">Release</span>
            {k('releaseRate', 'Release Rate', 0, 256, 'Amplitude fall per tick after sustain; the voice stops at 0 (.nt word 24)')}
          </div>
        </div>
      </Section>
      </div>

      <div className="flex-[1_1_12rem] min-w-0 flex flex-col gap-3">
        <Section title="Oscillator" icon={<Waves size={14} />}>
          <div className="flex flex-wrap items-end gap-3">
            <div className="flex flex-col gap-1">
              <label className="text-[10px] font-mono text-text-muted">Waveform</label>
              <CustomSelect
                value={String(config.waveform & 3)}
                onChange={(v) => updateParam('waveform', parseInt(v, 10))}
                options={WAVEFORM_OPTIONS}
                className="bg-dark-bgTertiary border border-dark-borderLight rounded text-text-primary font-mono text-xs px-2 py-1"
              />
            </div>
            {k('periodShift', 'Octave Down', 0, 15, 'Period shifted left by this many bits: each step is one octave lower (.nt word 34)')}
            {k('vibFreqStep', 'Pitch Drift', -256, 256, 'Added to the period every tick: positive falls, negative rises (.nt word 28)')}
          </div>
        </Section>
        <Section title="Vibrato" icon={<Radio size={14} />}>
          <div className="flex flex-wrap items-end gap-3">
            {k('vibAmplitude', 'Depth', -256, 256, 'Vibrato period swing; negative inverts the phase (.nt word 30)')}
            {k('vibSpeed', 'Speed', 0, 360, 'Vibrato phase step per tick; 360 is one cycle per tick (.nt word 32)')}
          </div>
        </Section>
      </div>

      <div className="flex-[1_1_12rem] min-w-0">
      <Section title="Macros (editor notes only: kept with the project, never written to the song or played)" icon={<FileCode size={14} />}>
        <textarea
          value={config.macroText ?? ''} onChange={(e) => setMacroText(e.target.value)} spellCheck={false} rows={8}
          placeholder="Macro script, for example DUALPERIOD lines"
          className="w-full px-2 py-1 bg-dark-bgTertiary border border-dark-borderLight rounded text-text-primary font-mono text-xs focus:outline-none focus:ring-1 focus:ring-accent-primary"
        />
        <div className="flex gap-2 mt-2">
          <Button variant="ghost" size="sm" onClick={() => macroFileRef.current?.click()} title="Load macro text from a file">Load</Button>
          <Button variant="ghost" size="sm" onClick={saveMacros} title="Save the macro text to a file">Save</Button>
          <input ref={macroFileRef} type="file" accept=".txt,text/plain" className="hidden"
            onChange={(e) => { const f = e.target.files?.[0]; if (f) void f.text().then(setMacroText); e.target.value = ''; }} />
        </div>
      </Section>
      </div>
    </div>
  );
};

