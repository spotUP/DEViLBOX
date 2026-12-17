/**
 * ChordismControls.tsx - Chordism chord synth: factory presets plus every engine parameter.
 * Parameter table, groups and choice labels: src/engine/chordism/chordismParams.ts.
 * Each section's plots (chord, waveforms, stereo place, filter, envelopes, LFOs) are drawn from the same values the
 * knobs hold, by the engine's own laws: src/components/instruments/curves/chordismCurves.ts.
 */

import React, { useRef, useEffect, useCallback, useState } from 'react';
import {
  CHORDISM_PARAMS, DEFAULT_CHORDISM, type ChordismConfig, type ChordismGroup, type ChordismParamDef,
} from '@/engine/chordism/chordismParams';
import { loadChordismWasmData, type ChordismPreset } from '@/engine/chordism/chordismPresets';
import { ParamSection } from '../shared/ParamSection';
import { Knob } from '@components/controls/Knob';
import { Toggle } from '@components/controls/Toggle';
import { CustomSelect } from '@components/common/CustomSelect';
import { resolveColor } from '@components/ui/controlColor';
import { CurveCanvas } from '../curves/CurveCanvas';
import { chordismPlots } from '../curves/chordismCurves';

export interface ChordismControlsProps {
  config: Partial<ChordismConfig>;
  onChange: (updates: Partial<ChordismConfig>) => void;
}

const SECTIONS: { title: string; groups: ChordismGroup[] }[] = [
  { title: 'Chord and Scale', groups: ['chord'] },
  { title: 'Chord Map (Map tuning: chord per scale note)', groups: ['chordMap'] },
  { title: 'Oscillators', groups: ['oscillators'] },
  { title: 'Frequency Modulation', groups: ['fm'] },
  { title: 'Morph and Pan Morph', groups: ['morph'] },
  { title: 'Shape LFO', groups: ['shapeLfo'] },
  { title: 'Morph LFO', groups: ['morphLfo'] },
  { title: 'Pan Morph LFO', groups: ['panMorphLfo'] },
  { title: 'Vibrato', groups: ['vibrato'] },
  { title: 'Sweep', groups: ['sweep'] },
  { title: 'Glide', groups: ['glide'] },
  { title: 'Filter', groups: ['filter'] },
  { title: 'Filter Envelope', groups: ['filterEnvelope'] },
  { title: 'Filter LFO', groups: ['filterLfo'] },
  { title: 'Amplifier', groups: ['amp'] },
  { title: 'Tremolo', groups: ['tremolo'] },
  { title: 'Lo-Fi', groups: ['lofi'] },
  { title: 'Delay', groups: ['delay'] },
  { title: 'Reverb', groups: ['reverb'] },
  { title: 'Arpeggiator', groups: ['arpeggiator'] },
  { title: 'Control Source', groups: ['control'] },
];

const INDEXED = CHORDISM_PARAMS.map((def, index) => ({ def, index }));
const INDEX_OF = new Map(CHORDISM_PARAMS.map((def, index) => [def.key, index]));
/** The four voices' colours: theme hues (decorative voice palette). */
const VOICE_HUES = ['cyan', 'violet', 'amber', 'pink'] as const;
const noMarkerValue = () => 0;
const SELECT_CLASS = 'bg-dark-bgTertiary border border-dark-borderLight rounded text-text-primary font-mono text-xs px-2 py-1';

const formatFor = (d: ChordismParamDef) => (v: number): string => {
  if (d.max === 10000) return `${Math.round(v / 100)}%`;
  const n = Math.round(v);
  return d.min < 0 && n > 0 ? `+${n}` : String(n);
};

const isOnOff = (d: ChordismParamDef) => d.choices?.length === 2 && d.choices[0] === 'Off';

