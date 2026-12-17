/**
 * VibeHostControls.tsx - editor for a VIBE FM SDK firmware: one card per param_info group, generated from the
 * firmware's own table (vibeFirmwareParams). Stepped params with names use a select, the rest a knob.
 * The firmware picker lists the built-in firmwares and every hub firmware in public/vibe/hub/manifest.json.
 * Inventory: thoughts/shared/research/vibe-host-parameter-audit-2026-12-17.md.
 */
import React, { useCallback, useEffect, useRef } from 'react';
import type { VibeHostConfig, VibeParamInfo } from '@/engine/vibe/VibeHostSynth';
import { groupVibeParams, useVibeFirmwareList, useVibeFirmwareParams } from '@/engine/vibe/vibeFirmwareParams';
import { Knob } from '@components/controls/Knob';
import { CustomSelect } from '@components/common/CustomSelect';
import { ParamSection } from '../shared/ParamSection';

export interface VibeHostControlsProps {
  config: VibeHostConfig;
  onChange: (updates: Partial<VibeHostConfig>) => void;
}

const titleCase = (s: string) => s.toLowerCase().replace(/(^|[\s·+-])\w/g, (m) => m.toUpperCase());

export const VibeHostControls: React.FC<VibeHostControlsProps> = ({ config, onChange }) => {
  const configRef = useRef(config);
  useEffect(() => { configRef.current = config; }, [config]);
  const params = useVibeFirmwareParams(config.firmwareId);
  const firmwares = useVibeFirmwareList();
  const firmware = firmwares.find((f) => f.id === config.firmwareId);

  // Param indexes and store files belong to one firmware, so a switch starts from the new firmware's defaults
  const setFirmware = useCallback((firmwareId: string) => {
    if (firmwareId !== configRef.current.firmwareId) onChange({ firmwareId, params: {}, store: {} });
  }, [onChange]);

  const setParam = useCallback((index: number, value: number) => {
    onChange({ params: { ...configRef.current.params, [index]: value } });
  }, [onChange]);

  const control = (p: VibeParamInfo) => {
    const value = config.params[p.index] ?? p.def;
    if (p.choices && p.choices.length > 0) {
      return (
        <div key={p.index} className="flex flex-col gap-1 w-28">
          <span className="text-[10px] font-mono text-text-secondary">{titleCase(p.name)}</span>
          <CustomSelect value={String(Math.round(value))}
            options={p.choices.map((c, i) => ({ value: String(p.min + i), label: c }))}
            onChange={(v) => setParam(p.index, Number(v))} />
        </div>
      );
    }
    return (
      <Knob key={p.index} value={value} min={p.min} max={p.max} defaultValue={p.def}
        step={p.steps > 1 ? (p.max - p.min) / (p.steps - 1) : undefined}
        label={titleCase(p.name)} paramKey={`vibeHost.p${p.index}`}
        formatValue={(v: number) => `${Number.isInteger(v) ? v : v.toFixed(2)}${p.unit ? ` ${p.unit}` : ''}`}
        onChange={(v: number) => setParam(p.index, v)} />
    );
  };

  return (
    <div className="p-2">
      <div className="flex flex-wrap items-end gap-3 mb-3">
        <div className="flex flex-col gap-1 w-72">
          <span className="text-[10px] text-text-secondary">Firmware</span>
          <CustomSelect value={config.firmwareId} onChange={setFirmware}
            options={firmwares.map((f) => ({ value: f.id, label: `${f.name} by ${f.author} (${f.licence})` }))} />
        </div>
        {firmware && (
          <div className="text-[10px] text-text-muted">
            Licence {firmware.licence}. Source:{' '}
            <a className="text-accent-primary underline" href={firmware.sourceUrl} target="_blank" rel="noreferrer">{firmware.sourceUrl.replace(/^https?:\/\//, '')}</a>
          </div>
        )}
      </div>
      {params.length === 0 && <div className="text-[10px] font-mono text-text-muted">Loading firmware parameters...</div>}
      {groupVibeParams(params).map(([group, list]) => (
        <ParamSection key={group} title={titleCase(group)} className="break-inside-avoid mb-3">
          <div className="flex flex-wrap gap-3 items-end">{list.map(control)}</div>
        </ParamSection>
      ))}
      <div className="text-[10px] text-text-muted mt-2">Built with the VIBE FM SDK.</div>
    </div>
  );
};

export default VibeHostControls;
