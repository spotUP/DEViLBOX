/**
 * LaceHardwareUI.tsx - Lace (the LOOM-8 modal resonator port) on the FM-1 panel the other open-firmware synths use.
 * Edits the same instrument.lace config as LaceControls. The PRESETS jog loads the upstream presets.
 */
import React, { useEffect, useRef } from 'react';
import { useInstrumentStore } from '@stores/useInstrumentStore';
import { DEFAULT_LACE, LACE_MATERIAL_NAMES, LACE_EXCITER_NAMES, type LaceConfig } from '@/engine/lace/LaceSynth';
import { LACE_PRESETS, laceFromUpstream, lacePresetIndex } from '@/engine/lace/lacePresets';
import { FM1Panel, type FM1Button, type FM1Knob } from './FM1Panel';

type Key = keyof LaceConfig;
// eslint-disable-next-line react-refresh/only-export-components
export const LACE_HW_PAGES: [FM1Button, string, ([Key, string] | null)[]][] = [
  ['HOME', 'Resonator', [['material', 'Material'], ['bright', 'Brightness'], ['damp', 'Damping'], ['position', 'Position']]],
  ['EDIT', 'Exciter', [['exciter', 'Exciter'], ['stretch', 'Stretch'], ['spread', 'Spread'], ['hardness', 'Hardness']]],
  ['ENV', 'Envelope', [['attack', 'Attack'], ['decay', 'Decay'], ['sustain', 'Sustain'], ['release', 'Release']]],
  ['GLO', 'Output', [['volume', 'Volume'], null, null, null]],
  ['FX', 'Filter and Sends', [['cutoff', 'Cutoff'], ['resonance', 'Resonance'], ['delaySend', 'Delay Send'], ['reverbSend', 'Reverb Send']]],
];

const NAMED: Partial<Record<Key, readonly string[]>> = { material: LACE_MATERIAL_NAMES, exciter: LACE_EXCITER_NAMES };

export const LaceHardwareUI: React.FC<{ instrumentId?: number }> = ({ instrumentId }) => {
  const stored = useInstrumentStore(s => s.instruments.find(i => i.id === instrumentId)?.lace);
  const updateInstrument = useInstrumentStore(s => s.updateInstrument);
  const config: LaceConfig = { ...DEFAULT_LACE, ...stored };
  const configRef = useRef(config);
  useEffect(() => { configRef.current = config; });

  const write = (next: LaceConfig) => { if (instrumentId !== undefined) updateInstrument(instrumentId, { lace: next }); };

  const knob = (spec: [Key, string] | null): FM1Knob | null => {
    if (!spec) return null;
    const [key, label] = spec;
    const names = NAMED[key];
    const value = config[key];
    return {
      label, value, min: 0, max: names ? names.length - 1 : 1, step: names ? 1 : 0.01,
      text: names ? names[Math.round(value)] ?? String(value) : `${Math.round(value * 100)}%`,
      onChange: v => write({ ...configRef.current, [key]: names ? Math.round(v) : v }),
    };
  };

  const preset = lacePresetIndex(config);
  const presetKnob: FM1Knob = {
    label: 'Preset', value: Math.max(0, preset), min: 0, max: LACE_PRESETS.length - 1,
    text: LACE_PRESETS[preset]?.name ?? 'Edited',
    onChange: v => { const p = LACE_PRESETS[Math.round(v)]; if (p) write(laceFromUpstream(p)); },
  };

  return (
    <FM1Panel
      wordmark={['LAC', 'E', 'Modal Resonator']}
      patchName={LACE_PRESETS[preset]?.name ?? 'Edited'}
      pages={LACE_HW_PAGES.map(([button, name, knobs]) => ({ button, name, knobs: knobs.map(knob) }))}
      presets={presetKnob}
      algorithm={knob(['material', 'Material'])}
      instrumentId={instrumentId}
    />
  );
};

export default LaceHardwareUI;
