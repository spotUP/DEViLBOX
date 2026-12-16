/**
 * BraidsHardwareUI.tsx - Braids (the LOOM-8 oscillator port) on the FM-1 panel the other open-firmware synths use.
 * Edits the same instrument.braids config as BraidsControls. The WASM holds the sound engine only, so the pages are
 * ours: the oscillator, the envelope, the output.
 */
import React, { useEffect, useRef } from 'react';
import { useInstrumentStore } from '@stores/useInstrumentStore';
import { BRAIDS_MODEL_NAMES, DEFAULT_BRAIDS, type BraidsConfig } from '@/engine/braids/BraidsSynth';
import { FM1Panel, type FM1Button, type FM1Knob } from './FM1Panel';

type Key = keyof BraidsConfig;
// eslint-disable-next-line react-refresh/only-export-components
export const BRAIDS_HW_PAGES: [FM1Button, string, ([Key, string] | null)[]][] = [
  ['HOME', 'Oscillator', [['model', 'Model'], ['timbre', 'Timbre'], ['color', 'Color'], ['damp', 'Damping']]],
  ['ENV', 'Envelope', [['attack', 'Attack'], ['decay', 'Decay'], ['sustain', 'Sustain'], ['release', 'Release']]],
  ['GLO', 'Output', [['volume', 'Volume'], null, null, null]],
];

export const BraidsHardwareUI: React.FC<{ instrumentId?: number }> = ({ instrumentId }) => {
  const stored = useInstrumentStore(s => s.instruments.find(i => i.id === instrumentId)?.braids);
  const updateInstrument = useInstrumentStore(s => s.updateInstrument);
  const config: BraidsConfig = { ...DEFAULT_BRAIDS, ...stored };
  const configRef = useRef(config);
  useEffect(() => { configRef.current = config; });

  const knob = (spec: [Key, string] | null): FM1Knob | null => {
    if (!spec) return null;
    const [key, label] = spec;
    const isModel = key === 'model';
    const value = config[key];
    return {
      label, value, min: 0, max: isModel ? BRAIDS_MODEL_NAMES.length - 1 : 1, step: isModel ? 1 : 0.01,
      text: isModel ? BRAIDS_MODEL_NAMES[value] ?? String(value) : `${Math.round(value * 100)}%`,
      onChange: v => {
        if (instrumentId !== undefined) updateInstrument(instrumentId, { braids: { ...configRef.current, [key]: isModel ? Math.round(v) : v } });
      },
    };
  };

  return (
    <FM1Panel
      wordmark={['BRAID', 'S', 'Macro Oscillator']}
      patchName={BRAIDS_MODEL_NAMES[config.model] ?? ''}
      pages={BRAIDS_HW_PAGES.map(([button, name, knobs]) => ({ button, name, knobs: knobs.map(knob) }))}
      presets={null}
      algorithm={knob(['model', 'Model'])}
      instrumentId={instrumentId}
    />
  );
};

export default BraidsHardwareUI;
