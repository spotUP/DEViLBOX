/**
 * Fm1DubControls.tsx - DUB-1 Dub Techno Machine: voice, piece loader and every engine parameter.
 * Names, ranges, defaults and value labels come from Fm1Dub.wasm at runtime (src/engine/fm1dub/fm1dubWasm.ts).
 * The engine's table has no group field, so the sections below are index ranges that follow the enum order in
 * fm1dub-wasm/upstream/amb.h. Indexes 171..225 ("Step data") are the step sequencer's memory, not a control.
 */

import React, { useRef, useEffect, useCallback, useState } from 'react';
import { DEFAULT_FM1DUB, FM1DUB_SECTIONS, FM1DUB_VOICES, type Fm1DubConfig } from '@/engine/fm1dub/fm1dubParams';
import { loadFm1DubWasmData, type Fm1DubWasmData } from '@/engine/fm1dub/fm1dubWasm';
import { ParamSection } from '../shared/ParamSection';
import { Knob } from '@components/controls/Knob';
import { Toggle } from '@components/controls/Toggle';
import { CustomSelect } from '@components/common/CustomSelect';
import { resolveColor } from '@components/ui/controlColor';
import { CurveCanvas } from '../curves/CurveCanvas';
import { fm1dubPlots } from '../curves/fm1dubCurves';

export interface Fm1DubControlsProps {
  config: Partial<Fm1DubConfig>;
  onChange: (updates: Partial<Fm1DubConfig>) => void;
}

/** The plots' two line colours: theme hues (decorative palette, as Chordism's). */
const PLOT_HUES = ['cyan', 'amber'] as const;
const noMarkerValue = () => 0;

const SELECT_CLASS = 'bg-dark-bgTertiary border border-dark-borderLight rounded text-text-primary font-mono text-xs px-2 py-1';

export const Fm1DubControls: React.FC<Fm1DubControlsProps> = ({ config, onChange }) => {
  const configRef = useRef(config);
  useEffect(() => { configRef.current = config; }, [config]);

  const [data, setData] = useState<Fm1DubWasmData | null>(null);
  useEffect(() => {
    let live = true;
    loadFm1DubWasmData()
      .then(d => { if (live) setData(d); })
      .catch(err => console.error('DUB-1 parameter table failed to load:', err));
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

  const params = config.params ?? DEFAULT_FM1DUB.params;
  const plots = data
    ? fm1dubPlots((i) => params[i] ?? data.params[i]?.def ?? 0, PLOT_HUES.map((hue) => resolveColor(`var(--hue-${hue})`)))
    : {};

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
        paramKey={`fm1dub.${index}`}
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
            value={String(config.voice ?? DEFAULT_FM1DUB.voice)}
            onChange={setVoice}
            options={FM1DUB_VOICES.map((label, i) => ({ value: String(i), label }))}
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
          DUB-1 by sbegueria (fm1-dub), fork of AMB-1 by Charles Vestal, GPL-3.0
        </span>
      </div>
      {data && (
        <div className="grid gap-4" style={{ gridTemplateColumns: 'repeat(auto-fill, minmax(320px, 1fr))' }}>
          {FM1DUB_SECTIONS.map(([from, to, title]) => (
            <ParamSection key={title} title={title} className="break-inside-avoid mb-3">
              {plots[title] && (
                <div className="grid gap-2 mb-2" style={{ gridTemplateColumns: `repeat(${plots[title].length}, minmax(0, 1fr))` }}>
                  {plots[title].map((plot) => (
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
