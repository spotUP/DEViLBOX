/**
 * ESQ1Hardware.tsx - drawn front panel of the Ensoniq ESQ-1 for the ES5503 "DOC" engine (MAMEDOC).
 * The real machine has no knobs: a volume slider, one data entry slider with two step buttons, and a
 * fluorescent display with soft buttons that pick the value the data entry slider moves. The panel works
 * the same way and carries every parameter of the engine (ES5503Synth.setParam): the display shows all of
 * them at all times. The page buttons of the real machine are not drawn: the engine has none of their pages.
 * Inventory: thoughts/shared/research/esq1-parameter-audit-2026-12-26.md.
 * Look: the charcoal plastic case with pale blue rules, light grey keys, grey slider caps in their slots and the
 * blue-green fluorescent display behind smoked glass, drawn with the shared realistic parts (realParts.tsx).
 */
import React, { useState } from 'react';
import { CHIP_SYNTH_DEFS, type ChipParameterDef } from '@constants/chipParameters';
import { ModulePanel, PanelLabel, MODULE_PANEL_HOST } from './eurorack/ModulePanel';
import { usePanelDrag } from './eurorack/usePanelDrag';
import { RealDefs, RealSurface, RealKey, RealGlass, RealSeam } from './realParts';

export interface ESQ1HardwareProps {
  parameters: Record<string, number>;
  onParamChange: (key: string, value: number) => void;
}

const WIDTH = 900;
const HEIGHT = 330;
const PRINT = '#e4e6ea';
const RULE = '#6fb7e6';
const GLOW = '#5df2d6';
const TRACK = 150;
const CAP = 18;

const def = (key: string): ChipParameterDef => {
  const found = CHIP_SYNTH_DEFS.MAMEES5503.parameters.find((p) => p.key === key);
  if (!found) throw new Error(`ES5503 has no parameter ${key}`);
  return found;
};
/** The display fields in soft-button order: four above the display, three below. Full names, not the page's short ones. */
const FIELDS: Array<[key: string, name: string]> = [
  ['waveform', 'Waveform'], ['wave_size', 'Wave Size'], ['resolution', 'Resolution'], ['osc_mode', 'Oscillator Mode'],
  ['num_oscillators', 'Oscillators'], ['attack_time', 'Attack'], ['release_time', 'Release'],
];

const clamp01 = (v: number): number => Math.min(1, Math.max(0, v));
const stepped = (p: ChipParameterDef): boolean => p.type !== 'knob' || (p.step ?? 0) >= 1;
const low = (p: ChipParameterDef): number => p.min ?? 0;
const high = (p: ChipParameterDef): number => p.max ?? 1;
const toValue = (p: ChipParameterDef, turn: number): number =>
  p.logarithmic ? low(p) * (high(p) / low(p)) ** turn
    : stepped(p) ? Math.round(low(p) + turn * (high(p) - low(p))) : low(p) + turn * (high(p) - low(p));
const toTurn = (p: ChipParameterDef, value: number): number =>
  clamp01(p.logarithmic ? Math.log(value / low(p)) / Math.log(high(p) / low(p)) : (value - low(p)) / (high(p) - low(p)));
const stepOf = (p: ChipParameterDef): number => (stepped(p) ? 1 / (high(p) - low(p)) : 0.01);
const textOf = (p: ChipParameterDef, value: number): string =>
  p.options?.find((o) => o.value === Math.round(value))?.label
    ?? (p.unit === 's' ? `${value.toFixed(3)} s` : stepped(p) ? String(Math.round(value)) : `${Math.round(value * 100)}%`);

