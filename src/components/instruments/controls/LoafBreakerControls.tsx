/**
 * LoafBreakerControls.tsx - LOAF BREAKER: break preset loader and every engine parameter.
 * Names, ranges, defaults and value text come from LoafBreaker.wasm at runtime (src/engine/loafbreaker/loafbreakerWasm.ts).
 */

import React, { useRef, useEffect, useCallback, useState } from 'react';
import { DEFAULT_LOAFBREAKER, LOAFBREAKER_PADS, type LoafBreakerConfig } from '@/engine/loafbreaker/loafbreakerParams';
import { loadLoafBreakerWasmData, type LoafBreakerWasmData } from '@/engine/loafbreaker/loafbreakerWasm';
import { Knob } from '@components/controls/Knob';
import { CustomSelect } from '@components/common/CustomSelect';

export interface LoafBreakerControlsProps {
  config: Partial<LoafBreakerConfig>;
  onChange: (updates: Partial<LoafBreakerConfig>) => void;
}

const SELECT_CLASS = 'bg-dark-bgTertiary border border-dark-borderLight rounded text-text-primary font-mono text-xs px-2 py-1';
const BREAK_PARAM = 0;

export const LoafBreakerControls: React.FC<LoafBreakerControlsProps> = ({ config, onChange }) => {
  const configRef = useRef(config);
  useEffect(() => { configRef.current = config; }, [config]);

  const [data, setData] = useState<LoafBreakerWasmData | null>(null);
  useEffect(() => {
    let live = true;
    loadLoafBreakerWasmData()
      .then(d => { if (live) setData(d); })
      .catch(err => console.error('LOAF BREAKER parameter table failed to load:', err));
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

  const loadPreset = useCallback((v: string) => {
    const preset = dataRef.current?.presets[Number(v)];
    if (preset) onChange({ ...configRef.current, params: [...preset.params] });
  }, [onChange]);

  const params = config.params ?? DEFAULT_LOAFBREAKER.params;

  return (
    <div className="p-4 space-y-4 text-xs">
      <div className="flex flex-wrap items-end gap-4">
        <div className="flex flex-col gap-1 min-w-[200px]">
          <span className="text-[10px] font-mono text-text-muted">Load Break Preset</span>
          <CustomSelect
            value=""
            onChange={loadPreset}
            options={(data?.presets ?? []).map((p, i) => ({ value: String(i), label: `${i + 1}. ${p.name}` }))}
            placeholder={data ? 'Choose a break' : 'Loading breaks'}
            className={SELECT_CLASS}
            disabled={!data}
          />
        </div>
        <span className="text-[9px] font-mono text-text-muted">
          LOAF BREAKER by FLEXOR-R, based on CHOPPAH by profikid; MPL-2.0. Amen breaks by Dmitriy &quot;Cyberworm&quot; Vasilyev, royalty free
        </span>
      </div>
      {data && (
        <div className="flex flex-wrap items-end gap-3">
          {data.params.map((def, index) => {
            const value = params[index] ?? def.def;
            if (index === BREAK_PARAM) {
              return (
                <div key={index} className="flex flex-col gap-1 min-w-[140px]">
                  <span className="text-[10px] font-mono text-text-muted">{def.name}</span>
                  <CustomSelect
                    value={String(value)}
                    onChange={(v) => updateParam(index, Number(v))}
                    options={data.presets.map((p, b) => ({ value: String(b), label: p.name }))}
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
                paramKey={`loafbreaker.${index}`}
                formatValue={(v) => data.paramText(index, Math.round(v))}
              />
            );
          })}
        </div>
      )}
      <div className="text-[10px] font-mono text-text-muted space-y-1">
        <div>Hold C-3 to play the loop. C-4 to D#-5 play slices 1 to 16.</div>
        <div>Hold C-2 to A#-2 for the pads: {LOAFBREAKER_PADS.join(', ')}.</div>
      </div>
    </div>
  );
};
