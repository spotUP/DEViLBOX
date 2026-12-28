import type { SynthPanelLayout } from '@/types/synthPanel';
import { VL1_RHYTHM_NAMES, VL1_SOUND_NAMES, vl1TuneText } from '@/engine/vl1/VL1Synth';

const fmtPct = (v: number) => `${Math.round(v * 100)}%`;

// Values are the ones the worklet decodes (sound: tenths, rhythm: ninths); names are the engine's own.
const SOUND_OPTIONS = VL1_SOUND_NAMES.map((label, i) => ({ value: String(i / 10), label }));
const RHYTHM_OPTIONS = VL1_RHYTHM_NAMES.map((label, i) => ({ value: String(i / 9), label }));
const OCTAVE_OPTIONS = [
  { value: '0', label: 'Low' }, { value: '0.5', label: 'Mid' }, { value: '1', label: 'High' },
];

export const VL1_LAYOUT: SynthPanelLayout = {
  name: 'VL-1',
  configKey: 'vl1',
  sections: [
    {
      label: 'SOUND',
      controls: [
        { type: 'select', key: 'sound', label: 'SOUND', options: SOUND_OPTIONS },
        { type: 'select', key: 'octave', label: 'OCTAVE', options: OCTAVE_OPTIONS },
        { type: 'knob', key: 'volume', label: 'VOLUME', color: '#00ff99', min: 0, max: 1, defaultValue: 0.7, formatValue: fmtPct },
        { type: 'knob', key: 'balance', label: 'BALANCE', color: '#66ccff', min: 0, max: 1, defaultValue: 0.5, formatValue: fmtPct },
        { type: 'knob', key: 'tune', label: 'TUNE', color: '#ffcc00', min: 0, max: 1, defaultValue: 0.5, bipolar: true, formatValue: vl1TuneText },
      ],
    },
    {
      label: 'ENVELOPE',
      controls: [
        { type: 'knob', key: 'attack', label: 'ATK', color: '#22c55e', min: 0, max: 1, defaultValue: 0, formatValue: fmtPct },
        { type: 'knob', key: 'decay', label: 'DEC', color: '#22c55e', min: 0, max: 1, defaultValue: 0.4, formatValue: fmtPct },
        { type: 'knob', key: 'sustainLevel', label: 'SUS LVL', color: '#22c55e', min: 0, max: 1, defaultValue: 0.5, formatValue: fmtPct },
        { type: 'knob', key: 'sustainTime', label: 'SUS TIME', color: '#22c55e', min: 0, max: 1, defaultValue: 0.3, formatValue: fmtPct },
        { type: 'knob', key: 'release', label: 'REL', color: '#22c55e', min: 0, max: 1, defaultValue: 0.2, formatValue: fmtPct },
      ],
    },
    {
      label: 'MODULATION',
      controls: [
        { type: 'knob', key: 'vibrato', label: 'VIBRATO', color: '#9966ff', min: 0, max: 1, defaultValue: 0, formatValue: fmtPct },
        { type: 'knob', key: 'tremolo', label: 'TREMOLO', color: '#cc66ff', min: 0, max: 1, defaultValue: 0, formatValue: fmtPct },
      ],
    },
    {
      label: 'RHYTHM',
      controls: [
        { type: 'toggle', key: 'rhythmOn', label: 'RHYTHM', labels: ['OFF', 'ON'] },
        { type: 'select', key: 'rhythm', label: 'PATTERN', options: RHYTHM_OPTIONS },
        { type: 'knob', key: 'tempo', label: 'TEMPO', color: '#ff9900', min: 0, max: 1, defaultValue: 1, formatValue: fmtPct },
      ],
    },
  ],
};
