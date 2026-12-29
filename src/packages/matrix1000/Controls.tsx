/**
 * Controls.tsx - the editor of the Matrix-1000. Every control is generated from the parameter table, one section per part
 * of the unit, with the plot of that part above its controls; the matrix is a list of ten routes. A user's own patch or
 * bank (.syx) loads at the top.
 *
 * Reference: thoughts/shared/research/matrix1000-parameter-audit-2026-12-29.md
 */
import React, { useRef, useState } from 'react';
import { Knob } from '@components/controls/Knob';
import { Toggle } from '@components/controls/Toggle';
import { CustomSelect } from '@components/common/CustomSelect';
import { Button } from '@components/ui/Button';
import { resolveColor } from '@components/ui/controlColor';
import { ParamSection, ParamKnobCell, PARAM_LABEL } from '@components/instruments/shared/ParamSection';
import { CurveCanvas } from '@components/instruments/curves/CurveCanvas';
import type { PackageControlsProps } from '@engine/registry/SynthDescriptor';
import { matrixPlots, type MatrixPlotSection } from './curves';
import { BUS_COUNT, MATRIX_SECTION, PARAMS, at, printValue } from './machine';
import { SOURCE_URL } from './source';
import { readMatrixSysex, type MatrixPatch } from './sysex';
import { useMatrixValues } from './useMatrix';

const SECTIONS = [...new Set(PARAMS.map((p) => p.section))].filter((s) => s !== MATRIX_SECTION);
const SELECT_CLASS = 'bg-dark-bgTertiary border border-dark-borderLight rounded text-text-primary font-mono text-xs px-2 py-1';
const noMarkerValue = () => 0;

export const Matrix1000Controls: React.FC<PackageControlsProps> = ({ config, onChange }) => {
  const { values, set } = useMatrixValues(config, onChange);
  const file = useRef<HTMLInputElement>(null);
  const [bank, setBank] = useState<{ patches: MatrixPatch[]; chosen: number; error?: string }>({ patches: [], chosen: 0 });
  const plots = matrixPlots((key) => values[at(key)], ['cyan', 'amber'].map((hue) => resolveColor(`var(--hue-${hue})`)));

  // A patch holds no levers, tuning or vibrato: those rows keep their values
  const load = (patch: MatrixPatch) => onChange({ ...config, params: patch.params.map((v, i) => v ?? values[i]) });
  const open = async (chosen: File | undefined) => {
    if (!chosen) return;
    const patches = readMatrixSysex(new Uint8Array(await chosen.arrayBuffer()));
    if (patches.length === 0) { setBank({ patches, chosen: 0, error: `No Matrix-6 or Matrix-1000 patch in ${chosen.name}` }); return; }
    setBank({ patches, chosen: 0 });
    load(patches[0]);
  };

  const control = (index: number) => {
    const p = PARAMS[index];
    const value = values[index];
    if (p.choices?.length === 2 && p.choices[0] === 'Off') {
      return <Toggle key={p.key} label={p.name} value={value > 0.5} onChange={(on) => set(index, on ? 1 : 0)} />;
    }
    if (p.choices) {
      return (
        <label key={p.key} className="flex flex-col gap-1">
          <span className={PARAM_LABEL}>{p.name}</span>
          <CustomSelect
            value={String(value)} onChange={(v) => set(index, Number(v))} className={SELECT_CLASS}
            options={p.choices.map((label, i) => ({ value: String(i), label }))}
          />
        </label>
      );
    }
    return (
      <ParamKnobCell key={p.key} label={p.name}>
        <Knob
          value={value} min={p.min} max={p.max} defaultValue={p.def} size="sm" paramKey={`matrix1000.${p.key}`} bipolar={p.min < 0}
          step={p.continuous ? undefined : 1} formatValue={(v) => printValue(p, v)} onChange={(v) => set(index, p.continuous ? v : Math.round(v))}
        />
      </ParamKnobCell>
    );
  };

  return (
    <div className="flex flex-col gap-3 p-3" data-matrix1000-editor>
      <div className="flex flex-wrap items-center gap-3">
        <Button variant="default" size="sm" onClick={() => file.current?.click()}>Load SysEx File</Button>
        <input
          ref={file} type="file" accept=".syx" className="hidden" aria-label="SysEx file"
          onChange={(e) => { void open(e.target.files?.[0]); e.target.value = ''; }}
        />
        {bank.patches.length > 1 && (
          <CustomSelect
            value={String(bank.chosen)} className={SELECT_CLASS}
            onChange={(v) => { setBank({ ...bank, chosen: Number(v) }); load(bank.patches[Number(v)]); }}
            options={bank.patches.map((patch, i) => ({ value: String(i), label: `${i} ${patch.name}` }))}
          />
        )}
        {bank.error && <span role="alert" className="text-[10px] text-accent-error">{bank.error}</span>}
        <span className="text-[10px] text-text-muted">
          Matrix-1000 emulation from the{' '}
          <a className="text-accent-primary underline" href={SOURCE_URL} target="_blank" rel="noreferrer">retromulator source</a>, licence GPL-3.0.
          It runs without the firmware and without the factory sounds of the unit; your own Matrix-6 and Matrix-1000 patches load from a SysEx file.
          Not affiliated with Oberheim.
        </span>
      </div>

      <div className="grid gap-3" style={{ gridTemplateColumns: 'repeat(auto-fill, minmax(320px, 1fr))' }}>
        {SECTIONS.map((section) => {
          const plot = plots[section as MatrixPlotSection];
          return (
            <ParamSection key={section} title={section}>
              {plot && (
                <div className="mb-2" data-matrix1000-plot={section}>
                  <CurveCanvas curve={plot.curve} series={plot.series} readout={plot.readout} accent={plot.series[0].color ?? ''} get={noMarkerValue} />
                </div>
              )}
              <div className="flex flex-wrap items-end gap-3">
                {PARAMS.map((p, index) => (p.section === section ? control(index) : null))}
              </div>
            </ParamSection>
          );
        })}
      </div>
      <ParamSection title={MATRIX_SECTION}>
        <div className="grid gap-3" style={{ gridTemplateColumns: 'repeat(auto-fill, minmax(420px, 1fr))' }}>
          {Array.from({ length: BUS_COUNT }, (_, i) => (
            <div key={i} className="flex items-end gap-3">
              {['source', 'amount', 'dest'].map((part) => control(at(`mod${i + 1}_${part}`)))}
            </div>
          ))}
        </div>
      </ParamSection>
    </div>
  );
};
