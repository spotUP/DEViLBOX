/**
 * FzPcmPlots.tsx - the envelope and wave plots of the Casio FZ PCM chip, for its knob editor and its panel.
 */
import React from 'react';
import { CHIP_SYNTH_DEFS } from '@constants/chipParameters';
import type { CurveDescriptor } from '@/types/synthPanel';
import { CurveCanvas } from './CurveCanvas';
import { FZPCM_ENVELOPE_CURVE, FZPCM_WAVE_CURVE } from './fzpcmCurves';

const DEFAULTS = Object.fromEntries(CHIP_SYNTH_DEFS.MAMEFZPCM.parameters.map((p) => [p.key, p.default]));
const CURVES: readonly CurveDescriptor[] = [FZPCM_ENVELOPE_CURVE, FZPCM_WAVE_CURVE];
type Domain = CurveDescriptor['xDomain'];

export const FzPcmPlots: React.FC<{ parameters: Record<string, number | string>; instrumentId?: number; /** Behind the glass of the drawn unit: one row, the height of the display, dark in every theme */ screen?: boolean }> = ({ parameters, instrumentId, screen }) => {
  const get = (key: string): number => Number(parameters[key] ?? DEFAULTS[key] ?? 0);
  const range = (d: Domain) => (typeof d === 'function' ? d(get) : d);
  return (
    <div className={screen ? 'grid grid-flow-col auto-cols-fr gap-2 h-full' : 'grid grid-cols-2 gap-2 mb-2'}>
      {CURVES.map((curve) => (
        <CurveCanvas
          key={curve.label}
          curve={{ ...curve, xDomain: range(curve.xDomain), yDomain: range(curve.yDomain) }}
          series={curve.series(get)}
          readout={curve.readout?.(get)}
          accent="var(--color-accent-primary)"
          get={get}
          instrumentId={instrumentId}
          fill={screen}
          darkScreen={screen}
        />
      ))}
    </div>
  );
};
