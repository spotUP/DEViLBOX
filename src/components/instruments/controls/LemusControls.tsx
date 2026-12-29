/**
 * LemusControls.tsx - the editor of a lemus machine (the MS-20 today), chosen by the synth type.
 * Every control is generated from the machine's table in LEMUS_MACHINES, one section per panel section, with the
 * plot of that section above its controls where the machine's curve model has one. The panel (hardware/lemus/) is
 * the other view of the same config.
 *
 * Reference: thoughts/shared/research/lemus-proone-parameter-audit-2026-12-28.md, lemus-ms20-parameter-audit-2026-12-28.md
 */
import React, { useEffect, useRef } from 'react';
import { Knob } from '@components/controls/Knob';
import { Toggle } from '@components/controls/Toggle';
import { CustomSelect } from '@components/common/CustomSelect';
import { resolveColor } from '@components/ui/controlColor';
import { LEMUS_CONFIG_KEY, LEMUS_MACHINES, lemusPresetValues, lemusValues, type LemusConfig, type LemusMachine, type LemusParam, type LemusSynthType } from '@engine/lemus/lemusMachines';
import { DEVILBOX_SOURCE_URL, LEMUS_SOURCE_URL } from '@/packages/lemus-shared/source';
import { ParamSection, ParamKnobCell, PARAM_LABEL } from '../shared/ParamSection';
import { CurveCanvas } from '../curves/CurveCanvas';
import { lemusMs20Plots, type LemusPlot } from '../curves/lemusMs20Curves';
import { useLemusLive } from '@/packages/lemus-shared/useLemusLive';
import type { PackageControlsProps } from '@engine/registry/SynthDescriptor';

/** The machines with plots. The two with a CPU ROM have LemusMachineControls, the Pro-One is a package. */
export type LemusPlottedType = Exclude<LemusSynthType, 'LemusSH101' | 'LemusTB303'>;

export interface LemusControlsProps {
  synthType: LemusPlottedType;
  config: Partial<LemusConfig>;
  onChange: (config: LemusConfig) => void;
  /** The instrument whose live voice reports the lamp and the recorded sequence */
  instrumentId?: number;
}

interface MachineView {
  title: string;
  maker: string;
  /** What each lamp bit of the voice means, bit 0 first */
  lamps: readonly string[];
  plots: (get: (key: string) => number, colors: readonly string[]) => Partial<Record<string, LemusPlot>>;
}
const VIEWS: Record<LemusPlottedType, MachineView> = {
  LemusMs20: { title: 'MS-20', maker: 'Korg', lamps: ['Keyboard Trigger', 'Modulation Generator', 'Peak', 'Trigger'], plots: lemusMs20Plots },
};
const PLOT_HUES = ['cyan', 'amber', 'violet'] as const;
const SELECT_CLASS = 'bg-dark-bgTertiary border border-dark-borderLight rounded text-text-primary font-mono text-xs px-2 py-1';
const LINK_CLASS = 'text-accent-primary underline';
const noMarkerValue = () => 0;
const isOnOff = (p: LemusParam): boolean => p.choices?.length === 2 && p.choices[0] === 'Off' && p.choices[1] === 'On';

