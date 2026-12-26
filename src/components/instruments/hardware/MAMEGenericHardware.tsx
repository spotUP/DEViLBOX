/**
 * MAMEGenericHardware — Pure React hardware UI for any MAME chip synth
 *
 * Reads ChipParameterDef[] from chipParameters.ts and renders grouped
 * knobs (the project's Knob), toggles and option buttons. The panel spans
 * the editor's two columns, so it is as wide as the editor.
 *
 * Replaces the SDL2/WASM canvas approach — no WASM dependency.
 * Covers 25+ MAME chip types with a consistent dark hardware aesthetic.
 */

import React, { useRef, useEffect } from 'react';
import { getChipSynthDef, type ChipParameterDef, type ChipSynthDef } from '@/constants/chipParameters';
import type { SynthType } from '@typedefs/instrument';
import { Knob } from '@components/controls/Knob';

/**
 * Chips without a drawn front panel: this panel is their one view (ChipSynthControls puts it
 * in the editor and in the strip), so they have no Hardware UI switch.
 */
// eslint-disable-next-line react-refresh/only-export-components
export const MAME_GENERIC_TYPES: SynthType[] = [
  // Sound generators
  'MAMEAstrocade',    // Bally Astrocade Custom I/O (1977)
  'MAMESN76477',      // TI SN76477 Complex Sound Generator (1978)
  'MAMEASC',          // Apple Sound Chip (1987)
  'MAMEES5503',       // Ensoniq DOC 32-Voice Wavetable (1986)
  'MAMEMSM5232',      // OKI MSM5232 8-Voice Organ
  'MAMESNKWave',      // SNK Programmable Waveform
  'MAMETMS36XX',      // TI TMS36XX Tone Matrix Organ
  'MAMETIA',          // Atari 2600 TIA
  'MAMEVASynth',      // Virtual Analog Modeling

  // Speech synthesizers
  'MAMEMEA8000',      // Philips MEA8000 LPC Speech
  'MAMESP0250',       // GI SP0250 Digital LPC Speech
  'MAMEVotrax',       // Votrax SC-01 Formant Speech

  // Keyboard / Phase Distortion
  'MAMEUPD931',       // NEC uPD931 Casio Keyboard Voice
  'MAMEUPD933',       // NEC uPD933 CZ Phase Distortion

  // FM synthesis
  'MAMEYMOPQ',        // Yamaha YM3806 4-Op FM
  'MAMEYMF271',       // Yamaha OPX 4-Op FM+PCM

  // Curtis analog
  'CEM3394',          // Curtis Electromusic Analog Voice

  // PCM / ROM-based (minimal controls)
  'MAMEICS2115',      // ICS WaveFront 32-Voice
  'MAMEK054539',      // Konami K054539 PCM/ADPCM
  'MAMEC352',         // Namco C352 32-Voice PCM
  'MAMERF5C400',      // Ricoh RF5C400 32-Voice PCM
  'SCSP',             // Sega Saturn SCSP
  'MAMESWP30',        // Yamaha MU-2000 SWP30
];

interface MAMEGenericHardwareProps {
  synthType: SynthType;
  parameters: Record<string, number>;
  onParamChange: (key: string, value: number) => void;
}

/* ── Format display helper ─────────────────────────────────────────────── */

// eslint-disable-next-line react-refresh/only-export-components
export function makeFormatDisplay(p: ChipParameterDef): (v: number) => string {
  const fmt = p.formatValue;
  if (fmt === 'percent') return (v) => `${Math.round(v * 100)}%`;
  if (fmt === 'int')     return (v) => `${Math.round(v)}`;
  if (fmt === 'hz')      return (v) => `${v < 100 ? v.toFixed(1) : Math.round(v)} Hz`;
  if (fmt === 'db')      return (v) => `${Math.round(v)} dB`;
  if (fmt === 'seconds') return (v) => v >= 1 ? `${v.toFixed(2)}s` : `${(v * 1000).toFixed(v > 0 && v < 0.01 ? 1 : 0)}ms`;
  if (p.options)         return (v) => p.options?.find((o) => o.value === Math.round(v))?.label ?? `${Math.round(v)}`;
  // Default: int for large ranges, percent for 0-1; a fine step keeps its decimals
  if ((p.max ?? 1) > 1 && (p.step ?? 1) < 1) return (v) => v.toFixed(2);
  return (p.max ?? 1) > 1
    ? (v) => `${Math.round(v)}`
    : (v) => `${Math.round(v * 100)}%`;
}

/* ── Parameter renderers ───────────────────────────────────────────────── */

interface ParamRendererProps {
  p: ChipParameterDef;
  value: number;
  color?: string;
  onChange: (key: string, value: number) => void;
}

const BUTTON_ON = 'bg-accent-primary text-text-inverse border-accent-primary';
const BUTTON_OFF = 'bg-dark-bgTertiary text-text-secondary border-dark-borderLight hover:bg-dark-bgHover';

