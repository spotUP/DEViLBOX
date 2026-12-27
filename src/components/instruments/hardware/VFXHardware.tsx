/**
 * VFX Hardware UI - Ensoniq VFX Wavetable Workstation
 *
 * Hardware-accurate panel layout matching the original VFX/VFX-SD
 * Released: 1989
 * Features: 21-voice wavetable synthesis with built-in sequencer and effects
 */

import { PanelFill } from './PanelFill';
import React from 'react';
import { useKnobImperative } from '@components/controls/useKnobImperative';
import { VFX_PARAM_DEFAULTS } from '@/engine/vfx/VFXSynth';

interface VFXHardwareProps {
  parameters: Record<string, number>;
  onParamChange: (key: string, value: number) => void;
}

/**
 * VFX style knob (black with white line indicator)
 */
const VFXKnob: React.FC<{
  label: string;
  value: number;
  onChange: (value: number) => void;
  size?: 'small' | 'medium';
  paramKey?: string;
}> = ({ label, value, onChange, size = 'medium', paramKey }) => {
  const indicatorRef = useKnobImperative<HTMLDivElement>({ paramKey });

  const sizeMap = {
    small: 'w-10 h-10',
    medium: 'w-14 h-14',
  };

  const rotation = -135 + (value * 270);

  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    (e.target as HTMLElement).setPointerCapture?.(e.pointerId);
    const rect = e.currentTarget.getBoundingClientRect();
    const centerX = rect.left + rect.width / 2;
    const centerY = rect.top + rect.height / 2;

    const handlePointerMove = (moveEvent: PointerEvent) => {
      const angle = Math.atan2(moveEvent.clientY - centerY, moveEvent.clientX - centerX);
      const degrees = angle * (180 / Math.PI);
      const normalized = (degrees + 135 + 360) % 360;
      const newValue = Math.max(0, Math.min(1, normalized / 270));
      onChange(newValue);
    };

    const handlePointerUp = () => {
      document.removeEventListener('pointermove', handlePointerMove);
      document.removeEventListener('pointerup', handlePointerUp);
    };

    document.addEventListener('pointermove', handlePointerMove);
    document.addEventListener('pointerup', handlePointerUp);
  };

  return (
    <div className="flex flex-col items-center gap-1">
      <div
        className={`${sizeMap[size]} relative cursor-pointer select-none`}
        onPointerDown={handlePointerDown}
        title={`${label}: ${Math.round(value * 100)}%`}
      >
        {/* Knob body */}
        <div
          className="absolute inset-0 rounded-full border-2 border-dark-border shadow-lg"
          style={{
            background: 'radial-gradient(circle at 30% 30%, #303030, #000000)',
          }}
        />

        {/* Indicator */}
        <div
          ref={indicatorRef}
          className="absolute top-1 left-1/2 w-1 h-3 bg-white rounded-full -translate-x-1/2 shadow-md"
          style={{
            transform: `translateX(-50%) rotate(${rotation}deg)`,
            transformOrigin: `50% ${size === 'medium' ? '1.75rem' : '1.25rem'}`,
          }}
        />
      </div>

      <div className={`text-[8px] font-semibold text-text-secondary uppercase tracking-wide text-center max-w-[60px]`}>
        {label}
      </div>
    </div>
  );
};

/**
 * VFX style button
 */
const VFXButton: React.FC<{
  label: string;
  active?: boolean;
  onClick?: () => void;
  small?: boolean;
  /** Why the engine cannot serve this button; it is then drawn dim and writes nothing (as on the D-50 panel). */
  inactive?: string;
  name?: string;
}> = ({ label, active = false, onClick, small = false, inactive, name = label }) => {
  return (
    <button
      onClick={inactive ? undefined : onClick}
      aria-label={name}
      aria-disabled={inactive ? true : undefined}
      data-inactive={inactive}
      title={inactive ? `${name}: ${inactive}` : name}
      className={`${small ? 'text-[9px] px-2 py-1' : 'text-[9px] px-3 py-1.5'} ${active ? 'bg-accent-primary text-text-inverse' : 'bg-dark-bgHover text-text-primary'} ${inactive ? 'opacity-50 cursor-default' : 'hover:brightness-110'} font-normal rounded border border-dark-border shadow-md ${active ? 'shadow-lg' : ''}`}
    >
      {label}
    </button>
  );
};

const NO_PAGES = 'the engine has no display pages; every value it takes is a knob on this panel';

/**
 * VFX Hardware Panel
 */
