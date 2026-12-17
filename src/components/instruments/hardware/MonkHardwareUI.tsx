/**
 * MonkHardwareUI.tsx - Monk Vocal Synth on the VIBE front panel (hardware UI alternative to MonkControls).
 * DSP: JonET/monksynth, MonkSynth by Jonathan Taylor (MIT). One page per four knobs of each parameter group.
 * Edits the same instrument.monk config as the knob panel.
 */
import React, { useEffect, useRef } from 'react';
import { useInstrumentStore } from '@stores/useInstrumentStore';
import { DEFAULT_MONK, MONK_PARAMS, type MonkGroup } from '@/engine/monk/monkParams';
import { MONK_PRESETS } from '@/engine/monk/monkPresets';
import { resolveColor } from '@components/ui/controlColor';
import { CurveCanvas } from '../curves/CurveCanvas';
import { monkPlots } from '../curves/monkCurves';
import { FM1Panel, type FM1Button, type FM1Knob, type FM1Page } from './FM1Panel';

const GROUPS: [MonkGroup, FM1Button, string][] = [
  ['voice', 'HOME', 'Voice'], ['pitch', 'LFO', 'Pitch'], ['envelope', 'ENV', 'Envelope'],
  ['unison', 'EDIT', 'Unison'], ['delay', 'FX', 'Delay'], ['output', 'GLO', 'Output'],
];
const INDEX_OF = new Map(MONK_PARAMS.map((def, index) => [def.key, index]));
const HUES = ['cyan', 'violet'] as const;
const noMarkerValue = () => 0;

export const MonkHardwareUI: React.FC<{ instrumentId?: number }> = ({ instrumentId }) => {
  const config = useInstrumentStore(s => s.instruments.find(i => i.id === instrumentId)?.monk);
  const updateInstrument = useInstrumentStore(s => s.updateInstrument);
  const configRef = useRef(config);
  useEffect(() => { configRef.current = config; }, [config]);

  const valueAt = (i: number) => config?.params?.[i] ?? MONK_PARAMS[i].def;
  const write = (params: number[], preset: number) => {
    if (instrumentId !== undefined) updateInstrument(instrumentId, { monk: { ...DEFAULT_MONK, ...configRef.current, params, preset } });
  };
  const setParam = (index: number, value: number) => {
    const cur = configRef.current;
    const params = MONK_PARAMS.map((d, i) => cur?.params?.[i] ?? d.def);
    params[index] = Math.round(value);
    write(params, cur?.preset ?? DEFAULT_MONK.preset);
  };

  const knob = (index: number | undefined): FM1Knob | null => {
    if (index === undefined) return null;
    const def = MONK_PARAMS[index];
    const value = valueAt(index);
    return {
      label: def.label, value, min: def.min, max: def.max, paramKey: `monk.${def.key}`,
      text: def.max === 10000 ? `${Math.round(value / 100)}%` : String(value),
      onChange: v => setParam(index, v),
    };
  };

  const plots = monkPlots(key => valueAt(INDEX_OF.get(key) ?? 0), HUES.map(hue => resolveColor(`var(--hue-${hue})`)));
  const pages: FM1Page[] = GROUPS.flatMap(([group, button, title]) => {
    const indices = MONK_PARAMS.flatMap((d, i) => (d.group === group ? [i] : []));
    const plot = plots[group]?.[0];
    const chunks: number[][] = [];
    for (let i = 0; i < indices.length; i += 4) chunks.push(indices.slice(i, i + 4));
    return chunks.map((chunk, c): FM1Page => ({
      button, name: chunks.length > 1 ? `${title} ${c + 1}` : title,
      knobs: [0, 1, 2, 3].map(k => knob(chunk[k])),
      screen: plot && (
        <CurveCanvas curve={plot.curve} series={plot.series} readout={plot.readout}
          accent={plot.series[0]?.color ?? ''} get={noMarkerValue} fill darkScreen />
      ),
    }));
  });

  const preset = config?.preset ?? DEFAULT_MONK.preset;
  const presetKnob: FM1Knob = {
    label: 'Preset', value: Math.max(0, preset), min: 0, max: MONK_PRESETS.length - 1,
    text: MONK_PRESETS[preset]?.name ?? 'Edited',
    onChange: v => { const i = Math.round(v); if (MONK_PRESETS[i]) write([...MONK_PRESETS[i].values], i); },
  };

  return (
    <FM1Panel
      wordmark={['MON', 'K', 'Vocal Synth']}
      patchName={MONK_PRESETS[preset]?.name ?? 'Edited'}
      pages={pages}
      presets={presetKnob}
      algorithm={knob(INDEX_OF.get('vowel'))}
      instrumentId={instrumentId}
    />
  );
};

export default MonkHardwareUI;
