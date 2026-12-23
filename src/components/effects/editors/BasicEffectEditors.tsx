/**
 * Basic effect editors: Distortion, Reverb, Delay, Chorus, Phaser, Tremolo, Vibrato
 */

import React from 'react';
import { useEffectAnalyser } from '@hooks/useEffectAnalyser';
import { EffectOscilloscope, WaveshaperCurve } from '../EffectVisualizer';
import { Knob } from '@components/controls/Knob';
import { isEffectBpmSynced } from '@engine/bpmSync';
import { SectionHeader, getParam, renderBpmSync, type VisualEffectEditorProps } from './shared';
import { Button } from '../../ui/Button';

// ============================================================================
// DISTORTION
// ============================================================================

export const DistortionEditor: React.FC<VisualEffectEditorProps> = ({
  effect,
  onUpdateParameter,
  onUpdateWet,
}) => {
  const drive = getParam(effect, 'drive', 0.4);
  const oversample = (effect.parameters?.oversample as string) || 'none';
  const { pre, post } = useEffectAnalyser(effect.id, 'waveform');

  const OVERSAMPLE_OPTS = ['none', '2x', '4x'] as const;

  return (
    <div className="space-y-4">
      <EffectOscilloscope pre={pre} post={post} color="var(--color-accent)" />
      <WaveshaperCurve type="Distortion" drive={drive} color="var(--color-accent)" height={100} />
      <section className="rounded-xl p-4 border border-dark-border bg-dark-bgSecondary backdrop-blur-sm shadow-inner-dark">
        <SectionHeader size="lg" tone="primary" title="Distortion" />
        <div className="flex justify-center gap-2 mb-4">
          {OVERSAMPLE_OPTS.map((o) => (
            <Button variant="default" size="sm" key={o} onClick={() => onUpdateParameter('oversample', o)}
              className={`px-3 py-1.5 rounded-lg text-xs font-bold border transition-all ${
                oversample === o ? 'bg-accent-error/70 border-accent-error text-accent-error' : 'bg-dark-bgTertiary border-dark-border text-text-muted hover:border-accent-error'
              }`}>{o === 'none' ? 'Off' : o}</Button>
          ))}
        </div>
        <div className="flex justify-around items-end">
          <Knob
            value={drive}
            min={0}
            max={1}
            onChange={(v) => onUpdateParameter('drive', v)}
            label="Drive"
            size="lg"
            tone="primary"
            formatValue={(v) => `${Math.round(v * 100)}%`}
          />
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
      </section>
    </div>
  );
};

// ============================================================================
// REVERB
// ============================================================================

export const ReverbEditor: React.FC<VisualEffectEditorProps> = ({
  effect,
  onUpdateParameter,
  onUpdateWet,
}) => {
  const decay = getParam(effect, 'decay', 1.5);
  const preDelay = getParam(effect, 'preDelay', 0.01);
  const { pre, post } = useEffectAnalyser(effect.id, 'waveform');

  return (
    <div className="space-y-4">
      <EffectOscilloscope pre={pre} post={post} color="var(--color-accent)" />
      <section className="rounded-xl p-4 border border-dark-border bg-dark-bgSecondary backdrop-blur-sm shadow-inner-dark">
        <SectionHeader size="lg" tone="primary" title="Reverb" />
        <div className="flex justify-around items-end">
          <Knob
            value={decay}
            min={0.1}
            max={10}
            onChange={(v) => onUpdateParameter('decay', v)}
            label="Decay"
            tone="primary"
            formatValue={(v) => `${v.toFixed(1)}s`}
          />
          <Knob
            value={preDelay}
            min={0}
            max={0.5}
            onChange={(v) => onUpdateParameter('preDelay', v)}
            label="Pre-Delay"
            tone="primary"
            formatValue={(v) => `${Math.round(v * 1000)}ms`}
          />
          <Knob
            value={effect.wet}
            min={0}
            max={100}
            onChange={onUpdateWet}
            label="Mix"
            tone="primary"
            formatValue={(v) => `${Math.round(v)}%`}
          />
        </div>
      </section>
    </div>
  );
};

// ============================================================================
// DELAY (Delay, FeedbackDelay, PingPongDelay)
// ============================================================================

