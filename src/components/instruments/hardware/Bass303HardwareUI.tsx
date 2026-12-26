/**
 * Bass303HardwareUI.tsx - Bass303 (the fm1-loom acid voice by Charles Vestal, Open303 model) on the FM-1 panel the
 * other open-firmware synths use. Edits the same instrument.bass303 config as Bass303Controls. The PRESETS jog loads
 * the upstream presets; the ALGORITHM jog picks the wave. Each page's screen draws that section's plot.
 */
import { SilverStickers } from '@components/mobile-mock/SilverStickers';
import React, { useEffect, useRef } from 'react';
import { useInstrumentStore } from '@stores/useInstrumentStore';
import { DEFAULT_BASS303, BASS303_WAVE_NAMES, BASS303_DRIVE_TYPE_NAMES, type Bass303Config } from '@/engine/bass303/Bass303Synth';
import { BASS303_PRESETS, bass303FromUpstream, bass303PresetIndex } from '@/engine/bass303/bass303Presets';
import { resolveColor } from '@components/ui/controlColor';
import { CurveCanvas } from '../curves/CurveCanvas';
import { bass303Plots, type Bass303Group } from '../curves/bass303Curves';
import { WithAcidSteps } from './AcidStepRow';
import { FM1Panel, type FM1Button, type FM1Knob } from './FM1Panel';

type Key = keyof Bass303Config;
// eslint-disable-next-line react-refresh/only-export-components
export const BASS303_HW_PAGES: [FM1Button, string, Bass303Group, [Key, string][]][] = [
  ['HOME', 'Filter', 'filter', [['cutoff', 'Cutoff'], ['resonance', 'Resonance'], ['envMod', 'Envelope Modulation'], ['lowCut', 'Low Cut']]],
  ['ENV', 'Envelope', 'envelope', [['softAttack', 'Soft Attack'], ['decay', 'Decay'], ['accentDecay', 'Accent Decay'], ['ampDecay', 'Amplitude Decay']]],
  ['EDIT', 'Engine', 'engine', [['wave', 'Wave'], ['accent', 'Accent'], ['slide', 'Slide Time'], ['tune', 'Tune']]],
  ['FX', 'Drive', 'drive', [['drive', 'Drive'], ['driveType', 'Drive Type'], ['shaper', 'Square Shaper'], ['volume', 'Volume']]],
];

// Stepped parameters: the names, and the stored value of name index i
const NAMED: Partial<Record<Key, { names: readonly string[]; scale: number }>> = {
  wave: { names: BASS303_WAVE_NAMES, scale: 1 },
  driveType: { names: BASS303_DRIVE_TYPE_NAMES, scale: 2 },
};
const HUES = ['cyan', 'violet'] as const;
const noMarkerValue = () => 0;

export const Bass303HardwareUI: React.FC<{ instrumentId?: number }> = ({ instrumentId }) => {
  const stored = useInstrumentStore(s => s.instruments.find(i => i.id === instrumentId)?.bass303);
  const updateInstrument = useInstrumentStore(s => s.updateInstrument);
  const config: Bass303Config = { ...DEFAULT_BASS303, ...stored };
  const configRef = useRef(config);
  useEffect(() => { configRef.current = config; });

  const write = (next: Bass303Config) => { if (instrumentId !== undefined) updateInstrument(instrumentId, { bass303: next }); };

  const knob = ([key, label]: [Key, string]): FM1Knob => {
    const named = NAMED[key];
    const value = named ? Math.round(config[key] * named.scale) : config[key];
    return {
      label, value, min: 0, max: named ? named.names.length - 1 : 1, step: named ? 1 : 0.01, wrap: !!named,
      text: named ? named.names[value] ?? String(value) : `${Math.round(value * 100)}%`,
      paramKey: named ? undefined : `bass303.${key}`,
      onChange: v => write({ ...configRef.current, [key]: named ? Math.round(v) / named.scale : v }),
    };
  };

  const plots = bass303Plots(key => config[key as Key], HUES.map(hue => resolveColor(`var(--hue-${hue})`)));
  const preset = bass303PresetIndex(config);
  const presetKnob: FM1Knob = {
    label: 'Preset', value: Math.max(0, preset), min: 0, max: BASS303_PRESETS.length - 1,
    text: BASS303_PRESETS[preset]?.name ?? 'Edited',
    onChange: v => { const p = BASS303_PRESETS[Math.round(v)]; if (p) write({ ...bass303FromUpstream(p), volume: configRef.current.volume }); },
  };

  return (
    <WithAcidSteps instrumentId={instrumentId}>
      <FM1Panel
        overlay={<SilverStickers surface="bass303-hardware" />}
        wordmark={['BASS', '303', 'Acid Synth']}
        patchName={BASS303_PRESETS[preset]?.name ?? 'Edited'}
        pages={BASS303_HW_PAGES.map(([button, name, group, knobs]) => {
          const plot = plots[group][0];
          return {
            button, name, knobs: knobs.map(knob),
            screen: (
              <CurveCanvas curve={plot.curve} series={plot.series} readout={plot.readout}
                accent={plot.series[0]?.color ?? ''} get={noMarkerValue} fill darkScreen />
            ),
          };
        })}
        presets={presetKnob}
        algorithm={knob(['wave', 'Wave'])}
        instrumentId={instrumentId}
      />
    </WithAcidSteps>
  );
};

export default Bass303HardwareUI;
