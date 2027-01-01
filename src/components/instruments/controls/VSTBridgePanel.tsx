/**
 * VSTBridgePanel - Auto-generated parameter UI for VSTBridge synths
 *
 * Queries synth.getParams() after init, renders a grid of Knob components.
 * Groups params by prefix if names follow "Group:ParamName" convention.
 * If descriptor.panelComponent is set, renders that instead (override mechanism).
 */

import React, { useState, useEffect, useCallback, useRef } from 'react';
import { Knob } from '@components/controls/Knob';
import { Sliders } from 'lucide-react';
import { useInstrumentColors } from '@/hooks/useInstrumentColors';
import type { InstrumentConfig } from '@typedefs/instrument';
import { SYNTH_REGISTRY, type VSTBridgeParam } from '@engine/vstbridge/synth-registry';
import { PATCH_KNOB_SYNTHS } from '@engine/vstbridge/patchKnobs';
import { BridgeLoadStatus } from './BridgeLoadStatus';
import { useBridgeSynth } from './useBridgeSynth';
import { HelmModulationList } from './HelmModulationList';
import { HELM_PARAM_ID } from '@lib/helmPresetLoader';

interface VSTBridgePanelProps {
  instrument: InstrumentConfig;
  onChange: (updates: Partial<InstrumentConfig>) => void;
}

interface ParamGroup {
  name: string;
  params: VSTBridgeParam[];
}

/** Group parameters by prefix (e.g. "Filter:Cutoff" → group "Filter") */
function groupParams(params: VSTBridgeParam[]): ParamGroup[] {
  const groups = new Map<string, VSTBridgeParam[]>();

  for (const param of params) {
    const colonIdx = param.name.indexOf(':');
    const groupName = colonIdx > 0 ? param.name.substring(0, colonIdx) : 'Parameters';
    if (!groups.has(groupName)) {
      groups.set(groupName, []);
    }
    groups.get(groupName)!.push(param);
  }

  return Array.from(groups.entries()).map(([name, groupParams]) => ({
    name,
    params: groupParams,
  }));
}

/** Get display name for a param (strip group prefix) */
function getParamDisplayName(param: VSTBridgeParam): string {
  const colonIdx = param.name.indexOf(':');
  return colonIdx > 0 ? param.name.substring(colonIdx + 1).trim() : param.name;
}

export const VSTBridgePanel: React.FC<VSTBridgePanelProps> = ({
  instrument,
  onChange,
}) => {
  const { synth, load } = useBridgeSynth(instrument);
  const params = synth?.getParams() ?? [];
  const [paramValues, setParamValues] = useState<Map<number, number> | null>(null);

  const { accent: accentColor, knob: knobColor, panelBg, panelStyle } = useInstrumentColors('#a78bfa');

  // The engine's current values: the instrument config (imported preset, saved song) is applied on load.
  // instrument.parameters: a preset applied while the panel is open re-reads the knobs
  useEffect(() => {
    setParamValues(synth && new Map(synth.getParams().map((p) => [p.id, synth.getParameter(p.id) ?? p.defaultValue])));
  }, [synth, instrument.parameters]);

  // Descriptors with configKey 'parameters' keep edits in the instrument, so a save or reload plays them
  const instrumentRef = useRef(instrument);
  instrumentRef.current = instrument;
  const descriptor = SYNTH_REGISTRY.get(instrument.synthType);

  const handleParamChange = useCallback((paramId: number, value: number) => {
    setParamValues((prev) => {
      const next = new Map(prev ?? []);
      next.set(paramId, value);
      return next;
    });

    // Real-time update to WASM
    synth?.setParameter(paramId, value);
    const name = descriptor?.configKey === 'parameters' && Object.entries(descriptor.paramMapping ?? {}).find(([, id]) => id === paramId)?.[0];
    if (name) onChange({ parameters: { ...instrumentRef.current.parameters, [name]: value } });
    const knob = PATCH_KNOB_SYNTHS.has(instrumentRef.current.synthType) && synth?.getParams().find((p) => p.id === paramId)?.name;
    if (knob) {
      const knobs = { ...(instrumentRef.current.parameters?.knobs as Record<string, number> | undefined), [knob]: value };
      // The next turn can come before a render
      instrumentRef.current = { ...instrumentRef.current, parameters: { ...instrumentRef.current.parameters, knobs } };
      onChange({ parameters: { knobs } });
    }
  }, [onChange, synth, descriptor]);

  if (!synth || !paramValues) return <BridgeLoadStatus name={descriptor?.name ?? instrument.synthType} load={load} />;

  if (params.length === 0) {
    return (
      <div className="flex items-center justify-center gap-2 p-8 text-text-muted">
        <Sliders size={16} />
        <span>No parameters exposed by this synth</span>
      </div>
    );
  }

  const groups = groupParams(params);
  // Helm keeps its modulations among the parameters; they have no knob of their own in the groups
  const controlName = (destination: string) => {
    const param = params.find((p) => p.id === HELM_PARAM_ID[destination]);
    return param ? param.name.replace(':', ' ') : destination;
  };

  return (
    <div className="synth-controls-flow grid grid-cols-4 gap-2 p-2 overflow-y-auto">
      {groups.map((group) => (
        <div key={group.name} className={`p-2 rounded-lg border ${panelBg}`} style={panelStyle}>
          <div className="flex items-center gap-2 mb-2">
            <Sliders size={16} style={{ color: accentColor }} />
            <h3
              className="font-medium text-sm"
              style={{ color: accentColor }}
            >
              {group.name}
            </h3>
          </div>

          <div data-knob-grid="" className="grid grid-cols-[repeat(auto-fill,minmax(4.5rem,1fr))] gap-3">
            {group.params.map((param) => (
              <Knob
                key={param.id}
                label={getParamDisplayName(param)}
                value={paramValues.get(param.id) ?? param.defaultValue}
                min={param.min}
                max={param.max}
                defaultValue={param.defaultValue}
                onChange={(value) => handleParamChange(param.id, value)}
                color={knobColor}
              />
            ))}
          </div>
        </div>
      ))}
      {instrument.synthType === 'Helm' && (
        <HelmModulationList
          instrument={instrument}
          controlName={controlName}
          knobColor={knobColor}
          accentColor={accentColor}
          className={`p-2 rounded-lg border ${panelBg}`}
          style={panelStyle}
          onAmount={(key, id, amount) => {
            synth?.setParameter(id, amount);
            onChange({ parameters: { ...instrumentRef.current.parameters, [key]: amount } });
          }}
        />
      )}
    </div>
  );
};
