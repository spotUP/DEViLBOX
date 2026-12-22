/**
 * Bass303Controls.tsx - Bass303 acid voice (fm1-loom port by Charles Vestal, Open303 model): preset, wave and drive
 * type pickers, one knob per parameter, and per-section plots drawn by the engine's laws (curves/bass303Curves.ts).
 * Parameter order and ranges: src/engine/bass303/Bass303Synth.ts.
 */

import { SilverStickers } from '@components/mobile-mock/SilverStickers';
import React, { useRef, useEffect, useCallback } from 'react';
import type { Bass303Config } from '@/engine/bass303/Bass303Synth';
import { DEFAULT_BASS303, BASS303_WAVE_NAMES, BASS303_DRIVE_TYPE_NAMES } from '@/engine/bass303/Bass303Synth';
import { BASS303_PRESETS, bass303FromUpstream, bass303PresetIndex } from '@/engine/bass303/bass303Presets';
import { ParamSection } from '../shared/ParamSection';
import { Knob } from '@components/controls/Knob';
import { CustomSelect } from '@components/common/CustomSelect';
import { resolveColor } from '@components/ui/controlColor';
import { CurveCanvas } from '../curves/CurveCanvas';
import { bass303Plots, type Bass303Group } from '../curves/bass303Curves';
import { presetIndexOptions } from '@lib/presets/presetGroups';

export interface Bass303ControlsProps {
  config: Partial<Bass303Config>;
  onChange: (updates: Partial<Bass303Config>) => void;
}

const PRESET_OPTIONS = [{ value: '-1', label: 'Edited' }, ...presetIndexOptions(BASS303_PRESETS)];
const WAVE_OPTIONS = BASS303_WAVE_NAMES.map((n, i) => ({ value: String(i), label: n }));
const DRIVE_TYPE_OPTIONS = BASS303_DRIVE_TYPE_NAMES.map((n, i) => ({ value: String(i / 2), label: n }));
const SELECT_CLASS = 'bg-dark-bgTertiary border border-dark-borderLight rounded text-text-primary font-mono text-xs px-2 py-1';
const HUES = ['cyan', 'violet'] as const;
const noMarkerValue = () => 0;

const fmtPct = (v: number) => `${Math.round(v * 100)}%`;

type KnobKey = Exclude<keyof Bass303Config, 'wave' | 'driveType'>;
const SECTIONS: { title: string; group: Bass303Group; knobs: { key: KnobKey; label: string }[] }[] = [
  { title: 'Filter', group: 'filter', knobs: [
    { key: 'cutoff', label: 'Cutoff' }, { key: 'resonance', label: 'Resonance' },
    { key: 'envMod', label: 'Envelope Modulation' }, { key: 'lowCut', label: 'Low Cut' },
  ] },
  { title: 'Envelope', group: 'envelope', knobs: [
    { key: 'softAttack', label: 'Soft Attack' }, { key: 'decay', label: 'Decay' },
    { key: 'accentDecay', label: 'Accent Decay' }, { key: 'ampDecay', label: 'Amplitude Decay' },
  ] },
  { title: 'Engine', group: 'engine', knobs: [
    { key: 'accent', label: 'Accent' }, { key: 'slide', label: 'Slide Time' },
    { key: 'tune', label: 'Tune' }, { key: 'shaper', label: 'Square Shaper' },
  ] },
  { title: 'Drive', group: 'drive', knobs: [{ key: 'drive', label: 'Drive' }, { key: 'volume', label: 'Volume' }] },
];

export const Bass303Controls: React.FC<Bass303ControlsProps> = ({ config, onChange }) => {
  const configRef = useRef(config);
  useEffect(() => { configRef.current = config; }, [config]);

  const updateParam = useCallback((key: keyof Bass303Config, value: number) => {
    onChange({ ...configRef.current, [key]: value });
  }, [onChange]);

  const merged: Bass303Config = { ...DEFAULT_BASS303, ...config };
  const plots = bass303Plots(key => merged[key as keyof Bass303Config], HUES.map(hue => resolveColor(`var(--hue-${hue})`)));

  return (
    <div className="relative p-4 space-y-4 text-xs">
      <div className="flex flex-wrap items-end gap-4">
        <div className="flex flex-col gap-1 min-w-[180px]">
          <span className="text-[10px] font-mono text-text-muted">Preset</span>
          <CustomSelect
            value={String(bass303PresetIndex(merged))}
            onChange={(v) => { const p = BASS303_PRESETS[Number(v)]; if (p) onChange({ ...bass303FromUpstream(p), volume: merged.volume }); }}
            options={PRESET_OPTIONS}
            className={SELECT_CLASS}
          />
        </div>
        <div className="flex flex-col gap-1">
          <span className="text-[10px] font-mono text-text-muted">Wave</span>
          <CustomSelect value={String(Math.round(merged.wave))} onChange={(v) => updateParam('wave', Number(v))} options={WAVE_OPTIONS} className={SELECT_CLASS} />
        </div>
        <div className="flex flex-col gap-1">
          <span className="text-[10px] font-mono text-text-muted">Drive Type</span>
          <CustomSelect value={String(Math.round(merged.driveType * 2) / 2)} onChange={(v) => updateParam('driveType', Number(v))} options={DRIVE_TYPE_OPTIONS} className={SELECT_CLASS} />
        </div>
        <span className="text-[9px] font-mono text-text-muted">fm1-loom acid voice by Charles Vestal (MPL-2.0), after Open303</span>
      </div>
      <div className="grid gap-4" style={{ gridTemplateColumns: 'repeat(auto-fill, minmax(320px, 1fr))' }}>
        {SECTIONS.map(({ title, group, knobs }) => {
          const list = plots[group];
          return (
            <ParamSection key={group} title={title} className="break-inside-avoid mb-3">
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
              <div className="flex flex-wrap items-end gap-3">
                {knobs.map(({ key, label }) => (
                  <Knob
                    key={key}
                    value={merged[key]}
                    min={0}
                    max={1}
                    onChange={(v) => updateParam(key, v)}
                    label={label}
                    paramKey={`bass303.${key}`}
                    formatValue={fmtPct}
                  />
                ))}
              </div>
            </ParamSection>
          );
        })}
      </div>
      <SilverStickers surface="bass303" />
    </div>
  );
};

export default Bass303Controls;
