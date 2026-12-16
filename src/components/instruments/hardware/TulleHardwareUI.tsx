/**
 * TulleHardwareUI.tsx - Tulle (the LOOM-8 grain synth port by Charles Vestal) on the FM-1 panel the other open-firmware synths use.
 * Edits the same instrument.tulle config as TulleControls. The PRESETS jog loads the upstream presets.
 */
import React, { useEffect, useRef } from 'react';
import { useInstrumentStore } from '@stores/useInstrumentStore';
import { DEFAULT_TULLE, TULLE_SAMPLE_NAMES, type TulleConfig } from '@/engine/tulle/TulleSynth';
import { TULLE_PRESETS, tulleFromUpstream, tullePresetIndex } from '@/engine/tulle/tullePresets';
import { FM1Panel, type FM1Button, type FM1Knob } from './FM1Panel';

type Key = keyof TulleConfig;
// eslint-disable-next-line react-refresh/only-export-components
export const TULLE_HW_PAGES: [FM1Button, string, ([Key, string] | null)[]][] = [
  ['HOME', 'Source', [['sample', 'Sample'], ['position', 'Position'], ['spray', 'Spray'], ['scan', 'Scan']]],
  ['EDIT', 'Grains', [['size', 'Size'], ['density', 'Density'], ['pitch', 'Pitch Spread'], ['width', 'Width']]],
  ['ENV', 'Envelope', [['attack', 'Attack'], ['decay', 'Decay'], ['sustain', 'Sustain'], ['release', 'Release']]],
  ['GLO', 'Output', [['shape', 'Shape'], ['reverse', 'Reverse'], ['volume', 'Volume'], null]],
  ['FX', 'Filter and Sends', [['cutoff', 'Cutoff'], ['resonance', 'Resonance'], ['delaySend', 'Delay Send'], ['reverbSend', 'Reverb Send']]],
];

const NAMED: Partial<Record<Key, readonly string[]>> = { sample: TULLE_SAMPLE_NAMES };

export const TulleHardwareUI: React.FC<{ instrumentId?: number }> = ({ instrumentId }) => {
  const stored = useInstrumentStore(s => s.instruments.find(i => i.id === instrumentId)?.tulle);
  const updateInstrument = useInstrumentStore(s => s.updateInstrument);
  const config: TulleConfig = { ...DEFAULT_TULLE, ...stored };
  const configRef = useRef(config);
  useEffect(() => { configRef.current = config; });

  const write = (next: TulleConfig) => { if (instrumentId !== undefined) updateInstrument(instrumentId, { tulle: next }); };

  const knob = (spec: [Key, string] | null): FM1Knob | null => {
    if (!spec) return null;
    const [key, label] = spec;
    const names = NAMED[key];
    const value = config[key];
    return {
      label, value, min: 0, max: names ? names.length - 1 : 1, step: names ? 1 : 0.01, wrap: !!names,
      text: names ? names[Math.round(value)] ?? String(value) : `${Math.round(value * 100)}%`,
      onChange: v => write({ ...configRef.current, [key]: names ? Math.round(v) : v }),
    };
  };

  const preset = tullePresetIndex(config);
  const presetKnob: FM1Knob = {
    label: 'Preset', value: Math.max(0, preset), min: 0, max: TULLE_PRESETS.length - 1,
    text: TULLE_PRESETS[preset]?.name ?? 'Edited',
    onChange: v => { const p = TULLE_PRESETS[Math.round(v)]; if (p) write(tulleFromUpstream(p)); },
  };

  return (
    <FM1Panel
      wordmark={['TUL', 'LE', 'Grain Synth']}
      patchName={TULLE_PRESETS[preset]?.name ?? 'Edited'}
      pages={TULLE_HW_PAGES.map(([button, name, knobs]) => ({ button, name, knobs: knobs.map(knob) }))}
      presets={presetKnob}
      algorithm={knob(['sample', 'Sample'])}
      instrumentId={instrumentId}
    />
  );
};

export default TulleHardwareUI;