interface SliderProps { x: number; top: number; name: string; turn: number; text: string; step: number; defaultTurn: number; onTurn: (turn: number) => void }
// shortcut: no MIDI fast path (useKnobImperative turns a knob, not a cap; same as the D-50 sliders); a controller moves the cap through the store. Add one if that lags.
const Slider: React.FC<SliderProps> = ({ x, top, name, turn, text, step, defaultTurn, onTurn }) => {
  const { shown, handlers } = usePanelDrag({
    turn, onTurn, defaultTurn, keyStep: step,
    travel: (el) => ((el.getBoundingClientRect().height || TRACK + 12) * (TRACK - CAP)) / (TRACK + 12),
  });
  const capY = top + (1 - shown) * (TRACK - CAP);
  return (
    <g
      role="slider" tabIndex={0} aria-label={name} aria-orientation="vertical"
      aria-valuemin={0} aria-valuemax={1} aria-valuenow={shown} aria-valuetext={text}
      className="group text-accent-primary focus:outline-none" style={{ cursor: 'ns-resize', touchAction: 'none' }}
      {...handlers}
    >
      <title>{`${name}: ${text}`}</title>
      <rect x={x - 16} y={top - 6} width={32} height={TRACK + 12} rx={3} fill="#1b1c1f" stroke="currentColor" strokeWidth={2} className="[stroke-opacity:0] group-focus-visible:[stroke-opacity:1]" />
      {/* printed travel marks, the slot going down into the case, then the cap */}
      {[0, 0.25, 0.5, 0.75, 1].map((f) => <rect key={f} x={x - 15} y={top + CAP / 2 + f * (TRACK - CAP) - 0.5} width={30} height={1} fill={PRINT} opacity={0.55} />)}
      <rect x={x - 4} y={top - 2} width={8} height={TRACK + 4} rx={2} fill="#050506" />
      <rect x={x - 4} y={top - 2} width={8} height={TRACK + 4} rx={2} fill="url(#rp-recess)" />
      <rect x={x - 11} y={capY + 3} width={26} height={CAP} rx={2} fill="#000" opacity={0.5} />
      <rect x={x - 13} y={capY} width={26} height={CAP} rx={2} fill="#b9bbbf" />
      <rect x={x - 13} y={capY} width={26} height={CAP} rx={2} fill="url(#rp-sheen)" />
      <rect x={x - 13} y={capY + CAP / 2 - 1.5} width={26} height={3} fill="#f4f4f1" />
      <rect x={x - 13} y={capY + CAP / 2 + 1.5} width={26} height={1} fill="#000" opacity={0.45} />
      <rect x={x - 12.5} y={capY + 0.5} width={25} height={CAP - 1} rx={2} fill="none" stroke="#000" strokeOpacity={0.6} />
    </g>
  );
};

/** A rectangular ESQ-1 key. */
const Key: React.FC<{ x: number; y: number; name: string; lit?: boolean; onClick: () => void; children?: React.ReactNode }> = ({ x, y, name, lit, onClick, children }) => (
  <g
    role="button" tabIndex={0} aria-label={name} aria-pressed={lit}
    className="group text-accent-primary focus:outline-none" style={{ cursor: 'pointer' }}
    onClick={onClick}
    onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); onClick(); } }}
  >
    <title>{name}</title>
    <rect x={x - 26} y={y - 13} width={52} height={26} rx={4} fill="none" stroke="currentColor" strokeWidth={2} className="opacity-0 group-focus-visible:opacity-100" />
    <RealKey x={x - 22} y={y - 9} width={44} height={18} color={lit ? '#f1f1ec' : '#b4b6b9'} well="#0c0c0d" />
    {children}
  </g>
);

