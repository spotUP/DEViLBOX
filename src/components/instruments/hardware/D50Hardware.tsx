/**
 * D50Hardware.tsx - drawn front panel for the Roland D-50 synth (type D50, engine D50Synth).
 * Original drawing, not a copy of the maker's artwork: the device's own display, patch and edit buttons are not
 * drawn because the engine has nothing behind them. Ranges and defaults come from D50_LAYOUT (the plain panel).
 */
import React from 'react';
import { D50_LAYOUT } from '@/constants/synthLayouts/d50';
import { ModulePanel, PanelLabel } from './eurorack/ModulePanel';
import { EurorackKnob } from './eurorack/EurorackKnob';

interface D50HardwareProps {
  parameters: Record<string, number>;
  onParamChange: (key: string, value: number) => void;
}

const DEFS = new Map(
  (D50_LAYOUT.tabs ?? []).flatMap((t) => t.sections).flatMap((s) => s.controls)
    .flatMap((c) => (c.type === 'knob' ? [[c.key, c] as const] : [])),
);

const WIDTH = 860;
const HEIGHT = 220;
const KNOB_Y = 138;
const KNOBS = [
  { key: 'upper_level', x: 80, legend: 'Level', label: 'Upper Level' },
  { key: 'upper_detune', x: 160, legend: 'Detune', label: 'Upper Detune' },
  { key: 'lower_level', x: 260, legend: 'Level', label: 'Lower Level' },
  { key: 'lower_detune', x: 340, legend: 'Detune', label: 'Lower Detune' },
  { key: 'cutoff', x: 440, legend: 'Cutoff', label: 'Filter Cutoff' },
  { key: 'resonance', x: 520, legend: 'Resonance', label: 'Filter Resonance' },
  { key: 'chorus', x: 620, legend: 'Chorus', label: 'Chorus' },
  { key: 'reverb', x: 700, legend: 'Reverb', label: 'Reverb' },
  // The one value D50Synth.set takes, so the one with a MIDI route.
  { key: 'volume', x: 790, legend: 'Volume', label: 'Volume', paramKey: 'd50.volume' },
];
const SECTIONS = [
  { title: 'Upper Tone', x: 120 }, { title: 'Lower Tone', x: 300 }, { title: 'Filter', x: 480 },
  { title: 'Effects', x: 660 }, { title: 'Master', x: 790 },
];

export const D50Hardware: React.FC<D50HardwareProps> = ({ parameters, onParamChange }) => (
  <div className="w-full overflow-auto p-2">
    <ModulePanel width={WIDTH} height={HEIGHT} title="D-50" subtitle="Roland Linear Synthesizer">
      <rect x={24} y={70} width={WIDTH - 48} height={134} rx={4} fill="#1b1c1f" stroke="#0c0c0e" />
      {SECTIONS.map((s) => <PanelLabel key={s.title} x={s.x} y={94} text={s.title} size="section" inverse />)}
      {KNOBS.map(({ key, x, legend, label, paramKey }) => {
        const d = DEFS.get(key);
        if (!d) throw new Error(`D-50 panel: no parameter "${key}"`);
        const min = d.min ?? 0;
        const span = (d.max ?? 1) - min;
        const fallback = d.defaultValue ?? min;
        return (
          <g key={key}>
            <EurorackKnob
              cx={x} cy={KNOB_Y} radius={18}
              value={((parameters[key] ?? fallback) - min) / span}
              onChange={(n) => onParamChange(key, min + n * span)}
              label={label}
              paramKey={paramKey}
              defaultValue={(fallback - min) / span}
            />
            <PanelLabel x={x} y={180} text={legend} inverse />
          </g>
        );
      })}
    </ModulePanel>
  </div>
);
