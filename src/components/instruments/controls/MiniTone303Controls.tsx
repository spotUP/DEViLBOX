/**
 * MiniTone303Controls.tsx - knob panel for the Mini-Tone TB-303 engine (Stephane Schmitz, GPL-3.0). Edits
 * instrument.miniTone303 in the firmware's raw 0..127 units; one plot per section from miniTone303Curves.ts.
 */
import { SilverStickers } from '@components/mobile-mock/SilverStickers';
import React, { useRef, useEffect, useCallback } from 'react';
import { DEFAULT_MINITONE303, MINITONE303_PARAMS, MINITONE303_WAVES, miniTone303Param, type MiniTone303Config } from '@/engine/minitone303/miniTone303Params';
import { MINITONE303_PRESETS } from '@/engine/minitone303/miniTone303Presets';
import { Knob } from '@components/controls/Knob';
import { Toggle } from '@components/controls/Toggle';
import { CustomSelect } from '@components/common/CustomSelect';
import { resolveColor } from '@components/ui/controlColor';
import { CurveCanvas } from '../curves/CurveCanvas';
import { miniTone303Plots } from '../curves/miniTone303Curves';
import { MINITONE303_SECTIONS, MINITONE303_CREDIT } from './miniTone303Sections';
import { ParamSection } from '../shared/ParamSection';
import { presetIndexOptions } from '@lib/presets/presetGroups';

const SELECT_CLASS = 'bg-dark-bgTertiary border border-dark-borderLight rounded text-text-primary font-mono text-xs px-2 py-1';
const HUES = ['cyan', 'violet'] as const;
const noMarkerValue = () => 0;
const PRESET_OPTIONS = [{ value: '-1', label: 'Edited' }, ...presetIndexOptions(MINITONE303_PRESETS)];
const WAVE_OPTIONS = MINITONE303_WAVES.map((n, i) => ({ value: String(i), label: n }));

export function miniTone303PresetIndex(config: MiniTone303Config): number {
  return MINITONE303_PRESETS.findIndex((p) => MINITONE303_PARAMS.every((q) => (p.config[q.id] ?? q.def) === (config[q.id] ?? q.def)));
}

export function miniTone303ValueText(key: string, v: number): string {
  if (key === 'wave') return MINITONE303_WAVES[Math.round(v)] ?? String(v);
  if (key === 'legato') return v >= 0.5 ? 'On' : 'Off';
  return String(Math.round(v));
}

export interface MiniTone303ControlsProps {
  config: MiniTone303Config;
  onChange: (updates: MiniTone303Config) => void;
}

export const MiniTone303Controls: React.FC<MiniTone303ControlsProps> = ({ config, onChange }) => {
  const configRef = useRef(config);
  useEffect(() => { configRef.current = config; }, [config]);

  const updateParam = useCallback((key: string, value: number) => {
    onChange({ ...configRef.current, [key]: value });
  }, [onChange]);

  const merged: MiniTone303Config = { ...DEFAULT_MINITONE303, ...config };
  const plots = miniTone303Plots((k) => merged[k] ?? 0, HUES.map((hue) => resolveColor(`var(--hue-${hue})`)));

  return (
    <div className="relative p-4 space-y-4 text-xs">
      <div className="flex flex-wrap items-end gap-4">
        <div className="flex flex-col gap-1 min-w-[180px]">
          <span className="text-[10px] font-mono text-text-muted">Preset</span>
          <CustomSelect
            value={String(miniTone303PresetIndex(merged))}
            onChange={(v) => { const p = MINITONE303_PRESETS[Number(v)]; if (p) onChange({ ...configRef.current, ...p.config }); }}
            options={PRESET_OPTIONS}
            className={SELECT_CLASS}
          />
        </div>
        <span className="text-[9px] font-mono text-text-muted">{MINITONE303_CREDIT}</span>
      </div>
      <div className="grid gap-4" style={{ gridTemplateColumns: 'repeat(auto-fill, minmax(320px, 1fr))' }}>
        {MINITONE303_SECTIONS.map(({ title, group, keys }) => (
          <ParamSection key={group} title={title} className="break-inside-avoid mb-3">
            <div className="grid gap-2 mb-2" style={{ gridTemplateColumns: `repeat(${plots[group].length}, minmax(0, 1fr))` }}>
              {plots[group].map((plot) => (
                <CurveCanvas key={plot.curve.label} curve={plot.curve} series={plot.series} readout={plot.readout}
                  accent={plot.series[0]?.color ?? ''} get={noMarkerValue} />
              ))}
            </div>
            <div className="flex flex-wrap items-end gap-3">
              {keys.map((key) => {
                const p = miniTone303Param(key);
                if (!p) return null;
                const value = merged[key] ?? p.def;
                if (key === 'wave') {
                  return (
                    <div key={key} className="flex flex-col gap-1">
                      <span className="text-[10px] font-mono text-text-muted">{p.label}</span>
                      <CustomSelect value={String(Math.round(value))} className={SELECT_CLASS}
                        onChange={(v) => updateParam(key, Number(v))} options={WAVE_OPTIONS} />
                    </div>
                  );
                }
                if (key === 'legato') {
                  return <Toggle key={key} label={p.label} value={value >= 0.5} onChange={(on) => updateParam(key, on ? 1 : 0)} />;
                }
                return (
                  <Knob key={key} value={value} min={p.lo} max={p.hi} step={1}
                    onChange={(v) => updateParam(key, Math.round(v))}
                    label={p.label} paramKey={`miniTone303.${key}`} formatValue={(v) => miniTone303ValueText(key, v)} />
                );
              })}
            </div>
          </ParamSection>
        ))}
      </div>
      <SilverStickers surface="minitone303" />
    </div>
  );
};

export default MiniTone303Controls;
