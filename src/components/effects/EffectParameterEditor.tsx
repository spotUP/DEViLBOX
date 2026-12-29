/**
 * EffectParameterEditor - Visual knob-based editor for effect parameters
 * Works with both master effects and channel effects
 * Supports dynamic neural parameters from GuitarML models
 *
 * UPDATED: Now uses VisualEffectEditors with knob-based interface
 */

import { effectDisplayName } from '@constants/unifiedEffects';
import React, { useContext, useMemo } from 'react';
import { EffectPageBareContext } from './effectPageChrome';
import type { EffectConfig } from '../../types/instrument';
import { X, Volume2 } from 'lucide-react';
import { NeuralParameterMapper } from '@engine/effects/NeuralParameterMapper';
import { VisualEffectEditorWrapper, getVisualEffectEditor, ENCLOSURE_SHADOW } from './VisualEffectEditors';
import { Knob } from '@components/controls/Knob';
import { useEffectAnalyser } from '@hooks/useEffectAnalyser';
import { EffectOscilloscope } from './EffectVisualizer';

interface EffectParameter {
  name: string;
  key: string;
  min: number;
  max: number;
  step: number;
  unit: string;
  defaultValue: number;
  implemented?: boolean; // For neural parameters
}

// Neural parameter schema (legacy support) - exported for reference
// eslint-disable-next-line react-refresh/only-export-components
export const NEURAL_PARAMETER_SCHEMA: Record<string, EffectParameter[]> = {};

interface EffectParameterEditorProps {
  effect: EffectConfig;
  onUpdateParameter: (key: string, value: number | string) => void;
  onUpdateParameters?: (params: Record<string, number | string>) => void;
  onUpdateWet: (wet: number) => void;
  onClose?: () => void;
  /** The whole chain is switched off (master effects bypassed) */
  chainOff?: boolean;
}

export const EffectParameterEditor: React.FC<EffectParameterEditorProps> = ({
  effect,
  onUpdateParameter,
  onUpdateParameters,
  onUpdateWet,
  onClose,
  chainOff = false,
}) => {
  // Check if we have a visual editor for this effect type
  const hasVisualEditor = useMemo(() => {
    const EditorComponent = getVisualEffectEditor(effect.type);
    // If it returns GenericEffectEditor, we might need fallback for neural
    return EditorComponent.name !== 'GenericEffectEditor';
  }, [effect.type]);

  // Suppress unused variable warning - used for conditional rendering logic
  void hasVisualEditor;

  // For neural effects, get parameters dynamically
  const neuralParameters = useMemo((): EffectParameter[] | null => {
    if (effect.category !== 'neural' || effect.neuralModelIndex === undefined) {
      return null;
    }

    const mapper = new NeuralParameterMapper(effect.neuralModelIndex);
    const neuralParams = mapper.getAvailableParameters();

    return neuralParams.map(param => ({
      name: param.name,
      key: param.key,
      min: 0,
      max: 100,
      step: 1,
      unit: param.unit || '%',
      defaultValue: param.default,
      implemented: param.implemented,
    }));
  }, [effect.category, effect.neuralModelIndex]);

  // If it's a neural effect, render special neural editor
  if (neuralParameters) {
    return (
      <NeuralEffectEditor
        effect={effect}
        parameters={neuralParameters}
        onUpdateParameter={onUpdateParameter}
        onUpdateWet={onUpdateWet}
        onClose={onClose}
        chainOff={chainOff}
      />
    );
  }

  // WAM effects use the generic visual editor (WAM plugins provide their own native GUI
  // via the VisualEffectEditors dispatch, or fall through to GenericEffectEditor)

  // Use visual editor for standard effects
  return (
    <VisualEffectEditorWrapper
      effect={effect}
      onUpdateParameter={onUpdateParameter}
      onUpdateParameters={onUpdateParameters}
      onUpdateWet={onUpdateWet}
      onClose={onClose}
      chainOff={chainOff}
    />
  );
};

// ============================================================================
// NEURAL EFFECT EDITOR (for GuitarML models)
// ============================================================================

interface NeuralEffectEditorProps {
  effect: EffectConfig;
  parameters: EffectParameter[];
  onUpdateParameter: (key: string, value: number | string) => void;
  onUpdateWet: (wet: number) => void;
  onClose?: () => void;
  chainOff?: boolean;
}

import { SectionHeader } from '@components/instruments/shared';
import { Button } from '../ui/Button';

