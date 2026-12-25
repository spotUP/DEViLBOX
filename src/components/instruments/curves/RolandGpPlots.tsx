/**
 * RolandGpPlots.tsx - the envelope, filter and chorus plots of the Roland GP, for its knob editor and its panel.
 */
import React from 'react';
import { CHIP_SYNTH_DEFS } from '@constants/chipParameters';
import type { CurveDescriptor } from '@/types/synthPanel';
import { CurveCanvas } from './CurveCanvas';
import { ROLAND_GP_CURVES } from './rolandGpCurveModels';

const DEFAULTS = Object.fromEntries(CHIP_SYNTH_DEFS.MAMERolandGP.parameters.map((p) => [p.key, p.default]));
type Domain = CurveDescriptor['xDomain'];

export const RolandGpPlots: React.FC<{ parameters: Record<string, number | string>; instrumentId?: number }> = ({ parameters, instrumentId }) => {
  const get = (key: string): number => Number(parameters[key] ?? DEFAULTS[key] ?? 0);
  const range = (d: Domain) => (typeof d === 'function' ? d(get) : d);
  return (
    <div className="grid grid-cols-2 gap-2 mb-2">
      {ROLAND_GP_CURVES.map((curve) => (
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
