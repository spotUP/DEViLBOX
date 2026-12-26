/**
 * MKS20Hardware.tsx - drawn front panel for the Roland SA piano synth (MAMERSA, engine RdPianoSynth).
 * A 19 inch, 2 U rack unit in the manner of the MKS-20. Original drawing, not a copy of the maker's artwork:
 * the real panel's layout was not read from a source (thoughts/shared/research/mks20-parameter-audit-2026-12-24.md).
 * Every control here is a row of CHIP_SYNTH_DEFS.MAMERSA, so ranges and defaults have one source, and each one
 * reaches the chip through instrument.parameters -> RdPianoSynth.setParam.
 */
import React from 'react';
import { CHIP_SYNTH_DEFS, type ChipParameterDef } from '@constants/chipParameters';
import { MODULE_PANEL_HOST, ModulePanel, PanelLabel, Led, PushButton } from './eurorack/ModulePanel';
import { EurorackKnob } from './eurorack/EurorackKnob';

interface MKS20HardwareProps {
  parameters: Record<string, number>;
  onParamChange: (key: string, value: number) => void;
}

const DEFS = new Map<string, ChipParameterDef>(CHIP_SYNTH_DEFS.MAMERSA.parameters.map((p) => [p.key, p]));
const def = (key: string): ChipParameterDef => {
  const d = DEFS.get(key);
  if (!d) throw new Error(`MKS-20 panel: no chip parameter "${key}"`);
  return d;
};
const VOICES = def('preset').options ?? [];
const LED_ON = '#ff5a3c';
const WIDTH = 1190;
const HEIGHT = 240;
const VOICE_X = 130;
const VOICE_STEP = 64;
const VOICE_ROWS = [{ name: 'MKS-20', cy: 118 }, { name: 'MK-80', cy: 186 }] as const;
const EFFECTS = [
  { title: 'Chorus', x: 630, on: 'chorusEnabled', rate: 'chorusRate', depth: 'chorusDepth' },
  { title: 'Tremolo', x: 800, on: 'tremoloEnabled', rate: 'tremoloRate', depth: 'tremoloDepth' },
  { title: 'Phaser', x: 970, on: 'efxEnabled', rate: 'phaserRate', depth: 'phaserDepth' },
] as const;

export const MKS20Hardware: React.FC<MKS20HardwareProps> = ({ parameters, onParamChange }) => {
  const stored = (key: string): number => parameters[key] ?? def(key).default;

  const knob = (key: string, cx: number, cy: number, radius: number) => {
    const d = def(key);
    const min = d.min ?? 0;
    const span = (d.max ?? 1) - min;
    const whole = (d.step ?? 0) >= 1;
    const toChip = (n: number): number => (whole ? Math.round(min + n * span) : min + n * span);
    return (
      <EurorackKnob
        cx={cx} cy={cy} radius={radius}
        value={(stored(key) - min) / span}
        onChange={(n) => onParamChange(key, toChip(n))}
        label={d.label}
        paramKey={`mamersa.${key}`}
        defaultValue={(d.default - min) / span}
        steps={whole ? span : undefined}
        formatValue={(n) => (whole ? String(toChip(n)) : `${Math.round(n * 100)}%`)}
      />
    );
  };

  const voice = Math.round(stored('preset'));

  return (
    <div className={`${MODULE_PANEL_HOST} w-full p-2`}>
      <ModulePanel fill width={WIDTH} height={HEIGHT} title="MKS-20" subtitle="Roland SA piano: the voices of the MKS-20 and the MK-80">
        <rect x={24} y={70} width={WIDTH - 48} height={154} rx={4} fill="#1b1c1f" stroke="#0c0c0e" />

        {VOICE_ROWS.map((row, r) => (
          <g key={row.name}>
            <PanelLabel x={70} y={row.cy + 4} text={row.name} size="section" inverse />
            {VOICES.slice(r * 8, r * 8 + 8).map((option, i) => {
              const cx = VOICE_X + i * VOICE_STEP;
              const name = option.label.replace(/^[^:]+: /, '');
              return (
                <g key={option.value}>
                  <Led cx={cx} cy={row.cy - 20} r={3.5} color={voice === option.value ? LED_ON : undefined} />
                  <PushButton cx={cx} cy={row.cy} label={option.label} onClick={() => onParamChange('preset', option.value)} />
                  <PanelLabel x={cx} y={row.cy + 25} text={name} inverse />
                </g>
              );
            })}
          </g>
        ))}

        {EFFECTS.map((fx) => {
          const on = stored(fx.on) >= 0.5;
          return (
            <g key={fx.title}>
              <PanelLabel x={fx.x + 51} y={92} text={fx.title} size="section" inverse />
              <Led cx={fx.x} cy={118} r={3.5} color={on ? LED_ON : undefined} />
              <PushButton
                cx={fx.x} cy={142} label={def(fx.on).label} detail={`${def(fx.on).label}: ${on ? 'on' : 'off'}`}
                onClick={() => onParamChange(fx.on, on ? 0 : 1)}
              />
              <PanelLabel x={fx.x} y={178} text="On" inverse />
              {knob(fx.rate, fx.x + 50, 142, 16)}
              <PanelLabel x={fx.x + 50} y={178} text="Rate" inverse />
              {knob(fx.depth, fx.x + 102, 142, 16)}
              <PanelLabel x={fx.x + 102} y={178} text="Depth" inverse />
            </g>
          );
        })}

        <PanelLabel x={1120} y={92} text="Volume" size="section" inverse />
        {knob('volume', 1120, 142, 20)}
      </ModulePanel>
    </div>
  );
};
