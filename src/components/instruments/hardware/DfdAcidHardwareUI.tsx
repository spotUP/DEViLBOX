/**
 * DfdAcidHardwareUI.tsx - the DFD Acid Engine (drophlex, GPL-3.0) on the FM-1 panel: DFD's own pages Sound, Voice,
 * Dirty and Effects, four knobs per screen. Edits the same instrument.dfdAcid config as DfdAcidControls.
 */
import React, { useEffect, useRef } from 'react';
import { useInstrumentStore } from '@stores/useInstrumentStore';
import { DEFAULT_DFD_ACID, DFD_ACID_CHOICES, dfdAcidParam, type DfdAcidConfig } from '@/engine/dfd-acid/dfdAcidParams';
import { DFD_ACID_PRESETS, dfdAcidFromPreset } from '@/engine/dfd-acid/dfdAcidPresets';
import { resolveColor } from '@components/ui/controlColor';
import { CurveCanvas } from '../curves/CurveCanvas';
import { dfdAcidPlots } from '../curves/dfdAcidCurves';
import { DFD_ACID_SECTIONS } from '../controls/dfdAcidSections';
import { dfdAcidPresetIndex, dfdAcidValueText } from '../controls/DfdAcidControls';
import { FM1Panel, type FM1Button, type FM1Knob } from './FM1Panel';

const HUES = ['cyan', 'violet'] as const;
const noMarkerValue = () => 0;
const BUTTONS: Record<string, FM1Button> = { sound: 'HOME', voice: 'ENV', dirty: 'EDIT', fx: 'FX' };

export const DfdAcidHardwareUI: React.FC<{ instrumentId?: number }> = ({ instrumentId }) => {
  const stored = useInstrumentStore((s) => s.instruments.find((i) => i.id === instrumentId)?.dfdAcid);
  const updateInstrument = useInstrumentStore((s) => s.updateInstrument);
  const config: DfdAcidConfig = { ...DEFAULT_DFD_ACID, ...stored };
  const configRef = useRef(config);
  useEffect(() => { configRef.current = config; });
  const write = (next: DfdAcidConfig) => { if (instrumentId !== undefined) updateInstrument(instrumentId, { dfdAcid: next }); };

  const knob = (key: string): FM1Knob | null => {
    const p = dfdAcidParam(key);
    if (!p) return null;
    const value = config[key] ?? p.def;
    return {
      label: p.label, value, min: p.lo, max: p.hi, step: p.steps ? 1 : (p.hi - p.lo) / 100, wrap: !!DFD_ACID_CHOICES[key],
      text: dfdAcidValueText(key, value), paramKey: `dfdAcid.${key}`,
      onChange: (v) => write({ ...configRef.current, [key]: p.steps ? Math.round(v) : v }),
    };
  };

  const plots = dfdAcidPlots((k) => config[k] ?? 0, HUES.map((hue) => resolveColor(`var(--hue-${hue})`)));
  const preset = dfdAcidPresetIndex(config);
  const presetKnob: FM1Knob = {
    label: 'Preset', value: Math.max(0, preset), min: 0, max: DFD_ACID_PRESETS.length - 1,
    text: DFD_ACID_PRESETS[preset]?.name ?? 'Edited',
    onChange: (v) => { const p = DFD_ACID_PRESETS[Math.round(v)]; if (p) write({ ...dfdAcidFromPreset(p, configRef.current), volume: configRef.current.volume ?? DEFAULT_DFD_ACID.volume }); },
  };

  const pages = DFD_ACID_SECTIONS.flatMap(({ title, group, keys }) => {
    const out = [];
    for (let i = 0; i < keys.length; i += 4) {
      const plot = plots[group][(i / 4) % plots[group].length];
      out.push({
        button: BUTTONS[group], name: keys.length > 4 ? `${title} ${i / 4 + 1}` : title, knobs: keys.slice(i, i + 4).map(knob),
        screen: <CurveCanvas curve={plot.curve} series={plot.series} readout={plot.readout} accent={plot.series[0]?.color ?? ''} get={noMarkerValue} fill darkScreen />,
      });
    }
    return out;
  });

  return (
    <FM1Panel
      wordmark={['DFD', 'ACID', 'by drophlex']}
      patchName={DFD_ACID_PRESETS[preset]?.name ?? 'Edited'}
      pages={pages}
      presets={presetKnob}
      algorithm={knob('voice')}
      instrumentId={instrumentId}
    />
  );
};

export default DfdAcidHardwareUI;