export const VFXHardware: React.FC<VFXHardwareProps> = ({
  parameters,
  onParamChange,
}) => {

  return (
    <PanelFill width={782} height={918}>
    <div
      className="rounded-lg overflow-hidden shadow-2xl"
      style={{
        background: 'linear-gradient(180deg, #1a1a1a 0%, #0a0a0a 100%)',
      }}
    >
      {/* Top Panel - Logo & Display */}
      <div className="px-6 py-3 bg-gradient-to-r from-accent-primary/20 via-accent-primary/30 to-accent-primary/20 border-b-2 border-accent-primary">
        <div className="flex items-center justify-between mb-3">
          <div>
            <div className="text-accent-primary text-[10px] font-light tracking-[0.5em] uppercase">Ensoniq</div>
            <div className="text-text-primary font-black text-3xl tracking-wider">VFX</div>
            <div className="text-accent-primary text-[9px] font-light tracking-[0.3em] uppercase">SD Music Synthesizer</div>
          </div>
        </div>

        {/* LCD Display */}
        <div className="bg-gradient-to-b from-accent-primary/20 to-dark-bg border-2 border-accent-primary/30 rounded p-3 shadow-inner">
          <div className="font-mono text-accent-primary text-sm">
            <div className="flex justify-between mb-1">
              <span>PROG: 042</span>
              <span>TRANSWAVES</span>
            </div>
            <div className="text-xs text-accent-primary opacity-80">
              <span>Wave: Piano →  Strings</span>
            </div>
            <div className="text-[10px] text-accent-primary mt-1">
              <span>ENV1: ▁▃▅█▇▅▃▁</span>
              <span className="ml-4">ENV2: ▁▂▃▄▅▆▇█</span>
            </div>
          </div>
        </div>
      </div>

      {/* Main Control Panel */}
      <div className="p-6 bg-gradient-to-b from-dark-bgSecondary to-dark-bg">
        {/* Oscillator Section */}
        <div className="mb-6">
          <div className="text-xs font-bold text-accent-primary uppercase tracking-widest mb-3 pb-1 border-b border-dark-border">
            Oscillator / Wave
          </div>
          <div className="flex gap-5 justify-center">
            <VFXKnob
              label="Wave"
              value={parameters.wave ?? VFX_PARAM_DEFAULTS.wave}
              onChange={(value) => onParamChange('wave', value)}
              paramKey="mamevfx.wave"
              size="medium"
            />
            <VFXKnob
              label="Start"
              value={parameters.wave_start ?? VFX_PARAM_DEFAULTS.wave_start}
              onChange={(value) => onParamChange('wave_start', value)}
              paramKey="mamevfx.wave_start"
              size="medium"
            />
            <VFXKnob
              label="End"
              value={parameters.wave_end ?? VFX_PARAM_DEFAULTS.wave_end}
              onChange={(value) => onParamChange('wave_end', value)}
              paramKey="mamevfx.wave_end"
              size="medium"
            />
            <VFXKnob
              label="Pitch"
              value={parameters.pitch ?? VFX_PARAM_DEFAULTS.pitch}
              onChange={(value) => onParamChange('pitch', value)}
              paramKey="mamevfx.pitch"
              size="medium"
            />
            <VFXKnob
              label="Fine"
              value={parameters.fine ?? VFX_PARAM_DEFAULTS.fine}
              onChange={(value) => onParamChange('fine', value)}
              paramKey="mamevfx.fine"
              size="small"
            />
          </div>
        </div>

        {/* Filter Section */}
        <div className="mb-6">
          <div className="text-xs font-bold text-accent-primary uppercase tracking-widest mb-3 pb-1 border-b border-dark-border">
            Filter
          </div>
          <div className="flex gap-5 justify-center">
            <VFXKnob
              label="Cutoff"
              value={parameters.cutoff ?? VFX_PARAM_DEFAULTS.cutoff}
              onChange={(value) => onParamChange('cutoff', value)}
              paramKey="mamevfx.cutoff"
              size="medium"
            />
            <VFXKnob
              label="Filter 2"
              value={parameters.resonance ?? VFX_PARAM_DEFAULTS.resonance}
              onChange={(value) => onParamChange('resonance', value)}
              paramKey="mamevfx.resonance"
              size="medium"
            />
            <VFXKnob
              label="Envelope Amount"
              value={parameters.filter_env ?? VFX_PARAM_DEFAULTS.filter_env}
              onChange={(value) => onParamChange('filter_env', value)}
              paramKey="mamevfx.filter_env"
              size="medium"
            />
            <VFXKnob
              label="Velocity Amount"
              value={parameters.filter_vel ?? VFX_PARAM_DEFAULTS.filter_vel}
              onChange={(value) => onParamChange('filter_vel', value)}
              paramKey="mamevfx.filter_vel"
              size="small"
            />
          </div>
        </div>

        {/* Envelope & Amp Section */}
        <div className="mb-6">
          <div className="text-xs font-bold text-accent-primary uppercase tracking-widest mb-3 pb-1 border-b border-dark-border">
            Envelope / Amp
          </div>
          <div className="flex gap-5 justify-center">
            <VFXKnob
              label="Attack"
              value={parameters.attack ?? VFX_PARAM_DEFAULTS.attack}
              onChange={(value) => onParamChange('attack', value)}
              paramKey="mamevfx.attack"
              size="medium"
            />
            <VFXKnob
              label="Decay"
              value={parameters.decay ?? VFX_PARAM_DEFAULTS.decay}
              onChange={(value) => onParamChange('decay', value)}
              paramKey="mamevfx.decay"
              size="medium"
            />
            <VFXKnob
              label="Sustain"
              value={parameters.sustain ?? VFX_PARAM_DEFAULTS.sustain}
              onChange={(value) => onParamChange('sustain', value)}
              paramKey="mamevfx.sustain"
              size="medium"
            />
            <VFXKnob
              label="Release"
              value={parameters.release ?? VFX_PARAM_DEFAULTS.release}
              onChange={(value) => onParamChange('release', value)}
              paramKey="mamevfx.release"
              size="medium"
            />
            <VFXKnob
              label="Volume"
              value={parameters.volume ?? VFX_PARAM_DEFAULTS.volume}
              onChange={(value) => onParamChange('volume', value)}
              paramKey="mamevfx.volume"
              size="medium"
            />
          </div>
        </div>

        {/* Effects */}
        <div className="mb-4">
          <div className="text-xs font-bold text-accent-primary uppercase tracking-widest mb-3 pb-1 border-b border-dark-border">
            Effects
          </div>
          {/* The ES5510 effects processor is not emulated: these knobs are stored with the patch only. */}
          <div className="text-[10px] text-text-muted text-center mb-2">
            Effects processor not emulated: stored with the patch, no sound change
          </div>
          <div className="flex gap-5 justify-center">
            <VFXKnob
              label="Chorus"
              value={parameters.chorus ?? VFX_PARAM_DEFAULTS.chorus}
              onChange={(value) => onParamChange('chorus', value)}
              paramKey="mamevfx.chorus"
              size="medium"
            />
            <VFXKnob
              label="Reverb"
              value={parameters.reverb ?? VFX_PARAM_DEFAULTS.reverb}
              onChange={(value) => onParamChange('reverb', value)}
              paramKey="mamevfx.reverb"
              size="medium"
            />
            <VFXKnob
              label="Delay"
              value={parameters.delay ?? VFX_PARAM_DEFAULTS.delay}
              onChange={(value) => onParamChange('delay', value)}
              paramKey="mamevfx.delay"
              size="medium"
            />
          </div>
        </div>

        {/* Control Buttons */}
        <div className="grid grid-cols-4 gap-2 mt-6 pt-4 border-t border-dark-border">
          <VFXButton label="Program" inactive={NO_PAGES} />
          <VFXButton label="Edit" inactive={NO_PAGES} />
          <VFXButton label="Sequencer" inactive="the tracker is the sequencer" />
          <VFXButton label="Song" inactive="the tracker is the sequencer" />
          <VFXButton label="Effects" inactive={NO_PAGES} />
          <VFXButton label="Cartridge" inactive="the engine has no cartridge slot" />
          <VFXButton label="MIDI" inactive="MIDI is set up in the app, not per instrument" />
          <VFXButton label="Master" inactive={NO_PAGES} />
        </div>

        {/* Program Select */}
        <div className="grid grid-cols-8 gap-1 mt-3">
          {Array.from({ length: 8 }, (_, i) => i + 1).map((num) => (
            <VFXButton key={num} label={num.toString()} name={`Program ${num}`} small inactive="the engine stores no factory programs" />
          ))}
        </div>
      </div>

      {/* Bottom Info */}
      <div className="px-4 py-1 bg-dark-bg border-t border-dark-border">
        <div className="text-[9px] text-text-muted text-center uppercase tracking-widest">
          Wavetable Synthesis • 21 Voices • 32 Oscillators • 1989
        </div>
      </div>
    </div>
    </PanelFill>
  );
};
