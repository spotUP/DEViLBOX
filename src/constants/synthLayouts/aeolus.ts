import type { ControlDescriptor, SynthPanelLayout } from '@/types/synthPanel';
import { AEOLUS_STOPS, type AeolusStop } from '@/engine/aeolus/aeolusStops';

const fmtPct = (v: number) => `${Math.round(v * 100)}%`;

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
            { type: 'knob', key: 'tremulantSpeed', label: 'SPEED', color: '#9966ff', min: 0, max: 1, defaultValue: 0.5, formatValue: fmtPct },
            { type: 'knob', key: 'tremulantDepth', label: 'DEPTH', color: '#cc66ff', min: 0, max: 1, defaultValue: 0.5, formatValue: fmtPct },
          ],
        },
        {
          label: 'REVERB',
          controls: [
            { type: 'knob', key: 'reverbAmount', label: 'AMOUNT', color: '#33ccff', min: 0, max: 1, defaultValue: 0.3, formatValue: fmtPct },
            { type: 'knob', key: 'reverbSize', label: 'SIZE', color: '#33ccff', min: 0, max: 1, defaultValue: 0.5, formatValue: fmtPct },
          ],
        },
        {
          label: 'MASTER',
          controls: [
            { type: 'knob', key: 'volume', label: 'VOLUME', color: '#00ff99', min: 0, max: 1, defaultValue: 0.8, formatValue: fmtPct },
            { type: 'knob', key: 'windPressure', label: 'WIND', color: '#ff9900', min: 0, max: 1, defaultValue: 0.5, formatValue: fmtPct },
            { type: 'knob', key: 'tuning', label: 'TUNE', color: '#ffcc00', min: 415, max: 466, defaultValue: 440, formatValue: (v) => `${Math.round(v)} Hz` },
          ],
        },
      ],
    },
  ],
};
