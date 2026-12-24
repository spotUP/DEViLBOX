import type { SynthPanelLayout } from '@/types/synthPanel';
import { toneAdsrCurve } from '@/components/instruments/curves/toneCurves';

const fmtHz = (v: number) => `${Math.round(v)} Hz`;
const fmtMs = (v: number) => `${Math.round(v)} ms`;
const fmtPct = (v: number) => `${Math.round(v)}%`;
const fmtDb = (v: number) => `${Math.round(v)}dB`;

export const CHIP_SYNTH_LAYOUT: SynthPanelLayout = {
  name: 'Chip Synth',
  configKey: 'chipSynth',
  tabs: [
    {
      id: 'main',
      label: 'MAIN',
      sections: [
        {
          label: 'AMP',
          controls: [
            { type: 'knob', key: '~volume', label: 'VOLUME', color: '#00ff99', min: -60, max: 0, defaultValue: -12, formatValue: fmtDb },
            { type: 'knob', key: '~pan', label: 'PAN', color: '#66ccff', min: -100, max: 100, defaultValue: 0, bipolar: true, formatValue: (v) => v === 0 ? 'C' : v > 0 ? `R${Math.round(v)}` : `L${Math.round(-v)}` },
          ],
        },
        {
          label: 'SOUND',
          controls: [
            { type: 'knob', key: 'bitDepth', label: 'BITS', min: 4, max: 16, defaultValue: 8, formatValue: (v) => `${Math.round(v)}` },
            { type: 'knob', key: 'sampleRate', label: 'RATE', min: 4000, max: 44100, defaultValue: 22050, formatValue: fmtHz },
          ],
        },
        {
          label: 'ENVELOPE',
          curves: [toneAdsrCurve({ label: 'Amp envelope', attack: 'envelope.attack', decay: 'envelope.decay', sustain: 'envelope.sustain', release: 'envelope.release' })],
          controls: [
            { type: 'knob', key: 'envelope.attack', label: 'A', formatValue: fmtMs },
            { type: 'knob', key: 'envelope.decay', label: 'D', formatValue: fmtMs },
            { type: 'knob', key: 'envelope.sustain', label: 'S', formatValue: fmtPct },
            { type: 'knob', key: 'envelope.release', label: 'R', formatValue: fmtMs },
          ],
        },
        {
          label: 'VIBRATO',
          controls: [
            { type: 'knob', key: 'vibrato.speed', label: 'SPEED', min: 0, max: 20, formatValue: fmtHz },
            { type: 'knob', key: 'vibrato.depth', label: 'DEPTH', min: 0, max: 100, formatValue: fmtPct },
            { type: 'knob', key: 'vibrato.delay', label: 'DELAY', min: 0, max: 1000, formatValue: fmtMs },
          ],
        },
      ],
    },
  ],
};
