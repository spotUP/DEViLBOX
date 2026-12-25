import type { SynthPanelLayout } from '@/types/synthPanel';
import { zynCurves, ZYN_BASE_FUNCTIONS, ZYN_FILTER_TYPES } from '@/components/instruments/curves/zynCurves';

const curves = zynCurves();

const fmtPct = (v: number) => `${Math.round(v * 100)}%`;

// OscilGen's base functions by engine index: 0 is a sine, 1..15 the getBaseFunction table. The old list (Sine, Tri, Saw, Square,
// Noise, Voice, Chirp as 0..6) named indices 2..6 after the wrong functions: its Saw was a Pulse, its Square a Saw, its Noise a Power.
const VOICE_WAVE = ZYN_BASE_FUNCTIONS.map((label, i) => ({ value: String(i), label }));
// AnalogFilter types by engine index (the worklet writes the index straight to Ptype).
// Types 6..8 (Peak, Low Shelf, High Shelf) boost or cut by the filter's gain, which the editor does not expose (0 dB): they would
// be flat, so only the six that do something are offered.
const FILTER_TYPE = ZYN_FILTER_TYPES.slice(0, 6).map((label, i) => ({ value: String(i), label }));
const SUB_MAG_TYPE = [
  { value: '0', label: 'Linear' }, { value: '1', label: 'dB' },
  { value: '2', label: '-40dB' }, { value: '3', label: '-60dB' },
];
const fmtOct = (v: number) => `${v > 0 ? '+' : ''}${Math.round(v)}`;

