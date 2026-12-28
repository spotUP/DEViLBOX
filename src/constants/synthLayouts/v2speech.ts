import type { ControlDescriptor, SynthPanelLayout } from '@/types/synthPanel';

const whole = (v: number): string => `${Math.round(v)}`;
const FORMANT: ControlDescriptor = { type: 'knob', key: 'formantShift', label: 'Formant Shift', color: '#ff9900', min: 0, max: 127, defaultValue: 64, formatValue: whole };
const SING: ControlDescriptor = { type: 'toggle', key: 'singMode', label: 'Sing Mode', labels: ['Speak', 'Sing'] };

/** The SAM voice (instruments saved before the V2 voice). */
export const V2SPEECH_LAYOUT: SynthPanelLayout = {
  name: 'V2 Speech',
  configKey: 'v2Speech',
  sections: [
    {
      label: 'Voice',
      controls: [
        { type: 'knob', key: 'speed', label: 'Speed', color: '#22c55e', min: 0, max: 127, defaultValue: 64, formatValue: whole },
        { type: 'knob', key: 'pitch', label: 'Pitch', color: '#66ccff', min: 0, max: 127, defaultValue: 64, formatValue: whole },
        FORMANT,
      ],
    },
    { label: 'Mode', controls: [SING, { type: 'toggle', key: 'vowelLoopSingle', label: 'Loop Single Vowel', labels: ['Sequence', 'Hold'] }] },
  ],
};

/** The V2 voice (ronan.cpp): controller 4 is the text line (0 to 62) or the speed (64 fast to 127 slow); it has no pitch or vowel loop. */
export const V2SPEECH_VOICE_LAYOUT: SynthPanelLayout = {
  name: 'V2 Speech',
  configKey: 'v2Speech',
  sections: [
    {
      label: 'Voice',
      controls: [
        { type: 'knob', key: 'textNumber', label: 'Text Line', color: '#66ccff', min: 0, max: 62, step: 1, defaultValue: 0, formatValue: (v) => `${Math.round(v) + 1}` },
        { type: 'knob', key: 'speed', label: 'Speed', color: '#22c55e', min: 64, max: 127, defaultValue: 64, formatValue: whole },
        FORMANT,
      ],
    },
    { label: 'Mode', controls: [SING] },
  ],
};
