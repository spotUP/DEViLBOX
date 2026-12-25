/**
 * Ps1SpuPlots.tsx - the envelope and wave plots of the PlayStation SPU, for its knob editor and its panel.
 */
import React from 'react';
import { CHIP_SYNTH_DEFS } from '@constants/chipParameters';
import type { CurveDescriptor } from '@/types/synthPanel';
import { CurveCanvas } from './CurveCanvas';
import { PS1SPU_ENVELOPE_CURVE, PS1SPU_WAVE_CURVE } from './ps1spuCurves';

const DEFAULTS = Object.fromEntries(CHIP_SYNTH_DEFS.MAMEPS1SPU.parameters.map((p) => [p.key, p.default]));
const CURVES: readonly CurveDescriptor[] = [PS1SPU_ENVELOPE_CURVE, PS1SPU_WAVE_CURVE];
type Domain = CurveDescriptor['xDomain'];

export const Ps1SpuPlots: React.FC<{ parameters: Record<string, number | string>; instrumentId?: number }> = ({ parameters, instrumentId }) => {
  const get = (key: string): number => Number(parameters[key] ?? DEFAULTS[key] ?? 0);
  const range = (d: Domain) => (typeof d === 'function' ? d(get) : d);
  return (
    <div className="grid grid-cols-2 gap-2 mb-2">
      {CURVES.map((curve) => (
        <CurveCanvas
          key={curve.label}
          curve={{ ...curve, xDomain: range(curve.xDomain), yDomain: range(curve.yDomain) }}
          series={curve.series(get)}
          readout={curve.readout?.(get)}
          accent="var(--color-accent-primary)"
          get={get}
          instrumentId={instrumentId}
        />
      ))}
    </div>
  );
};
