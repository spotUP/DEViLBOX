import type { SynthPanelLayout } from '@/types/synthPanel';
import { jx10Curves } from '@/components/instruments/curves/jx10Curves';

const curves = jx10Curves();

/**
 * The six glide modes and the value each is stored as. The engine reads `mode = (int)(7.9 * value)`: 0-1 Poly,
 * 2 Poly Legato, 3 Poly Glide, 4-5 Mono, 6 Mono Legato, 7 Mono Glide (third-party/mda-lv2/src/mdaJX10.cpp, update()
 * and getParameterDisplay). Poly Legato was stored as 0.2 here, which the engine plays as Poly.
 */
export const JX10_GLIDE_MODES = [
  { value: 0, label: 'Poly' }, { value: 0.3, label: 'Poly Legato' }, { value: 0.4, label: 'Poly Glide' },
  { value: 0.6, label: 'Mono' }, { value: 0.8, label: 'Mono Legato' }, { value: 1, label: 'Mono Glide' },
] as const;
/** The engine's mode number for a stored value. */
export const jx10EngineMode = (value: number): number => Math.min(7, Math.max(0, Math.floor(7.9 * value)));
/** Index into JX10_GLIDE_MODES of the mode the engine plays for a stored value. */
export const jx10GlideMode = (value: number): number => [0, 0, 1, 2, 3, 3, 4, 5][jx10EngineMode(value)];

const fmtPct = (v: number) => `${Math.round(v * 100)}%`;

export const MDA_JX10_LAYOUT: SynthPanelLayout = {
  name: 'MDA JX10',
  configKey: 'mdaJX10',
  sections: [
    {
      label: 'OSCILLATOR',
      curves: [curves.oscillator],
      controls: [
        { type: 'knob', key: 'oscMix', label: 'OSC MIX', color: '#ff9900', min: 0, max: 1, defaultValue: 1, formatValue: fmtPct },
        { type: 'knob', key: 'oscTune', label: 'TUNE', color: '#ffcc00', min: 0, max: 1, defaultValue: 0.37, bipolar: true, formatValue: (v) => `${Math.round((v - 0.5) * 48)} st` },
        { type: 'knob', key: 'oscFine', label: 'FINE', color: '#ffcc00', min: 0, max: 1, defaultValue: 0.25, bipolar: true, formatValue: (v) => { const c = 15.876 * v - 7.938; return `${(0.1 * Math.floor(c * c * c)).toFixed(1)} ct`; } },
        { type: 'knob', key: 'noise', label: 'NOISE', color: '#cc66ff', min: 0, max: 1, defaultValue: 0, formatValue: fmtPct },
        { type: 'knob', key: 'octave', label: 'OCTAVE', color: '#66ccff', min: 0, max: 1, defaultValue: 0.5, bipolar: true, formatValue: (v) => `${Math.round((v - 0.5) * 4)}` },
        { type: 'knob', key: 'tuning', label: 'TUNING', color: '#66ccff', min: 0, max: 1, defaultValue: 0.5, bipolar: true, formatValue: (v) => `${Math.round((v - 0.5) * 200)} ct` },
      ],
    },
    {
      label: 'GLIDE',
      controls: [
        { type: 'select', key: 'glide', label: 'MODE', options: JX10_GLIDE_MODES.map((m) => ({ value: String(m.value), label: m.label })) },
        { type: 'knob', key: 'glideRate', label: 'RATE', color: '#33ccff', min: 0, max: 1, defaultValue: 0.32, formatValue: fmtPct },
        { type: 'knob', key: 'glideBend', label: 'BEND', color: '#33ccff', min: 0, max: 1, defaultValue: 0.5, bipolar: true, formatValue: (v) => `${Math.round((v - 0.5) * 100)}%` },
      ],
    },
    {
      label: 'FILTER',
      curves: [curves.filter],
      controls: [
        { type: 'knob', key: 'vcfFreq', label: 'FREQ', color: '#ffcc00', min: 0, max: 1, defaultValue: 0.9, formatValue: fmtPct },
        { type: 'knob', key: 'vcfReso', label: 'RESO', color: '#ff6600', min: 0, max: 1, defaultValue: 0.6, formatValue: fmtPct },
        { type: 'knob', key: 'vcfEnv', label: 'ENV', color: '#22c55e', min: 0, max: 1, defaultValue: 0.12, formatValue: fmtPct },
        { type: 'knob', key: 'vcfLfo', label: 'LFO', color: '#9966ff', min: 0, max: 1, defaultValue: 0, formatValue: fmtPct },
        { type: 'knob', key: 'vcfVel', label: 'VEL', color: '#66ccff', min: 0, max: 1, defaultValue: 0.5, formatValue: fmtPct },
      ],
    },
    {
      label: 'VCF ENVELOPE',
      curves: [curves.filterEnv],
      controls: [
        { type: 'knob', key: 'vcfAtt', label: 'ATK', color: '#22c55e', min: 0, max: 1, defaultValue: 0.9, formatValue: fmtPct },
        { type: 'knob', key: 'vcfDec', label: 'DEC', color: '#22c55e', min: 0, max: 1, defaultValue: 0.89, formatValue: fmtPct },
        { type: 'knob', key: 'vcfSus', label: 'SUS', color: '#22c55e', min: 0, max: 1, defaultValue: 0.9, formatValue: fmtPct },
        { type: 'knob', key: 'vcfRel', label: 'REL', color: '#22c55e', min: 0, max: 1, defaultValue: 0.73, formatValue: fmtPct },
      ],
    },
    {
      label: 'AMP ENVELOPE',
      curves: [curves.amp],
      controls: [
        { type: 'knob', key: 'envAtt', label: 'ATK', color: '#ff3366', min: 0, max: 1, defaultValue: 0, formatValue: fmtPct },
        { type: 'knob', key: 'envDec', label: 'DEC', color: '#ff3366', min: 0, max: 1, defaultValue: 0.5, formatValue: fmtPct },
        { type: 'knob', key: 'envSus', label: 'SUS', color: '#ff3366', min: 0, max: 1, defaultValue: 1, formatValue: fmtPct },
        { type: 'knob', key: 'envRel', label: 'REL', color: '#ff3366', min: 0, max: 1, defaultValue: 0.71, formatValue: fmtPct },
      ],
    },
    {
      label: 'LFO',
      curves: [curves.lfo, curves.filterLfo],
      controls: [
        { type: 'knob', key: 'lfoRate', label: 'RATE', color: '#9966ff', min: 0, max: 1, defaultValue: 0.81, formatValue: fmtPct },
        { type: 'knob', key: 'vibrato', label: 'VIBRATO', color: '#cc66ff', min: 0, max: 1, defaultValue: 0.65, formatValue: fmtPct },
      ],
    },
  ],
};
