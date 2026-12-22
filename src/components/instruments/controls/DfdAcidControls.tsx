/**
 * DfdAcidControls.tsx - knob panel for the DFD Acid Engine voice and effects (drophlex, GPL-3.0). Edits
 * instrument.dfdAcid in natural units; one plot per section from dfdAcidCurves.ts.
 */
import React, { useRef, useEffect, useCallback } from 'react';
import { DEFAULT_DFD_ACID, DFD_ACID_CHOICES, dfdAcidParam, type DfdAcidConfig } from '@/engine/dfd-acid/dfdAcidParams';
import { DFD_ACID_PRESETS, DFD_ACID_SOUND_KEYS, dfdAcidFromPreset } from '@/engine/dfd-acid/dfdAcidPresets';
import { ParamSection } from '../shared/ParamSection';
import { Knob } from '@components/controls/Knob';
import { CustomSelect } from '@components/common/CustomSelect';
import { resolveColor } from '@components/ui/controlColor';
import { CurveCanvas } from '../curves/CurveCanvas';
import { dfdAcidPlots } from '../curves/dfdAcidCurves';
import { DFD_ACID_SECTIONS, DFD_ACID_CREDIT } from './dfdAcidSections';
import { presetIndexOptions } from '@lib/presets/presetGroups';

const SELECT_CLASS = 'bg-dark-bgTertiary border border-dark-borderLight rounded text-text-primary font-mono text-xs px-2 py-1';
const HUES = ['cyan', 'violet'] as const;
const noMarkerValue = () => 0;
const PRESET_OPTIONS = [{ value: '-1', label: 'Edited' }, ...presetIndexOptions(DFD_ACID_PRESETS)];

export function dfdAcidPresetIndex(config: DfdAcidConfig): number {
  return DFD_ACID_PRESETS.findIndex((p) => {
    const full = dfdAcidFromPreset(p);
    return DFD_ACID_SOUND_KEYS.every((k) => Math.abs((full[k] ?? 0) - (config[k] ?? 0)) < 1e-6);
  });
}

export function dfdAcidValueText(key: string, v: number): string {
  const p = dfdAcidParam(key);
  if (!p) return String(v);
  const names = DFD_ACID_CHOICES[key];
  if (names) return names[Math.round(v - p.lo)] ?? String(v);
  if (p.steps === 2) return v >= 0.5 ? 'On' : 'Off';
  if (p.lo === 0 && p.hi === 1) return `${Math.round(v * 100)}%`;
  return Math.abs(v) >= 100 ? String(Math.round(v)) : v.toFixed(2);
}

export interface DfdAcidControlsProps {
  config: DfdAcidConfig;
  onChange: (updates: DfdAcidConfig) => void;
}

export const DfdAcidControls: React.FC<DfdAcidControlsProps> = ({ config, onChange }) => {
  const configRef = useRef(config);
  useEffect(() => { configRef.current = config; }, [config]);

  const updateParam = useCallback((key: string, value: number) => {
    onChange({ ...configRef.current, [key]: value });
  }, [onChange]);

  const merged: DfdAcidConfig = { ...DEFAULT_DFD_ACID, ...config };
  const plots = dfdAcidPlots((k) => merged[k] ?? 0, HUES.map((hue) => resolveColor(`var(--hue-${hue})`)));

  return (
    <div className="p-4 space-y-4 text-xs">
      <div className="flex flex-wrap items-end gap-4">
        <div className="flex flex-col gap-1 min-w-[180px]">
          <span className="text-[10px] font-mono text-text-muted">Preset</span>
          <CustomSelect
            value={String(dfdAcidPresetIndex(merged))}
            onChange={(v) => { const p = DFD_ACID_PRESETS[Number(v)]; if (p) onChange({ ...dfdAcidFromPreset(p, configRef.current), volume: merged.volume }); }}
            options={PRESET_OPTIONS}
            className={SELECT_CLASS}
          />
        </div>
        <span className="text-[9px] font-mono text-text-muted">{DFD_ACID_CREDIT}</span>
      </div>
      <div className="grid gap-4" style={{ gridTemplateColumns: 'repeat(auto-fill, minmax(320px, 1fr))' }}>
        {DFD_ACID_SECTIONS.map(({ title, group, keys }) => (
          <ParamSection key={group} title={title} className="break-inside-avoid mb-3">
            <div className="grid gap-2 mb-2" style={{ gridTemplateColumns: `repeat(${plots[group].length}, minmax(0, 1fr))` }}>
              {plots[group].map((plot) => (
                <CurveCanvas key={plot.curve.label} curve={plot.curve} series={plot.series} readout={plot.readout}
                  accent={plot.series[0]?.color ?? ''} get={noMarkerValue} />
              ))}
            </div>
            <div className="flex flex-wrap items-end gap-3">
              {keys.map((key) => {
                const p = dfdAcidParam(key);
                if (!p) return null;
                const names = DFD_ACID_CHOICES[key];
                if (names) {
                  return (
                    <div key={key} className="flex flex-col gap-1">
                      <span className="text-[10px] font-mono text-text-muted">{p.label}</span>
                      <CustomSelect value={String(Math.round(merged[key] ?? p.def))} className={SELECT_CLASS}
                        onChange={(v) => updateParam(key, Number(v))}
                        options={names.map((n, i) => ({ value: String(p.lo + i), label: n }))} />
                    </div>
                  );
                }
                return (
                  <Knob key={key} value={merged[key] ?? p.def} min={p.lo} max={p.hi} step={p.steps ? 1 : undefined}
                    onChange={(v) => updateParam(key, p.steps ? Math.round(v) : v)}
                    label={p.label} paramKey={`dfdAcid.${key}`} formatValue={(v) => dfdAcidValueText(key, v)} />
                );
              })}
            </div>
          </ParamSection>
        ))}
      </div>
    </div>
  );
};

export default DfdAcidControls;
