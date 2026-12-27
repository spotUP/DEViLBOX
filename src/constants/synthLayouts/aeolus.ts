import type { ControlDescriptor, SynthPanelLayout } from '@/types/synthPanel';
import { AEOLUS_STOPS, AEOLUS_TEMPERAMENTS, type AeolusStop } from '@/engine/aeolus/aeolusStops';

const fmtPct = (v: number) => `${Math.round(v * 100)}%`;
/** A 0-1 value in the unit the engine scales it to (aeolus_set_param in aeolus-wasm/src/aeolus_bridge.cpp). */
const scaled = (from: number, span: number, unit: string, digits = 1) => (v: number) => `${(from + v * span).toFixed(digits)} ${unit}`;

const stopToggles = (stops: readonly AeolusStop[]): ControlDescriptor[] =>
  stops.map(({ key, name }) => ({ type: 'toggle', key, label: name, labels: ['OFF', 'ON'] }));

export const AEOLUS_LAYOUT: SynthPanelLayout = {
  name: 'Aeolus Organ',
  configKey: 'aeolus',
  tabs: [
    {
      id: 'great',
      label: 'GREAT',
      sections: [
        {
          label: 'GREAT STOPS',
          controls: [
            ...stopToggles(AEOLUS_STOPS.great),
          ],
        },
        {
          label: 'GREAT EXPRESSION',
          controls: [
            { type: 'knob', key: 'greatExpression', label: 'EXPR', color: '#00ff99', min: 0, max: 1, defaultValue: 1, formatValue: fmtPct },
          ],
        },
      ],
    },
    {
      id: 'swell',
      label: 'SWELL',
      sections: [
        {
          label: 'SWELL STOPS',
          controls: [
            ...stopToggles(AEOLUS_STOPS.swell),
          ],
        },
        {
          label: 'SWELL EXPRESSION',
          controls: [
            { type: 'knob', key: 'swellExpression', label: 'EXPR', color: '#00ff99', min: 0, max: 1, defaultValue: 0.7, formatValue: fmtPct },
          ],
        },
      ],
    },
    {
      id: 'pedal',
      label: 'PEDAL',
      sections: [
        {
          label: 'PEDAL STOPS',
          controls: [
            ...stopToggles(AEOLUS_STOPS.pedal),
          ],
        },
        {
          label: 'PEDAL EXPRESSION',
          controls: [
            { type: 'knob', key: 'pedalExpression', label: 'Pedal Expression', color: '#00ff99', min: 0, max: 1, defaultValue: 1, formatValue: fmtPct },
          ],
        },
        {
          label: 'COUPLERS',
          controls: [
            { type: 'toggle', key: 'couplerSwellGreat', label: 'SW-GT', labels: ['OFF', 'ON'] },
            { type: 'toggle', key: 'couplerGreatPedal', label: 'GT-PD', labels: ['OFF', 'ON'] },
            { type: 'toggle', key: 'couplerSwellPedal', label: 'SW-PD', labels: ['OFF', 'ON'] },
            { type: 'toggle', key: 'couplerSwellOctave', label: 'SW OCT', labels: ['OFF', 'ON'] },
          ],
        },
      ],
    },
    {
      id: 'fx',
      label: 'FX',
      sections: [
        {
          label: 'TREMULANT',
          controls: [
            { type: 'toggle', key: 'tremulantOn', label: 'TREM', labels: ['OFF', 'ON'] },
            { type: 'knob', key: 'tremulantSpeed', label: 'SPEED', color: '#9966ff', min: 0, max: 1, defaultValue: 0.5, formatValue: scaled(2, 6, 'Hz') },
            { type: 'knob', key: 'tremulantDepth', label: 'DEPTH', color: '#cc66ff', min: 0, max: 1, defaultValue: 0.5, formatValue: fmtPct },
          ],
        },
        {
          label: 'REVERB',
          controls: [
            { type: 'knob', key: 'reverbAmount', label: 'AMOUNT', color: '#33ccff', min: 0, max: 1, defaultValue: 0.3, formatValue: fmtPct },
            { type: 'knob', key: 'reverbSize', label: 'SIZE', color: '#33ccff', min: 0, max: 1, defaultValue: 0.5, formatValue: scaled(1, 9, 's') },
            { type: 'knob', key: 'reverbDelay', label: 'Delay', color: '#33ccff', min: 0, max: 1, defaultValue: 0.04 / 0.14, formatValue: scaled(10, 140, 'ms', 0) },
            { type: 'knob', key: 'reverbBassTime', label: 'Bass Time', color: '#33ccff', min: 0, max: 1, defaultValue: 4 / 14, formatValue: scaled(1, 14, 's') },
            { type: 'knob', key: 'reverbTrebleTime', label: 'Treble Time', color: '#33ccff', min: 0, max: 1, defaultValue: 1.5 / 4.5, formatValue: scaled(0.5, 4.5, 's') },
          ],
        },
        {
          label: 'AUDIO',
          controls: [
            { type: 'knob', key: 'azimuth', label: 'Position', color: '#33ccff', min: 0, max: 1, defaultValue: 0.5, formatValue: (v) => `${Math.round((v - 0.5) * 200)}%` },
            { type: 'knob', key: 'stereoWidth', label: 'Stereo Width', color: '#33ccff', min: 0, max: 1, defaultValue: 0.8, formatValue: fmtPct },
            { type: 'knob', key: 'directLevel', label: 'Direct Sound', color: '#33ccff', min: 0, max: 1, defaultValue: 0.56, formatValue: fmtPct },
            { type: 'knob', key: 'reflectLevel', label: 'Reflections', color: '#33ccff', min: 0, max: 1, defaultValue: 0.25, formatValue: fmtPct },
          ],
        },
        {
          label: 'MASTER',
          controls: [
            { type: 'knob', key: 'volume', label: 'VOLUME', color: '#00ff99', min: 0, max: 1, defaultValue: 0.8, formatValue: fmtPct },
            { type: 'knob', key: 'windPressure', label: 'WIND', color: '#ff9900', min: 0, max: 1, defaultValue: 0.5, formatValue: fmtPct },
            { type: 'knob', key: 'tuning', label: 'TUNE', color: '#ffcc00', min: 415, max: 466, defaultValue: 440, formatValue: (v) => `${Math.round(v)} Hz` },
            { type: 'select', key: 'temperament', label: 'Temperament', options: AEOLUS_TEMPERAMENTS.map((label, value) => ({ value, label })) },
          ],
        },
      ],
    },
  ],
};
