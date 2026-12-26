/**
 * EurorackKnob.tsx - a drawn module pot for an SVG faceplate (place it inside ModulePanel).
 * Same contract as the design-system Knob where it matters: role="slider" with arrow keys, vertical drag,
 * double click to the default, and the MIDI CC fast path (useKnobImperative turns the pointer without a render).
 * The value is 0..1. Drag writes are batched to one per animation frame (docs/CONTROL_PATTERNS.md).
 */
import React, { useEffect, useRef } from 'react';
import { useKnobImperative } from '@components/controls/useKnobImperative';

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
  /** Stepped knob (an encoder, a model switch): the arrow keys move one of this many steps. */
  steps?: number;
}

const SWEEP = 300;
const toRotation = (n: number): number => n * SWEEP - SWEEP / 2;
const clamp01 = (v: number): number => Math.min(1, Math.max(0, v));
const DRAG_PIXELS = 200;

export const EurorackKnob: React.FC<EurorackKnobProps> = ({
  cx, cy, radius, value, onChange, label, paramKey, defaultValue, formatValue, variant = 'cap', steps,
}) => {
  const pointerRef = useKnobImperative<SVGGElement>({ paramKey, toRotation });
  const valueRef = useRef(value);
  const onChangeRef = useRef(onChange);
  useEffect(() => { valueRef.current = value; onChangeRef.current = onChange; });

  const frame = useRef(0);
  const stopDrag = useRef<(() => void) | null>(null);
  useEffect(() => () => { stopDrag.current?.(); cancelAnimationFrame(frame.current); }, []);

  const write = (v: number) => { valueRef.current = clamp01(v); onChangeRef.current(valueRef.current); };

  const onPointerDown = (e: React.PointerEvent) => {
    e.preventDefault();
    const startY = e.clientY;
    const startValue = valueRef.current;
    const move = (ev: PointerEvent) => {
      valueRef.current = clamp01(startValue + (startY - ev.clientY) / (ev.shiftKey ? DRAG_PIXELS * 5 : DRAG_PIXELS));
      if (!frame.current) frame.current = requestAnimationFrame(() => { frame.current = 0; onChangeRef.current(valueRef.current); });
    };
    const up = () => { stopDrag.current?.(); };
    stopDrag.current = () => {
      document.removeEventListener('pointermove', move);
      document.removeEventListener('pointerup', up);
      stopDrag.current = null;
    };
    document.addEventListener('pointermove', move);
    document.addEventListener('pointerup', up);
  };

  const onKeyDown = (e: React.KeyboardEvent) => {
    const step = steps ? 1 / steps : e.shiftKey ? 0.1 : 0.01;
    if (e.key === 'ArrowUp' || e.key === 'ArrowRight') write(valueRef.current + step);
    else if (e.key === 'ArrowDown' || e.key === 'ArrowLeft') write(valueRef.current - step);
    else if (e.key === 'Home') write(0);
    else if (e.key === 'End') write(1);
    else return;
    e.preventDefault();
  };

  const text = formatValue ? formatValue(value) : `${Math.round(value * 100)}%`;
  const trimmer = variant !== 'cap';
  const flat = variant === 'flat';
  return (
    <g
      transform={`translate(${cx} ${cy})`}
      role="slider"
      tabIndex={0}
      aria-label={label}
      aria-valuemin={0}
      aria-valuemax={1}
      aria-valuenow={value}
      aria-valuetext={text}
      onPointerDown={onPointerDown}
      onKeyDown={onKeyDown}
      onDoubleClick={() => { if (defaultValue !== undefined) write(defaultValue); }}
      className="group text-accent-primary focus:outline-none"
      style={{ cursor: 'ns-resize', touchAction: 'none' }}
    >
      <title>{`${label}: ${text}`}</title>
      <circle r={radius + 4} fill="none" stroke="currentColor" strokeWidth={2} className="opacity-0 group-focus-visible:opacity-100" />
      <circle r={radius + (trimmer ? 3 : 2)} fill={flat ? '#2c2d2d' : trimmer ? '#8d9096' : '#26272b'} />
      <circle r={radius} fill={flat ? '#434444' : trimmer ? '#1d1e21' : '#f3f1ec'} stroke={flat ? '#565757' : trimmer ? '#0c0c0e' : '#b9b6ae'} strokeWidth={1} />
      {!trimmer && <circle r={radius * 0.62} fill="#e7e4dc" stroke="#cfccc4" strokeWidth={1} />}
      <g ref={pointerRef} style={{ transform: `rotate(${toRotation(clamp01(value))}deg)` }}>
        <rect x={-1.5} y={-radius} width={3} height={radius * (trimmer ? 0.9 : 0.6)} rx={1} fill={trimmer ? '#f3f1ec' : '#26272b'} />
      </g>
    </g>
  );
};