export const DelayEditor: React.FC<VisualEffectEditorProps> = ({
  effect,
  onUpdateParameter,
  onUpdateWet,
}) => {
  const time = getParam(effect, 'time', 0.25);
  const feedback = getParam(effect, 'feedback', 0.5);
  const synced = isEffectBpmSynced(effect.parameters);
  const { pre, post } = useEffectAnalyser(effect.id, 'waveform');

  const isPingPong = effect.type === 'PingPongDelay';

  return (
    <div className="space-y-4">
      <EffectOscilloscope pre={pre} post={post} color="var(--color-accent)" />
      <section className="rounded-xl p-4 border border-dark-border bg-dark-bgSecondary backdrop-blur-sm shadow-inner-dark">
        <SectionHeader size="lg" tone="primary" title={isPingPong ? 'Ping Pong Delay' : 'Delay'} />
        <div className="flex justify-around items-end">
          <div className={synced ? 'opacity-40 pointer-events-none' : ''}>
            <Knob
              value={time}
              min={0}
              max={1}
              onChange={(v) => onUpdateParameter('time', v)}
              label="Time"
              tone="primary"
              formatValue={(v) => `${Math.round(v * 1000)}ms`}
            />
          </div>
          <Knob
            value={feedback}
            min={0}
            max={0.95}
            onChange={(v) => onUpdateParameter('feedback', v)}
            label="Feedback"
            tone="primary"
            formatValue={(v) => `${Math.round(v * 100)}%`}
          />
          <Knob
            value={effect.wet}
            min={0}
            max={100}
            onChange={onUpdateWet}
            label="Mix"
            tone="primary"
            formatValue={(v) => `${Math.round(v)}%`}
          />
        </div>
        {renderBpmSync(effect, onUpdateParameter)}
      </section>
    </div>
  );
};

// ============================================================================
// CHORUS
// ============================================================================

export const ChorusEditor: React.FC<VisualEffectEditorProps> = ({
  effect,
  onUpdateParameter,
  onUpdateWet,
}) => {
  const frequency = getParam(effect, 'frequency', 1.5);
  const depth = getParam(effect, 'depth', 0.7);
  const delayTime = getParam(effect, 'delayTime', 3.5);
  const synced = isEffectBpmSynced(effect.parameters);
  const { pre, post } = useEffectAnalyser(effect.id, 'waveform');

  return (
    <div className="space-y-4">
      <EffectOscilloscope pre={pre} post={post} color="var(--color-accent)" />
      <section className="rounded-xl p-4 border border-dark-border bg-dark-bgSecondary backdrop-blur-sm shadow-inner-dark">
        <SectionHeader size="lg" tone="primary" title="Chorus" />
        <div className="flex justify-around items-end">
          <div className={synced ? 'opacity-40 pointer-events-none' : ''}>
            <Knob
              value={frequency}
              min={0}
              max={20}
              onChange={(v) => onUpdateParameter('frequency', v)}
              label="Rate"
              size="sm"
              tone="primary"
              formatValue={(v) => `${v.toFixed(1)}Hz`}
            />
          </div>
          <Knob
            value={depth}
            min={0}
            max={1}
            onChange={(v) => onUpdateParameter('depth', v)}
            label="Depth"
            size="sm"
            tone="primary"
            formatValue={(v) => `${Math.round(v * 100)}%`}
          />
          <Knob
            value={delayTime}
            min={2}
            max={20}
            onChange={(v) => onUpdateParameter('delayTime', v)}
            label="Delay"
            size="sm"
            tone="primary"
            formatValue={(v) => `${v.toFixed(1)}ms`}
          />
          <Knob
            value={effect.wet}
            min={0}
            max={100}
            onChange={onUpdateWet}
            label="Mix"
            size="sm"
            tone="secondary"
            formatValue={(v) => `${Math.round(v)}%`}
          />
        </div>
        {renderBpmSync(effect, onUpdateParameter)}
      </section>
    </div>
  );
};

// ============================================================================
// PHASER
// ============================================================================

export const PhaserEditor: React.FC<VisualEffectEditorProps> = ({
  effect,
  onUpdateParameter,
  onUpdateWet,
}) => {
  const frequency = getParam(effect, 'frequency', 0.5);
  const octaves = getParam(effect, 'octaves', 3);
  const baseFrequency = getParam(effect, 'baseFrequency', 350);
  const { pre, post } = useEffectAnalyser(effect.id, 'waveform');

  return (
    <div className="space-y-4">
      <EffectOscilloscope pre={pre} post={post} color="var(--color-accent)" />
      <section className="rounded-xl p-4 border border-dark-border bg-dark-bgSecondary backdrop-blur-sm shadow-inner-dark">
        <SectionHeader size="lg" tone="primary" title="Phaser" />
        <div className="flex justify-around items-end">
          <Knob
            value={frequency}
            min={0}
            max={20}
            onChange={(v) => onUpdateParameter('frequency', v)}
            label="Rate"
            size="sm"
            tone="primary"
            formatValue={(v) => `${v.toFixed(1)}Hz`}
          />
          <Knob
            value={octaves}
            min={0}
            max={8}
            onChange={(v) => onUpdateParameter('octaves', v)}
            label="Octaves"
            size="sm"
            tone="primary"
            formatValue={(v) => v.toFixed(1)}
          />
          <Knob
            value={baseFrequency}
            min={50}
            max={1000} logarithmic
            onChange={(v) => onUpdateParameter('baseFrequency', v)}
            label="Base Freq"
            size="sm"
            tone="primary"
            formatValue={(v) => `${Math.round(v)}Hz`}
          />
          <Knob
            value={effect.wet}
            min={0}
            max={100}
            onChange={onUpdateWet}
            label="Mix"
            size="sm"
            tone="secondary"
            formatValue={(v) => `${Math.round(v)}%`}
          />
        </div>
      </section>
    </div>
  );
};

