/**
 * AmigaHybridSongControls.tsx - the effects and settings an Amiga Hybrid song (.hyb) has once for all instruments.
 * Table: HYBRID_SONG_PARAMS. Edits: src/lib/song/amigaHybridSongEdits.ts. Title: the song's metadata; names: the instruments.
 */
import React, { useEffect, useMemo, useState } from 'react';
import {
  HYBRID_SONG_PARAMS, hybridSongMax, hybridSongPeriod, hybridSongValue, hybridSongValueText, type HybridSongGroup, type HybridSongParam,
} from '@/engine/amigahybrid/amigaHybridParams';
import { useAmigaHybridLoad, useAmigaHybridSum } from '@/engine/amigahybrid/amigaHybridCost';
import { getAmigaHybridWasm, type AmigaHybridWasmModule } from '@/lib/import/formats/amigaHybridWasm';
import { readHybridSong, setHybridSongValue } from '@/lib/song/amigaHybridSongEdits';
import { useFormatStore } from '@stores/useFormatStore';
import { Knob } from '@components/controls/Knob';
import { Toggle } from '@components/controls/Toggle';
import { CustomSelect } from '@components/common/CustomSelect';
import { CurveCanvas } from '../curves/CurveCanvas';
import { hybridSongPlots, type HybridPlot } from '../curves/amigaHybridCurves';
import { PARAM_LABEL, ParamSection } from '../shared/ParamSection';

const noMarkerValue = () => 0;

