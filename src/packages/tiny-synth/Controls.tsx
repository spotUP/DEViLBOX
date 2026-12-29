/** Controls.tsx - the knob editor of TinySynth, made from its table, with the credit and the keys of the drum kit. */
import React from 'react';
import { PackageParamEditor } from '@components/instruments/shared/PackageParamEditor';
import type { PackageControlsProps, PackageParam } from '@engine/registry/SynthDescriptor';
import { DRUM_KEYS, TINY_SYNTH_PARAMS } from './table';

const SOURCE_URL = 'https://github.com/g200kg/webaudio-tinysynth';
const UNITS: Record<string, string> = { bend_range: 'st', coarse: 'st', fine: 'ct' };

const format = (p: PackageParam, value: number): string | undefined =>
  p.key in UNITS ? `${Math.round(value)} ${UNITS[p.key]}` : undefined;

export const TinySynthControls: React.FC<PackageControlsProps> = (props) => {
  const drums = props.config.params?.[TINY_SYNTH_PARAMS.findIndex((p) => p.key === 'drums')] === 1;
  return (
    <PackageParamEditor {...props} configKey="tinySynth" params={TINY_SYNTH_PARAMS} format={format}>
      <span className="text-[10px] text-text-muted">
        <a className="text-accent-primary underline" href={SOURCE_URL} target="_blank" rel="noreferrer">webaudio-tinysynth</a> 1.1.3 by g200kg, licence Apache-2.0.
      </span>
      {drums && (
        <span className="text-[10px] text-text-secondary" data-drum-keys>Keys of the drum kit: {DRUM_KEYS.join(', ')}. The Program has no effect.</span>
      )}
    </PackageParamEditor>
  );
};
