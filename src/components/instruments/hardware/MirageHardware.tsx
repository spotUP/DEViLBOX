/**
 * MirageHardware.tsx - drawn front panel of the Ensoniq Mirage sampling keyboard for the bare ES5503 chip (MAMEES5503).
 * The real machine has no knobs: a two-digit display, a Parameter key and a Value key that say what the display
 * shows, number keys that pick a parameter, and the On / Up and Off / Down keys that step it. The panel works the
 * same way and carries every parameter of the engine (ES5503Synth.setParam). The printed parameter list beside the
 * keys names all eight and shows each value at all times; a row is also dragged to set its value.
 * The numbers 1 to 8 are this panel's own: the Mirage's parameter numbers belong to its sampler, which the engine has not.
 * Number keys 9 and 0 are not drawn: no parameter answers them.
 * Inventory: thoughts/shared/research/mirage-parameter-audit-2026-12-27.md.
 */
import React, { useState } from 'react';
import { CHIP_SYNTH_DEFS, type ChipParameterDef } from '@constants/chipParameters';
import { ModulePanel, MODULE_PANEL_HOST } from './eurorack/ModulePanel';
import { usePanelDrag } from './eurorack/usePanelDrag';
import { RealDefs, RealSurface, RealGlass, RealLamp } from './realParts';
import { KeyBed } from './keyboardPanelParts';
import { Key } from './ESQ1Hardware';
import { clamp01, stepped, toValue, toTurn, stepOf, textOf } from './es5503PanelValues';

export interface MirageHardwareProps {
  parameters: Record<string, number>;
  onParamChange: (key: string, value: number) => void;
  instrumentId?: number;
}

const WIDTH = 1100;
const HEIGHT = 400;
const PRINT = '#e4e6ea';
const RULE = '#6fb7e6';
const LED = '#ff3b2f';

/** Full names for the printed list, in the order of the engine's parameter numbers. */
const NAMES: Record<string, string> = { osc_mode: 'Oscillator Mode' };
const PARAMS: ChipParameterDef[] = CHIP_SYNTH_DEFS.MAMEES5503.parameters;
const nameOf = (p: ChipParameterDef): string => NAMES[p.key] ?? p.label;

/** Lit segments of a seven-segment digit: top, top right, bottom right, bottom, bottom left, top left, middle. */
const SEGMENTS = ['abcdef', 'bc', 'abdeg', 'abcdg', 'bcfg', 'acdfg', 'acdefg', 'abc', 'abcdefg', 'abcdfg'];
const Digit: React.FC<{ x: number; y: number; digit: number | null }> = ({ x, y, digit }) => {
  const on = digit === null ? '' : SEGMENTS[digit];
  const bar = (name: string, bx: number, by: number, w: number, h: number) =>
    <rect key={name} x={x + bx} y={y + by} width={w} height={h} rx={1.5} fill={LED} opacity={on.includes(name) ? 1 : 0.1} />;
  return (
    <g style={{ pointerEvents: 'none' }}>
      {bar('a', 3, 0, 16, 4)}{bar('b', 18, 3, 4, 15)}{bar('c', 18, 20, 4, 15)}{bar('d', 3, 34, 16, 4)}
      {bar('e', 0, 20, 4, 15)}{bar('f', 0, 3, 4, 15)}{bar('g', 3, 17, 16, 4)}
    </g>
  );
};

interface RowProps { x: number; y: number; number: number; p: ChipParameterDef; value: number; lit: boolean; onValue: (value: number) => void }
/** One line of the printed parameter list: its lamp, number, name and value. Dragged or stepped with the arrow keys. */
const Row: React.FC<RowProps> = ({ x, y, number, p, value, lit, onValue }) => {
  const { shown, handlers } = usePanelDrag({
    turn: toTurn(p, value), onTurn: (turn) => onValue(toValue(p, turn)), defaultTurn: toTurn(p, p.default), keyStep: stepOf(p),
  });
  const text = textOf(p, toValue(p, shown));
  return (
    <g
      role="slider" tabIndex={0} aria-label={nameOf(p)} aria-valuemin={0} aria-valuemax={1} aria-valuenow={shown} aria-valuetext={text}
      className="group text-accent-primary focus:outline-none" style={{ cursor: 'ew-resize', touchAction: 'none' }}
      {...handlers}
    >
      <title>{`${nameOf(p)}: ${text}`}</title>
      <rect x={x - 4} y={y - 15} width={236} height={22} rx={3} fill="#1c1d20" stroke="currentColor" strokeWidth={2} className="[stroke-opacity:0] group-focus-visible:[stroke-opacity:1]" />
      <RealLamp cx={x + 6} cy={y - 4} r={3.5} color={LED} lit={lit} />
      <text x={x + 20} y={y} fontSize={11} fill={PRINT} className="font-mono">{number}</text>
      <text x={x + 36} y={y} fontSize={11} fill={PRINT}>{nameOf(p)}</text>
      <text x={x + 228} y={y} fontSize={11} fill={PRINT} textAnchor="end" className="font-mono">{text}</text>
      <rect x={x + 16} y={y + 5} width={212} height={1} fill={RULE} opacity={0.5} />
    </g>
  );
};

