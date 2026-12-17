/**
 * KWasubControls.tsx - K-WASUB Bass: factory preset loader and every engine parameter.
 * Names ("Section: Name"), ranges, defaults and value labels come from KWasub.wasm at runtime
 * (src/engine/kwasub/kwasubWasm.ts); the sections are read from the names, in the engine's enum order.
 */

import React, { useRef, useEffect, useCallback, useState } from 'react';
import { DEFAULT_KWASUB, type KWasubConfig } from '@/engine/kwasub/kwasubParams';
import { loadKWasubWasmData, type KWasubWasmData } from '@/engine/kwasub/kwasubWasm';
import { Knob } from '@components/controls/Knob';
import { Toggle } from '@components/controls/Toggle';
import { CustomSelect } from '@components/common/CustomSelect';
import { ParamSection } from '../shared/ParamSection';

export interface KWasubControlsProps {
  config: Partial<KWasubConfig>;
  onChange: (updates: Partial<KWasubConfig>) => void;
}

const SELECT_CLASS = 'bg-dark-bgTertiary border border-dark-borderLight rounded text-text-primary font-mono text-xs px-2 py-1';

/** "Filter: Cutoff" -> ["Filter", "Cutoff"]; names without a section ("Phaser Rate") group by their first word */
const splitName = (name: string): [string, string] => {
  const colon = name.indexOf(': ');
  if (colon > 0) return [name.slice(0, colon), name.slice(colon + 2)];
  const space = name.indexOf(' ');
  return space > 0 ? [name.slice(0, space), name.slice(space + 1)] : [name, name];
};

export const KWasubControls: React.FC<KWasubControlsProps> = ({ config, onChange }) => {
  const configRef = useRef(config);
  useEffect(() => { configRef.current = config; }, [config]);

  const [data, setData] = useState<KWasubWasmData | null>(null);
  useEffect(() => {
    let live = true;
    loadKWasubWasmData()
      .then(d => { if (live) setData(d); })
      .catch(err => console.error('K-WASUB parameter table failed to load:', err));
    return () => { live = false; };
  }, []);

  const dataRef = useRef(data);
  useEffect(() => { dataRef.current = data; }, [data]);

  const updateParam = useCallback((index: number, value: number) => {
    const d = dataRef.current;
    if (!d) return;
    const cur = configRef.current.params ?? [];
    const base = d.presets[configRef.current.preset ?? DEFAULT_KWASUB.preset]?.params;
    const params = d.params.map((p, i) => cur[i] ?? base?.[i] ?? p.def);
    params[index] = Math.round(value);
    onChange({ ...configRef.current, params });
  }, [onChange]);

  const loadPreset = useCallback((v: string) => {
    const preset = dataRef.current?.presets[Number(v)];
    if (preset) onChange({ ...configRef.current, preset: Number(v), params: [...preset.params] });
  }, [onChange]);

  // Sections in first-seen order (the engine's enum order)
  const sectionMap = new Map<string, number[]>();
  data?.params.forEach((p, i) => {
    const [section] = splitName(p.name);
    sectionMap.set(section, [...(sectionMap.get(section) ?? []), i]);
  });
  const sections = [...sectionMap];

  const presetIndex = config.preset ?? DEFAULT_KWASUB.preset;
  const params = config.params ?? DEFAULT_KWASUB.params;

  const control = (index: number) => {
    if (!data) return null;
    const def = data.params[index];
    const label = splitName(def.name)[1];
    const value = params[index] ?? data.presets[presetIndex]?.params[index] ?? def.def;
    if (def.choices && def.choices.length === 2 && def.choices[0].toUpperCase() === 'OFF') {
      return (
        <Toggle key={index} label={label} value={value !== def.min} onChange={(on) => updateParam(index, on ? def.max : def.min)} size="sm" />
      );
    }
    if (def.choices) {
      return (
        <div key={index} className="flex flex-col gap-1 min-w-[120px]">
          <span className="text-[10px] font-mono text-text-muted">{label}</span>
          <CustomSelect
            value={String(value)}
            onChange={(v) => updateParam(index, Number(v))}
            options={def.choices.map((text, k) => ({ value: String(def.min + k), label: text }))}
            className={SELECT_CLASS}
          />
        </div>
      );
    }
    return (
      <Knob
        key={index}
        value={value}
        min={def.min}
        max={def.max}
        defaultValue={def.def}
        bipolar={def.min < 0}
        onChange={(v) => updateParam(index, v)}
        label={label}
        paramKey={`kwasub.${index}`}
        formatValue={(v) => data.paramText(index, Math.round(v))}
      />
    );
  };

  return (
    <div className="p-4 space-y-4 text-xs">
      <div className="flex flex-wrap items-end gap-4">
        <div className="flex flex-col gap-1 min-w-[240px]">
          <span className="text-[10px] font-mono text-text-muted">Preset</span>
          <CustomSelect
            value={data ? String(presetIndex) : ''}
            onChange={loadPreset}
            options={(data?.presets ?? []).map((p, i) => ({ value: String(i), label: `${i + 1}. ${p.name}` }))}
            placeholder={data ? 'Choose a preset' : 'Loading presets'}
            className={SELECT_CLASS}
            disabled={!data}
          />
        </div>
        <span className="text-[9px] font-mono text-text-muted">
          K-WASUB by guizmoh, after KAWA by Omnipotard; platform by Leo Kuroshita / Hugelton Instruments; GPL-3.0
        </span>
      </div>
      {data && (
        <div className="grid gap-4" style={{ gridTemplateColumns: 'repeat(auto-fill, minmax(320px, 1fr))' }}>
          {sections.map(([title, indices]) => (
            <ParamSection key={title} title={title} className="break-inside-avoid mb-3">
              <div className="flex flex-wrap items-end gap-3">{indices.map(control)}</div>
            </ParamSection>
          ))}
        </div>
      )}
    </div>
  );
};