const NeuralEffectEditor: React.FC<NeuralEffectEditorProps> = ({
  effect,
  parameters,
  onUpdateParameter,
  onUpdateWet,
  onClose,
  chainOff = false,
}) => {
  const heard = effect.enabled && !chainOff;
  const bare = useContext(EffectPageBareContext);
  const getParameterValue = (param: EffectParameter): number => {
    const value = effect.parameters[param.key] ?? param.defaultValue;
    return typeof value === 'number' ? value : param.defaultValue;
  };

  // Pre/post waveform overlay
  const { pre, post } = useEffectAnalyser(effect.id, 'waveform');

  const implementedParams = parameters.filter(p => p.implemented !== false);

  return (
    <div
      className={bare ? 'effect-page-bare select-none' : 'synth-editor-container rounded-xl overflow-hidden select-none'}
      style={bare ? undefined : {
        background: 'var(--ft-panel-bg, var(--color-bg-secondary))',
        border: '2px solid var(--ft-panel-border, var(--color-border))',
        boxShadow: ENCLOSURE_SHADOW,
      }}
    >
      {/* Pedal Header — glass-like with LED. Not on the phone's effect page, which has the name and switch itself. */}
      {!bare && <div
        className="px-5 py-4 flex items-center justify-between"
        style={{
          background: 'var(--ft-soft-image, linear-gradient(180deg, rgba(255,255,255,0.03) 0%, transparent 100%))',
          borderBottom: '1px solid var(--ft-panel-border, var(--color-border))',
        }}
      >
        <div className="flex items-center gap-3">
          <div
            className="p-2 rounded-lg"
            style={{
              background: 'color-mix(in srgb, var(--color-accent-secondary) 25%, transparent)',
              border: '1px solid color-mix(in srgb, var(--color-accent-secondary) 20%, transparent)',
              boxShadow: 'var(--ft-soft-shadow, 0 0 12px color-mix(in srgb, var(--color-accent-secondary) 10%, transparent))',
            }}
          >
            <Volume2 size={18} className="text-text-primary" />
          </div>
          <div>
            <h2 className="text-base font-black text-text-primary tracking-wide">{effectDisplayName(effect)}</h2>
            <div className="flex items-center gap-2 mt-0.5">
              {/* LED indicator */}
              <div
                style={{
                  width: 7,
                  height: 7,
                  borderRadius: '50%',
                  backgroundColor: heard ? 'var(--color-accent-secondary)' : 'var(--color-bg-tertiary)',
                  boxShadow: heard
                    ? 'var(--ft-soft-shadow, 0 0 4px 1px color-mix(in srgb, var(--color-accent-secondary) 50%, transparent))'
                    : 'var(--ft-soft-shadow, inset 0 1px 2px rgba(0,0,0,0.5))',
                  transition: 'all 0.3s ease',
                }}
              />
              <p className="text-[11px] text-text-secondary font-medium">
                Neural Effect | {heard ? 'Active' : effect.enabled ? 'Not heard' : 'Bypassed'}
              </p>
            </div>
          </div>
        </div>
        {onClose && (
          <Button variant="default" size="sm"
            onClick={onClose}
            className="p-2 rounded-lg text-text-muted hover:text-text-primary hover:bg-dark-bgHover transition-colors"
          >
            <X size={16} />
          </Button>
        )}
      </div>}

      {/* Content */}
      <div className="p-4 space-y-4">
        {/* Dry / Wet waveform overlay */}
        <EffectOscilloscope pre={pre} post={post} color="var(--color-accent)" />

        {/* Implemented Parameters */}
        {implementedParams.length > 0 && (
          <section className="rounded-xl p-4 border border-dark-border bg-dark-bgSecondary shadow-inner-dark">
            <SectionHeader size="lg" tone="primary" title="Parameters" />
            <div className="flex flex-wrap justify-around gap-4">
              {implementedParams.map((param) => (
                <Knob
                  key={param.key}
                  value={getParameterValue(param)}
                  min={param.min}
                  max={param.max}
                  onChange={(v) => onUpdateParameter(param.key, v)}
                  label={param.name}
                  size="sm"
                  tone="primary"
                  formatValue={(v) => `${Math.round(v)}${param.unit}`}
                />
              ))}
            </div>
          </section>
        )}

        {/* Mix: the phone's effect page has it in its top row */}
        {!bare && <section className="rounded-xl p-4 border border-dark-border bg-dark-bgSecondary shadow-inner-dark">
          <SectionHeader size="lg" tone="primary" title="Output" />
          <div className="flex justify-center">
            <Knob
              value={effect.wet}
              min={0}
              max={100}
              onChange={onUpdateWet}
              label="Mix"
              size="lg"
              tone="primary"
              formatValue={(v) => `${Math.round(v)}%`}
            />
          </div>
        </section>}

        {/* Info */}
        <div className="rounded-lg p-3 border border-dark-border bg-dark-bgSecondary">
          <p className="text-[11px] text-text-muted leading-relaxed">
            Neural effects use machine learning models for authentic amp/pedal emulation.
            Changes are applied in real-time.
          </p>
        </div>
      </div>
    </div>
  );
};
