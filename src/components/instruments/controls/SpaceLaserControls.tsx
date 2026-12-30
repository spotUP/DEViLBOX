import { Toggle } from '@components/controls/Toggle';
import React, { useState, useRef, useEffect } from 'react';
import type { SpaceLaserConfig } from '@/types/instrument';
import { Knob } from '@components/controls/Knob';
import { Zap, Activity, Filter, Repeat, Waves, Wind } from 'lucide-react';
import { useInstrumentColors } from '@/hooks/useInstrumentColors';
import { FilterFrequencyResponse } from '@components/instruments/shared';

import { Button } from '../../ui/Button';
import { panelCols } from '../shared/panelGrid';
interface SpaceLaserControlsProps {
  config: SpaceLaserConfig;
  onChange: (updates: Partial<SpaceLaserConfig>) => void;
}

type SpaceLaserTab = 'laser' | 'fm' | 'fx';

export const SpaceLaserControls: React.FC<SpaceLaserControlsProps> = ({
  config,
  onChange,
}) => {
  const [activeTab, setActiveTab] = useState<SpaceLaserTab>('laser');
  
  // Use ref to prevent stale closures in callbacks
  const configRef = useRef(config);
  useEffect(() => { configRef.current = config; }, [config]);

  // Theme-aware styling
  const { accent: accentColor, knob: knobColor, panelBg, panelStyle } = useInstrumentColors('#00ff00', { knob: '#88ff88' });

  // Helper to update nested configs
  const updateLaser = (updates: Partial<typeof config.laser>) => {
    onChange({ laser: { ...configRef.current.laser, ...updates } });
  };

  const updateFM = (updates: Partial<typeof config.fm>) => {
    onChange({ fm: { ...configRef.current.fm, ...updates } });
  };

  const updateNoise = (updates: Partial<typeof config.noise>) => {
    onChange({ noise: { ...configRef.current.noise, ...updates } });
  };

  const updateDelay = (updates: Partial<typeof config.delay>) => {
    onChange({ delay: { ...configRef.current.delay, ...updates } });
  };

  const updateReverb = (updates: Partial<typeof config.reverb>) => {
    onChange({ reverb: { ...configRef.current.reverb, ...updates } });
  };

  const updateFilter = (updates: Partial<typeof config.filter>) => {
    onChange({ filter: { ...configRef.current.filter, ...updates } });
  };

  const renderLaserTab = () => (
    <div data-card-grid="" className="grid gap-2 p-2" style={panelCols(4, 12, 0.5)}>
      {/* Laser Sweep Section */}
      <div className={`p-2 rounded-lg border ${panelBg}`} style={panelStyle}>
        <div className="flex items-center gap-2 mb-2">
          <Zap size={16} className={'text-accent-success'} />
          <h3 className={`font-medium ${'text-accent-success'}`}>Laser sweep</h3>
        </div>
        
        <div className="flex flex-wrap gap-3">
          <Knob
            modulationLane="spacelaser.laser.startFreq"
            value={config.laser.startFreq}
            min={100}
            max={10000} logarithmic
            onChange={(v) => updateLaser({ startFreq: v })}
            label="Start"
            color={knobColor}
            formatValue={(v) => `${Math.round(v)}Hz`}
          />
          <Knob
            modulationLane="spacelaser.laser.endFreq"
            value={config.laser.endFreq}
            min={20}
            max={2000} logarithmic
            onChange={(v) => updateLaser({ endFreq: v })}
            label="End"
            color={knobColor}
            formatValue={(v) => `${Math.round(v)}Hz`}
          />
          <Knob
            modulationLane="spacelaser.laser.sweepTime"
            value={config.laser.sweepTime}
            min={10}
            max={2000}
            onChange={(v) => updateLaser({ sweepTime: v })}
            label="Time"
            color={knobColor}
            formatValue={(v) => `${Math.round(v)}ms`}
          />
        </div>
          
        <div className="flex flex-col items-center gap-2 mt-2">
          <span className="text-[10px] font-medium text-text-muted ">Curve</span>
          <div className="flex gap-1">
            {['exponential', 'linear'].map((curve) => (
              <Button variant="default" size="sm" aria-pressed={config.laser.sweepCurve === curve} data-ui="button"
                key={curve}
                onClick={() => updateLaser({ sweepCurve: curve as 'exponential' | 'linear' })}
                className={`
                  px-2 py-1 text-[10px] rounded border
                  ${config.laser.sweepCurve === curve
                    ? `bg-dark-bgSecondary border-accent-primary text-accent-primary`
                    : 'bg-dark-bgSecondary border-dark-borderLight text-text-muted hover:border-dark-borderLight'
                  }
                `}
              >
                {curve === 'exponential' ? 'Exp' : 'Lin'}
              </Button>
            ))}
          </div>
        </div>
      </div>

      {/* Noise Section */}
      <div className={`p-2 rounded-lg border ${panelBg}`} style={panelStyle}>
        <div className="flex items-center gap-2 mb-2">
          <Wind size={16} className={'text-accent-success'} />
          <h3 className={`font-medium ${'text-accent-success'}`}>Noise grit</h3>
        </div>
        
        <div className="flex flex-wrap gap-3">
          <Knob
            modulationLane="spacelaser.noise.amount"
            value={config.noise.amount}
            min={0}
            max={100}
            onChange={(v) => updateNoise({ amount: v })}
            label="Amount"
            color={knobColor}
            formatValue={(v) => `${Math.round(v)}%`}
          />
        </div>
          
        <div className="flex flex-col items-center gap-2 mt-2">
          <span className="text-[10px] font-medium text-text-muted ">Type</span>
          <div className="flex gap-1">
            {['white', 'pink', 'brown'].map((type) => (
              <Button variant="default" size="sm" aria-pressed={config.noise.type === type} data-ui="button"
                key={type}
                onClick={() => updateNoise({ type: type as 'white' | 'pink' | 'brown' })}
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
      </div>
    </div>
  );

  const renderFMTab = () => (
    <div data-card-grid="" className="grid gap-2 p-2" style={panelCols(4, 12, 0.5)}>
      {/* FM Section */}
      <div className={`p-2 rounded-lg border ${panelBg}`} style={panelStyle}>
        <div className="flex items-center gap-2 mb-2">
          <Activity size={16} className={'text-accent-success'} />
          <h3 className={`font-medium ${'text-accent-success'}`}>FM modulation</h3>
        </div>
        
        <div className="flex flex-wrap gap-3 items-center">
          <Knob
            modulationLane="spacelaser.fm.amount"
            value={config.fm.amount}
            min={0}
            max={100}
            onChange={(v) => updateFM({ amount: v })}
            label="Index"
            color={knobColor}
            formatValue={(v) => `${Math.round(v)}`}
          />
          <Knob
            modulationLane="spacelaser.fm.ratio"
            value={config.fm.ratio}
            min={0.5}
            max={16}
            onChange={(v) => updateFM({ ratio: v })}
            label="Ratio"
            color={knobColor}
            formatValue={(v) => `${v.toFixed(2)}`}
          />
        </div>
      </div>

      {/* Filter Section */}
      <div className={`p-2 rounded-lg border ${panelBg}`} style={panelStyle}>
        <div className="flex items-center gap-2 mb-2">
          <Filter size={16} className={'text-accent-success'} />
          <h3 className={`font-medium ${'text-accent-success'}`}>Filter</h3>
        </div>

        <div className="flex flex-col items-center gap-4">
          <div className="flex flex-wrap gap-3 w-full">
            <Knob
              modulationLane="spacelaser.filter.cutoff"
              value={config.filter.cutoff}
              min={20}
              max={15000} logarithmic
              onChange={(v) => updateFilter({ cutoff: v })}
              label="Cutoff"
              color={knobColor}
              formatValue={(v) => `${Math.round(v)}Hz`}
            />
            <Knob
              value={config.filter.resonance}
              min={0}
              max={100}
              onChange={(v) => updateFilter({ resonance: v })}
              label="Reso"
              color={knobColor}
              formatValue={(v) => `${Math.round(v)}%`}
            />
          </div>

          <FilterFrequencyResponse
            filterType={config.filter.type}
            cutoff={Math.log10(Math.max(config.filter.cutoff, 20) / 20) / 3}
            resonance={config.filter.resonance / 100}
            poles={2} color={accentColor} width={300} height={56} fitWidth
          />

          <div className="flex flex-wrap justify-center gap-2">
            {['lowpass', 'highpass', 'bandpass', 'notch'].map((type) => (
              <Button variant="default" size="sm" aria-pressed={config.filter.type === type} data-ui="button"
                key={type}
                onClick={() => updateFilter({ type: type as 'lowpass' | 'highpass' | 'bandpass' | 'notch' })}
                className={`
                  px-3 py-1 text-xs rounded border
                  ${config.filter.type === type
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
      </div>
    </div>
  );

  const renderFXTab = () => (
    <div data-card-grid="" className="grid gap-2 p-2" style={panelCols(4, 12, 0.5)}>
      {/* Delay Section */}
      <div className={`p-2 rounded-lg border ${panelBg}`} style={panelStyle}>
        <div className="flex items-center gap-2 mb-2">
          <Repeat size={16} className={'text-accent-success'} />
          <h3 className={`font-medium ${'text-accent-success'}`}>Space delay</h3>
        </div>

        <div className={`flex flex-wrap gap-3 transition-opacity ${config.delay.enabled ? 'opacity-100' : 'opacity-40 pointer-events-none'}`}>
          <Knob
            modulationLane="spacelaser.delay.time"
            value={config.delay.time}
            min={0.01}
            max={1.0}
            onChange={(v) => updateDelay({ time: v })}
            label="Time"
            color={knobColor}
            formatValue={(v) => `${(v * 1000).toFixed(0)}ms`}
          />
          <Knob
            modulationLane="spacelaser.delay.feedback"
            value={config.delay.feedback}
            min={0}
            max={0.95}
            onChange={(v) => updateDelay({ feedback: v })}
            label="Fdbk"
            color={knobColor}
            formatValue={(v) => `${Math.round(v * 100)}%`}
          />
          <Knob
            modulationLane="spacelaser.delay.wet"
            value={config.delay.wet}
            min={0}
            max={1}
            onChange={(v) => updateDelay({ wet: v })}
            label="Mix"
            color={knobColor}
            formatValue={(v) => `${Math.round(v * 100)}%`}
          />
        </div>
        <div className="flex flex-wrap gap-2 mt-1.5 pt-1.5 border-t border-dark-border/20">
          <label className="flex items-center gap-2 cursor-pointer">
            <span className="text-xs text-text-muted">Enable</span>
            <Toggle label="Enable Delay" value={config.delay.enabled} onChange={(v) => updateDelay({ enabled: v })} size="sm" hideLabel />
          </label>
        </div>
      </div>

      {/* Reverb Section */}
      <div className={`p-2 rounded-lg border ${panelBg}`} style={panelStyle}>
        <div className="flex items-center gap-2 mb-2">
          <Waves size={16} className={'text-accent-success'} />
          <h3 className={`font-medium ${'text-accent-success'}`}>Cosmic reverb</h3>
        </div>

        <div className={`flex flex-wrap gap-3 transition-opacity ${config.reverb.enabled ? 'opacity-100' : 'opacity-40 pointer-events-none'}`}>
          <Knob
            modulationLane="spacelaser.reverb.decay"
            value={config.reverb.decay}
            min={0.1}
            max={10.0}
            onChange={(v) => updateReverb({ decay: v })}
            label="Decay"
            color={knobColor}
            formatValue={(v) => `${v.toFixed(1)}s`}
          />
          <Knob
            modulationLane="spacelaser.reverb.wet"
            value={config.reverb.wet}
            min={0}
            max={1}
            onChange={(v) => updateReverb({ wet: v })}
            label="Mix"
            color={knobColor}
            formatValue={(v) => `${Math.round(v * 100)}%`}
          />
        </div>
        <div className="flex flex-wrap gap-2 mt-1.5 pt-1.5 border-t border-dark-border/20">
          <label className="flex items-center gap-2 cursor-pointer">
            <span className="text-xs text-text-muted">Enable</span>
            <Toggle label="Enable Reverb" value={config.reverb.enabled} onChange={(v) => updateReverb({ enabled: v })} size="sm" hideLabel />
          </label>
        </div>
      </div>
    </div>
  );

  return (
    <div className="flex flex-col h-full">
      {/* Tabs */}
      <div className="flex border-b border-dark-border bg-dark-bg">
        <Button variant="default" size="sm" role="tab" aria-selected={activeTab === 'laser'}
          onClick={() => setActiveTab('laser')}
          className={`
            flex-1 py-3 text-xs transition-colors
            ${activeTab === 'laser' 
              ? `bg-dark-bgTertiary border-b-2 border-accent-primary text-accent-primary` 
              : 'text-text-muted hover:text-text-secondary'
            }
          `}
        >
          Laser & Noise
        </Button>
        <Button variant="default" size="sm" role="tab" aria-selected={activeTab === 'fm'}
          onClick={() => setActiveTab('fm')}
          className={`
            flex-1 py-3 text-xs transition-colors
            ${activeTab === 'fm' 
              ? `bg-dark-bgTertiary border-b-2 border-accent-primary text-accent-primary` 
              : 'text-text-muted hover:text-text-secondary'
            }
          `}
        >
          FM & Filter
        </Button>
        <Button variant="default" size="sm" role="tab" aria-selected={activeTab === 'fx'}
          onClick={() => setActiveTab('fx')}
          className={`
            flex-1 py-3 text-xs transition-colors
            ${activeTab === 'fx' 
              ? `bg-dark-bgTertiary border-b-2 border-accent-primary text-accent-primary` 
              : 'text-text-muted hover:text-text-secondary'
            }
          `}
        >
          Space FX
        </Button>
      </div>

      {/* Content */}
      <div className="synth-controls-flow flex-1 overflow-y-auto">
        {activeTab === 'laser' ? renderLaserTab() : activeTab === 'fm' ? renderFMTab() : renderFXTab()}
      </div>
    </div>
  );
};