export const LemusControls: React.FC<LemusControlsProps> = ({ synthType, config, onChange, instrumentId }) => {
  const machine: LemusMachine = LEMUS_MACHINES[synthType];
  const view = VIEWS[synthType];
  const sections = [...new Set(machine.params.map((p) => p.section))];
  const values = lemusValues(machine, config.params);
  const configRef = useRef({ ...config, params: values });
  useEffect(() => { configRef.current = { ...config, params: lemusValues(machine, config.params) }; }, [config, machine]);
  // Keeps the recorded sequence: the live voice hands it over and the hook stores it in instrument.lemus.state.
  const lamps = useLemusLive(machine, instrumentId);

  const set = (index: number, value: number) => {
    const params = [...configRef.current.params];
    params[index] = value;
    configRef.current = { ...configRef.current, params };
    onChange(configRef.current);
  };
  const loadPreset = (name: string) => {
    const preset = machine.presets.find((p) => p.name === name);
    if (!preset) return;
    configRef.current = { ...configRef.current, params: lemusPresetValues(machine, preset) };
    onChange(configRef.current);
  };

  const plots = view.plots(
    (key) => values[machine.params.findIndex((p) => p.key === key)] ?? 0,
    PLOT_HUES.map((hue) => resolveColor(`var(--hue-${hue})`)),
  );

  const control = (p: LemusParam, index: number) => {
    const value = values[index];
    if (!p.choices) {
      return (
        <ParamKnobCell key={p.key} label={p.name}>
          <Knob
            value={value} min={p.min} max={p.max} defaultValue={p.def} size="sm" paramKey={`${LEMUS_CONFIG_KEY}.${p.key}`}
            bipolar={p.min < 0}
            formatValue={(v) => v.toFixed(p.max - p.min > 2 ? 1 : 2)}
            onChange={(v) => set(index, v)}
          />
        </ParamKnobCell>
      );
    }
    if (isOnOff(p)) {
      return <Toggle key={p.key} label={p.name} value={value > 0.5} onChange={(on) => set(index, on ? 1 : 0)} />;
    }
    return (
      <label key={p.key} className="flex flex-col gap-1">
        <span className={PARAM_LABEL}>{p.name}</span>
        <CustomSelect
          value={String(value)}
          onChange={(v) => set(index, Number(v))}
          options={p.choices.map((label, i) => ({ value: String(i), label }))}
          className={SELECT_CLASS}
        />
      </label>
    );
  };

  return (
    <div className="flex flex-col gap-3 p-3" data-lemus-editor={synthType}>
      <div className="flex flex-wrap items-center gap-3">
        <label className="flex items-center gap-2">
          <span className={PARAM_LABEL}>Preset</span>
          <CustomSelect
            value=""
            onChange={loadPreset}
            options={machine.presets.map((p) => ({ value: p.name, label: p.name }))}
            placeholder="Choose a preset"
            className={SELECT_CLASS}
          />
        </label>
        {view.lamps.map((lamp, bit) => {
          const lit = ((lamps >> bit) & 1) === 1;
          return (
            <span key={lamp} className="flex items-center gap-1 text-[10px] text-text-secondary" data-lemus-lamp={lamp} data-lit={lit}>
              <span className={`inline-block w-2 h-2 rounded-full ${lit ? 'bg-accent-error' : 'bg-dark-bgTertiary'}`} />
              {lamp}
            </span>
          );
        })}
        <span className="text-[10px] text-text-muted">
          {view.title} circuit emulation from the{' '}
          <a className={LINK_CLASS} href={LEMUS_SOURCE_URL} target="_blank" rel="noreferrer">lemus source</a>, licence AGPL-3.0.
          DEViLBOX runs it unchanged and is open under the same terms:{' '}
          <a className={LINK_CLASS} href={DEVILBOX_SOURCE_URL} target="_blank" rel="noreferrer">DEViLBOX source</a>.
          Not affiliated with {view.maker}.
        </span>
      </div>

      <div className="grid gap-3" style={{ gridTemplateColumns: 'repeat(auto-fill, minmax(320px, 1fr))' }}>
        {sections.map((section) => {
          const plot = plots[section];
          return (
            <ParamSection key={section} title={section}>
              {plot && (
                <div className="mb-2" data-lemus-plot={section}>
                  <CurveCanvas curve={plot.curve} series={plot.series} readout={plot.readout} accent={plot.series[0]?.color ?? ''} get={noMarkerValue} />
                </div>
              )}
              <div className="flex flex-wrap items-end gap-3">
                {machine.params.map((p, index) => (p.section === section ? control(p, index) : null))}
              </div>
            </ParamSection>
          );
        })}
      </div>
    </div>
  );
};

export const Ms20Controls: React.FC<PackageControlsProps> = (props) => <LemusControls synthType="LemusMs20" {...props} />;
