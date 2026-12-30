import { Toggle } from '@components/controls/Toggle';
import React, { useRef, useEffect, useCallback } from 'react';
import { resolveColor } from '@components/ui/controlColor';
import type { DubSirenConfig } from '@/types/instrument';
import { Knob } from '@components/controls/Knob';
import { Waves, Activity, Filter, Repeat, Speaker, Wind } from 'lucide-react';
import { useInstrumentColors } from '@/hooks/useInstrumentColors';
import { getToneEngine } from '@engine/ToneEngine';
import { FilterFrequencyResponse } from '@components/instruments/shared';
import type { FilterType } from '@components/instruments/shared';

import { Button } from '../../ui/Button';
import { panelCols } from '../shared/panelGrid';
interface DubSirenControlsProps {
  config: DubSirenConfig;
  instrumentId: number;
  onChange: (updates: Partial<DubSirenConfig>) => void;
}

export const DubSirenControls: React.FC<DubSirenControlsProps> = ({
  config,
  instrumentId,
  onChange,
}) => {
  // Ref pattern: avoid stale state during rapid knob drags
  const configRef = useRef(config);
  useEffect(() => { configRef.current = config; }, [config]);

  // CALM palette: the one accent for live state, neutral for everything else.
  const { accent: accentColor, knob: knobColor, panelBg, panelStyle } = useInstrumentColors(
    resolveColor('var(--color-accent)'),
    { knob: resolveColor('var(--color-text-secondary)') },
  );

  const updateOsc = useCallback((updates: Partial<typeof config.oscillator>) => {
    onChange({ oscillator: { ...configRef.current.oscillator, ...updates } });
  }, [onChange]);

  const updateLFO = useCallback((updates: Partial<typeof config.lfo>) => {
    onChange({ lfo: { ...configRef.current.lfo, ...updates } });
  }, [onChange]);

  const updateDelay = useCallback((updates: Partial<typeof config.delay>) => {
    if (updates.time !== undefined) {
      updates.time = Math.max(0, Math.min(1, updates.time));
    }
    onChange({ delay: { ...configRef.current.delay, ...updates } });
  }, [onChange]);

  const updateReverb = useCallback((updates: Partial<typeof config.reverb>) => {
    onChange({ reverb: { ...configRef.current.reverb, ...updates } });
  }, [onChange]);

  const updateFilter = useCallback((updates: Partial<typeof config.filter>) => {
    onChange({ filter: { ...configRef.current.filter, ...updates } });
  }, [onChange]);

  const handleThrow = useCallback((active: boolean) => {
    const engine = getToneEngine();
    const baseline = configRef.current.delay.enabled ? configRef.current.delay.wet : 0;
    engine.throwInstrumentToEffect(instrumentId, 'SpaceEcho', active ? 1.0 : baseline);
  }, [instrumentId]);

  const renderWaveSelector = (
    currentType: string,
    onSelect: (type: 'sine' | 'square' | 'sawtooth' | 'triangle') => void,
    label: string
  ) => (
    <div className="flex flex-col gap-1.5">
      <div className="text-[10px] font-medium text-text-muted text-center">{label}</div>
      <div className="flex gap-1.5 justify-center">
        {['sine', 'square', 'sawtooth', 'triangle'].map((type) => (
          <Button variant="default" size="sm"
            key={type}
            onClick={() => onSelect(type as 'sine' | 'square' | 'sawtooth' | 'triangle')}
            className={`
 w-9 h-9 rounded border transition-all flex items-center justify-center
 ${currentType === type
 ? 'bg-dark-bgSecondary border-accent-primary'
 : 'bg-dark-bgTertiary border-dark-borderLight hover:border-dark-borderLight'
 }
 `}
            aria-pressed={currentType === type} data-ui="button"
            title={type}
          >
            {type === 'sine' && <Waves size={14} color={currentType === type ? accentColor : 'var(--color-text-muted)'} />}
            {type === 'square' && <div className="w-3.5 h-3.5 border-t-2 border-r-2 border-b-0 border-l-2" style={{ borderColor: currentType === type ? accentColor : 'var(--color-text-muted)' }} />}
            {type === 'sawtooth' && <Activity size={14} color={currentType === type ? accentColor : 'var(--color-text-muted)'} />}
            {type === 'triangle' && <div className="w-0 h-0 border-l-[5px] border-r-[5px] border-b-[8px] border-transparent border-b-current" style={{ color: currentType === type ? accentColor : 'var(--color-text-muted)' }} />}
          </Button>
        ))}
      </div>
    </div>
  );

  return (
    <div className="flex flex-col gap-3 p-3 synth-controls-flow overflow-y-auto">
      {/* Oscillator */}
      <div className={`p-3 rounded-lg border ${panelBg} break-inside-avoid`} style={panelStyle}>
        <div className="flex items-center gap-2 mb-3">
          <Speaker size={14} className={'text-accent-primary'} />
          <h3 className={`text-sm font-medium text-accent-primary`}>Oscillator</h3>
        </div>
        <div className="flex flex-wrap items-center gap-x-6 gap-y-3">
          {renderWaveSelector(config.oscillator.type, (t) => updateOsc({ type: t }), "Waveform")}
          <Knob paramKey="siren.osc.frequency" value={config.oscillator.frequency} min={60} max={1000} logarithmic onChange={(v) => updateOsc({ frequency: v })} label="Freq" color={knobColor} formatValue={(v) => `${Math.round(v)}Hz`} />
        </div>
      </div>

      {/* LFO */}
      <div className={`p-3 rounded-lg border ${panelBg} break-inside-avoid`} style={panelStyle}>
        <div className="flex flex-wrap items-center justify-between gap-x-2 gap-y-1 mb-3">
          <div className="flex items-center gap-2">
            <Activity size={14} className={'text-accent-primary'} />
            <h3 className={`text-sm font-medium text-accent-primary`}>LFO</h3>
          </div>
          <label className="flex items-center gap-2 cursor-pointer">
            <span className="text-[10px] text-text-muted">Enable</span>
            <Toggle label="Enable LFO" value={config.lfo.enabled} onChange={(v) => updateLFO({ enabled: v })} size="sm" hideLabel />
          </label>
        </div>
        <div className={`flex flex-wrap items-center gap-x-6 gap-y-3 transition-opacity ${config.lfo.enabled ? 'opacity-100' : 'opacity-40 pointer-events-none'}`}>
          {renderWaveSelector(config.lfo.type, (t) => updateLFO({ type: t }), "Shape")}
          <Knob paramKey="siren.lfo.rate" value={config.lfo.rate} min={0.1} max={20} onChange={(v) => updateLFO({ rate: v })} label="Rate" color={knobColor} formatValue={(v) => `${v.toFixed(1)}Hz`} />
          <Knob paramKey="siren.lfo.depth" value={config.lfo.depth} min={0} max={500} onChange={(v) => updateLFO({ depth: v })} label="Depth" color={knobColor} formatValue={(v) => `${Math.round(v)}`} />
        </div>
      </div>

      {/* Delay */}
      <div className={`p-3 rounded-lg border ${panelBg} break-inside-avoid`} style={panelStyle}>
        <div className="flex flex-wrap items-center justify-between gap-x-2 gap-y-1 mb-3">
          <div className="flex items-center gap-2">
            <Repeat size={14} className={'text-accent-primary'} />
            <h3 className={`text-sm font-medium text-accent-primary`}>Delay</h3>
          </div>
          <label className="flex items-center gap-2 cursor-pointer">
            <span className="text-[10px] text-text-muted">Enable</span>
            <Toggle label="Enable Delay" value={config.delay.enabled} onChange={(v) => updateDelay({ enabled: v })} size="sm" hideLabel />
          </label>
        </div>
        <div className={`flex flex-wrap items-center gap-x-6 gap-y-3 transition-opacity ${config.delay.enabled ? 'opacity-100' : 'opacity-40 pointer-events-none'}`}>
          <Knob paramKey="siren.delay.time" value={config.delay.time} min={0.01} max={1.0} onChange={(v) => updateDelay({ time: v })} label="Time" color={knobColor} formatValue={(v) => `${(v * 1000).toFixed(0)}ms`} />
          <Knob paramKey="siren.delay.feedback" value={config.delay.feedback} min={0} max={0.95} onChange={(v) => updateDelay({ feedback: v })} label="Fdbk" color={knobColor} formatValue={(v) => `${Math.round(v * 100)}%`} />
          <Knob paramKey="siren.delay.wet" value={config.delay.wet} min={0} max={1} onChange={(v) => updateDelay({ wet: v })} label="Mix" color={knobColor} formatValue={(v) => `${Math.round(v * 100)}%`} />
          <div className="flex flex-col items-center gap-1">
            <span className="text-[10px] font-medium text-text-muted ">Throw</span>
            <Button variant="ghost" size="sm" data-ui="button"
              onMouseDown={() => handleThrow(true)} onMouseUp={() => handleThrow(false)} onMouseLeave={() => handleThrow(false)}
              onTouchStart={() => handleThrow(true)} onTouchEnd={() => handleThrow(false)}
              className={`w-10 h-10 rounded-full flex items-center justify-center transition-all active:scale-95
 bg-accent-primary/20 border-2 border-accent-primary text-accent-primary
 hover:shadow-glow-sm`}
              title="Momentary Delay Throw (Dub Style)"
            >
              <Wind size={16} />
            </Button>
          </div>
        </div>
      </div>

      {/* Filter + Reverb side by side */}
      <div data-card-grid="" className="grid gap-3" style={panelCols(2, 12, 0.75)}>
        {/* Filter */}
        <div className={`p-3 rounded-lg border ${panelBg} break-inside-avoid`} style={panelStyle}>
          <div className="flex flex-wrap items-center justify-between gap-x-2 gap-y-1 mb-3">
            <div className="flex items-center gap-2">
              <Filter size={14} className={'text-accent-primary'} />
              <h3 className={`text-sm font-medium text-accent-primary`}>Filter</h3>
            </div>
            <label className="flex items-center gap-2 cursor-pointer">
              <span className="text-[10px] text-text-muted">Enable</span>
              <Toggle label="Enable Filter" value={config.filter.enabled} onChange={(v) => updateFilter({ enabled: v })} size="sm" hideLabel />
            </label>
          </div>
          <div className={`flex flex-col gap-3 transition-opacity ${config.filter.enabled ? 'opacity-100' : 'opacity-40 pointer-events-none'}`}>
            <div className="flex gap-1.5 flex-wrap">
              {['lowpass', 'highpass', 'bandpass', 'notch'].map((type) => (
                <Button variant="default" size="sm" key={type} onClick={() => updateFilter({ type: type as 'lowpass' | 'highpass' | 'bandpass' | 'notch' })}
                  className={`px-2 py-0.5 text-[10px] rounded border ${config.filter.type === type ? 'bg-accent-primary text-text-inverse border-accent-primary' : 'bg-dark-bgTertiary border-dark-borderLight text-text-muted'}`}
                  aria-pressed={config.filter.type === type} data-ui="button">{type.charAt(0).toUpperCase() + type.slice(1)}</Button>
              ))}
            </div>
            <div className="flex gap-1.5 flex-wrap">
              {([-12, -24, -48, -96] as const).map((roll) => (
                <Button variant="default" size="sm" key={roll} onClick={() => updateFilter({ rolloff: roll })}
                  className={`px-2 py-0.5 text-[10px] rounded border ${config.filter.rolloff === roll ? 'bg-accent-primary text-text-inverse border-accent-primary' : 'bg-dark-bgTertiary border-dark-borderLight text-text-muted'}`}
                  aria-pressed={config.filter.rolloff === roll} data-ui="button">{roll}dB</Button>
              ))}
            </div>
            <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
              <Knob paramKey="siren.filter.frequency" value={config.filter.frequency} min={20} max={10000} logarithmic onChange={(v) => updateFilter({ frequency: v })} label="Cutoff" color={knobColor} formatValue={(v) => `${Math.round(v)}Hz`} />
              <div className="flex-1 min-w-[6rem]">
                <FilterFrequencyResponse filterType={config.filter.type as FilterType} cutoff={Math.log10(Math.max(config.filter.frequency, 20) / 20) / 3} resonance={0} poles={2} color={knobColor} width={180} height={50} fitWidth />
              </div>
            </div>
          </div>
        </div>

        {/* Reverb */}
        <div className={`p-3 rounded-lg border ${panelBg} break-inside-avoid`} style={panelStyle}>
          <div className="flex flex-wrap items-center justify-between gap-x-2 gap-y-1 mb-3">
            <div className="flex items-center gap-2">
              <Waves size={14} className={'text-accent-primary'} />
              <h3 className={`text-sm font-medium text-accent-primary`}>Reverb</h3>
            </div>
            <label className="flex items-center gap-2 cursor-pointer">
              <span className="text-[10px] text-text-muted">Enable</span>
              <Toggle label="Enable Reverb" value={config.reverb.enabled} onChange={(v) => updateReverb({ enabled: v })} size="sm" hideLabel />
            </label>
          </div>
          <div className={`flex flex-wrap items-center gap-x-6 gap-y-3 transition-opacity ${config.reverb.enabled ? 'opacity-100' : 'opacity-40 pointer-events-none'}`}>
            <Knob modulationLane="dubsiren.reverb.decay" value={config.reverb.decay} min={0.1} max={10.0} onChange={(v) => updateReverb({ decay: v })} label="Decay" color={knobColor} formatValue={(v) => `${v.toFixed(1)}s`} />
            <Knob paramKey="siren.reverb.wet" value={config.reverb.wet} min={0} max={1} onChange={(v) => updateReverb({ wet: v })} label="Mix" color={knobColor} formatValue={(v) => `${Math.round(v * 100)}%`} />
          </div>
        </div>
      </div>
    </div>
  );
};
