/**
 * ESQ1Hardware.tsx - drawn front panel of the Ensoniq ESQ-1 for the ES5503 "DOC" engine (MAMEDOC).
 * The real machine has no knobs: a volume slider, one data entry slider with two step buttons, and a
 * fluorescent display with soft buttons that pick the value the data entry slider moves. The panel works
 * the same way and carries every parameter of the engine (ES5503Synth.setParam): the display shows all of
 * them at all times. The page buttons of the real machine are not drawn: the engine has none of their pages.
 * Inventory: thoughts/shared/research/esq1-parameter-audit-2026-12-26.md.
 */
import React, { useEffect, useRef, useState } from 'react';
import { CHIP_SYNTH_DEFS, type ChipParameterDef } from '@constants/chipParameters';
import { ModulePanel, PanelLabel, MODULE_PANEL_HOST } from './eurorack/ModulePanel';

export interface ESQ1HardwareProps {
  parameters: Record<string, number>;
  onParamChange: (key: string, value: number) => void;
}

const WIDTH = 900;
const HEIGHT = 330;
const PRINT = '#c9ccd2';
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
  const turnRef = useRef(turn);
  const onTurnRef = useRef(onTurn);
  useEffect(() => { turnRef.current = turn; onTurnRef.current = onTurn; });
  const frame = useRef(0);
  const stopDrag = useRef<(() => void) | null>(null);
  useEffect(() => () => { stopDrag.current?.(); cancelAnimationFrame(frame.current); }, []);
  const write = (t: number) => { turnRef.current = clamp01(t); onTurnRef.current(turnRef.current); };
  const capY = top + (1 - clamp01(turn)) * (TRACK - CAP);
  return (
    <g
      role="slider" tabIndex={0} aria-label={name} aria-orientation="vertical"
      aria-valuemin={0} aria-valuemax={1} aria-valuenow={turn} aria-valuetext={text}
      className="group text-accent-primary focus:outline-none" style={{ cursor: 'ns-resize', touchAction: 'none' }}
      onDoubleClick={() => write(defaultTurn)}
      onPointerDown={(e) => {
        e.preventDefault();
        const pixels = ((e.currentTarget.getBoundingClientRect().height || TRACK) * (TRACK - CAP)) / TRACK;
        const startY = e.clientY;
        const start = turnRef.current;
        const move = (ev: PointerEvent) => {
          turnRef.current = clamp01(start + (startY - ev.clientY) / pixels);
          if (!frame.current) frame.current = requestAnimationFrame(() => { frame.current = 0; onTurnRef.current(turnRef.current); });
        };
        const up = () => { stopDrag.current?.(); };
        stopDrag.current = () => { document.removeEventListener('pointermove', move); document.removeEventListener('pointerup', up); stopDrag.current = null; };
        document.addEventListener('pointermove', move);
        document.addEventListener('pointerup', up);
      }}
      onKeyDown={(e) => {
        if (e.key === 'ArrowUp' || e.key === 'ArrowRight') write(turnRef.current + step);
        else if (e.key === 'ArrowDown' || e.key === 'ArrowLeft') write(turnRef.current - step);
        else if (e.key === 'Home') write(0);
        else if (e.key === 'End') write(1);
        else return;
        e.preventDefault();
      }}
    >
      <title>{`${name}: ${text}`}</title>
      <rect x={x - 16} y={top - 6} width={32} height={TRACK + 12} rx={3} fill="#101113" stroke="currentColor" strokeWidth={2} className="[stroke-opacity:0] group-focus-visible:[stroke-opacity:1]" />
      <rect x={x - 2} y={top} width={4} height={TRACK} rx={2} fill="#000" />
      <rect x={x - 13} y={capY} width={26} height={CAP} rx={2} fill="#d9dadd" stroke="#6b6d73" />
      <rect x={x - 13} y={capY + CAP / 2 - 1} width={26} height={2} fill="#3a3b40" />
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
    <rect x={x - 22} y={y - 9} width={44} height={18} rx={2} fill={lit ? '#9fa3ab' : '#6f7279'} stroke="currentColor" strokeWidth={2} className="[stroke-opacity:0] group-focus-visible:[stroke-opacity:1] group-active:opacity-70" />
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
      <ModulePanel width={WIDTH} height={HEIGHT} title="ESQ-1" subtitle="Digital wave synthesizer: the ES5503 oscillator chip">
        <rect x={24} y={66} width={WIDTH - 48} height={240} rx={3} fill="#2b2d31" stroke="#0c0c0e" />

        <Slider x={90} top={110} name="Volume" turn={toTurn(volume, valueOf('volume'))} text={textOf(volume, valueOf('volume'))}
          step={0.01} defaultTurn={1} onTurn={(turn) => onParamChange('volume', toValue(volume, turn))} />
        <PanelLabel x={90} y={288} text="Volume" inverse />

        <Slider x={190} top={110} name="Data Entry" turn={fieldTurn} text={`${fieldName} ${textOf(field, valueOf(selected))}`}
          step={stepOf(field)} defaultTurn={toTurn(field, field.default)} onTurn={setField} />
        <PanelLabel x={190} y={288} text="Data Entry" inverse />
        <Key x={262} y={150} name="Increase Value" onClick={() => setField(fieldTurn + stepOf(field))}><path d="M262 145l6 9h-12z" fill="#17181a" /></Key>
        <Key x={262} y={210} name="Decrease Value" onClick={() => setField(fieldTurn - stepOf(field))}><path d="M262 215l6-9h-12z" fill="#17181a" /></Key>

        <rect x={330} y={130} width={540} height={74} rx={3} fill="#050807" stroke="#000" strokeWidth={3} />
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
        <text x={36} y={88} fontSize={11} fill={PRINT}>Soft buttons pick a value; the data entry slider and the two step buttons change it</text>
      </ModulePanel>
    </div>
  );
};