export const MirageHardware: React.FC<MirageHardwareProps> = ({ parameters, onParamChange, instrumentId }) => {
  const [selected, setSelected] = useState(0);
  const [showsValue, setShowsValue] = useState(false);
  const p = PARAMS[selected];
  const valueOf = (param: ChipParameterDef): number => parameters[param.key] ?? param.default;
  const turn = toTurn(p, valueOf(p));
  /** The display has two digits: a choice or a count as it is, a level or a time as 0 to 99 of its range. */
  const shown = showsValue ? (stepped(p) ? Math.round(valueOf(p)) : Math.round(turn * 99)) : selected + 1;
  const step = (by: 1 | -1) => {
    if (showsValue) onParamChange(p.key, toValue(p, clamp01(turn + by * stepOf(p))));
    else setSelected(Math.min(PARAMS.length - 1, Math.max(0, selected + by)));
  };

  return (
    <div className={`${MODULE_PANEL_HOST} w-full p-2`}>
      <ModulePanel bare fill width={WIDTH} height={HEIGHT} title="Mirage">
        <RealDefs />
        <RealSurface width={WIDTH} height={HEIGHT} rx={6} material="plastic" color="#1c1d20" />
        <RealSurface width={18} height={HEIGHT} rx={3} material="plastic" color="#101113" />
        <RealSurface x={WIDTH - 18} width={18} height={HEIGHT} rx={3} material="plastic" color="#101113" />
        <text x={40} y={92} fontSize={14} fill={PRINT}>ensoniq</text>
        <text x={40} y={126} fontSize={30} fontWeight={700} fill={PRINT}>Mirage</text>
        <text x={40} y={148} fontSize={11} fill={PRINT}>Digital Sampling Keyboard</text>
        <text x={40} y={164} fontSize={11} fill={PRINT} opacity={0.75}>The ES5503 oscillator chip</text>
        <rect x={36} y={52} width={WIDTH - 72} height={2} fill={RULE} />
        <rect x={36} y={57} width={WIDTH - 72} height={1} fill={RULE} opacity={0.7} />

        <RealGlass x={252} y={78} width={80} height={56}>
          <Digit x={266} y={87} digit={shown >= 10 ? Math.floor(shown / 10) : null} />
          <Digit x={296} y={87} digit={shown % 10} />
        </RealGlass>
        <RealLamp cx={262} cy={152} r={3.5} color={LED} lit={!showsValue} />
        <RealLamp cx={322} cy={152} r={3.5} color={LED} lit={showsValue} />
        <Key x={262} y={172} name="Parameter" lit={!showsValue} onClick={() => setShowsValue(false)} />
        <Key x={322} y={172} name="Value" lit={showsValue} onClick={() => setShowsValue(true)} />
        <text x={262} y={200} textAnchor="middle" fontSize={11} fill={PRINT}>Parameter</text>
        <text x={322} y={200} textAnchor="middle" fontSize={11} fill={PRINT}>Value</text>

        {PARAMS.map((param, i) => {
          const x = 392 + (i % 4) * 52;
          const y = i < 4 ? 92 : 128;
          return (
            <Key key={param.key} x={x} y={y} name={`Number ${i + 1}`} lit={i === selected} onClick={() => setSelected(i)}>
              <text x={x} y={y + 4} textAnchor="middle" fontSize={11} fill="#17181a" style={{ pointerEvents: 'none' }}>{i + 1}</text>
            </Key>
          );
        })}
        <Key x={418} y={172} width={96} name="Off / Down" onClick={() => step(-1)}>
          <text x={418} y={176} textAnchor="middle" fontSize={11} fill="#17181a" style={{ pointerEvents: 'none' }}>Off / Down</text>
        </Key>
        <Key x={522} y={172} width={96} name="On / Up" onClick={() => step(1)}>
          <text x={522} y={176} textAnchor="middle" fontSize={11} fill="#17181a" style={{ pointerEvents: 'none' }}>On / Up</text>
        </Key>
        <text x={372} y={200} fontSize={11} fill={PRINT}>Number keys pick a parameter; the two keys below step it or its value</text>

        <text x={600} y={80} fontSize={11} fill={PRINT}>Parameters</text>
        {PARAMS.map((param, i) => (
          <Row key={param.key} x={600 + Math.floor(i / 4) * 244} y={104 + (i % 4) * 26} number={i + 1} p={param} value={valueOf(param)}
            lit={i === selected} onValue={(value) => { setSelected(i); onParamChange(param.key, value); }} />
        ))}

        <rect x={36} y={218} width={WIDTH - 72} height={1.5} fill={RULE} />
        <KeyBed x={60} y={236} width={WIDTH - 120} height={140} firstKey={36} lastKey={96} instrumentId={instrumentId} />
      </ModulePanel>
    </div>
  );
};
