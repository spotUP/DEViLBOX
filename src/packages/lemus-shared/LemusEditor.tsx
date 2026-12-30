/**
 * LemusEditor.tsx - the knob editor of a packaged lemus machine. Every control is generated from the machine's table, one
 * section per panel section, with the plot of that section above its controls where the package has one. The drawn panel
 * is the other view of the same config.
 */
import React, { Fragment, useEffect, useRef } from 'react';
import { Knob } from '@components/controls/Knob';
import { Toggle } from '@components/controls/Toggle';
import { CustomSelect } from '@components/common/CustomSelect';
import { resolveColor } from '@components/ui/controlColor';
import { ParamSection, ParamKnobCell, PARAM_LABEL } from '@components/instruments/shared/ParamSection';
import { CurveCanvas, type ResolvedCurve } from '@components/instruments/curves/CurveCanvas';
import type { CurveSeries } from '@/types/synthPanel';
import type { PackageControlsProps, PackageParam } from '@engine/registry/SynthDescriptor';
import { Button } from '@components/ui/Button';
import { useLemusPanelKeys } from '@components/instruments/hardware/lemus/useLemusPanelKeys';
import { lemusValues, lemusWithValue, type LemusMachine } from './machine';
import { ExtraRoms, RomNote } from './RomNote';
import { DEVILBOX_SOURCE_URL, LEMUS_SOURCE_URL } from './source';
import { useLemusLive } from './useLemusLive';
import { useStoredRoms } from './useStoredRoms';

export interface LemusSectionPlot {
  curve: ResolvedCurve;
  series: CurveSeries[];
  readout?: string;
}

interface LemusEditorProps extends PackageControlsProps {
  machine: LemusMachine;
  /** The synth type and the name of the unit */
  synthType: string;
  label: string;
  maker: string;
  /** The machine's lamps, one name per bit */
  lamps: readonly string[];
  /** The plots by section; `get` reads a table key in panel units */
  plots: (get: (key: string) => number, colors: readonly string[]) => Partial<Record<string, LemusSectionPlot>>;
  /** A knob whose dial is printed around its middle: what its scale starts at */
  dialOffset?: Readonly<Record<string, number>>;
}

const PLOT_HUES = ['cyan', 'amber', 'violet'] as const;
const SELECT_CLASS = 'bg-dark-bgTertiary border border-dark-borderLight rounded text-text-primary font-mono text-xs px-2 py-1';
const LINK_CLASS = 'text-accent-primary underline';
const noMarkerValue = () => 0;
const isOnOff = (p: PackageParam): boolean => p.choices?.length === 2 && p.choices[0] === 'Off' && p.choices[1] === 'On';