export const HybridPlotRow: React.FC<{ plots?: HybridPlot[] }> = ({ plots }) => plots ? (
  <div className="grid gap-2" style={{ gridTemplateColumns: `repeat(${plots.length}, minmax(0, 1fr))` }}>
    {plots.map((plot) => (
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
) : null;

export const HybridSelect: React.FC<{
  label: string; value: number; options: ReadonlyArray<{ value: number; label: string }>; onChange: (value: number) => void;
}> = ({ label, value, options, onChange }) => (
  <div className="flex flex-col gap-1 min-w-[110px]">
    <span className={PARAM_LABEL}>{label}</span>
    <CustomSelect
      value={String(value)}
      onChange={(v) => onChange(Number(v))}
      options={options.map((o) => ({ value: String(o.value), label: o.label }))}
      className="bg-dark-bgTertiary border border-dark-borderLight rounded text-text-primary font-mono text-xs px-2 py-1"
    />
  </div>
);

const SECTIONS: ReadonlyArray<{ group: HybridSongGroup; title: string }> = [
  { group: 'delay1', title: 'Delay 1' },
  { group: 'delay2', title: 'Delay 2' },
  { group: 'reverb', title: 'Reverb' },
  { group: 'chorus', title: 'Chorus' },
  { group: 'ducking', title: 'Ducking' },
  { group: 'notDucked', title: 'Tracks That Do Not Duck' },
  { group: 'compressor', title: 'Compressor' },
  { group: 'output', title: 'Output' },
  { group: 'song', title: 'Song' },
];

const percentText = (percent: number | null): string => (percent === null ? '-' : `${percent.toFixed(1)} %`);

const ProcessorLoad: React.FC = () => {
  const percent = useAmigaHybridLoad((s) => s.percent);
  const rows = [['Calculated', percent], ['Calculated, times 1.5', percent === null ? null : percent * 1.5]] as const;
  return (
    <ParamSection title="Processor Load">
      {rows.map(([label, value]) => (
        <div key={label} className="flex items-center justify-between">
          <span className={PARAM_LABEL}>{label}</span>
          <span className={`font-mono text-xs ${value !== null && value > 100 ? 'text-accent-error' : 'text-text-primary'}`}>{percentText(value)}</span>
        </div>
      ))}
      <p className="text-[10px] text-text-muted">Share of a 68060 at 50 MHz while the song plays. Calculated from instruction timings, not measured.</p>
    </ParamSection>
  );
};

/** Changes when the player holds a new sum, every 256 blocks (about five seconds), so it can be read while the song plays. */
const OutputChecksum: React.FC = () => {
  const held = useAmigaHybridSum((s) => s.held);
  const shown = held && held.comparable && held.block > 0;
  const rows = [
    ['Block', shown ? String(held.block).padStart(6, '0') : '-'],
    ['Checksum', shown ? held.sum.toString(16).toUpperCase().padStart(8, '0') : '-'],
  ] as const;
  return (
    <ParamSection title="Output Checksum">
      {rows.map(([label, value]) => (
        <div key={label} className="flex items-center justify-between">
          <span className={PARAM_LABEL}>{label}</span>
          <span className="font-mono text-xs text-text-primary">{value}</span>
        </div>
      ))}
      <p className={`text-[10px] ${held && !held.comparable ? 'text-accent-warning' : 'text-text-muted'}`}>
        {!held ? 'Play the song from its start to see the checksum of its sound.'
          : !held.comparable ? 'No checksum: a track was muted, a key was played, the song was edited or it did not play from its start. Play it from the start again.'
            : held.block === 0 ? 'The first checksum comes at block 256, about five seconds after the start.'
              : 'Calculated over every byte of sound from the start of the song up to this block. The Amiga disk of this song shows the same checksum at the same block.'}
      </p>
    </ParamSection>
  );
};

export const AmigaHybridSongControls: React.FC<{ colors: readonly string[] }> = ({ colors }) => {
  const file = useFormatStore((s) => s.amigaHybridFileData);
  const [wasm, setWasm] = useState<{ m: AmigaHybridWasmModule } | null>(null);
  const [error, setError] = useState('');
  const open = !!file;
  useEffect(() => {
    if (!open) return;
    let mounted = true;
    getAmigaHybridWasm().then((m) => { if (mounted) setWasm({ m }); }, (err: unknown) => { if (mounted) setError(String(err)); });
    return () => { mounted = false; };
  }, [open]);
  const blocks = useMemo(() => (wasm && file ? readHybridSong(wasm.m, file) : null), [wasm, file]);
  if (open && error) return <p className="text-[11px] text-accent-error">The song settings could not be read: {error}</p>;
  if (!blocks) return null;

  const period = hybridSongPeriod(blocks);
  const plots = hybridSongPlots(blocks, colors);
  const set = (def: HybridSongParam, value: number): void => {
    setHybridSongValue(def, value).catch((err: unknown) => console.error('[AmigaHybridSongControls] the edit was not made:', err));
  };
  const control = (def: HybridSongParam): React.ReactNode => {
    const value = hybridSongValue(blocks, def);
    if (def.bit !== undefined || def.toggle) return <Toggle key={def.key} label={def.label} value={value === 1} onChange={(on) => set(def, on ? 1 : 0)} />;
    if (def.options) return <HybridSelect key={def.key} label={def.label} value={value} options={def.options} onChange={(v) => set(def, v)} />;
    return (
      <Knob
        key={def.key}
        value={value}
        min={def.min}
        max={Math.max(def.min + 1, hybridSongMax(blocks, def))}
        step={1}
        defaultValue={def.def}
        bipolar={def.min < 0}
        onChange={(v) => set(def, v)}
        label={def.label}
        paramKey={`amigaHybrid.${def.key}`}
        formatValue={(v) => hybridSongValueText(def, v, period)}
      />
    );
  };

  return (
    <>
      <span className="block text-[11px] text-text-secondary">Song effects and settings, shared by all instruments</span>
      <div className="grid gap-4" style={{ gridTemplateColumns: 'repeat(auto-fill, minmax(320px, 1fr))' }}>
        {SECTIONS.map(({ group, title }) => (
          <ParamSection key={group} title={title}>
            <HybridPlotRow plots={plots[group]} />
            <div className="flex flex-wrap items-end gap-3">{HYBRID_SONG_PARAMS.filter((def) => def.group === group).map(control)}</div>
          </ParamSection>
        ))}
        <ProcessorLoad />
        <OutputChecksum />
      </div>
    </>
  );
};