/* Fixed cell width: a long label or a changing value never moves the neighbours */
const KnobParam: React.FC<ParamRendererProps> = ({ p, value, color, onChange }) => (
  <div data-chip-param={p.key} className="flex justify-center w-24">
    <Knob
      label={p.label}
      modulationLane={`parameters.${p.key}`}
      value={value}
      min={p.min ?? 0}
      max={p.max ?? 1}
      step={p.step}
      defaultValue={p.default}
      logarithmic={p.logarithmic}
      bipolar={p.bipolar}
      onChange={(v: number) => onChange(p.key, v)}
      color={color}
      size="md"
      formatValue={makeFormatDisplay(p)}
    />
  </div>
);

const ToggleParam: React.FC<ParamRendererProps> = ({ p, value, onChange }) => {
  const active = value > 0.5;
  return (
    <button
      data-chip-param={p.key}
      onClick={() => onChange(p.key, active ? 0 : 1)}
      aria-pressed={active}
      data-ui="button"
      className={`rounded border text-[11px] font-normal whitespace-nowrap min-w-24 h-8 px-3 ${active ? BUTTON_ON : BUTTON_OFF}`}
    >
      {p.label}
    </button>
  );
};

const SelectParam: React.FC<ParamRendererProps> = ({ p, value, color, onChange }) => {
  const opts = p.options;
  if (opts && opts.length > 0) {
    // Option buttons, all as wide as the widest label
    return (
      <div data-chip-param={p.key} className="flex flex-col items-stretch gap-1 min-w-32">
        <div className="text-[10px] text-text-muted">{p.label}</div>
        {opts.map((opt) => {
          const active = Math.abs(value - opt.value) < 0.01;
          return (
            <button
              key={opt.label}
              onClick={() => onChange(p.key, opt.value)}
              aria-pressed={active}
              data-ui="button"
              className={`rounded border text-[11px] font-normal text-left whitespace-nowrap h-7 px-2 ${active ? BUTTON_ON : BUTTON_OFF}`}
            >
              {opt.label}
            </button>
          );
        })}
      </div>
    );
  }

  // No options — render as knob
  return <KnobParam p={p} value={value} color={color} onChange={onChange} />;
};

/**
 * The settings a chip panel shows, by group, operators included. Speech text and the vowel editor stand beside the
 * panel (ChipSynthControls). One list for the plain chip panel and the drawn one (GenericHardware).
 */
// eslint-disable-next-line react-refresh/only-export-components
export function chipPanelGroups(def: ChipSynthDef): Map<string, ChipParameterDef[]> {
  const paramsByGroup = new Map<string, ChipParameterDef[]>();
  const operators = Array.from({ length: def.operatorCount ?? 0 }, (_, i) =>
    (def.operatorParams ?? []).map((p) => ({ ...p, key: `op${i + 1}_${p.key}`, group: `Operator ${i + 1}` }))).flat();
  for (const p of [...def.parameters, ...operators]) {
    if (p.type === 'text' || p.type === 'vowelEditor') continue;
    const g = p.group || 'General';
    paramsByGroup.set(g, [...(paramsByGroup.get(g) ?? []), p]);
  }
  return paramsByGroup;
}

/* ── Main component ─────────────────────────────────────────────────────── */

export const MAMEGenericHardware: React.FC<MAMEGenericHardwareProps> = ({
  synthType,
  parameters,
  onParamChange,
}) => {
  const def = getChipSynthDef(synthType);
  const onChangeRef = useRef(onParamChange);
  useEffect(() => { onChangeRef.current = onParamChange; }, [onParamChange]);

  const handleChange = (key: string, value: number) => onChangeRef.current(key, value);

  if (!def) {
    return (
      <div className="p-4 text-center text-text-muted">
        No parameter definitions for {synthType}
      </div>
    );
  }

  const paramsByGroup = chipPanelGroups(def);

  return (
    // [column-span:all]: the editor flows its content in two columns; without it the panel got half the width
    <div data-chip-panel={synthType} className="[column-span:all] w-full rounded-lg border border-dark-border bg-dark-bgSecondary select-none">
      <div className="flex items-center justify-between gap-4 px-5 py-3 border-b border-dark-border bg-dark-bgTertiary rounded-t-lg">
        <div>
          <div className="text-sm font-medium text-text-primary">{def.name}</div>
          <div className="text-[11px] text-text-muted">{def.subtitle}</div>
        </div>
        <div className="text-[10px] text-text-muted">MAME chip emulation</div>
      </div>

      {/* Parameter groups: each grows to share the row, so the panel is filled at any width */}
      <div className="flex flex-wrap gap-3 items-stretch p-4">
        {Array.from(paramsByGroup.entries()).map(([group, params]) => (
          <div key={group} className="flex-auto rounded border border-dark-border bg-dark-bg p-3">
            <div className="text-[11px] font-medium text-text-secondary mb-3">{group}</div>
            <div className="flex flex-wrap gap-4 items-start">
              {params.map((p) => {
                const Param = p.type === 'toggle' ? ToggleParam : p.type === 'select' ? SelectParam : KnobParam;
                return <Param key={p.key} p={p} value={parameters[p.key] ?? p.default} color={def.color} onChange={handleChange} />;
              })}
            </div>
          </div>
        ))}
      </div>
    </div>
  );
};
