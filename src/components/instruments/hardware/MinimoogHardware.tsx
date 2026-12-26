/**
 * MinimoogHardware.tsx - drawn front panel for RaffoSynth, the Minimoog Model D clone.
 * The panel follows the Model D: Controllers, Oscillator Bank, Mixer, Modifiers and Output from left to right, black
 * plate with white print between wooden cheeks, section names along the bottom. Original drawing, no maker artwork.
 * It shows the controls the engine has (32, one per row of thoughts/shared/research/raffo-minimoog-parameter-audit-2026-12-26.md)
 * and none it lacks: Raffo has four oscillators and no noise, modulation mix or contour amount, so those are not drawn.
 * Ranges, options and value print come from RAFFO_LAYOUT, the other view of the same config.
 */
import React from 'react';
import { RAFFO_LAYOUT } from '@/constants/synthLayouts/raffo';
import { DEFAULT_RAFFO, type RaffoSynthConfig } from '@engine/raffo/RaffoSynth';
import { MODULE_PANEL_HOST, ModulePanel, PanelLabel } from './eurorack/ModulePanel';
import { EurorackKnob } from './eurorack/EurorackKnob';

interface MinimoogHardwareProps {
  parameters: Record<string, number>;
  onParamChange: (key: string, value: number) => void;
}

type Key = keyof RaffoSynthConfig;

const CONTROLS = new Map((RAFFO_LAYOUT.sections ?? []).flatMap((s) => s.controls).map((c) => [c.key, c]));
function control<T extends 'knob' | 'select'>(key: Key, type: T) {
  const c = CONTROLS.get(key);
  if (c?.type !== type) throw new Error(`Minimoog panel: no ${type} "${key}" in RAFFO_LAYOUT`);
  return c as Extract<typeof c, { type: T }>;
}

const WIDTH = 1190;
const HEIGHT = 470;
const PRINT = '#f3f1ec';
const SWEEP = 300;
const OSC_ROWS = [132, 212, 292, 372];
const CONTOUR_X = [770, 850, 930, 1010];
const SECTIONS: Array<[name: string, from: number, to: number]> = [
  ['Controllers', 50, 156], ['Oscillator Bank', 156, 562], ['Mixer', 562, 728], ['Modifiers', 728, 1046], ['Output', 1046, 1140],
];
/** The wave marks printed round the Waveform switch, by option label */
const WAVE_MARK: Record<string, string> = {
  Triangle: 'M-7 4 L0 -4 L7 4', Saw: 'M-7 4 L5 -4 V4', Square: 'M-7 4 V-4 H0 V4 H7', Pulse: 'M-7 4 V-4 H-3 V4 H7',
};

/** A rocker switch of the mixer: role "switch", lit blue half when on. */
const Rocker: React.FC<{ cx: number; cy: number; label: string; on: boolean; onClick: () => void }> = ({ cx, cy, label, on, onClick }) => (
  <g
    transform={`translate(${cx} ${cy})`} role="switch" aria-checked={on} aria-label={label} tabIndex={0}
    onClick={onClick}
    onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); onClick(); } }}
    className="group text-accent-primary focus:outline-none" style={{ cursor: 'pointer' }}
  >
    <title>{`${label}: ${on ? 'on' : 'off'}`}</title>
    <rect x={-20} y={-13} width={40} height={26} rx={4} fill="none" stroke="currentColor" strokeWidth={2} className="opacity-0 group-focus-visible:opacity-100" />
    <rect x={-16} y={-9} width={32} height={18} rx={2} fill="#0c0c0e" stroke="#6d6f75" />
    <rect x={on ? 1 : -14} y={-7} width={13} height={14} rx={1.5} fill={on ? '#5b9cf0' : '#27456e'} />
  </g>
);

