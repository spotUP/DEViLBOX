import { Toggle } from '@components/controls/Toggle';
import React, { useState, useRef, useEffect } from 'react';
import type { SynareConfig } from '@/types/instrument';
import { Knob } from '@components/controls/Knob';
import { CustomSelect } from '@components/common/CustomSelect';
import { Drum, Activity, Waves, MoveDown, Speaker, Wind } from 'lucide-react';
import { useInstrumentColors } from '@/hooks/useInstrumentColors';
import { FilterFrequencyResponse } from '@components/instruments/shared';
import { getToneEngine } from '@engine/ToneEngine';

import { SynthTypeTile, SynthTypeTitle } from '../shared/SynthTypeTile';
import { Button } from '../../ui/Button';
import { panelCols } from '../shared/panelGrid';
interface SynareControlsProps {
  config: SynareConfig;
  instrumentId: number;
  onChange: (updates: Partial<SynareConfig>) => void;
}

type SynareTab = 'main' | 'mod';

export const SynareControls: React.FC<SynareControlsProps> = ({
  config,
  instrumentId,
  onChange,
}) => {
  const [activeTab, setActiveTab] = useState<SynareTab>('main');
  
  // Use ref to prevent stale closures in callbacks
  const configRef = useRef(config);
  useEffect(() => { configRef.current = config; }, [config]);

  // Theme-aware styling
  const { knob: knobColor, panelBg, panelStyle } = useInstrumentColors('#ffcc00', { knob: '#ff9900' });

  // Background styles
  const mainBg = 'bg-dark-bg';
  const headerBg = 'bg-dark-bgSecondary border-b-4 border-accent-primary';

  // Helpers
  const updateOsc = (updates: Partial<typeof config.oscillator>) => {
    onChange({ oscillator: { ...configRef.current.oscillator, ...updates } });
  };

  const updateOsc2 = (updates: Partial<typeof config.oscillator2>) => {
    onChange({ oscillator2: { ...configRef.current.oscillator2, ...updates } });
  };

  const updateNoise = (updates: Partial<typeof config.noise>) => {
    onChange({ noise: { ...configRef.current.noise, ...updates } });
  };

  const updateFilter = (updates: Partial<typeof config.filter>) => {
    onChange({ filter: { ...configRef.current.filter, ...updates } });
  };

  const updateEnv = (updates: Partial<typeof config.envelope>) => {
    onChange({ envelope: { ...configRef.current.envelope, ...updates } });
  };

  const updateSweep = (updates: Partial<typeof config.sweep>) => {
    onChange({ sweep: { ...configRef.current.sweep, ...updates } });
  };

  const handleThrow = (active: boolean) => {
    const engine = getToneEngine();
    // Use Reverb as the target for Synare (default effect)
    // Baseline is 0.3 (30%) as set in our default effects
    engine.throwInstrumentToEffect(instrumentId, 'Reverb', active ? 0.9 : 0.3);
  };

  const renderMainTab = () => (
    <div data-card-grid="" className="grid gap-2 p-2" style={panelCols(4, 12, 0.5)}>
      {/* Pitch & Tone Section */}
      <div className={`p-2 rounded-lg border ${panelBg}`} style={panelStyle}>
        <div className="flex items-center gap-2 mb-2">
          <Speaker size={16} className={'text-accent-warning'} />
          <h3 className={`font-medium ${'text-accent-warning'}`}>Pitch & tone</h3>
        </div>
        
        <div className="flex flex-wrap gap-3 items-end">
          {/* Oscillator Type */}
          <div className="flex flex-col items-center gap-2">
            <span className="text-[10px] font-medium text-text-muted ">Wave</span>
            <div className="flex gap-1">
              {['square', 'pulse'].map((type) => (
                <Button variant="default" size="sm" aria-pressed={config.oscillator.type === type} data-ui="button"
                  key={type}
                  onClick={() => updateOsc({ type: type as 'square' | 'pulse' })}
                  className={`
                    px-2 py-1 text-[10px] rounded border
                    ${config.oscillator.type === type
                      ? `bg-dark-bgSecondary border-accent-primary text-accent-primary`
                      : 'bg-dark-bgSecondary border-dark-borderLight text-text-muted hover:border-dark-borderLight'
                    }
                  `}
                >
                  {type.charAt(0).toUpperCase() + type.slice(1)}
                </Button>
              ))}
            </div>
          </div>
          <Knob
            paramKey="synare.tune"
            value={config.oscillator.tune}
            min={40}
            max={1000} logarithmic
            onChange={(v) => updateOsc({ tune: v })}
            label="Tune"
            color={knobColor}
            formatValue={(v) => `${Math.round(v)}Hz`}
          />
          <Knob
            modulationLane="synare.oscillator.fine"
            value={config.oscillator.fine}
            min={-100}
            max={100}
            onChange={(v) => updateOsc({ fine: v })}
            label="Fine"
            color={knobColor}
            bipolar
            defaultValue={0}
            formatValue={(v) => `${Math.round(v)}c`}
          />
          <Knob
            paramKey="synare.osc2Mix"
            value={config.oscillator2.enabled ? config.oscillator2.mix : 0}
            min={0}
            max={1}
            onChange={(v) => updateOsc2({ enabled: v > 0, mix: v })}
            label="Osc 2"
            color={knobColor}
            formatValue={(v) => `${Math.round(v * 100)}%`}
          />
          <Knob
            modulationLane="synare.oscillator2.detune"
            value={config.oscillator2.detune}
            min={-24}
            max={24}
            onChange={(v) => updateOsc2({ detune: v })}
            label="Detune"
            color={knobColor}
            bipolar
            defaultValue={0}
            formatValue={(v) => `${Math.round(v)}st`}
          />
          <Knob
            modulationLane="synare.envelope.decay"
            value={config.envelope.decay}
            min={10}
            max={2000}
            onChange={(v) => updateEnv({ decay: v })}
            label="Decay"
            color={knobColor}
            formatValue={(v) => `${Math.round(v)}ms`}
          />
          <Knob
            modulationLane="synare.envelope.sustain"
            value={config.envelope.sustain}
            min={0}
            max={1}
            onChange={(v) => updateEnv({ sustain: v })}
            label="Sustain"
            color={knobColor}
            formatValue={(v) => `${Math.round(v * 100)}%`}
          />
        </div>
      </div>

      {/* Noise Section */}
      <div className={`p-2 rounded-lg border ${panelBg}`} style={panelStyle}>
        <div className="flex flex-wrap items-center justify-between gap-x-2 gap-y-1 mb-2">
          <div className="flex items-center gap-2">
            <Wind size={16} className={'text-accent-warning'} />
            <h3 className={`font-medium ${'text-accent-warning'}`}>Noise</h3>
          </div>
          <label className="flex items-center gap-2 cursor-pointer">
            <span className="text-xs text-text-muted">Enable</span>
            <Toggle label="Enable Noise" value={config.noise.enabled} onChange={(v) => updateNoise({ enabled: v })} size="sm" hideLabel />
          </label>
        </div>

        <div className={`flex flex-wrap gap-3 items-end transition-opacity ${config.noise.enabled ? 'opacity-100' : 'opacity-40 pointer-events-none'}`}>
          {/* Noise Type */}
          <div className="flex flex-col items-center gap-2">
            <span className="text-[10px] font-medium text-text-muted ">Type</span>
            <div className="flex gap-1">
              {['white', 'pink'].map((type) => (
                <Button variant="default" size="sm" aria-pressed={config.noise.type === type} data-ui="button"
                  key={type}
                  onClick={() => updateNoise({ type: type as 'white' | 'pink' })}
                  className={`
                    px-2 py-1 text-[10px] rounded border
                    ${config.noise.type === type
                      ? `bg-dark-bgSecondary border-accent-primary text-accent-primary`
                      : 'bg-dark-bgSecondary border-dark-borderLight text-text-muted hover:border-dark-borderLight'
                    }
                  `}
                >
                  {type.charAt(0).toUpperCase() + type.slice(1)}
                </Button>
              ))}
            </div>
          </div>
          <Knob
            modulationLane="synare.noise.mix"
            value={config.noise.mix}
            min={0}
            max={1}
            onChange={(v) => updateNoise({ mix: v })}
            label="Mix"
            color={knobColor}
            formatValue={(v) => `${Math.round(v * 100)}%`}
          />
          <Knob
            modulationLane="synare.noise.color"
            value={config.noise.color}
            min={0}
            max={100}
            onChange={(v) => updateNoise({ color: v })}
            label="Color"
            color={knobColor}
            formatValue={(v) => `${Math.round(v)}`}
          />
        </div>
      </div>

      {/* Sweep Section */}
      <div className={`p-2 rounded-lg border ${panelBg}`} style={panelStyle}>
        <div className="flex flex-wrap items-center justify-between gap-x-2 gap-y-1 mb-2">
          <div className="flex items-center gap-2">
            <MoveDown size={16} className={'text-accent-warning'} />
            <h3 className={`font-medium ${'text-accent-warning'}`}>Pitch sweep</h3>
          </div>
          <label className="flex items-center gap-2 cursor-pointer">
            <span className="text-xs text-text-muted">Enable</span>
            <Toggle label="Enable Sweep" value={config.sweep.enabled} onChange={(v) => updateSweep({ enabled: v })} size="sm" hideLabel />
          </label>
        </div>

        <div className={`flex flex-wrap gap-3 transition-opacity ${config.sweep.enabled ? 'opacity-100' : 'opacity-40 pointer-events-none'}`}>
          <Knob
            paramKey="synare.sweepAmount"
            value={config.sweep.amount}
            min={0}
            max={48}
            onChange={(v) => updateSweep({ amount: v })}
            label="Range"
            color={knobColor}
            formatValue={(v) => `${Math.round(v)}st`}
          />
          <Knob
            paramKey="synare.sweepTime"
            value={config.sweep.time}
            min={10}
            max={1000}
            onChange={(v) => updateSweep({ time: v })}
            label="Time"
            color={knobColor}
            formatValue={(v) => `${Math.round(v)}ms`}
          />
        </div>
      </div>
    </div>
  );

  const renderModTab = () => (
    <div data-card-grid="" className="grid gap-2 p-2" style={panelCols(4, 12, 0.5)}>
      {/* Filter Section */}
      <div className={`p-2 rounded-lg border ${panelBg}`} style={panelStyle}>
        <div className="flex items-center gap-2 mb-2">
          <Activity size={16} className={'text-accent-warning'} />
          <h3 className={`font-medium ${'text-accent-warning'}`}>Filter</h3>
        </div>
        
        <div className="flex flex-wrap gap-3 items-end">
          <Knob
            paramKey="synare.filterCutoff"
            value={config.filter.cutoff}
            min={20}
            max={10000} logarithmic
            onChange={(v) => updateFilter({ cutoff: v })}
            label="Cutoff"
            color={knobColor}
            formatValue={(v) => `${Math.round(v)}Hz`}
          />
          <Knob
            paramKey="synare.filterReso"
            value={config.filter.resonance}
            min={0}
            max={100}
            onChange={(v) => updateFilter({ resonance: v })}
            label="Reso"
            color={knobColor}
            formatValue={(v) => `${Math.round(v)}%`}
          />
          <Knob
            paramKey="synare.filterEnvMod"
            value={config.filter.envMod}
            min={0}
            max={100}
            onChange={(v) => updateFilter({ envMod: v })}
            label="Env Mod"
            color={knobColor}
            formatValue={(v) => `${Math.round(v)}%`}
          />
          <Knob
            paramKey="synare.filterDecay"
            value={config.filter.decay}
            min={10}
            max={2000}
            onChange={(v) => updateFilter({ decay: v })}
            label="F-Decay"
            color={knobColor}
            formatValue={(v) => `${Math.round(v)}ms`}
          />
        </div>
        <div className="mt-2">
          <FilterFrequencyResponse
            filterType="lowpass"
            cutoff={Math.log10(Math.max(config.filter.cutoff, 20) / 20) / 3}
            resonance={config.filter.resonance / 100}
            poles={2} color={knobColor} width={300} height={56} fitWidth
          />
        </div>
      </div>

      {/* LFO Section */}
      <div className={`p-2 rounded-lg border ${panelBg}`} style={panelStyle}>
        <div className="flex flex-wrap items-center justify-between gap-x-2 gap-y-1 mb-2">
          <div className="flex items-center gap-2">
            <Waves size={16} className={'text-accent-warning'} />
            <h3 className={`font-medium ${'text-accent-warning'}`}>Modulation</h3>
          </div>
          <label className="flex items-center gap-2 cursor-pointer">
            <span className="text-xs text-text-muted">Enable</span>
            <Toggle label="Enable LFO" value={config.lfo.enabled} onChange={(v) => onChange({ lfo: { ...config.lfo, enabled: v } })} size="sm" hideLabel />
          </label>
        </div>

        <div className={`flex flex-wrap gap-3 transition-opacity ${config.lfo.enabled ? 'opacity-100' : 'opacity-40 pointer-events-none'}`}>
          <Knob
            value={config.lfo.rate}
            min={0.1}
            max={20}
            onChange={(v) => onChange({ lfo: { ...config.lfo, rate: v } })}
            label="Rate"
            color={knobColor}
            formatValue={(v) => `${v.toFixed(1)}Hz`}
          />
          <Knob
            value={config.lfo.depth}
            min={0}
            max={100}
            onChange={(v) => onChange({ lfo: { ...config.lfo, depth: v } })}
            label="Depth"
            color={knobColor}
            formatValue={(v) => `${Math.round(v)}%`}
          />
          
          <div className="flex flex-col items-center gap-2">
            <span className="text-[10px] font-medium text-text-muted ">Target</span>
            <CustomSelect
              value={config.lfo.target}
              onChange={(v) => onChange({ lfo: { ...config.lfo, target: v as 'pitch' | 'filter' | 'both' } })}
              options={[
                { value: 'pitch', label: 'Pitch' },
                { value: 'filter', label: 'Filter' },
                { value: 'both', label: 'Both' },
              ]}
              className="bg-dark-bg borderLight text-xs text-text-primary rounded px-1 py-0.5"
            />
          </div>

          {/* Momentary Throw Button */}
          <div className="flex flex-col items-center gap-2">
            <span className="text-[10px] font-medium text-text-muted ">Throw</span>
            <Button variant="ghost" size="sm"
              onMouseDown={() => handleThrow(true)}
              onMouseUp={() => handleThrow(false)}
              onMouseLeave={() => handleThrow(false)}
              onTouchStart={() => handleThrow(true)}
              onTouchEnd={() => handleThrow(false)}
              className={`
 w-12 h-12 rounded-full flex items-center justify-center transition-all active:scale-95
 ${'bg-accent-warning/20 border-2 border-accent-warning text-accent-warning'}
 hover:shadow-[0_0_15px_rgba(255,204,0,0.4)]
 `}
              title="Momentary Reverb Throw"
            >
              <Wind size={20} />
            </Button>
          </div>
        </div>
      </div>
    </div>
  );

  return (
    <div className={`synth-editor-container ${mainBg} flex flex-col h-full`}>
      {/* Header */}
      <div className={`synth-editor-header px-4 py-3 ${headerBg}`}>
        <div className="flex items-center gap-3">
          <SynthTypeTile synthType="Synare">
            <Drum size={24} />
          </SynthTypeTile>
          <div>
            <SynthTypeTitle synthType="Synare" className="text-xl font-medium ">SYNARE 3</SynthTypeTitle>
            <p className={`text-[10px] ${'text-text-secondary'}`}>Electronic Percussion</p>
          </div>
        </div>
      </div>

      {/* Tabs */}
      <div className="flex border-b border-dark-border bg-dark-bg">
        {['main', 'mod'].map((tab) => (
          <Button variant="default" size="sm" role="tab" aria-selected={activeTab === tab}
            key={tab}
            onClick={() => setActiveTab(tab as SynareTab)}
            className={`
              flex-1 py-3 text-xs transition-colors
              ${activeTab === tab 
                ? `bg-dark-bgTertiary border-b-2 border-accent-primary text-accent-primary` 
                : 'text-text-muted hover:text-text-secondary'
              }
            `}
          >
            {tab === 'main' ? 'Synth & Sweep' : 'Filter & LFO'}
          </Button>
        ))}
      </div>

      {/* Content */}
      <div className="synth-controls-flow flex-1 overflow-y-auto">
        {activeTab === 'main' ? renderMainTab() : renderModTab()}
      </div>
    </div>
  );
};
