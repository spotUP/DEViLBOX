/**
 * Atek303HardwareUI.tsx - the fm1-dock ATEK303 (Javier (Animatek), GPL-3.0) on the paged open-firmware panel: voice,
 * envelope, analog options and the four effects, four knobs per screen. Edits the same instrument.atek303 config as
 * Atek303Controls.
 */
import { SilverStickers } from '@components/mobile-mock/SilverStickers';
import React, { useEffect, useRef } from 'react';
import { useInstrumentStore } from '@stores/useInstrumentStore';
import { DEFAULT_ATEK303, atek303Param, type Atek303Config } from '@/engine/atek303/atek303Params';
import { ATEK303_PRESETS } from '@/engine/atek303/atek303Presets';
import { resolveColor } from '@components/ui/controlColor';
import { CurveCanvas } from '../curves/CurveCanvas';
import { atek303Plots } from '../curves/atek303Curves';
import { ATEK303_SECTIONS } from '../controls/atek303Sections';
import { atek303PresetIndex, atek303ValueText } from '../controls/Atek303Controls';
import { WithAcidSteps } from './AcidStepRow';
import { FM1Panel, type FM1Button, type FM1Knob } from './FM1Panel';

const HUES = ['cyan', 'violet'] as const;
const noMarkerValue = () => 0;
const BUTTONS: Record<string, FM1Button> = {
  voice: 'HOME', envelope: 'ENV', analog: 'GLO', drive: 'EDIT', modulation: 'LFO', delay: 'FX', reverb: 'FX',
};

export const Atek303HardwareUI: React.FC<{ instrumentId?: number }> = ({ instrumentId }) => {
  const stored = useInstrumentStore((s) => s.instruments.find((i) => i.id === instrumentId)?.atek303);
  const updateInstrument = useInstrumentStore((s) => s.updateInstrument);
  const config: Atek303Config = { ...DEFAULT_ATEK303, ...stored };
  const configRef = useRef(config);
  useEffect(() => { configRef.current = config; });
  const write = (next: Atek303Config) => { if (instrumentId !== undefined) updateInstrument(instrumentId, { atek303: next }); };

  const knob = (key: string): FM1Knob | null => {
    const p = atek303Param(key);
    if (!p) return null;
    const value = config[key] ?? p.def;
    const isPick = p.steps > 0;
    return {
      label: p.label, value, min: p.lo, max: p.hi, step: isPick ? 1 : 0.01, wrap: p.steps === 2,
      text: atek303ValueText(key, value), paramKey: `atek303.${key}`,
      onChange: (v) => write({ ...configRef.current, [key]: isPick ? Math.round(v) : v }),
    };
  };

  const plots = atek303Plots((k) => config[k] ?? 0, HUES.map((hue) => resolveColor(`var(--hue-${hue})`)));
  const preset = atek303PresetIndex(config);
  const presetKnob: FM1Knob = {
    label: 'Preset', value: Math.max(0, preset), min: 0, max: ATEK303_PRESETS.length - 1,
    text: ATEK303_PRESETS[preset]?.name ?? 'Edited',
    onChange: (v) => { const p = ATEK303_PRESETS[Math.round(v)]; if (p) write({ ...configRef.current, ...p.config }); },
  };

  const pages = ATEK303_SECTIONS.flatMap(({ title, group, keys }) => {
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
    <WithAcidSteps instrumentId={instrumentId}>
      <FM1Panel
        overlay={<SilverStickers surface="atek303-hardware" />}
        wordmark={['ATEK303', 'ACID VOICE', 'by Javier (Animatek)']}
        patchName={ATEK303_PRESETS[preset]?.name ?? 'Edited'}
        pages={pages}
        presets={presetKnob}
        algorithm={knob('wave')}
        instrumentId={instrumentId}
      />
    </WithAcidSteps>
  );
};

export default Atek303HardwareUI;
