/**
 * LemusControls.tsx - the editor of a lemus machine (the Pro-One circuit emulation today).
 * Every control is generated from the machine's table in LEMUS_MACHINES, one section per panel section, with the
 * plot of that section above its controls where lemusProOneCurves has one (both oscillators, filter, both
 * envelopes, LFO). The drawn panel (hardware/lemus/ProOneHardware) is the other view of the same config.
 *
 * Reference: thoughts/shared/research/lemus-proone-parameter-audit-2026-12-28.md
 */
import React, { useEffect, useRef } from 'react';
import { Knob } from '@components/controls/Knob';
import { Toggle } from '@components/controls/Toggle';
import { CustomSelect } from '@components/common/CustomSelect';
import { resolveColor } from '@components/ui/controlColor';
import { LEMUS_MACHINES, lemusPresetValues, lemusValues, type LemusConfig, type LemusParam } from '@engine/lemus/lemusMachines';
import { ParamSection, ParamKnobCell, PARAM_LABEL } from '../shared/ParamSection';
import { CurveCanvas } from '../curves/CurveCanvas';
import { lemusProOnePlots, type LemusProOnePlotSection } from '../curves/lemusProOneCurves';
import { useLemusLive } from '../hardware/lemus/useLemusLive';

export interface LemusControlsProps {
  config: Partial<LemusConfig>;
  onChange: (config: LemusConfig) => void;
  /** The instrument whose live voice reports the lamp and the recorded sequence */
  instrumentId?: number;
}

export const LEMUS_SOURCE_URL = 'https://github.com/lemus-dev/lemus';
export const DEVILBOX_SOURCE_URL = 'https://github.com/spotUP/DEViLBOX';

const MACHINE = LEMUS_MACHINES.LemusProOne;
const SECTIONS = [...new Set(MACHINE.params.map((p) => p.section))];
const PLOT_HUES = ['cyan', 'amber', 'violet'] as const;
const SELECT_CLASS = 'bg-dark-bgTertiary border border-dark-borderLight rounded text-text-primary font-mono text-xs px-2 py-1';
const LINK_CLASS = 'text-accent-primary underline';
const noMarkerValue = () => 0;
const isOnOff = (p: LemusParam): boolean => p.choices?.length === 2 && p.choices[0] === 'Off' && p.choices[1] === 'On';

export const LemusControls: React.FC<LemusControlsProps> = ({ config, onChange, instrumentId }) => {
  const values = lemusValues(MACHINE, config.params);
  const configRef = useRef({ ...config, params: values });
  useEffect(() => { configRef.current = { ...config, params: lemusValues(MACHINE, config.params) }; }, [config]);
  // Keeps the recorded sequence: the live voice hands it over and the hook stores it in instrument.lemus.state.
  const lamps = useLemusLive(instrumentId);

  const set = (index: number, value: number) => {
    const params = [...configRef.current.params];
    params[index] = value;
    configRef.current = { ...configRef.current, params };
    onChange(configRef.current);
  };
  const loadPreset = (name: string) => {
    const preset = MACHINE.presets.find((p) => p.name === name);
    if (!preset) return;
    configRef.current = { ...configRef.current, params: lemusPresetValues(MACHINE, preset) };
    onChange(configRef.current);
  };

  const plots = lemusProOnePlots(
    (key) => values[MACHINE.params.findIndex((p) => p.key === key)] ?? 0,
    PLOT_HUES.map((hue) => resolveColor(`var(--hue-${hue})`)),
  );

  const control = (p: LemusParam, index: number) => {
    const value = values[index];
    if (!p.choices) {
      // MASTER TUNE reads from its centre, as the dial of the unit is printed
      const offset = p.key === 'tune' ? 5 : 0;
      return (
        <ParamKnobCell key={p.key} label={p.name}>
          <Knob
            value={value} min={p.min} max={p.max} defaultValue={p.def} size="sm" paramKey={`lemus.${p.key}`}
            bipolar={p.min < 0 || offset > 0}
            formatValue={(v) => (v - offset).toFixed(p.max - p.min > 2 ? 1 : 2)}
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
    <div className="flex flex-col gap-3 p-3" data-lemus-editor="LemusProOne">
      <div className="flex flex-wrap items-center gap-3">
        <label className="flex items-center gap-2">
          <span className={PARAM_LABEL}>Preset</span>
          <CustomSelect
            value=""
            onChange={loadPreset}
            options={MACHINE.presets.map((p) => ({ value: p.name, label: p.name }))}
            placeholder="Choose a preset"
            className={SELECT_CLASS}
          />
        </label>
        <span className="flex items-center gap-1 text-[10px] text-text-secondary" data-lemus-gate={(lamps & 1) === 1}>
          <span className={`inline-block w-2 h-2 rounded-full ${(lamps & 1) === 1 ? 'bg-accent-error' : 'bg-dark-bgTertiary'}`} />
          Gate
        </span>
        <span className="text-[10px] text-text-muted">
          Pro-One circuit emulation from the{' '}
          <a className={LINK_CLASS} href={LEMUS_SOURCE_URL} target="_blank" rel="noreferrer">lemus source</a>, licence AGPL-3.0.
          DEViLBOX runs it unchanged and is open under the same terms:{' '}
          <a className={LINK_CLASS} href={DEVILBOX_SOURCE_URL} target="_blank" rel="noreferrer">DEViLBOX source</a>.
          Not affiliated with Sequential.
        </span>
      </div>

      <div className="grid gap-3" style={{ gridTemplateColumns: 'repeat(auto-fill, minmax(320px, 1fr))' }}>
        {SECTIONS.map((section) => {
          const plot = plots[section as LemusProOnePlotSection];
          return (
            <ParamSection key={section} title={section}>
              {plot && (
                <div className="mb-2" data-lemus-plot={section}>
                  <CurveCanvas curve={plot.curve} series={plot.series} readout={plot.readout} accent={plot.series[0]?.color ?? ''} get={noMarkerValue} />
                </div>
              )}
              <div className="flex flex-wrap items-end gap-3">
                {MACHINE.params.map((p, index) => (p.section === section ? control(p, index) : null))}
              </div>
            </ParamSection>
          );
        })}
      </div>
    </div>
  );
};
