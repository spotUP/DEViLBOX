/**
 * Controls.tsx - the editor of the DMX. Every control is generated from the parameter table, one section per part of the
 * unit. The buttons of the unit are held as long as the pointer or the key holds them.
 *
 * Reference: thoughts/shared/research/oberheim-dmx-parameter-audit-2026-12-29.md
 */
import React from 'react';
import { Knob } from '@components/controls/Knob';
import { Toggle } from '@components/controls/Toggle';
import { CustomSelect } from '@components/common/CustomSelect';
import { Button } from '@components/ui/Button';
import { ParamSection, ParamKnobCell, PARAM_LABEL } from '@components/instruments/shared/ParamSection';
import type { PackageControlsProps } from '@engine/registry/SynthDescriptor';
import { PARAMS, SECTIONS } from './machine';
import { RomNotice } from './RomNotice';
import { holdHandlers, useDmxMachine, useDmxValues } from './useDmx';

const SELECT_CLASS = 'bg-dark-bgTertiary border border-dark-borderLight rounded text-text-primary font-mono text-xs px-2 py-1';

export const OberheimDmxControls: React.FC<PackageControlsProps> = ({ config, onChange, instrumentId }) => {
  const { values, set } = useDmxValues(config, onChange);
  const { status, down, press } = useDmxMachine(instrumentId);

  const control = (index: number) => {
    const p = PARAMS[index], value = values[index];
    if (p.button) {
      const on = down.has(index) || value > 0.5;
      return (
        <Button key={p.key} size="sm" variant={on ? 'primary' : 'default'} aria-pressed={on} {...holdHandlers((v) => press(index, v))}>
          {p.name.replace(/ (Button|Trigger Input)$/, '')}
        </Button>
      );
    }
    if (p.choices?.[0] === 'Off' && p.choices.length === 2) {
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
          value={value} min={p.min} max={p.max} defaultValue={p.def} size="sm" paramKey={`oberheimDmx.${p.key}`}
          formatValue={(v) => String(Math.round(v))} onChange={(v) => set(index, v)}
        />
      </ParamKnobCell>
    );
  };

  return (
    <div className="flex flex-col gap-3 p-3" data-oberheim-dmx-editor>
      <RomNotice status={status} instrumentId={instrumentId} />
      <div className="flex flex-wrap items-center gap-3">
        <span className={PARAM_LABEL}>Display</span>
        <span className="font-mono text-xs text-text-primary bg-dark-bgTertiary border border-dark-borderLight rounded px-2 py-1 whitespace-pre" data-dmx-display>
          {status.display.padEnd(16)}
        </span>
        <span className="text-[10px] text-text-muted">
          Ported from the DMX driver of MAME by m1macrophage, licence BSD-3-Clause. Plays your own ROM files only. Not affiliated with Oberheim.
        </span>
      </div>
      <div className="grid gap-3" style={{ gridTemplateColumns: 'repeat(auto-fill, minmax(320px, 1fr))' }}>
        {Object.values(SECTIONS).map((section) => (
          <ParamSection key={section} title={section}>
            <div className="flex flex-wrap items-end gap-2">
              {PARAMS.map((p, index) => (p.section === section ? control(index) : null))}
            </div>
          </ParamSection>
        ))}
      </div>
    </div>
  );
};