export const ZYNADDSUBFX_LAYOUT: SynthPanelLayout = {
  name: 'ZynAddSubFX',
  configKey: 'zynaddsubfx',
  tabs: [
    {
      id: 'add',
      label: 'ADD',
      sections: [
        {
          label: 'ADD SYNTH',
          controls: [
            { type: 'toggle', key: 'addEnable', label: 'ENABLE', labels: ['OFF', 'ON'] },
            { type: 'knob', key: 'addVolume', label: 'VOLUME', color: '#00ff99', min: 0, max: 1, defaultValue: 0.8, formatValue: fmtPct },
            { type: 'knob', key: 'addPanning', label: 'PAN', color: '#66ccff', min: -1, max: 1, defaultValue: 0, bipolar: true, formatValue: (v) => `${Math.round(v * 100)}%` },
            { type: 'knob', key: 'addDetune', label: 'DETUNE', color: '#ffcc00', min: -1, max: 1, defaultValue: 0, bipolar: true, formatValue: (v) => `${Math.round(v * 100)}%` },
            { type: 'knob', key: 'addOctave', label: 'OCTAVE', color: '#66ccff', min: -4, max: 4, step: 1, defaultValue: 0, bipolar: true, formatValue: fmtOct },
          ],
        },
        {
          label: 'VOICE 1',
          curves: [curves.voice(1)],
          controls: [
            { type: 'select', key: 'addVoice1Wave', label: 'WAVE', options: VOICE_WAVE },
            { type: 'knob', key: 'addVoice1Volume', label: 'VOLUME', color: '#ff9900', min: 0, max: 1, defaultValue: 1, formatValue: fmtPct },
            { type: 'knob', key: 'addVoice1Detune', label: 'DETUNE', color: '#ffcc00', min: -1, max: 1, defaultValue: 0, bipolar: true, formatValue: (v) => `${Math.round(v * 100)}%` },
          ],
        },
        {
          label: 'VOICE 2',
          curves: [curves.voice(2)],
          controls: [
            { type: 'select', key: 'addVoice2Wave', label: 'WAVE', options: VOICE_WAVE },
            { type: 'knob', key: 'addVoice2Volume', label: 'VOLUME', color: '#ff9900', min: 0, max: 1, defaultValue: 0, formatValue: fmtPct },
            { type: 'knob', key: 'addVoice2Detune', label: 'DETUNE', color: '#ffcc00', min: -1, max: 1, defaultValue: 0, bipolar: true, formatValue: (v) => `${Math.round(v * 100)}%` },
            { type: 'knob', key: 'addVoice2Octave', label: 'OCTAVE', color: '#66ccff', min: -4, max: 4, step: 1, defaultValue: 0, bipolar: true, formatValue: fmtOct },
          ],
        },
        {
          label: 'VOICE 3',
          curves: [curves.voice(3)],
          controls: [
            { type: 'select', key: 'addVoice3Wave', label: 'WAVE', options: VOICE_WAVE },
            { type: 'knob', key: 'addVoice3Volume', label: 'VOLUME', color: '#ff9900', min: 0, max: 1, defaultValue: 0, formatValue: fmtPct },
            { type: 'knob', key: 'addVoice3Detune', label: 'DETUNE', color: '#ffcc00', min: -1, max: 1, defaultValue: 0, bipolar: true, formatValue: (v) => `${Math.round(v * 100)}%` },
            { type: 'knob', key: 'addVoice3Octave', label: 'OCTAVE', color: '#66ccff', min: -4, max: 4, step: 1, defaultValue: 0, bipolar: true, formatValue: fmtOct },
          ],
        },
        {
          label: 'VOICE 4',
          curves: [curves.voice(4)],
          controls: [
            { type: 'select', key: 'addVoice4Wave', label: 'WAVE', options: VOICE_WAVE },
            { type: 'knob', key: 'addVoice4Volume', label: 'VOLUME', color: '#ff9900', min: 0, max: 1, defaultValue: 0, formatValue: fmtPct },
            { type: 'knob', key: 'addVoice4Detune', label: 'DETUNE', color: '#ffcc00', min: -1, max: 1, defaultValue: 0, bipolar: true, formatValue: (v) => `${Math.round(v * 100)}%` },
            { type: 'knob', key: 'addVoice4Octave', label: 'OCTAVE', color: '#66ccff', min: -4, max: 4, step: 1, defaultValue: 0, bipolar: true, formatValue: fmtOct },
          ],
        },
      ],
    },
    {
      id: 'sub',
      label: 'SUB',
      sections: [
        {
          label: 'SUB SYNTH',
          controls: [
            { type: 'toggle', key: 'subEnable', label: 'ENABLE', labels: ['OFF', 'ON'] },
            { type: 'knob', key: 'subVolume', label: 'VOLUME', color: '#00ff99', min: 0, max: 1, defaultValue: 0.8, formatValue: fmtPct },
            { type: 'knob', key: 'subBandwidth', label: 'BANDWIDTH', color: '#cc66ff', min: 0, max: 1, defaultValue: 0.5, formatValue: fmtPct },
            { type: 'knob', key: 'subNumHarmonics', label: 'FILTER STAGES', color: '#9966ff', min: 1, max: 5, step: 1, defaultValue: 5, formatValue: (v) => `${Math.round(v)}` },
            { type: 'knob', key: 'subPanning', label: 'PAN', color: '#66ccff', min: -1, max: 1, defaultValue: 0, bipolar: true, formatValue: (v) => `${Math.round(v * 100)}%` },
            { type: 'knob', key: 'subOctave', label: 'OCTAVE', color: '#66ccff', min: -4, max: 4, step: 1, defaultValue: 0, bipolar: true, formatValue: fmtOct },
            { type: 'knob', key: 'subDetune', label: 'DETUNE', color: '#ffcc00', min: -1, max: 1, defaultValue: 0, bipolar: true, formatValue: (v) => `${Math.round(v * 100)}%` },
            { type: 'knob', key: 'subBandwidthScale', label: 'BANDWIDTH SCALE', color: '#cc66ff', min: 0, max: 1, defaultValue: 0.5, formatValue: fmtPct },
            { type: 'select', key: 'subMagType', label: 'MAGNITUDE TYPE', options: SUB_MAG_TYPE },
          ],
        },
        {
          label: 'SUB HARMONICS',
          controls: [
            { type: 'knob', key: 'subHarmonic1', label: 'H1', color: '#9966ff', min: 0, max: 1, defaultValue: 1, formatValue: fmtPct },
            { type: 'knob', key: 'subHarmonic2', label: 'H2', color: '#9966ff', min: 0, max: 1, defaultValue: 0, formatValue: fmtPct },
            { type: 'knob', key: 'subHarmonic3', label: 'H3', color: '#9966ff', min: 0, max: 1, defaultValue: 0, formatValue: fmtPct },
            { type: 'knob', key: 'subHarmonic4', label: 'H4', color: '#9966ff', min: 0, max: 1, defaultValue: 0, formatValue: fmtPct },
            { type: 'knob', key: 'subHarmonic5', label: 'H5', color: '#9966ff', min: 0, max: 1, defaultValue: 0, formatValue: fmtPct },
            { type: 'knob', key: 'subHarmonic6', label: 'H6', color: '#9966ff', min: 0, max: 1, defaultValue: 0, formatValue: fmtPct },
          ],
        },
        {
          label: 'PAD SYNTH',
          controls: [
            { type: 'toggle', key: 'padEnable', label: 'ENABLE', labels: ['OFF', 'ON'] },
            { type: 'knob', key: 'padVolume', label: 'VOLUME', color: '#00ff99', min: 0, max: 1, defaultValue: 0.8, formatValue: fmtPct },
            { type: 'knob', key: 'padBandwidth', label: 'BANDWIDTH', color: '#cc66ff', min: 0, max: 1, defaultValue: 0.5, formatValue: fmtPct },
            { type: 'select', key: 'padQuality', label: 'QUALITY', options: [
              { value: '0', label: 'Low' }, { value: '1', label: 'Medium' },
              { value: '2', label: 'High' }, { value: '3', label: 'Ultra' },
            ]},
            { type: 'knob', key: 'padPanning', label: 'PAN', color: '#66ccff', min: -1, max: 1, defaultValue: 0, bipolar: true, formatValue: (v) => `${Math.round(v * 100)}%` },
            { type: 'knob', key: 'padBandwidthScale', label: 'BANDWIDTH SCALE', color: '#cc66ff', min: 0, max: 1, defaultValue: 0.5, formatValue: fmtPct },
            { type: 'knob', key: 'padOctave', label: 'OCTAVE', color: '#66ccff', min: -4, max: 4, step: 1, defaultValue: 0, bipolar: true, formatValue: fmtOct },
            { type: 'knob', key: 'padDetune', label: 'DETUNE', color: '#ffcc00', min: -1, max: 1, defaultValue: 0, bipolar: true, formatValue: (v) => `${Math.round(v * 100)}%` },
          ],
        },
      ],
    },
    {
      id: 'filter',
      label: 'FILTER',
      sections: [
        {
          label: 'FILTER',
          curves: [curves.filter],
          controls: [
            { type: 'select', key: 'filterType', label: 'TYPE', options: FILTER_TYPE },
            { type: 'knob', key: 'filterCutoff', label: 'CUTOFF', color: '#ffcc00', min: 0, max: 1, defaultValue: 0.8, formatValue: fmtPct },
            { type: 'knob', key: 'filterResonance', label: 'RESONANCE', color: '#ff6600', min: 0, max: 1, defaultValue: 0.2, formatValue: fmtPct },
            { type: 'knob', key: 'filterEnvAmount', label: 'ENVELOPE AMOUNT', color: '#22c55e', min: 0, max: 1, defaultValue: 0, formatValue: fmtPct },
            { type: 'knob', key: 'filterKeyTrack', label: 'KEY TRACKING', color: '#66ccff', min: 0, max: 1, defaultValue: 0.5, formatValue: fmtPct },
            { type: 'knob', key: 'filterVelocity', label: 'VELOCITY', color: '#22c55e', min: 0, max: 1, defaultValue: 0, formatValue: fmtPct },
          ],
        },
        {
          label: 'FILTER ENVELOPE',
          curves: [curves.filterEnv],
          controls: [
            { type: 'knob', key: 'filterAttack', label: 'ATTACK', color: '#22c55e', min: 0, max: 1, defaultValue: 0.01, formatValue: fmtPct },
            { type: 'knob', key: 'filterDecay', label: 'DECAY', color: '#22c55e', min: 0, max: 1, defaultValue: 0.3, formatValue: fmtPct },
            { type: 'knob', key: 'filterSustain', label: 'SUSTAIN', color: '#22c55e', min: 0, max: 1, defaultValue: 0.7, formatValue: fmtPct },
            { type: 'knob', key: 'filterRelease', label: 'RELEASE', color: '#22c55e', min: 0, max: 1, defaultValue: 0.3, formatValue: fmtPct },
          ],
        },
        {
          label: 'AMP ENVELOPE',
          curves: [curves.amp],
          controls: [
            { type: 'knob', key: 'ampAttack', label: 'ATTACK', color: '#ff3366', min: 0, max: 1, defaultValue: 0.01, formatValue: fmtPct },
            { type: 'knob', key: 'ampDecay', label: 'DECAY', color: '#ff3366', min: 0, max: 1, defaultValue: 0.1, formatValue: fmtPct },
            { type: 'knob', key: 'ampSustain', label: 'SUSTAIN', color: '#ff3366', min: 0, max: 1, defaultValue: 1, formatValue: fmtPct },
            { type: 'knob', key: 'ampRelease', label: 'RELEASE', color: '#ff3366', min: 0, max: 1, defaultValue: 0.2, formatValue: fmtPct },
          ],
        },
      ],
    },
    {
      id: 'fx',
      label: 'FX',
      sections: [
        {
          label: 'REVERB',
          controls: [
            { type: 'knob', key: 'reverbWet', label: 'WET', color: '#cc66ff', min: 0, max: 1, defaultValue: 0, formatValue: fmtPct },
            { type: 'knob', key: 'reverbSize', label: 'PRESET', color: '#cc66ff', min: 0, max: 1, defaultValue: 0.5, formatValue: (v) => `${Math.round(v * 7)}` },
          ],
        },
        {
          label: 'CHORUS',
          controls: [
            { type: 'knob', key: 'chorusWet', label: 'TYPE', color: '#33ccff', min: 0, max: 1, defaultValue: 0, formatValue: (v) => `${Math.round(v * 7)}` },
            { type: 'knob', key: 'chorusRate', label: 'PRESET', color: '#33ccff', min: 0, max: 1, defaultValue: 0, formatValue: (v) => `${Math.round(v * 7)}` },
          ],
        },
        {
          label: 'DISTORTION',
          controls: [
            { type: 'knob', key: 'distortionWet', label: 'TYPE', color: '#ff3366', min: 0, max: 1, defaultValue: 0, formatValue: (v) => `${Math.round(v * 7)}` },
            { type: 'knob', key: 'distortionDrive', label: 'PRESET', color: '#ff3366', min: 0, max: 1, defaultValue: 0.3, formatValue: (v: number) => `${Math.round(v * 7)}` },
          ],
        },
      ],
    },
  ],
};
