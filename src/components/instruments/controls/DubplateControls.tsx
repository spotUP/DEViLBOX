/**
 * DubplateControls.tsx - DUBPLATE: voice, piece loader and every engine parameter.
 * Names, ranges, defaults and value labels come from Dubplate.wasm at runtime (src/engine/dubplate/dubplateWasm.ts).
 * The engine's table has no group field, so the sections below are index ranges that follow the enum order in
 * dubplate-wasm/upstream/amb.h.
 */

import React, { useRef, useEffect, useCallback, useState } from 'react';
import { DEFAULT_DUBPLATE, DUBPLATE_SECTIONS, DUBPLATE_VOICES, type DubplateConfig } from '@/engine/dubplate/dubplateParams';
import { loadDubplateWasmData, type DubplateWasmData } from '@/engine/dubplate/dubplateWasm';
import { ParamSection } from '../shared/ParamSection';
import { Knob } from '@components/controls/Knob';
import { Toggle } from '@components/controls/Toggle';
import { CustomSelect } from '@components/common/CustomSelect';

export interface DubplateControlsProps {
  config: Partial<DubplateConfig>;
  onChange: (updates: Partial<DubplateConfig>) => void;
}

const SELECT_CLASS = 'bg-dark-bgTertiary border border-dark-borderLight rounded text-text-primary font-mono text-xs px-2 py-1';

export const DubplateControls: React.FC<DubplateControlsProps> = ({ config, onChange }) => {
  const configRef = useRef(config);
  useEffect(() => { configRef.current = config; }, [config]);

  const [data, setData] = useState<DubplateWasmData | null>(null);
  useEffect(() => {
    let live = true;
    loadDubplateWasmData()
      .then(d => { if (live) setData(d); })
      .catch(err => console.error('DUBPLATE parameter table failed to load:', err));
    return () => { live = false; };
  }, []);

  const dataRef = useRef(data);
  useEffect(() => { dataRef.current = data; }, [data]);

  const updateParam = useCallback((index: number, value: number) => {
    const d = dataRef.current;
    if (!d) return;
    const cur = configRef.current.params ?? [];
    const params = d.params.map((p, i) => cur[i] ?? p.def);
    params[index] = Math.round(value);
    onChange({ ...configRef.current, params });
  }, [onChange]);

  const setVoice = useCallback((v: string) => {
    onChange({ ...configRef.current, voice: Number(v) });
  }, [onChange]);

  const loadPiece = useCallback((v: string) => {
    const piece = dataRef.current?.pieces[Number(v)];
    if (piece) onChange({ ...configRef.current, params: [...piece.params], pool: piece.pool });
  }, [onChange]);

  const params = config.params ?? DEFAULT_DUBPLATE.params;

  const control = (index: number) => {
    if (!data) return null;
    const def = data.params[index];
    const value = params[index] ?? def.def;
    if (def.choices && def.choices.length === 2 && def.choices[0] === 'Off') {
      return (
        <Toggle key={index} label={def.name} value={value !== def.min} onChange={(on) => updateParam(index, on ? def.max : def.min)} size="sm" />
      );
    }
    if (def.choices) {
      return (
        <div key={index} className="flex flex-col gap-1 min-w-[120px]">
          <span className="text-[10px] font-mono text-text-muted">{def.name}</span>
          <CustomSelect
            value={String(value)}
            onChange={(v) => updateParam(index, Number(v))}
            options={def.choices.map((label, k) => ({ value: String(def.min + k), label }))}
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
        label={def.name}
        paramKey={`dubplate.${index}`}
        formatValue={(v) => data.paramText(index, Math.round(v))}
      />
    );
  };

  return (
    <div className="p-4 space-y-4 text-xs">
      <div className="flex flex-wrap items-end gap-4">
        <div className="flex flex-col gap-1 min-w-[160px]">
          <span className="text-[10px] font-mono text-text-muted">Voice</span>
          <CustomSelect
            value={String(config.voice ?? DEFAULT_DUBPLATE.voice)}
            onChange={setVoice}
            options={DUBPLATE_VOICES.map((label, i) => ({ value: String(i), label }))}
            className={SELECT_CLASS}
          />
        </div>
        <div className="flex flex-col gap-1 min-w-[200px]">
          <span className="text-[10px] font-mono text-text-muted">Load Piece Sound</span>
          <CustomSelect
            value=""
            onChange={loadPiece}
            options={(data?.pieces ?? []).map((p, i) => ({ value: String(i), label: `${i + 1}. ${p.name}` }))}
            placeholder={data ? 'Choose a piece' : 'Loading pieces'}
            className={SELECT_CLASS}
            disabled={!data}
          />
        </div>
        <span className="text-[9px] font-mono text-text-muted">
          DUBPLATE by Kyle Werle, after DARK-1, PERF-1, HYP-1 and AMB-1 (Charles Vestal); FM by Kerem Kilic; GPL-3.0
        </span>
      </div>
      {data && (
        <div className="grid gap-4" style={{ gridTemplateColumns: 'repeat(auto-fill, minmax(320px, 1fr))' }}>
          {DUBPLATE_SECTIONS.map(([from, to, title]) => (
            <ParamSection key={title} title={title} className="break-inside-avoid mb-3">
              <div className="flex flex-wrap items-end gap-3">
                {Array.from({ length: Math.min(to, data.params.length) - from }, (_, k) => control(from + k))}
              </div>
            </ParamSection>
          ))}
        </div>
      )}
    </div>
  );
};
