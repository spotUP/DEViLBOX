/** Roland D-50 (1987) for the generic synth panel: every value of engine/d50/d50Params.ts, one tab per part of a patch. */
import type { ControlDescriptor, CurveDescriptor, SynthPanelLayout } from '@/types/synthPanel';
import { D50_PAGES, D50_PLAYING, type D50Param } from '@/engine/d50/d50Params';
import {
  d50AmplifierEnvelopeCurve, d50EqualizerCurve, d50FilterCurve, d50FilterEnvelopeCurve, d50LfoCurve, d50PitchEnvelopeCurve, d50WaveCurve,
} from '@/components/instruments/curves/d50Curves';

function control(p: D50Param): ControlDescriptor {
  if (p.onOff) return { type: 'toggle', key: p.key, label: p.label };
  if (p.choice) {
    const values = p.values ?? Array.from({ length: p.max - p.min + 1 }, (_, i) => p.min + i);
    return { type: 'select', key: p.key, label: p.label, options: values.map((v) => ({ value: String(v), label: p.text(v) })) };
  }
  return { type: 'knob', key: p.key, label: p.label, min: p.min, max: p.max, step: 1, defaultValue: p.defaultValue, formatValue: (v) => p.text(Math.round(v)) };
}

/** Sections with no plot: levels, switches and depths have no shape, and the chorus and reverb laws are not a curve of one value. */
const CURVES: Record<string, (base: number) => CurveDescriptor> = {
  Waveform: d50WaveCurve, Filter: d50FilterCurve, 'Filter Envelope': d50FilterEnvelopeCurve, 'Amplifier Envelope': d50AmplifierEnvelopeCurve,
  'Pitch Envelope': d50PitchEnvelopeCurve, Equalizer: d50EqualizerCurve,
  'LFO 1': (base) => d50LfoCurve(base, 1), 'LFO 2': (base) => d50LfoCurve(base, 2), 'LFO 3': (base) => d50LfoCurve(base, 3),
};

export const D50_LAYOUT: SynthPanelLayout = {
  name: 'D-50',
  configKey: 'parameters',
  tabs: D50_PAGES.map((page) => ({
    id: page.id,
    label: page.label,
    sections: [
      ...page.sections.map((s) => ({ label: s.title, controls: s.params.map(control), ...(CURVES[s.title] && { curves: [CURVES[s.title](page.base)] }) })),
      ...(page.id === 'patch' ? [{
        label: 'Performance',
        controls: [
          { type: 'knob', key: 'volume', label: 'Volume', min: 0, max: 1, defaultValue: 0.8, formatValue: (v: number) => `${Math.round(v * 100)}%` } as const,
          ...D50_PLAYING.map(control),
        ],
      }] : []),
    ],
  })),
};
