/**
 * AmigaHybridWaveControls.tsx - the wavetables of an Amiga Hybrid song (.hyb): up to 8, each a row of frames made of
 * harmonic levels. Oscillator 1 of a subtractive instrument plays them (Wave: Wavetable 1 to 8).
 * The tables live in the bytes of the song file (src/lib/song/amigaHybridSongEdits.ts). Control list: thoughts/spot/softsynth-waves/CONTROLS.md.
 */
import React, { useEffect, useMemo, useState } from 'react';
import {
  HYBRID_WAVE_GENERATORS, HYBRID_WAVE_PARAMS, HYBRID_WAVETABLES, hybridLevelText, hybridWaveValue,
  type HybridWaveParam, type HybridWavetable,
} from '@/engine/amigahybrid/amigaHybridParams';
import { getAmigaHybridWasm, readHybridWavetables, type AmigaHybridWasmModule } from '@/lib/import/formats/amigaHybridWasm';
import { setHybridWaveValue, setHybridWavetables, useHybridWaveSelection } from '@/lib/song/amigaHybridSongEdits';
import { Knob } from '@components/controls/Knob';
import { Button } from '@components/ui/Button';
import { useFormatStore } from '@stores/useFormatStore';
import { hybridWavetablePlots } from '../curves/amigaHybridCurves';
import { ParamSection } from '../shared/ParamSection';
import { HybridPlotRow, HybridSelect } from './AmigaHybridSongControls';

const NONE: HybridWavetable[] = [];

/** The wavetables of the open song; without a song: none. null until the wasm that reads the file is there. */
export function useHybridWavetables(): HybridWavetable[] | null {
  const file = useFormatStore((s) => s.amigaHybridFileData);
  const [wasm, setWasm] = useState<{ m: AmigaHybridWasmModule } | null>(null);
  const wanted = !!file;
  useEffect(() => {
    if (!wanted) return undefined;
    let mounted = true;
    getAmigaHybridWasm().then((m) => { if (mounted) setWasm({ m }); }, (err: unknown) => console.error('[AmigaHybridWaveControls]', err));
    return () => { mounted = false; };
  }, [wanted]);
  return useMemo(() => (file ? wasm && readHybridWavetables(wasm.m, new Uint8Array(file)) : NONE), [file, wasm]);
}

const numbered = (count: number, name: string): Array<{ value: number; label: string }> =>
  Array.from({ length: count }, (_, i) => ({ value: i, label: `${name} ${i + 1}` }));
const failed = (err: unknown): void => console.error('[AmigaHybridWaveControls] the edit was not made:', err);

export const AmigaHybridWaveControls: React.FC<{ colors: readonly string[] }> = ({ colors }) => {
  const open = useFormatStore((s) => !!s.amigaHybridFileData);
  const tables = useHybridWavetables();
  const selection = useHybridWaveSelection();
  if (!open || !tables) return null;

  const at = Math.min(selection.table, tables.length - 1);
  const table = tables[at];
  const frame = table ? Math.min(selection.frame, table.frames - 1) : 0;
  const harmonic = table ? Math.min(selection.harmonic, (1 << table.power) - 1) : 0;
  const select = (to: Partial<{ table: number; frame: number; harmonic: number }>): void => useHybridWaveSelection.setState({ table: at, frame, harmonic, ...to });
  const change = (next: (tables: HybridWavetable[]) => HybridWavetable[]): void => { setHybridWavetables(next).catch(failed); };
  const set = (def: HybridWaveParam, value: number): void => {
    select({});
    setHybridWaveValue(def, value).catch(failed);
  };

  const control = (def: HybridWaveParam): React.ReactNode => {
    if (!table) return null;
    const value = hybridWaveValue(table, def.key, frame, harmonic);
    if (def.options) {
      // Frames x harmonics is 2048 at most.
      const options = def.options.map((label, i) => ({ value: i, label })).filter((o) => table.frames << o.value <= 2048);
      return <HybridSelect key={def.key} label={def.label} value={value} options={options} onChange={(v) => set(def, v)} />;
    }
    return (
      <Knob
        key={def.key}
        value={value}
        min={def.min}
        max={def.key === 'wavetableFrames' ? Math.min(def.max, 2048 >> table.power) : def.max}
        step={1}
        defaultValue={def.def}
        onChange={(v) => set(def, v)}
        label={def.label}
        paramKey={`amigaHybrid.${def.key}`}
        formatValue={(v) => (def.key === 'wavetableHarmonicLevel' ? hybridLevelText(v) : String(v))}
      />
    );
  };

  return (
    <ParamSection title="Wavetables">
      {table ? <HybridPlotRow plots={hybridWavetablePlots(table, frame, harmonic, colors)} /> : (
        <p className="text-[11px] text-text-muted">This song has no wavetables. Add one, then choose it as the wave of oscillator 1 in a subtractive instrument.</p>
      )}
      <div className="flex flex-wrap items-end gap-3">
        {table && <HybridSelect label="Wavetable" value={at} options={numbered(tables.length, 'Wavetable')} onChange={(v) => select({ table: v, frame: 0, harmonic: 0 })} />}
        <Button
          variant="default"
          size="sm"
          disabled={tables.length >= HYBRID_WAVETABLES}
          onClick={() => {
            select({ table: tables.length, frame: 0, harmonic: 0 });
            change((all) => [...all, HYBRID_WAVE_GENERATORS[0].make()]);
          }}
        >
          Add Wavetable
        </Button>
        <Button variant="default" size="sm" disabled={!table} onClick={() => change((all) => all.slice(0, -1))}>Remove Last Wavetable</Button>
      </div>
      {table && (
        <>
          <div className="flex flex-wrap items-end gap-3">
            {HYBRID_WAVE_PARAMS.filter((def) => def.key !== 'wavetableHarmonicLevel').map(control)}
            <HybridSelect label="Frame" value={frame} options={numbered(table.frames, 'Frame')} onChange={(v) => select({ frame: v })} />
            <HybridSelect label="Harmonic" value={harmonic} options={numbered(1 << table.power, 'Harmonic')} onChange={(v) => select({ harmonic: v })} />
            {HYBRID_WAVE_PARAMS.filter((def) => def.key === 'wavetableHarmonicLevel').map(control)}
          </div>
          <span className="block text-[10px] text-text-secondary">Fill this wavetable with a starter shape</span>
          <div className="flex flex-wrap items-end gap-3">
            {HYBRID_WAVE_GENERATORS.map(({ label, make }) => (
              <Button key={label} variant="default" size="sm" onClick={() => change((all) => all.map((t, i) => (i === at ? make() : t)))}>{label}</Button>
            ))}
          </div>
        </>
      )}
    </ParamSection>
  );
};
