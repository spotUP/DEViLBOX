/**
 * Fm1AmbControls.tsx - AMB-1 Ambient Machine: transport, piece loader and every engine parameter.
 * Names, ranges, defaults and value labels come from Fm1Amb.wasm at runtime (src/engine/fm1amb/fm1ambWasm.ts).
 * Sections are index ranges in amb.h's enum order (FM1AMB_SECTIONS). The transport buttons reach every live
 * instance of this instrument through ToneEngine.instancesOf.
 */

import React, { useRef, useEffect, useCallback, useState } from 'react';
import { DEFAULT_FM1AMB, FM1AMB_SECTIONS, type Fm1AmbConfig, type Fm1AmbTransport } from '@/engine/fm1amb/fm1ambParams';
import { loadFm1AmbWasmData, type Fm1AmbWasmData } from '@/engine/fm1amb/fm1ambWasm';
import { Fm1AmbSynth } from '@/engine/fm1amb/Fm1AmbSynth';
import { getToneEngine } from '@engine/ToneEngine';
import { Knob } from '@components/controls/Knob';
import { Toggle } from '@components/controls/Toggle';
import { CustomSelect } from '@components/common/CustomSelect';
import { Button } from '@components/ui/Button';
import { resolveColor } from '@components/ui/controlColor';
import { CurveCanvas } from '../curves/CurveCanvas';
import { fm1ambPlots } from '../curves/fm1ambCurves';

export interface Fm1AmbControlsProps {
  config: Partial<Fm1AmbConfig>;
  onChange: (updates: Partial<Fm1AmbConfig>) => void;
  /** The instrument the transport buttons drive; without it they are hidden */
  instrumentId?: number;
}

const PLOT_HUES = ['cyan', 'amber'] as const;
const noMarkerValue = () => 0;
const SELECT_CLASS = 'bg-dark-bgTertiary border border-dark-borderLight rounded text-text-primary font-mono text-xs px-2 py-1';

export const Fm1AmbControls: React.FC<Fm1AmbControlsProps> = ({ config, onChange, instrumentId }) => {
  const configRef = useRef(config);
  useEffect(() => { configRef.current = config; }, [config]);

  const [data, setData] = useState<Fm1AmbWasmData | null>(null);
  useEffect(() => {
    let live = true;
    loadFm1AmbWasmData()
      .then(d => { if (live) setData(d); })
      .catch(err => console.error('AMB-1 parameter table failed to load:', err));
    return () => { live = false; };
  }, []);

  const dataRef = useRef(data);
  useEffect(() => { dataRef.current = data; }, [data]);

  const [playing, setPlaying] = useState(false);
  const [frozen, setFrozen] = useState(false);

  const transport = useCallback((action: Fm1AmbTransport, on = true) => {
    if (instrumentId === undefined) return;
    for (const s of getToneEngine().instancesOf(instrumentId)) if (s instanceof Fm1AmbSynth) s.transport(action, on);
  }, [instrumentId]);

  const updateParam = useCallback((index: number, value: number) => {
    const d = dataRef.current;
    if (!d) return;
    const cur = configRef.current.params ?? [];
    const params = d.params.map((p, i) => cur[i] ?? p.def);
    params[index] = Math.round(value);
    onChange({ ...configRef.current, params });
  }, [onChange]);

  const loadPiece = useCallback((v: string) => {
    const piece = dataRef.current?.pieces[Number(v)];
    if (piece) onChange({ ...configRef.current, params: [...piece.params] });
  }, [onChange]);

  const setFollowBpm = useCallback((on: boolean) => {
    onChange({ ...configRef.current, followBpm: on });
  }, [onChange]);

  const params = config.params ?? DEFAULT_FM1AMB.params;
  const plots = data
    ? fm1ambPlots((i) => params[i] ?? data.params[i]?.def ?? 0, PLOT_HUES.map((hue) => resolveColor(`var(--hue-${hue})`)))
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
        paramKey={`fm1amb.${index}`}
        formatValue={(v) => data.paramText(index, Math.round(v))}
      />
    );
  };

  return (
    <div className="p-4 space-y-4 text-xs">
      <div className="flex flex-wrap items-end gap-4">
        {instrumentId !== undefined && (
          <div className="flex flex-wrap items-center gap-2">
            <Button variant={playing ? 'primary' : 'default'} size="sm" onClick={() => { transport('play', !playing); setPlaying(!playing); }}>
              {playing ? 'Stop' : 'Play'}
            </Button>
            <Button variant="default" size="sm" onClick={() => transport('next')}>Next</Button>
            <Button variant={frozen ? 'primary' : 'default'} size="sm" onClick={() => { transport('freeze', !frozen); setFrozen(!frozen); }}>
              {frozen ? 'Unfreeze' : 'Freeze'}
            </Button>
            <Button variant="default" size="sm" onClick={() => transport('seed')}>Seed</Button>
            <Button variant="default" size="sm" onClick={() => transport('regrow')}>Regrow</Button>
            <Button variant="danger" size="sm" onClick={() => { transport('panic'); setPlaying(false); }}>Panic</Button>
          </div>
        )}
        <Toggle label="Follow Song Tempo" value={config.followBpm ?? DEFAULT_FM1AMB.followBpm} onChange={setFollowBpm} size="sm" />
        <div className="flex flex-col gap-1 min-w-[200px]">
          <span className="text-[10px] font-mono text-text-muted">Load Piece</span>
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
          AMB-1 Ambient Machine by Charles Vestal (fm1-amb), MPL-2.0
        </span>
      </div>
      {data && (
        <div className="grid gap-4" style={{ gridTemplateColumns: 'repeat(auto-fill, minmax(320px, 1fr))' }}>
          {FM1AMB_SECTIONS.map(([from, to, title]) => (
            <div key={title}>
              <h3 className="text-[10px] font-mono text-text-muted mb-2 border-b border-dark-border pb-1">{title}</h3>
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
            </div>
          ))}
        </div>
      )}
    </div>
  );
};
