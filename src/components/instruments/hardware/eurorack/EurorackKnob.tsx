/**
 * EurorackKnob.tsx - a drawn module pot for an SVG faceplate (place it inside ModulePanel).
 * Same contract as the design-system Knob where it matters: role="slider" with arrow keys, the same drag (usePanelDrag),
 * double click or right click to the default, and the MIDI CC fast path (useKnobImperative turns the pointer without a render).
 * The value is 0..1. Drag writes are batched to one per animation frame (docs/CONTROL_PATTERNS.md).
 */
import React, { useCallback } from 'react';
import { useKnobImperative } from '@components/controls/useKnobImperative';
import { usePanelDrag } from './usePanelDrag';
import type { KnobLook } from '../realParts';

export interface EurorackKnobProps {
  cx: number;
  cy: number;
  radius: number;
  /** 0..1 */
  value: number;
  onChange: (value: number) => void;
  /** accessible name and tooltip; the panel prints its own legend */
  label: string;
  /** `<synth>.<key>` route for MIDI CC */
  paramKey?: string;
  defaultValue?: number;
  formatValue?: (value: number) => string;
  /** 'cap' = the big pale knob, 'trimmer' = the small dark attenuverter shaft, 'flat' = a grey disc with no collar (software panels) */
  variant?: 'cap' | 'trimmer' | 'flat';
  /** A drawing from realParts (`realKnob(...)`) in place of the variant's flat one. */
  look?: KnobLook;
  /** Stepped knob (an encoder, a model switch): the arrow keys move one of this many steps. */
  steps?: number;
  /** Degrees from the lowest to the highest value, for a panel whose printed scale is not the usual 300. */
  sweep?: number;
}

export const EurorackKnob: React.FC<EurorackKnobProps> = ({
  cx, cy, radius, value, onChange, label, paramKey, defaultValue, formatValue, variant = 'cap', steps, look, sweep = 300,
}) => {
  const toRotation = useCallback((n: number): number => n * sweep - sweep / 2, [sweep]);
  const pointerRef = useKnobImperative<SVGGElement>({ paramKey, toRotation });
  const { shown, handlers } = usePanelDrag({
    turn: value, onTurn: onChange, defaultTurn: defaultValue, paramKey,
    keyStep: steps ? 1 / steps : 0.01, shiftStep: steps ? 1 / steps : 0.1,
  });

  const text = formatValue ? formatValue(shown) : `${Math.round(shown * 100)}%`;
  const trimmer = variant !== 'cap';
  const flat = variant === 'flat';
  const drawn = look?.(radius);
  return (
    <g
      transform={`translate(${cx} ${cy})`}
      role="slider"
      tabIndex={0}
      aria-label={label}
      aria-valuemin={0}
      aria-valuemax={1}
      aria-valuenow={shown}
      aria-valuetext={text}
      {...handlers}
      className="group text-accent-primary focus:outline-none"
      style={{ cursor: 'ns-resize', touchAction: 'none' }}
    >
      <title>{`${label}: ${text}`}</title>
      <circle r={radius + 4} fill="none" stroke="currentColor" strokeWidth={2} className="opacity-0 group-focus-visible:opacity-100" />
      {drawn ? drawn.body : <>
      <circle r={radius + (trimmer ? 3 : 2)} fill={flat ? '#2c2d2d' : trimmer ? '#8d9096' : '#26272b'} />
      <circle r={radius} fill={flat ? '#434444' : trimmer ? '#1d1e21' : '#f3f1ec'} stroke={flat ? '#565757' : trimmer ? '#0c0c0e' : '#b9b6ae'} strokeWidth={1} />
      {!trimmer && <circle r={radius * 0.62} fill="#e7e4dc" stroke="#cfccc4" strokeWidth={1} />}
      </>}
      <g ref={pointerRef} style={{ transform: `rotate(${toRotation(shown)}deg)` }}>
        {drawn ? drawn.pointer : <rect x={-1.5} y={-radius} width={3} height={radius * (trimmer ? 0.9 : 0.6)} rx={1} fill={trimmer ? '#f3f1ec' : '#26272b'} />}
      </g>
    </g>
  );
};
