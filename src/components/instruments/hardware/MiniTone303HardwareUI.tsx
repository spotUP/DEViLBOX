/**
 * MiniTone303HardwareUI.tsx - the Mini-Tone TB-303 engine (Stephane Schmitz, GPL-3.0) on the paged open-firmware
 * panel: the firmware's pages VCO VCF and ENV OUT plus the amp page, four knobs per screen. Edits the same
 * instrument.miniTone303 config as MiniTone303Controls.
 */
import { SilverStickers } from '@components/mobile-mock/SilverStickers';
import React, { useEffect, useRef } from 'react';
import { useInstrumentStore } from '@stores/useInstrumentStore';
import { DEFAULT_MINITONE303, miniTone303Param, type MiniTone303Config } from '@/engine/minitone303/miniTone303Params';
import { MINITONE303_PRESETS } from '@/engine/minitone303/miniTone303Presets';
import { resolveColor } from '@components/ui/controlColor';
import { CurveCanvas } from '../curves/CurveCanvas';
import { miniTone303Plots } from '../curves/miniTone303Curves';
import { MINITONE303_SECTIONS } from '../controls/miniTone303Sections';
import { miniTone303PresetIndex, miniTone303ValueText } from '../controls/MiniTone303Controls';
import { WithAcidSteps } from './AcidStepRow';
import { FM1Panel, type FM1Button, type FM1Knob } from './FM1Panel';

const HUES = ['cyan', 'violet'] as const;
const noMarkerValue = () => 0;
const BUTTONS: Record<string, FM1Button> = { vcoVcf: 'HOME', envOut: 'EDIT', amp: 'ENV' };

export const MiniTone303HardwareUI: React.FC<{ instrumentId?: number }> = ({ instrumentId }) => {
  const stored = useInstrumentStore((s) => s.instruments.find((i) => i.id === instrumentId)?.miniTone303);
  const updateInstrument = useInstrumentStore((s) => s.updateInstrument);
  const config: MiniTone303Config = { ...DEFAULT_MINITONE303, ...stored };
  const configRef = useRef(config);
  useEffect(() => { configRef.current = config; });
  const write = (next: MiniTone303Config) => { if (instrumentId !== undefined) updateInstrument(instrumentId, { miniTone303: next }); };

  const knob = (key: string): FM1Knob | null => {
    const p = miniTone303Param(key);
    if (!p) return null;
    const value = config[key] ?? p.def;
    return {
      label: p.label, value, min: p.lo, max: p.hi, step: 1, wrap: p.steps === 2,
      text: miniTone303ValueText(key, value), paramKey: `miniTone303.${key}`,
      onChange: (v) => write({ ...configRef.current, [key]: Math.round(v) }),
    };
  };

  const plots = miniTone303Plots((k) => config[k] ?? 0, HUES.map((hue) => resolveColor(`var(--hue-${hue})`)));
  const preset = miniTone303PresetIndex(config);
  const presetKnob: FM1Knob = {
    label: 'Preset', value: Math.max(0, preset), min: 0, max: MINITONE303_PRESETS.length - 1,
    text: MINITONE303_PRESETS[preset]?.name ?? 'Edited',
    onChange: (v) => { const p = MINITONE303_PRESETS[Math.round(v)]; if (p) write({ ...configRef.current, ...p.config }); },
  };

  const pages = MINITONE303_SECTIONS.flatMap(({ title, group, keys }) => {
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
        overlay={<SilverStickers surface="minitone303-hardware" />}
        wordmark={['MINI-TONE', 'TB-303', 'by Stephane Schmitz']}
        patchName={MINITONE303_PRESETS[preset]?.name ?? 'Edited'}
        pages={pages}
        presets={presetKnob}
        algorithm={knob('wave')}
        instrumentId={instrumentId}
      />
    </WithAcidSteps>
  );
};

export default MiniTone303HardwareUI;
