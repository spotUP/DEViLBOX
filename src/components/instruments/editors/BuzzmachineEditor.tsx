/**
 * BuzzmachineEditor - Parameter editor for Buzz machine effects and generators
 *
 * Provides UI controls for all Buzzmachine types, dynamically rendering
 * parameters based on BUZZMACHINE_INFO.
 */

import React, { useCallback } from 'react';
import type { InstrumentConfig } from '@typedefs/instrument';
import {
  BuzzmachineType,
  BUZZMACHINE_INFO,
  type BuzzmachineParameter,
} from '@engine/buzzmachines/BuzzmachineEngine';
import { Knob } from '@components/controls/Knob';
import { SectionHeader } from '@components/instruments/shared';

import { Button } from '../../ui/Button';
interface BuzzmachineEditorProps {
  config: InstrumentConfig;
  onChange: (updates: Partial<InstrumentConfig>) => void;
}

/**
 * Map string machine type to BuzzmachineType constant
 */
function getMachineTypeFromString(typeStr: string): BuzzmachineType {
  // Check all BuzzmachineType values
  const allTypes = Object.values(BuzzmachineType);
  const found = allTypes.find(t => t === typeStr);
  return found || BuzzmachineType.ARGURU_DISTORTION;
}

export const BuzzmachineEditor: React.FC<BuzzmachineEditorProps> = ({
  config,
  onChange,
}) => {
  // Get machine type from config
  const machineTypeStr = config.buzzmachine?.machineType || BuzzmachineType.ARGURU_DISTORTION;
  const machineType = getMachineTypeFromString(machineTypeStr);
  const machineInfo = BUZZMACHINE_INFO[machineType];

  // Get current parameter values
  const parameters = config.buzzmachine?.parameters || {};

  // Handle parameter change
  const handleParameterChange = useCallback(
    (paramIndex: number, value: number) => {
      onChange({
        buzzmachine: {
          ...config.buzzmachine,
          machineType: machineTypeStr,
          parameters: {
            ...parameters,
            [paramIndex]: value,
          },
        },
      });
    },
    [config.buzzmachine, machineTypeStr, parameters, onChange]
  );

  // Format parameter value for display
  const formatValue = (param: BuzzmachineParameter, value: number): string => {
    if (param.type === 'byte') {
      // Byte parameters (0-255)
      if (param.maxValue === 1) {
        // Switch/boolean
        return value === 0 ? 'Off' : 'On';
      }
      return value.toString();
    } else {
      // Word parameters (0-65535)
      const name = param.name.toLowerCase();

      if (name.includes('gain')) {
        // Gain values: display as multiplier
        const multiplier = value / 256;
        return `${multiplier.toFixed(2)}x`;
      } else if (name.includes('threshold')) {
        // Threshold values: display as normalized
        const normalized = value / param.maxValue;
        return `${(normalized * 100).toFixed(0)}%`;
      } else if (name === 'cutoff') {
        // Cutoff: display as percentage
        const normalized = value / param.maxValue;
        return `${(normalized * 100).toFixed(0)}%`;
      } else if (name === 'resonance') {
        // Resonance: display as percentage
        const normalized = value / param.maxValue;
        return `${(normalized * 100).toFixed(0)}%`;
      } else if (name.includes('time') || name.includes('delay')) {
        // Time-based: display in ms
        return `${value}ms`;
      } else if (name.includes('freq')) {
        // Frequency: display in Hz
        return `${value}Hz`;
      }
      return value.toString();
    }
  };

  // Get help text based on machine type
  const getHelpText = (): string => {
    switch (machineType) {
      case BuzzmachineType.ARGURU_DISTORTION:
        return 'Use Saturate mode for warm tube-like distortion. Use Clip mode for hard digital clipping. Enable Phase Inversor for stereo widening.';
      case BuzzmachineType.ELAK_SVF:
        return 'High resonance values create self-oscillation (TB-303 style). Automate cutoff for classic acid sweeps.';
      case BuzzmachineType.FSM_KICK:
      case BuzzmachineType.FSM_KICKXP:
        return 'Classic electronic kick drum. Trigger with notes - lower notes produce deeper kicks.';
      case BuzzmachineType.JESKOLA_TRILOK:
        return 'Versatile drum machine. Use different notes for different drum sounds.';
      case BuzzmachineType.JESKOLA_NOISE:
        return 'White/pink noise generator. Great for snares, hi-hats, and sound effects.';
      case BuzzmachineType.OOMEK_AGGRESSOR:
        return 'Aggressive bass synth inspired by TB-303. Perfect for acid lines.';
      case BuzzmachineType.JESKOLA_FREEVERB:
        return 'High-quality reverb based on Freeverb algorithm. Use for spatial effects.';
      case BuzzmachineType.JESKOLA_DELAY:
      case BuzzmachineType.JESKOLA_CROSSDELAY:
        return 'Classic delay effect. CrossDelay adds stereo ping-pong effect.';
      case BuzzmachineType.FSM_CHORUS:
      case BuzzmachineType.FSM_CHORUS2:
        return 'Lush chorus effect for thickening sounds. Chorus2 has more modulation options.';
      case BuzzmachineType.GEONIK_COMPRESSOR:
        return 'Dynamic range compressor. Use for punchy drums or glue on buses.';
      case BuzzmachineType.OOMEK_MASTERIZER:
        return 'Mastering processor with limiting and enhancement.';
      default:
        if (machineInfo.type === 'generator') {
          return 'Sound generator. Trigger with MIDI notes to produce audio.';
        }
        return 'Audio effect processor. Route audio through this for processing.';
    }
  };

  return (
    <div className="space-y-4">
      {/* Presets: the editor header's dropdown, filtered to this machine (one
          preset list; this box duplicated it with a selector stuck on its
          placeholder). */}
      {/* Parameters */}
      <section className="bg-dark-bgSecondary rounded-xl p-4 border border-dark-border">
        <SectionHeader tone="secondary" title={`${machineInfo.name} Parameters`} />
        
        {machineInfo.parameters.length > 0 ? (
          <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-4 gap-6">
            {machineInfo.parameters.map((param) => {
              const currentValue = parameters[param.index] ?? param.defaultValue;
              const isSwitch = param.type === 'byte' && param.maxValue === 1;

              if (isSwitch) {
                return (
                  <div key={param.index} className="flex flex-col items-center justify-center space-y-2 p-2 bg-dark-bgSecondary/50 rounded-lg border border-dark-border">
                    <span className="text-[10px] font-bold text-text-secondary uppercase tracking-wider text-center h-8 flex items-center">
                      {param.name}
                    </span>
                    <Button variant="default" size="sm"
                      onClick={() => handleParameterChange(param.index, currentValue === 0 ? 1 : 0)}
                      className={`
                        w-full py-2 px-2 rounded text-[10px] transition-all
                        ${currentValue === 1
                          ? 'bg-accent-success/20 text-accent-success ring-1 ring-accent-success'
                          : 'bg-dark-bgTertiary text-text-muted hover:bg-dark-bgHover'
                        }
                      `}
                    >
                      {currentValue === 1 ? 'ON' : 'OFF'}
                    </Button>
                  </div>
                );
              }

              return (
                <div key={param.index} className="flex justify-center">
                  <Knob
                    modulationLane={`buzzmachine.parameters.${param.index}`}
                    value={currentValue}
                    min={param.minValue}
                    max={param.maxValue}
                    onChange={(v) => handleParameterChange(param.index, Math.round(v))}
                    label={param.name}
                    size="sm"
                    tone="secondary"
                    formatValue={(v) => formatValue(param, v)}
                  />
                </div>
              );
            })}
          </div>
        ) : (
          <div className="text-center py-4">
            <p className="text-text-muted text-sm italic">
              No parameters available for this machine.
            </p>
          </div>
        )}
      </section>

      {/* Help Text */}
      <div className="bg-accent-primary/5 rounded-xl p-4 border border-accent-primary/20">
        <p className="text-xs text-accent-primary/80 leading-relaxed italic">
          <span className="text-accent-primary font-bold not-italic">TIP:</span> {getHelpText()}
        </p>
      </div>
    </div>
  );
};