export const LemusEditor: React.FC<LemusEditorProps> = ({ machine, synthType, label, maker, lamps, plots, dialOffset, config, onChange, instrumentId }) => {
  const values = lemusValues(machine, config.params);
  const configRef = useRef({ ...config, params: values });
  useEffect(() => { configRef.current = { ...config, params: lemusValues(machine, config.params) }; }, [config, machine]);
  // Keeps a recorded sequence: the live voice hands it over and the hook stores it in instrument.lemus.state.
  const lit = useLemusLive(machine, instrumentId);
  const roms = useStoredRoms(machine.roms);
  const hasCpu = roms[0] === true;
  const keys = useLemusPanelKeys(instrumentId, hasCpu);

  const set = (index: number, value: number) => {
    configRef.current = { ...configRef.current, params: lemusWithValue(machine, configRef.current.params, index, value) };
    onChange(configRef.current);
  };

  const drawn = plots(
    (key) => values[machine.params.findIndex((p) => p.key === key)] ?? 0,
    PLOT_HUES.map((hue) => resolveColor(`var(--hue-${hue})`)),
  );

  const control = (p: PackageParam, index: number) => {
    const value = values[index];
    const waits = p.needsRom === true && !hasCpu && !keys.playsNote(p);
    const label = waits ? `${p.name} (needs ROM)` : p.name;
    const dim = waits ? 'opacity-50' : undefined;
    if (p.button) {
      const isDown = value > 0.5 || keys.isDown(p);
      const press = (on: boolean) => { if (!keys.press(p, on) && (configRef.current.params[index] > 0.5) !== on) set(index, on ? 1 : 0); };
      return (
        <Button
          key={p.key} size="sm" variant={isDown ? 'primary' : 'default'} disabled={waits} aria-pressed={isDown} aria-label={label} title={p.hint ?? label}
          onPointerDown={(e) => { if (e.button === 0) press(true); }}
          onPointerUp={(e) => { if (e.button === 0) press(false); }}
          onPointerLeave={(e) => { if (e.buttons & 1) press(false); }}
          onContextMenu={(e) => { e.preventDefault(); press(!isDown); }}
        >
          {p.name}
        </Button>
      );
    }
    if (!p.choices) {
      const offset = dialOffset?.[p.key] ?? 0;
      return (
        <div key={p.key} className={dim} title={p.hint}><ParamKnobCell label={label}>
          <Knob
            value={value} min={p.min} max={p.max} defaultValue={p.def} size="sm" paramKey={`lemus.${p.key}`}
            bipolar={p.min < 0 || offset > 0}
            formatValue={(v) => (v - offset).toFixed(p.max - p.min > 2 ? 1 : 2)}
            onChange={(v) => set(index, v)}
          />
        </ParamKnobCell></div>
      );
    }
    if (isOnOff(p)) {
      return <div key={p.key} className={dim} title={p.hint}><Toggle label={label} value={value > 0.5} onChange={(on) => set(index, on ? 1 : 0)} /></div>;
    }
    return (
      <label key={p.key} className={`flex flex-col gap-1 ${dim ?? ''}`} title={p.hint}>
        <span className={PARAM_LABEL}>{label}</span>
        <CustomSelect
          value={String(value)}
          onChange={(v) => set(index, Number(v))}
          options={p.choices.map((name, i) => ({ value: String(i), label: name }))}
          className={SELECT_CLASS}
        />
      </label>
    );
  };

  return (
    <div className="flex flex-col gap-3 p-3" data-lemus-editor={synthType}>
      <div className="flex flex-wrap items-center gap-3">
        {lamps.map((name, bit) => {
          if (!name) return null; // a line of the board with no lamp
          const on = ((lit >> bit) & 1) === 1;
          return (
            <span key={name} className="flex items-center gap-1 text-[10px] text-text-secondary" data-lemus-lamp={name} data-lit={on}>
              <span className={`inline-block w-2 h-2 rounded-full ${on ? 'bg-accent-error' : 'bg-dark-bgTertiary'}`} />
              {name}
            </span>
          );
        })}
        <span className="text-[10px] text-text-muted">
          {label} circuit emulation from the{' '}
          <a className={LINK_CLASS} href={LEMUS_SOURCE_URL} target="_blank" rel="noreferrer">lemus source</a>, licence AGPL-3.0.
          DEViLBOX runs it unchanged and is open under the same terms:{' '}
          <a className={LINK_CLASS} href={DEVILBOX_SOURCE_URL} target="_blank" rel="noreferrer">DEViLBOX source</a>.
          Not affiliated with {maker}.
        </span>
      </div>
      <RomNote roms={machine.roms} stored={roms} synthType={synthType} instrumentId={instrumentId} />

      <div className="grid gap-3" style={{ gridTemplateColumns: 'repeat(auto-fill, minmax(min(320px, 100%), 1fr))' }}>
        {[...new Set(machine.params.map((p) => p.section))].map((section) => {
          const plot = drawn[section];
          return (
            <ParamSection key={section} title={section}>
              {plot && (
                <div className="mb-2" data-lemus-plot={section}>
                  <CurveCanvas curve={plot.curve} series={plot.series} readout={plot.readout} accent={plot.series[0]?.color ?? ''} get={noMarkerValue} />
                </div>
              )}
              <div className="flex flex-wrap items-end gap-3">
                {machine.params.map((p, index) => (p.section === section ? (
                  <Fragment key={p.key}>
                    {control(p, index)}
                    {machine.roms?.extras?.beside === p.key && <ExtraRoms roms={machine.roms} stored={roms} synthType={synthType} instrumentId={instrumentId} />}
                  </Fragment>
                ) : null))}
              </div>
            </ParamSection>
          );
        })}
      </div>
    </div>
  );
};
