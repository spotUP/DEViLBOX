/**
 * Atek303Controls.tsx - knob panel for the fm1-dock ATEK303 voice and effects (Javier (Animatek), GPL-3.0). Edits
 * instrument.atek303 in the shim's raw units (knobs 0..1, picks as choice indexes); plots per section from atek303Curves.ts.
 */
import { SilverStickers } from '@components/mobile-mock/SilverStickers';
import React, { useRef, useEffect, useCallback } from 'react';
import { DEFAULT_ATEK303, ATEK303_PARAMS, atek303Param, type Atek303Config } from '@/engine/atek303/atek303Params';
import { ATEK303_PRESETS } from '@/engine/atek303/atek303Presets';
import { ParamSection } from '../shared/ParamSection';
import { Knob } from '@components/controls/Knob';
import { CustomSelect } from '@components/common/CustomSelect';
import { resolveColor } from '@components/ui/controlColor';
import { CurveCanvas } from '../curves/CurveCanvas';
import { atek303Plots, cutoffHz, tuningHz } from '../curves/atek303Curves';
import { fmtHz } from '../curves/commonCurveModels';
import { ATEK303_SECTIONS, ATEK303_CREDIT } from './atek303Sections';
import { presetIndexOptions } from '@lib/presets/presetGroups';

const SELECT_CLASS = 'bg-dark-bgTertiary border border-dark-borderLight rounded text-text-primary font-mono text-xs px-2 py-1';
const HUES = ['cyan', 'violet'] as const;
const noMarkerValue = () => 0;
const PRESET_OPTIONS = [{ value: '-1', label: 'Edited' }, ...presetIndexOptions(ATEK303_PRESETS)];

export function atek303PresetIndex(config: Atek303Config): number {
  return ATEK303_PRESETS.findIndex((p) => ATEK303_PARAMS.every((q) => (p.config[q.id] ?? q.def) === (config[q.id] ?? q.def)));
}

export function atek303ValueText(key: string, v: number): string {
  const p = atek303Param(key);
  if (p?.choices) return p.choices[Math.round(v)] ?? String(v);
  if (key === 'cutoff') return fmtHz(cutoffHz(v));
  if (key === 'tuning') return `${tuningHz(v).toFixed(1)} Hz`;
  return `${Math.round(v * 100)}%`;
}

export interface Atek303ControlsProps {
  config: Atek303Config;
  onChange: (updates: Atek303Config) => void;
}

export const Atek303Controls: React.FC<Atek303ControlsProps> = ({ config, onChange }) => {
  const configRef = useRef(config);
  useEffect(() => { configRef.current = config; }, [config]);

  const updateParam = useCallback((key: string, value: number) => {
    onChange({ ...configRef.current, [key]: value });
  }, [onChange]);

  const merged: Atek303Config = { ...DEFAULT_ATEK303, ...config };
  const plots = atek303Plots((k) => merged[k] ?? 0, HUES.map((hue) => resolveColor(`var(--hue-${hue})`)));

  return (
    <div className="relative p-4 space-y-4 text-xs">
      <div className="flex flex-wrap items-end gap-4">
        <div className="flex flex-col gap-1 min-w-[180px]">
          <span className="text-[10px] font-mono text-text-muted">Preset</span>
          <CustomSelect
            value={String(atek303PresetIndex(merged))}
            onChange={(v) => { const p = ATEK303_PRESETS[Number(v)]; if (p) onChange({ ...configRef.current, ...p.config }); }}
            options={PRESET_OPTIONS}
            className={SELECT_CLASS}
          />
        </div>
        <span className="text-[9px] font-mono text-text-muted">{ATEK303_CREDIT}</span>
      </div>
      <div className="grid gap-4" style={{ gridTemplateColumns: 'repeat(auto-fill, minmax(320px, 1fr))' }}>
        {ATEK303_SECTIONS.map(({ title, group, keys }) => (
          <ParamSection key={group} title={title} className="break-inside-avoid mb-3">
            <div className="grid gap-2 mb-2" style={{ gridTemplateColumns: `repeat(${plots[group].length}, minmax(0, 1fr))` }}>
              {plots[group].map((plot) => (
                <CurveCanvas key={plot.curve.label} curve={plot.curve} series={plot.series} readout={plot.readout}
                  accent={plot.series[0]?.color ?? ''} get={noMarkerValue} />
              ))}
            </div>
            <div className="flex flex-wrap items-end gap-3">
              {keys.map((key) => {
                const p = atek303Param(key);
                if (!p) return null;
                const value = merged[key] ?? p.def;
                if (p.choices) {
                  return (
                    <div key={key} className="flex flex-col gap-1">
                      <span className="text-[10px] font-mono text-text-muted">{p.label}</span>
                      <CustomSelect value={String(Math.round(value))} className={SELECT_CLASS}
                        onChange={(v) => updateParam(key, Number(v))}
                        options={p.choices.map((c, i) => ({ value: String(i), label: c }))} />
                    </div>
                  );
                }
                return (
                  <Knob key={key} value={value} min={p.lo} max={p.hi} step={0.01}
                    onChange={(v) => updateParam(key, v)}
                    label={p.label} paramKey={`atek303.${key}`} formatValue={(v) => atek303ValueText(key, v)} />
                );
              })}
            </div>
          </ParamSection>
        ))}
      </div>
      <SilverStickers surface="atek303" />
    </div>
  );
};

export default Atek303Controls;
