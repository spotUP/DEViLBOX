/**
 * AmigaHybridControls.tsx - the patch of an Amiga Hybrid instrument (.hyb): sample, subtractive or acid voice.
 * Controls and ranges: src/engine/amigahybrid/amigaHybridParams.ts. The plots follow the player's own laws:
 * src/components/instruments/curves/amigaHybridCurves.ts. Control list: thoughts/shared/research/amiga-hybrid-parameter-audit-2026-12-24.md.
 */
import React, { useCallback, useEffect, useRef } from 'react';
import {
  HYBRID_FIRST_WAVETABLE, HYBRID_PARAMS, hybridUnisonOff, hybridValue, hybridValueText, withHybridFreezeValue, withHybridValue,
  type AmigaHybridConfig, type HybridFreezeParam, type HybridFrozen, type HybridGroup, type HybridKind, type HybridParam,
} from '@/engine/amigahybrid/amigaHybridParams';
import { Knob } from '@components/controls/Knob';
import { Toggle } from '@components/controls/Toggle';
import { resolveColor } from '@components/ui/controlColor';
import { hybridPlots } from '../curves/amigaHybridCurves';
import { ParamSection } from '../shared/ParamSection';
import { AmigaHybridFreezeControls } from './AmigaHybridFreezeControls';
import { AmigaHybridSampleControls } from './AmigaHybridSampleControls';
import { AmigaHybridSongControls, HybridPlotRow, HybridSelect } from './AmigaHybridSongControls';
import { AmigaHybridWaveControls, useHybridWavetables } from './AmigaHybridWaveControls';

export interface AmigaHybridControlsProps {
  config: AmigaHybridConfig;
  onChange: (updates: Partial<AmigaHybridConfig>) => void;
}

const KINDS: Record<HybridKind, string> = { 0: 'Sample voice', 1: 'Subtractive synth', 2: 'Acid voice', 3: 'Subtractive synth, frozen' };

const SECTIONS: ReadonlyArray<{ group: HybridGroup; title: string }> = [
  { group: 'sample', title: 'Sample' },
  { group: 'oscillator1', title: 'Oscillator' },
  { group: 'wavetable', title: 'Wavetable Position' },
  { group: 'oscillator2', title: 'Oscillator 2' },
  { group: 'phaseModulation', title: 'Phase Modulation' },
  { group: 'unison', title: 'Unison' },
  { group: 'acid', title: 'Filter' },
  { group: 'filter', title: 'Filter' },
  { group: 'filterEnvelope', title: 'Filter Envelope' },
  { group: 'vowel', title: 'Vowel Filter' },
  { group: 'amplitude', title: 'Amplitude Envelope' },
  { group: 'pitch', title: 'Pitch' },
  { group: 'lfo', title: 'LFO' },
  { group: 'drive', title: 'Drive' },
  { group: 'voice', title: 'Voice' },
  { group: 'sends', title: 'Effect Sends' },
];

const HUES = ['cyan', 'violet'] as const;

export const AmigaHybridControls: React.FC<AmigaHybridControlsProps> = ({ config, onChange }) => {
  const configRef = useRef(config);
  useEffect(() => { configRef.current = config; }, [config]);

  const setValue = useCallback((def: HybridParam, value: number) => {
    const params = withHybridValue(configRef.current.params, def, value);
    configRef.current = { ...configRef.current, params }; // a second knob before the next render starts from this one
    onChange({ params });
  }, [onChange]);

  const setFreeze = useCallback((def: HybridFreezeParam, value: number, start: HybridFrozen) => {
    configRef.current = withHybridFreezeValue(configRef.current, def, value, start);
    onChange({ kind: configRef.current.kind, frozen: configRef.current.frozen });
  }, [onChange]);

  const { kind, params, period } = config;
  const subtractive = kind === 1 || kind === 3;
  const defs = HYBRID_PARAMS[kind];
  const colors = HUES.map((hue) => resolveColor(`var(--hue-${hue})`));
  const waves = useHybridWavetables();
  const plots = hybridPlots(config, colors, waves ?? undefined);
  // A wavetable the song does not have: the player refuses the song, so the choice is named and never plays a surprise.
  const missing = waves && subtractive && params[13] >= HYBRID_FIRST_WAVETABLE + waves.length ? params[13] - HYBRID_FIRST_WAVETABLE + 1 : 0;
  const waveName = (label: string, i: number): string => (waves && subtractive && i >= HYBRID_FIRST_WAVETABLE + waves.length ? `${label} (not in this song)` : label);

  const control = (def: HybridParam): React.ReactNode => {
    const value = hybridValue(params, def);
    if (def.bit !== undefined) return <Toggle key={def.key} label={def.label} value={value === 1} onChange={(on) => setValue(def, on ? 1 : 0)} />;
    if (def.options) {
      return (
        <HybridSelect
          key={def.key}
          label={def.label}
          value={value}
          options={def.options.map((label, i) => ({ value: i, label: def.key === 'oscillator1Wave' ? waveName(label, i) : label }))}
          onChange={(v) => setValue(def, v)}
        />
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
      <div className="grid gap-4" style={{ gridTemplateColumns: 'repeat(auto-fill, minmax(320px, 1fr))' }}>
        {SECTIONS.map(({ group, title }) => {
          const own = defs.filter((def) => def.group === group);
          if (!own.length) return null;
          return (
            <ParamSection key={group} title={title}>
              <HybridPlotRow plots={plots[group]} />
              {group === 'sample' && <AmigaHybridSampleControls config={config} color={colors[0]} />}
              <div className="flex flex-wrap items-end gap-3">{own.map(control)}</div>
              {group === 'oscillator1' && missing > 0 && (
                <p className="text-[11px] text-accent-warning">Wavetable {missing} is not in this song, so this choice does not sound. Add it under Wavetables, or choose another wave.</p>
              )}
              {group === 'unison' && hybridUnisonOff(params) && <p className="text-[11px] text-text-muted">{hybridUnisonOff(params)}</p>}
            </ParamSection>
          );
        })}
        {subtractive && <AmigaHybridFreezeControls config={config} onSet={setFreeze} />}
      </div>
      <AmigaHybridWaveControls colors={colors} />
      <AmigaHybridSongControls colors={colors} />
    </div>
  );
};