export const ChordismControls: React.FC<ChordismControlsProps> = ({ config, onChange }) => {
  const configRef = useRef(config);
  useEffect(() => { configRef.current = config; }, [config]);

  const [presets, setPresets] = useState<ChordismPreset[]>([]);
  useEffect(() => {
    let live = true;
    loadChordismWasmData()
      .then(d => { if (live) setPresets(d.presets); })
      .catch(err => console.error('Chordism presets failed to load:', err));
    return () => { live = false; };
  }, []);

  const updateParam = useCallback((index: number, value: number) => {
    const cur = configRef.current.params ?? DEFAULT_CHORDISM.params;
    const params = [...cur];
    params[index] = Math.round(value);
    onChange({ ...configRef.current, params });
  }, [onChange]);

  const loadPreset = useCallback((value: string) => {
    const i = Number(value);
    const preset = presets[i];
    if (preset) onChange({ ...configRef.current, params: [...preset.values], preset: i });
  }, [presets, onChange]);

  const params = config.params ?? DEFAULT_CHORDISM.params;
  const valueAt = (i: number) => params[i] ?? CHORDISM_PARAMS[i].def;

  const plots = chordismPlots(
    (key) => valueAt(INDEX_OF.get(key) ?? 0),
    VOICE_HUES.map((hue) => resolveColor(`var(--hue-${hue})`)),
  );

  const control = ({ def, index }: { def: ChordismParamDef; index: number }) => {
    const value = valueAt(index);
    if (def.voiceMask) {
      return (
        <div key={def.key} className="flex flex-col gap-1">
          <span className="text-[10px] font-mono text-text-muted">{def.label}</span>
          <div className="flex gap-2">
            {[0, 1, 2, 3].map(bit => (
              <Toggle
                key={bit}
                label={`Voice ${bit + 1}`}
                value={(value & (1 << bit)) !== 0}
                onChange={(on) => updateParam(index, on ? value | (1 << bit) : value & ~(1 << bit))}
                size="sm"
              />
            ))}
          </div>
        </div>
      );
    }
    if (def.choices && isOnOff(def)) {
      return (
        <Toggle key={def.key} label={def.label} value={value !== 0} onChange={(on) => updateParam(index, on ? 1 : 0)} size="sm" />
      );
    }
    if (def.choices) {
      return (
        <div key={def.key} className="flex flex-col gap-1 min-w-[120px]">
          <span className="text-[10px] font-mono text-text-muted">{def.label}</span>
          <CustomSelect
            value={String(value)}
            onChange={(v) => updateParam(index, Number(v))}
            options={def.choices.map((label, i) => ({ value: String(i), label }))}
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
        defaultValue={def.def}
        bipolar={def.min < 0}
        onChange={(v) => updateParam(index, v)}
        label={def.label}
        paramKey={`chordism.${def.key}`}
        formatValue={formatFor(def)}
      />
    );
  };

  return (
    <div className="p-4 space-y-4 text-xs">
      <div className="flex flex-wrap items-end gap-4">
        <div className="flex flex-col gap-1 min-w-[200px]">
          <span className="text-[10px] font-mono text-text-muted">Factory Preset</span>
          <CustomSelect
            value={config.preset !== undefined && config.preset >= 0 ? String(config.preset) : ''}
            onChange={loadPreset}
            options={presets.map((pr, i) => ({ value: String(i), label: `${i + 1}. ${pr.name}` }))}
            placeholder={presets.length ? 'Choose a preset' : 'Loading presets'}
            className={SELECT_CLASS}
            disabled={!presets.length}
          />
        </div>
        <span className="text-[9px] font-mono text-text-muted">
          Chordism by Charles Vestal (fm1-chordism), MPL-2.0
        </span>
      </div>
      <div className="grid gap-4" style={{ gridTemplateColumns: 'repeat(auto-fill, minmax(320px, 1fr))' }}>
        {SECTIONS.map(({ title, groups }) => (
          <ParamSection key={title} title={title} className="break-inside-avoid mb-3">
            {groups.map((group) => {
              const list = plots[group];
              return list && (
                <div key={group} className="grid gap-2 mb-2" style={{ gridTemplateColumns: `repeat(${list.length}, minmax(0, 1fr))` }}>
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
              );
            })}
            <div className="flex flex-wrap items-end gap-3">
              {INDEXED.filter(({ def }) => groups.includes(def.group)).map(control)}
            </div>
          </ParamSection>
        ))}
      </div>
    </div>
  );
};
