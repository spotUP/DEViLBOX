/**
 * PackageParamEditor - the knob editor of a packaged synth whose controls all follow from its table: a section for each
 * panel section, a Knob for a range, a Toggle for Off and On, a CustomSelect for named steps. A synth with plots or
 * lamps writes its own editor instead (the Pro-One).
 */
import React, { useEffect, useRef } from 'react';
import { Knob } from '@components/controls/Knob';
import { Toggle } from '@components/controls/Toggle';
import { CustomSelect } from '@components/common/CustomSelect';
import type { PackageControlsProps, PackageParam } from '@engine/registry/SynthDescriptor';
import { packageValues } from '@engine/registry/packageValues';
import { ParamKnobCell, ParamSection, PARAM_LABEL } from './ParamSection';

const SELECT_CLASS = 'bg-dark-bgTertiary border border-dark-borderLight rounded text-text-primary font-mono text-xs px-2 py-1';
const isOnOff = (p: PackageParam): boolean => p.choices?.length === 2 && p.choices[0] === 'Off' && p.choices[1] === 'On';

interface PackageParamEditorProps extends PackageControlsProps {
  /** The instrument field of the package: the prefix of the knob ids */
  configKey: string;
  params: readonly PackageParam[];
  /** The number under a knob; absent or undefined: whole steps, or two decimals */
  format?: (param: PackageParam, value: number) => string | undefined;
  /** Above the sections: credit, notes */
  children?: React.ReactNode;
}

export const PackageParamEditor: React.FC<PackageParamEditorProps> = ({ config, onChange, configKey, params: table, format, children }) => {
  const values = packageValues(table, config.params);
  const configRef = useRef({ ...config, params: values });
  useEffect(() => { configRef.current = { ...config, params: packageValues(table, config.params) }; }, [config, table]);

  const set = (index: number, value: number) => {
    const params = [...configRef.current.params];
    params[index] = value;
    configRef.current = { ...configRef.current, params };
    onChange(configRef.current);
  };

  const control = (p: PackageParam, index: number) => {
    const value = values[index];
    if (!p.choices) {
      return (
        <ParamKnobCell key={p.key} label={p.name}>
          <Knob
            value={value} min={p.min} max={p.max} defaultValue={p.def} size="sm" paramKey={`${configKey}.${p.key}`}
            bipolar={p.min < 0}
            formatValue={(v) => format?.(p, v) ?? v.toFixed(p.max - p.min > 20 ? 0 : 2)}
            onChange={(v) => set(index, p.continuous ? v : Math.round(v))}
          />
        </ParamKnobCell>
      );
    }
    if (isOnOff(p)) return <Toggle key={p.key} label={p.name} value={value > 0.5} onChange={(on) => set(index, on ? 1 : 0)} />;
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
    <div className="flex flex-col gap-3 p-3" data-package-editor={configKey}>
      {children}
      <div className="grid gap-3" style={{ gridTemplateColumns: 'repeat(auto-fill, minmax(min(320px, 100%), 1fr))' }}>
        {[...new Set(table.map((p) => p.section))].map((section) => (
          <ParamSection key={section} title={section}>
            <div className="flex flex-wrap items-end gap-3">
              {table.map((p, index) => (p.section === section ? control(p, index) : null))}
            </div>
          </ParamSection>
        ))}
      </div>
    </div>
  );
};
