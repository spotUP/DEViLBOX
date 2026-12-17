/**
 * MonkControls.tsx - Monk Vocal Synth (MonkSynth FOF formant singer): the twelve singer presets plus every
 * engine parameter. Parameter table and groups: src/engine/monk/monkParams.ts.
 * Each section's plots (formant spectrum, grain, vibrato, glide, envelope, unison voices, echoes) are drawn from
 * the same values the knobs hold, by the engine's own laws: src/components/instruments/curves/monkCurves.ts.
 */

import React, { useRef, useEffect, useCallback } from 'react';
import { MONK_PARAMS, DEFAULT_MONK, type MonkConfig, type MonkGroup, type MonkParamDef } from '@/engine/monk/monkParams';
import { MONK_PRESETS } from '@/engine/monk/monkPresets';
import { Knob } from '@components/controls/Knob';
import { CustomSelect } from '@components/common/CustomSelect';
import { resolveColor } from '@components/ui/controlColor';
import { CurveCanvas } from '../curves/CurveCanvas';
import { monkPlots } from '../curves/monkCurves';
import { ParamSection } from '../shared/ParamSection';

export interface MonkControlsProps {
  config: Partial<MonkConfig>;
  onChange: (updates: Partial<MonkConfig>) => void;
}

const SECTIONS: { title: string; group: MonkGroup }[] = [
  { title: 'Voice', group: 'voice' },
  { title: 'Pitch', group: 'pitch' },
  { title: 'Envelope', group: 'envelope' },
  { title: 'Unison', group: 'unison' },
  { title: 'Delay', group: 'delay' },
  { title: 'Output', group: 'output' },
];

const INDEXED = MONK_PARAMS.map((def, index) => ({ def, index }));
const INDEX_OF = new Map(MONK_PARAMS.map((def, index) => [def.key, index]));
const HUES = ['cyan', 'violet'] as const;
const noMarkerValue = () => 0;
const SELECT_CLASS = 'bg-dark-bgTertiary border border-dark-borderLight rounded text-text-primary font-mono text-xs px-2 py-1';

const formatFor = (d: MonkParamDef) => (v: number): string =>
  d.max === 10000 ? `${Math.round(v / 100)}%` : String(Math.round(v));

export const MonkControls: React.FC<MonkControlsProps> = ({ config, onChange }) => {
  const configRef = useRef(config);
  useEffect(() => { configRef.current = config; }, [config]);

  const updateParam = useCallback((index: number, value: number) => {
    const params = [...(configRef.current.params ?? DEFAULT_MONK.params)];
    params[index] = Math.round(value);
    onChange({ ...configRef.current, params });
  }, [onChange]);

  const loadPreset = useCallback((value: string) => {
    const i = Number(value);
    const preset = MONK_PRESETS[i];
    if (preset) onChange({ ...configRef.current, params: [...preset.values], preset: i });
  }, [onChange]);

  const params = config.params ?? DEFAULT_MONK.params;
  const valueAt = (i: number) => params[i] ?? MONK_PARAMS[i].def;
  const plots = monkPlots(
    (key) => valueAt(INDEX_OF.get(key) ?? 0),
    HUES.map((hue) => resolveColor(`var(--hue-${hue})`)),
  );

  return (
    <div className="p-4 space-y-4 text-xs">
      <div className="flex flex-wrap items-end gap-4">
        <div className="flex flex-col gap-1 min-w-[200px]">
          <span className="text-[10px] font-mono text-text-muted">Singer</span>
          <CustomSelect
            value={config.preset !== undefined && config.preset >= 0 ? String(config.preset) : ''}
            onChange={loadPreset}
            options={MONK_PRESETS.map((pr, i) => ({ value: String(i), label: `${i + 1}. ${pr.name}` }))}
            placeholder="Choose a singer"
            className={SELECT_CLASS}
          />
        </div>
        <span className="text-[9px] font-mono text-text-muted">MonkSynth by Jonathan Taylor (MIT)</span>
      </div>
      <div className="grid gap-4" style={{ gridTemplateColumns: 'repeat(auto-fill, minmax(320px, 1fr))' }}>
        {SECTIONS.map(({ title, group }) => {
          const list = plots[group];
          return (
            <ParamSection key={group} title={title} className="break-inside-avoid mb-3">
              {list && (
                <div className="grid gap-2 mb-2" style={{ gridTemplateColumns: `repeat(${list.length}, minmax(0, 1fr))` }}>
                  {list.map((plot) => (
                    <CurveCanvas
                      key={plot.curve.label}
                      curve={plot.curve}
                      series={plot.series}
                      readout={plot.readout}
                      accent={plot.series[0]?.color ?? ''}
                      get={noMarkerValue}
                    />
                  ))}
                </div>
              )}
              <div className="flex flex-wrap items-end gap-3">
                {INDEXED.filter(({ def }) => def.group === group).map(({ def, index }) => (
                  <Knob
                    key={def.key}
                    value={valueAt(index)}
                    min={def.min}
                    max={def.max}
                    defaultValue={def.def}
                    onChange={(v) => updateParam(index, v)}
                    label={def.label}
                    paramKey={`monk.${def.key}`}
                    formatValue={formatFor(def)}
                  />
                ))}
              </div>
            </ParamSection>
          );
        })}
      </div>
    </div>
  );
};