// ============================================================================
// TREMOLO
// ============================================================================

export const TremoloEditor: React.FC<VisualEffectEditorProps> = ({
  effect,
  onUpdateParameter,
  onUpdateWet,
}) => {
  const frequency = getParam(effect, 'frequency', 10);
  const depth = getParam(effect, 'depth', 0.5);
  const type = (effect.parameters?.type as string) || 'sine';
  const { pre, post } = useEffectAnalyser(effect.id, 'waveform');

  const WAVE_TYPES = ['sine', 'triangle', 'square', 'sawtooth'] as const;

  return (
    <div className="space-y-4">
      <EffectOscilloscope pre={pre} post={post} color="var(--color-accent)" />
      <section className="rounded-xl p-4 border border-dark-border bg-dark-bgSecondary backdrop-blur-sm shadow-inner-dark">
        <SectionHeader size="lg" tone="primary" title="Tremolo" />
        <div className="flex justify-center gap-2 mb-4">
          {WAVE_TYPES.map((w) => (
            <Button variant="default" size="sm" key={w} onClick={() => onUpdateParameter('type', w)}
              className={`px-3 py-1.5 rounded-lg text-xs font-bold border transition-all capitalize ${
                type === w ? 'bg-accent-warning/70 border-accent-warning text-accent-warning' : 'bg-dark-bgTertiary border-dark-border text-text-muted hover:border-accent-warning'
              }`}>{w === 'sawtooth' ? 'saw' : w}</Button>
          ))}
        </div>
        <div className="flex justify-around items-end">
          <Knob
            value={frequency}
            min={0}
            max={100}
            onChange={(v) => onUpdateParameter('frequency', v)}
            label="Rate"
            tone="primary"
            formatValue={(v) => `${v.toFixed(1)}Hz`}
          />
          <Knob
            value={depth}
            min={0}
            max={1}
            onChange={(v) => onUpdateParameter('depth', v)}
            label="Depth"
            tone="primary"
            formatValue={(v) => `${Math.round(v * 100)}%`}
          />
          <Knob
            value={effect.wet}
            min={0}
            max={100}
            onChange={onUpdateWet}
            label="Mix"
            tone="secondary"
            formatValue={(v) => `${Math.round(v)}%`}
          />
        </div>
      </section>
    </div>
  );
};

// ============================================================================
// VIBRATO
// ============================================================================

export const VibratoEditor: React.FC<VisualEffectEditorProps> = ({
  effect,
  onUpdateParameter,
  onUpdateWet,
}) => {
  const frequency = getParam(effect, 'frequency', 5);
  const depth = getParam(effect, 'depth', 0.1);
  const type = (effect.parameters?.type as string) || 'sine';
  const { pre, post } = useEffectAnalyser(effect.id, 'waveform');

  const WAVE_TYPES = ['sine', 'triangle', 'square', 'sawtooth'] as const;

  return (
    <div className="space-y-4">
      <EffectOscilloscope pre={pre} post={post} color="var(--color-accent)" />
      <section className="rounded-xl p-4 border border-dark-border bg-dark-bgSecondary backdrop-blur-sm shadow-inner-dark">
        <SectionHeader size="lg" tone="primary" title="Vibrato" />
        <div className="flex justify-center gap-2 mb-4">
          {WAVE_TYPES.map((w) => (
            <Button variant="default" size="sm" key={w} onClick={() => onUpdateParameter('type', w)}
              className={`px-3 py-1.5 rounded-lg text-xs font-bold border transition-all capitalize ${
                type === w ? 'bg-accent-primary/70 border-accent-primary text-accent-primary' : 'bg-dark-bgTertiary border-dark-border text-text-muted hover:border-accent-primary'
              }`}>{w === 'sawtooth' ? 'saw' : w}</Button>
          ))}
        </div>
        <div className="flex justify-around items-end">
          <Knob
            value={frequency}
            min={0}
            max={100}
            onChange={(v) => onUpdateParameter('frequency', v)}
            label="Rate"
            tone="primary"
            formatValue={(v) => `${v.toFixed(1)}Hz`}
          />
          <Knob
            value={depth}
            min={0}
            max={1}
            onChange={(v) => onUpdateParameter('depth', v)}
            label="Depth"
            tone="primary"
            formatValue={(v) => `${Math.round(v * 100)}%`}
          />
          <Knob
            value={effect.wet}
            min={0}
            max={100}
            onChange={onUpdateWet}
            label="Mix"
            tone="secondary"
            formatValue={(v) => `${Math.round(v)}%`}
          />
        </div>
      </section>
    </div>
  );
};