export const ESQ1Hardware: React.FC<ESQ1HardwareProps> = ({ parameters, onParamChange }) => {
  const [selected, setSelected] = useState(FIELDS[0][0]);
  // MAMEDOC starts at full level (registry/sdk/misc.ts), unlike the bare ES5503 chip.
  const valueOf = (key: string): number => parameters[key] ?? (key === 'volume' ? 1 : def(key).default);
  const field = def(selected);
  const fieldName = FIELDS.find(([key]) => key === selected)![1];
  const fieldTurn = toTurn(field, valueOf(selected));
  const setField = (turn: number) => onParamChange(selected, toValue(field, clamp01(turn)));
  const volume = def('volume');
  const cell = (i: number): [x: number, y: number] => [405 + (i % 4) * 130, i < 4 ? 152 : 190];

  return (
    <div className={`${MODULE_PANEL_HOST} w-full p-2`}>
      <ModulePanel bare fill width={WIDTH} height={HEIGHT} title="ESQ-1">
        <RealDefs />
        <RealSurface width={WIDTH} height={HEIGHT} rx={6} material="plastic" color="#2a2c30" />
        {/* the darker end blocks of the case */}
        <RealSurface width={18} height={HEIGHT} rx={3} material="plastic" color="#17181a" />
        <RealSurface x={WIDTH - 18} width={18} height={HEIGHT} rx={3} material="plastic" color="#17181a" />
        <text x={36} y={44} fontSize={26} fontWeight={700} fill={PRINT}>ESQ-1</text>
        <text x={124} y={44} fontSize={11} fill={PRINT}>Digital wave synthesizer: the ES5503 oscillator chip</text>
        <rect x={36} y={56} width={WIDTH - 72} height={2} fill={RULE} />
        <rect x={36} y={61} width={WIDTH - 72} height={1} fill={RULE} opacity={0.7} />
        <RealSeam x1={300} y1={74} x2={300} y2={300} />
        <rect x={50} y={302} width={80} height={1.5} fill={RULE} />
        <rect x={150} y={302} width={140} height={1.5} fill={RULE} />
        <rect x={330} y={302} width={540} height={1.5} fill={RULE} />

        <Slider x={90} top={110} name="Volume" turn={toTurn(volume, valueOf('volume'))} text={textOf(volume, valueOf('volume'))}
          step={0.01} defaultTurn={1} onTurn={(turn) => onParamChange('volume', toValue(volume, turn))} />
        <PanelLabel x={90} y={292} text="Volume" inverse />

        <Slider x={190} top={110} name="Data Entry" turn={fieldTurn} text={`${fieldName} ${textOf(field, valueOf(selected))}`}
          step={stepOf(field)} defaultTurn={toTurn(field, field.default)} onTurn={setField} />
        <PanelLabel x={190} y={292} text="Data Entry" inverse />
        <Key x={262} y={150} name="Increase Value" onClick={() => setField(fieldTurn + stepOf(field))}><path d="M262 146l6 9h-12z" fill="#17181a" style={{ pointerEvents: 'none' }} /></Key>
        <Key x={262} y={210} name="Decrease Value" onClick={() => setField(fieldTurn - stepOf(field))}><path d="M262 214l6-9h-12z" fill="#17181a" style={{ pointerEvents: 'none' }} /></Key>

        <RealGlass x={330} y={130} width={540} height={74} tint="#04100e" />
        {FIELDS.map(([key, name], i) => {
          const [x, y] = cell(i);
          const lit = key === selected;
          return (
            <g key={key}>
              <Key x={x} y={i < 4 ? 108 : 226} name={name} lit={lit} onClick={() => setSelected(key)} />
              <text x={x} y={y} textAnchor="middle" fontSize={11} fill={GLOW} opacity={lit ? 1 : 0.6}>{name}</text>
              <text x={x} y={y + 13} textAnchor="middle" fontSize={11} fill={GLOW} opacity={lit ? 1 : 0.6} className="font-mono">{textOf(def(key), valueOf(key))}</text>
              {lit && <rect x={x - 50} y={y + 16} width={100} height={1.5} fill={GLOW} />}
            </g>
          );
        })}
        <text x={330} y={292} fontSize={11} fill={PRINT}>Soft buttons pick a value; the data entry slider and the two step buttons change it</text>
      </ModulePanel>
    </div>
  );
};