export const MinimoogHardware: React.FC<MinimoogHardwareProps> = ({ parameters, onParamChange }) => {
  const stored = (key: Key): number => parameters[key] ?? DEFAULT_RAFFO[key] ?? 0;

  const knob = (key: Key, label: string, cx: number, cy: number, radius = 18) => {
    const c = control(key, 'knob');
    const min = c.min ?? 0;
    const span = (c.max ?? 1) - min;
    const print = c.formatValue ?? ((v: number) => v.toFixed(2));
    return (
      <EurorackKnob
        cx={cx} cy={cy} radius={radius}
        value={(stored(key) - min) / span}
        onChange={(n) => onParamChange(key, min + n * span)}
        label={label}
        paramKey={`raffo.${key}`}
        defaultValue={((DEFAULT_RAFFO[key] ?? min) - min) / span}
        formatValue={(n) => print(min + n * span)}
      />
    );
  };

  /** A rotary switch: one position per option of the layout's select, its positions printed round it. */
  const selector = (key: Key, label: string, cx: number, cy: number) => {
    const { options } = control(key, 'select');
    const last = options.length - 1;
    const at = (n: number) => options[Math.round(n * last)];
    const index = Math.max(0, options.findIndex((o) => Number(o.value) === Math.round(stored(key))));
    const defaultIndex = Math.max(0, options.findIndex((o) => Number(o.value) === DEFAULT_RAFFO[key]));
    return (
      <g>
        {options.map((option, i) => {
          const angle = ((i / last) * SWEEP - SWEEP / 2) * (Math.PI / 180);
          const x = cx + 34 * Math.sin(angle);
          const y = cy - 34 * Math.cos(angle);
          const mark = WAVE_MARK[option.label];
          return mark
            ? <path key={option.value} d={mark} transform={`translate(${x} ${y})`} fill="none" stroke={PRINT} strokeWidth={1.5}><title>{option.label}</title></path>
            : <PanelLabel key={option.value} x={x} y={y + 4} text={option.label} inverse />;
        })}
        <EurorackKnob
          cx={cx} cy={cy} radius={17}
          value={index / last}
          onChange={(n) => onParamChange(key, Number(at(n).value))}
          label={label}
          paramKey={`raffo.${key}`}
          defaultValue={defaultIndex / last}
          steps={last}
          formatValue={(n) => at(n).label}
        />
      </g>
    );
  };

  const contour = (title: string, y: number, keys: [Key, Key, Key, Key]) => (
    <g>
      <PanelLabel x={890} y={y - 38} text={title} size="section" inverse />
      {(['Attack Time', 'Decay Time', 'Sustain Level', 'Release'] as const).map((name, i) => (
        <g key={name}>
          {knob(keys[i], `${title} ${name}`, CONTOUR_X[i], y)}
          <PanelLabel x={CONTOUR_X[i]} y={y + 36} text={name} inverse />
        </g>
      ))}
    </g>
  );

  return (
    <div className={`${MODULE_PANEL_HOST} w-full p-2`}>
      <ModulePanel width={WIDTH} height={HEIGHT} title="Minimoog" subtitle="Raffo Synth: a Model D clone with four oscillators">
        <rect x={24} y={66} width={WIDTH - 48} height={380} rx={3} fill="#17181a" stroke="#0c0c0e" />
        {[24, WIDTH - 46].map((x) => <rect key={x} x={x} y={66} width={22} height={380} rx={3} fill="#6e4a2c" stroke="#3d2917" />)}
        {SECTIONS.map(([name, from, to], i) => (
          <g key={name}>
            {i > 0 && <line x1={from} x2={from} y1={76} y2={438} stroke={PRINT} opacity={0.45} />}
            <PanelLabel x={(from + to) / 2} y={434} text={name} size="section" inverse />
          </g>
        ))}

        {knob('glide', 'Glide', 103, 250, 22)}
        <PanelLabel x={103} y={292} text="Glide" inverse />

        {(['Range', 'Frequency', 'Waveform', 'Volume', 'On'] as const).map((name, i) => (
          <PanelLabel key={name} x={[300, 400, 500, 610, 680][i]} y={86} text={name} inverse />
        ))}
        {OSC_ROWS.map((cy, i) => {
          const name = `Oscillator ${i + 1}`;
          const on = stored(`oscButton${i}` as Key) > 0;
          return (
            <g key={name}>
              <PanelLabel x={208} y={cy + 4} text={name} inverse />
              {selector(`range${i}` as Key, `${name} Range`, 300, cy)}
              {knob(`tuning${i}` as Key, `${name} Frequency`, 400, cy)}
              {selector(`wave${i}` as Key, `${name} Waveform`, 500, cy)}
              {knob(`vol${i}` as Key, `${name} Volume`, 610, cy)}
              <Rocker cx={680} cy={cy} label={`${name} On`} on={on} onClick={() => onParamChange(`oscButton${i}`, on ? 0 : 1)} />
            </g>
          );
        })}

        <PanelLabel x={890} y={86} text="Filter" size="section" inverse />
        {knob('filterCutoff', 'Cutoff Frequency', 810, 124)}
        <PanelLabel x={810} y={160} text="Cutoff Frequency" inverse />
        {knob('filterResonance', 'Emphasis', 970, 124)}
        <PanelLabel x={970} y={160} text="Emphasis" inverse />
        {contour('Filter Contour', 232, ['filterAttack', 'filterDecay', 'filterSustain', 'filterRelease'])}
        {contour('Loudness Contour', 350, ['attack', 'decay', 'sustain', 'release'])}

        {knob('volume', 'Volume', 1093, 250, 22)}
        <PanelLabel x={1093} y={292} text="Volume" inverse />
      </ModulePanel>
    </div>
  );
};
