/**
 * AmigaHybridControls.tsx - the patch of an Amiga Hybrid instrument (.hyb): sample, subtractive or acid voice.
 * Controls and ranges: src/engine/amigahybrid/amigaHybridParams.ts. The plots follow the player's own laws:
 * src/components/instruments/curves/amigaHybridCurves.ts. Control list: thoughts/shared/research/amiga-hybrid-parameter-audit-2026-12-24.md.
 */
import React, { useCallback, useEffect, useRef } from 'react';
import {
  HYBRID_PARAMS, hybridValue, hybridValueText, withHybridValue,
  type AmigaHybridConfig, type HybridGroup, type HybridKind, type HybridParam,
} from '@/engine/amigahybrid/amigaHybridParams';
import { Knob } from '@components/controls/Knob';
import { Toggle } from '@components/controls/Toggle';
import { CustomSelect } from '@components/common/CustomSelect';
import { resolveColor } from '@components/ui/controlColor';
import { CurveCanvas } from '../curves/CurveCanvas';
import { hybridPlots } from '../curves/amigaHybridCurves';
import { PARAM_LABEL, ParamSection } from '../shared/ParamSection';

export interface AmigaHybridControlsProps {
  config: AmigaHybridConfig;
  onChange: (updates: Partial<AmigaHybridConfig>) => void;
}

const KINDS: Record<HybridKind, string> = { 0: 'Sample voice', 1: 'Subtractive synth', 2: 'Acid voice', 3: 'Rendered voice' };

const SECTIONS: ReadonlyArray<{ group: HybridGroup; title: string }> = [
  { group: 'sample', title: 'Sample' },
  { group: 'oscillator1', title: 'Oscillator' },
  { group: 'oscillator2', title: 'Oscillator 2' },
  { group: 'acid', title: 'Filter' },
  { group: 'filter', title: 'Filter' },
  { group: 'filterEnvelope', title: 'Filter Envelope' },
  { group: 'amplitude', title: 'Amplitude Envelope' },
  { group: 'pitch', title: 'Pitch' },
  { group: 'lfo', title: 'LFO' },
  { group: 'drive', title: 'Drive' },
  { group: 'voice', title: 'Voice' },
  { group: 'sends', title: 'Effect Sends' },
];

const HUES = ['cyan', 'violet'] as const;
const noMarkerValue = () => 0;
const SELECT_CLASS = 'bg-dark-bgTertiary border border-dark-borderLight rounded text-text-primary font-mono text-xs px-2 py-1';

export const AmigaHybridControls: React.FC<AmigaHybridControlsProps> = ({ config, onChange }) => {
  const configRef = useRef(config);
  useEffect(() => { configRef.current = config; }, [config]);

  const setValue = useCallback((def: HybridParam, value: number) => {
    const params = withHybridValue(configRef.current.params, def, value);
    configRef.current = { ...configRef.current, params }; // a second knob before the next render starts from this one
    onChange({ params });
  }, [onChange]);

  const { kind, params, period } = config;
  const defs = HYBRID_PARAMS[kind];
  const plots = hybridPlots(config, HUES.map((hue) => resolveColor(`var(--hue-${hue})`)));

  const control = (def: HybridParam): React.ReactNode => {
    const value = hybridValue(params, def);
    if (def.bit !== undefined) return <Toggle key={def.key} label={def.label} value={value === 1} onChange={(on) => setValue(def, on ? 1 : 0)} />;
    if (def.options) {
      return (
        <div key={def.key} className="flex flex-col gap-1 min-w-[110px]">
          <span className={PARAM_LABEL}>{def.label}</span>
          <CustomSelect
            value={String(value)}
            onChange={(v) => setValue(def, Number(v))}
            options={def.options.map((label, i) => ({ value: String(i), label }))}
            className={SELECT_CLASS}
          />
        </div>
      );
    }
    return (
      <Knob
        key={def.key}
        value={value}
        min={def.min}
        max={def.max}
        step={1}
        bipolar={def.min < 0 || def.unit === 'pan'}
        defaultValue={def.def}
        onChange={(v) => setValue(def, v)}
        label={def.label}
        paramKey={`amigaHybrid.${def.key}`}
        formatValue={(v) => hybridValueText(def, v, period)}
      />
    );
  };

  return (
    <div className="p-4 space-y-4 text-xs">
      <span className="text-[11px] text-text-secondary">{KINDS[kind]}</span>
      {kind === 3 && <p className="text-[11px] text-text-muted">The player has no sound for this kind of instrument yet, so it has no controls.</p>}
      <div className="grid gap-4" style={{ gridTemplateColumns: 'repeat(auto-fill, minmax(320px, 1fr))' }}>
        {SECTIONS.map(({ group, title }) => {
          const own = defs.filter((def) => def.group === group);
          if (!own.length) return null;
          const list = plots[group];
          return (
            <ParamSection key={group} title={title}>
              {list && (
                <div className="grid gap-2" style={{ gridTemplateColumns: `repeat(${list.length}, minmax(0, 1fr))` }}>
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
              <div className="flex flex-wrap items-end gap-3">{own.map(control)}</div>
            </ParamSection>
          );
        })}
      </div>
    </div>
  );
};
