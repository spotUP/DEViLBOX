/**
 * Tape Echo editor (effect type `TapeDelay`): the ten controls of the
 * degradation spec, the Tape Curve and the six tape profiles.
 * Plan: thoughts/shared/plans/2026-12-02_tape-echo-degradation.md
 */

import React from 'react';
import { useEffectAnalyser } from '@hooks/useEffectAnalyser';
import { EffectOscilloscope } from '../EffectVisualizer';
import { Knob } from '@components/controls/Knob';
import { CustomSelect } from '@components/common/CustomSelect';
import { Button } from '@components/ui/Button';
import { TAPE_ECHO_DEFAULTS, TAPE_ECHO_PARAMS, tapeEchoOptions, type TapeEchoParam } from '@engine/effects/TapeDelayEffect';
import { TAPE_ECHO_CURVES, TAPE_ECHO_PRESETS } from '@constants/tapeEchoPresets';
import { SectionHeader, type VisualEffectEditorProps } from './shared';

const ACCENT = 'var(--color-accent)';
const percent = (v: number): string => `${Math.round(v)}%`;

interface KnobSpec { key: TapeEchoParam; label: string; title: string; unit: 'percent' | 'milliseconds' | 'hertz' }

const SECTIONS: { title: string; knobs: KnobSpec[] }[] = [
  {
    title: 'Echo',
    knobs: [
      { key: 'delayTime', label: 'Time', title: 'Time between repeats', unit: 'milliseconds' },
      { key: 'feedback', label: 'Feedback', title: 'Level each repeat keeps', unit: 'percent' },
      { key: 'mix', label: 'Mix', title: 'Dry signal against echo', unit: 'percent' },
    ],
  },
  {
    title: 'Tape Wear',
    knobs: [
      { key: 'age', label: 'Age', title: 'Scales all wear at once. 50% leaves the other controls as set. Never changes Time or Feedback', unit: 'percent' },
      { key: 'darkness', label: 'Darkness', title: 'High-frequency loss per repeat', unit: 'percent' },
      { key: 'saturation', label: 'Saturation', title: 'Tape drive per repeat', unit: 'percent' },
      { key: 'softness', label: 'Softness', title: 'Transient smearing per repeat', unit: 'percent' },
      { key: 'hiss', label: 'Hiss', title: 'Noise recorded with each repeat. 0% adds none', unit: 'percent' },
    ],
  },
  {
    title: 'Tape Transport',
    knobs: [
      { key: 'wow', label: 'Wow', title: 'Slow pitch drift depth', unit: 'percent' },
      { key: 'wowRate', label: 'Wow Rate', title: 'Slow pitch drift speed', unit: 'hertz' },
      { key: 'flutter', label: 'Flutter', title: 'Fast pitch wobble depth', unit: 'percent' },
      { key: 'flutterRate', label: 'Flutter Rate', title: 'Fast pitch wobble speed', unit: 'hertz' },
    ],
  },
];

/** Stored value <-> knob value: percent and milliseconds are shown scaled. */
const SCALE = { percent: 100, milliseconds: 1000, hertz: 1 } as const;
const FORMAT = {
  percent,
  milliseconds: (v: number): string => `${Math.round(v)} ms`,
  hertz: (v: number): string => `${v.toFixed(1)} Hz`,
} as const;

export const TapeEchoEditor: React.FC<VisualEffectEditorProps> = ({
  effect,
  onUpdateParameter,
  onUpdateParameters,
}) => {
  // Through the same mapping the engine uses, so a record with the old
  // parameter names shows what it plays.
  const values = { ...TAPE_ECHO_DEFAULTS, ...tapeEchoOptions(effect.parameters) };
  const { pre, post } = useEffectAnalyser(effect.id, 'waveform');

  const applyPreset = (params: Record<string, number>) => {
    if (onUpdateParameters) onUpdateParameters(params);
    else Object.entries(params).forEach(([key, value]) => onUpdateParameter(key, value));
  };

  return (
    <div className="space-y-4">
      <EffectOscilloscope pre={pre} post={post} color={ACCENT} />
      <section className="rounded-xl p-4 border border-dark-border bg-dark-bgSecondary backdrop-blur-sm shadow-inner-dark">
        <SectionHeader size="lg" color={ACCENT} title="Tape Profile" />
        <div className="flex flex-wrap gap-1">
          {TAPE_ECHO_PRESETS.map((preset) => (
            <Button key={preset.name} variant="default" size="sm" title={preset.description} onClick={() => applyPreset(preset.params)}>
              {preset.name}
            </Button>
          ))}
        </div>
      </section>
      {SECTIONS.map((section) => (
        <section key={section.title} className="rounded-xl p-4 border border-dark-border bg-dark-bgSecondary backdrop-blur-sm shadow-inner-dark">
          <SectionHeader size="lg" color={ACCENT} title={section.title} />
          <div className="flex justify-around items-end">
            {section.knobs.map(({ key, label, title, unit }) => {
              const [min, max] = TAPE_ECHO_PARAMS[key];
              const scale = SCALE[unit];
              return (
                <Knob
                  key={key}
                  value={values[key] * scale}
                  min={min * scale}
                  max={max * scale}
                  onChange={(v) => onUpdateParameter(key, v / scale)}
                  label={label}
                  title={title}
                  color={ACCENT}
                  formatValue={FORMAT[unit]}
                />
              );
            })}
          </div>
          {section.title === 'Tape Wear' && (
            <div className="mt-3">
              <label className="block text-[10px] font-mono text-text-muted mb-1.5">Tape Curve</label>
              <CustomSelect
                value={String(Math.round(values.curve))}
                onChange={(v) => onUpdateParameter('curve', Number(v))}
                options={TAPE_ECHO_CURVES.map((name, index) => ({ value: String(index), label: name }))}
                className="w-full bg-dark-bgTertiary border border-dark-borderLight rounded px-3 py-1.5 text-xs font-mono text-text-primary focus:border-accent-primary focus:outline-none"
              />
            </div>
          )}
        </section>
      ))}
    </div>
  );
};
