/** Controls.tsx - the knob editor of the Faust Flute, made from its table, with the credit. */
import React from 'react';
import { PackageParamEditor } from '@components/instruments/shared/PackageParamEditor';
import type { PackageControlsProps, PackageParam } from '@engine/registry/SynthDescriptor';
import { FLUTE_PARAMS } from './table';

const SOURCE_URL = 'https://github.com/grame-cncm/faust/blob/2.28.8/examples/physicalModeling/fluteMIDI.dsp';
const UNITS: Record<string, string> = { attack: 'ms', vibrato_frequency: 'Hz', bend: 'st' };

const format = (p: PackageParam, value: number): string | undefined =>
  p.key in UNITS ? `${value.toFixed(1)} ${UNITS[p.key]}` : undefined;

export const FaustFluteControls: React.FC<PackageControlsProps> = (props) => (
  <PackageParamEditor {...props} configKey="faustFlute" params={FLUTE_PARAMS} format={format}>
    <span className="text-[10px] text-text-muted">
      <a className="text-accent-primary underline" href={SOURCE_URL} target="_blank" rel="noreferrer">Faust flute model</a> by Romain Michon (CCRMA, GRAME), licence MIT.
    </span>
  </PackageParamEditor>
);
