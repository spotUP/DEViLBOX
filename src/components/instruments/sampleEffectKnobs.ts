/** The knobs of the sample editor's effect dialogs. */
import { BAND_PASS_OFF, delaySample, reverbSample, type ConvolutionOptions, type DelayOptions, type EffectScope, type ReverbOptions } from '@lib/audio/tailEffects';
import {
  amplitudeModulate, compress, equalise, exciter, flanger, frequencyModulate, grainStretch, mixPaste, phaseModulate, replaceRegion,
  saturate, secondSignal, selectiveEqualise, sweptFilter, vocode,
  EQUALISER_10_BANDS, EQUALISER_3_BANDS, SWEEP_KINDS,
  type ExciterOptions, type SaturateOptions, type SweptFilterOptions, type VocoderOptions,
} from '@lib/audio/sampleEffects';
import type { EffectKnob } from './SampleEffectDialog';

const percent = (v: number) => `${Math.round(v)}%`;
const ms = (v: number) => `${Math.round(v)} ms`;
const mix = (defaultValue: number): EffectKnob => ({ label: 'Dry / Wet', min: 0, max: 100, defaultValue, format: percent, title: '0% is the sample alone, 100% is the effect alone' });

export const REVERB_KNOBS: Record<keyof ReverbOptions, EffectKnob> = {
  mix: mix(30),
  decayMs: { label: 'Decay', min: 50, max: 8000, defaultValue: 1200, format: ms, title: 'Time the reverb takes to die away', logarithmic: true },
};

export const CONVOLUTION_KNOBS: Record<keyof ConvolutionOptions, EffectKnob> = {
  mix: mix(50),
  length: { label: 'Impulse Length', min: 1, max: 100, defaultValue: 100, format: percent, title: 'How much of the impulse sample is used, from its start (10 seconds at most)' },
};

export const DELAY_KNOBS: Record<keyof DelayOptions, EffectKnob> = {
  mix: mix(35),
  delayMs: { label: 'Delay', min: 1, max: 1000, defaultValue: 180, format: ms, title: 'Time between echoes', logarithmic: true },
  echoes: { label: 'Echoes', min: 1, max: 16, defaultValue: 5, format: (v) => `${Math.round(v)}`, title: 'Number of echoes' },
  feedback: { label: 'Feedback', min: 0, max: 100, defaultValue: 60, format: percent, title: 'Level of each echo against the one before' },
  detune: { label: 'Detune', min: 0, max: 100, defaultValue: 0, format: (v) => `${Math.round(v)} cents`, title: 'Slow pitch swing of the echoes, every second echo the other way' },
  bandPassHz: { label: 'Band Pass', min: BAND_PASS_OFF, max: 12000, defaultValue: BAND_PASS_OFF, format: (v) => (Math.round(v) <= BAND_PASS_OFF ? 'Off' : `${Math.round(v)} Hz`), title: 'Centre of the band-pass filter on the echoes; fully left is off', logarithmic: true },
  saturation: { label: 'Saturation', min: 0, max: 100, defaultValue: 0, format: percent, title: 'Tape-like drive on the echoes' },
};

const whole = (v: number) => `${Math.round(v)}`;
const hz = (v: number) => (v >= 1000 ? `${(v / 1000).toFixed(v >= 10000 ? 0 : 1)} kHz` : `${Math.round(v)} Hz`);
const frames = (v: number) => `${Math.round(v)} frames`;
const volume: EffectKnob = { label: 'Volume', min: 0, max: 1000, defaultValue: 100, format: percent, title: 'Level of the result' };
const depth = (title: string): EffectKnob => ({ label: 'Depth', min: 0, max: 100, defaultValue: 100, format: percent, title });
const bandKnobs = (bands: number[]): Record<string, EffectKnob> => Object.fromEntries(bands.map((f) =>
  [`band${f}`, { label: hz(f), min: -24, max: 24, defaultValue: 0, format: (v: number) => `${Math.round(v)} dB`, title: `Gain of the band around ${hz(f)}` }]));

type Values = Record<string, number>;

/** One effect of the sample editor: its dialog knobs and its render. `clip` is the clipboard for the effects that need it. */
export interface SampleEffect {
  label: string;
  /** Tooltip of the toolbar button. */
  title: string;
  knobs: Record<string, EffectKnob>;
  /** Needs something on the clipboard. */
  clipboard?: boolean;
  run: (buffer: AudioBuffer, scope: EffectScope, v: Values, clip: AudioBuffer | null) => AudioBuffer;
}

/** An effect on each channel of the region. */
const each = (fx: (x: Float32Array, rate: number, v: Values, channel: number) => Float32Array): SampleEffect['run'] =>
  (buffer, scope, v) => replaceRegion(buffer, scope, (x, c) => fx(x, buffer.sampleRate, v, c));
/** The same with the clipboard as second signal. */
const withClip = (fx: (x: Float32Array, m: Float32Array, v: Values, rate: number) => Float32Array): SampleEffect['run'] =>
  (buffer, scope, v, clip) => (clip ? replaceRegion(buffer, scope, (x, c) => fx(x, secondSignal(clip, c), v, buffer.sampleRate)) : buffer);
const equaliser = (bands: number[], q: number): SampleEffect['run'] =>
  each((x, rate, v) => equalise(x, rate, bands, bands.map((f) => v[`band${f}`]), q));

export const SAMPLE_EFFECTS = {
  reverb: { label: 'Reverb', title: 'Reverb on the selection or the whole sample; the tail goes into the loop, or lengthens a sample without one',
    knobs: REVERB_KNOBS, run: (b, s, v) => reverbSample(b, s, v as ReverbOptions) },
  delay: { label: 'Delay', title: 'Delay with detune, band-pass and saturation; the tail goes into the loop, or lengthens a sample without one',
    knobs: DELAY_KNOBS, run: (b, s, v) => delaySample(b, s, v as DelayOptions) },
  compressor: { label: 'Compressor', title: 'Evens out the level: every half wave above the threshold is turned down to it, then the whole is brought back up',
    knobs: { threshold: { label: 'Threshold', min: 10, max: 100, defaultValue: 80, format: percent, title: 'Level, against the peak, above which half waves are turned down' } },
    run: each((x, _r, v) => compress(x, v.threshold / 100)) },
  saturation: { label: 'Saturation', title: 'Adds harmonics by folding the wave, with band-pass and squash',
    knobs: {
      harmonics: { label: 'Harmonics', min: 1, max: 100, defaultValue: 10, format: whole, title: 'How far the wave is folded over' },
      bandPass: { label: 'Band Pass', min: 0, max: 100, defaultValue: 0, format: (v) => (Math.round(v) ? whole(v) : 'Off'), title: 'Band-pass on the folded signal, low to high; fully left is off' },
      compand: { label: 'Compand', min: 0, max: 150, defaultValue: 0, format: whole, title: 'Squashes the peaks of the folded signal' },
      mix: mix(50),
      volume,
    },
    run: each((x, rate, v) => saturate(x, rate, v as SaturateOptions)) },
  sweptFilter: { label: 'Swept Filter', title: 'High-pass and resonant low-pass with grit; with a sweep the filter moves from the High Pass to the Low Pass frequency across the selection or the sample',
    knobs: {
      highPass: { label: 'High Pass', min: 1, max: 28000, defaultValue: 20, format: hz, title: 'Everything below is removed; start of the sweep', logarithmic: true },
      lowPass: { label: 'Low Pass', min: 1, max: 28000, defaultValue: 4000, format: hz, title: 'Everything above is removed; end of the sweep', logarithmic: true },
      resonance: { label: 'Resonance', min: 0, max: 9, defaultValue: 4, format: whole, title: 'Peak at the filter frequency' },
      sweep: { label: 'Sweep', min: 0, max: SWEEP_KINDS.length - 1, defaultValue: 0, format: (v) => SWEEP_KINDS[Math.round(v)], title: 'Kind of filter that moves across the sound; None keeps the filter still' },
      volume,
    },
    run: each((x, rate, v) => sweptFilter(x, rate, v as SweptFilterOptions)) },
  exciter: { label: 'Exciter', title: 'Brightens: the highs are smeared by a short noise reverb and laid back slightly late',
    knobs: {
      frequency: { label: 'Frequency', min: 2000, max: 28000, defaultValue: 6000, format: hz, title: 'Only what lies above is excited', logarithmic: true },
      smear: { label: 'Smear', min: 1, max: 100, defaultValue: 20, format: whole, title: 'Length of the smear' },
      phase: { label: 'Phase', min: 0, max: 20, defaultValue: 2, format: frames, title: 'How late the excited signal comes' },
      mix: { ...mix(40), label: 'Amount', title: 'Level of the excited signal over the sample' },
    },
    run: each((x, rate, v, c) => exciter(x, rate, v as ExciterOptions, c)) },
  grainStretch: { label: 'Grain Stretch', title: 'Lengthens the sound the way 1990s samplers did: short grains, each repeated. Loop points stay where they are',
    knobs: {
      grain: { label: 'Grain Size', min: 16, max: 10000, defaultValue: 1000, format: frames, title: 'Length of one grain', logarithmic: true },
      stretch: { label: 'Stretch', min: 1, max: 20, defaultValue: 2, format: (v) => `${Math.round(v)} times`, title: 'How many times each grain plays' },
    },
    run: each((x, _r, v) => grainStretch(x, v.grain, v.stretch)) },
  equaliser3: { label: 'Equaliser 3 Bands', title: 'Bass, middle and treble gain',
    knobs: bandKnobs(EQUALISER_3_BANDS), run: equaliser(EQUALISER_3_BANDS, 0.5) },
  equaliser10: { label: 'Equaliser 10 Bands', title: 'Gain for ten bands, one octave each',
    knobs: bandKnobs(EQUALISER_10_BANDS), run: equaliser(EQUALISER_10_BANDS, 1.4) },
  amplitudeModulation: { label: 'Amplitude Modulation', title: 'The clipboard, repeated, sets the level of the sample (ring modulation)', clipboard: true,
    knobs: { depth: depth('0% is the sample alone, 100% is fully modulated') },
    run: withClip((x, m, v) => amplitudeModulate(x, m, v.depth / 100)) },
  frequencyModulation: { label: 'Frequency Modulation', title: 'The clipboard, repeated, speeds the sample up and slows it down', clipboard: true,
    knobs: { depth: { ...depth('100% reaches twice the speed and standstill'), defaultValue: 20 } },
    run: withClip((x, m, v) => frequencyModulate(x, m, v.depth / 100)) },
  phaseModulation: { label: 'Phase Modulation', title: 'The clipboard, repeated, shifts the sample back and forth in time', clipboard: true,
    knobs: { depth: { label: 'Depth', min: 0, max: 1000, defaultValue: 50, format: frames, title: 'Largest shift either way', logarithmic: false } },
    run: withClip((x, m, v) => phaseModulate(x, m, v.depth)) },
  flanger: { label: 'Flanger', title: 'A delayed copy over the sample; the clipboard, repeated, moves the delay', clipboard: true,
    knobs: {
      depth: { label: 'Depth', min: 1, max: 2000, defaultValue: 200, format: frames, title: 'Longest delay of the copy', logarithmic: true },
      mix: { ...mix(70), label: 'Amount', title: 'Level of the delayed copy' },
    },
    run: withClip((x, m, v) => flanger(x, m, v.depth, v.mix / 100)) },
  vocoder: { label: 'Vocoder', title: 'Eight bands: the clipboard (speech, drums) shapes the sample. Copy the voice first, then run this on a bright sustained sound', clipboard: true,
    knobs: {
      envelope: { label: 'Envelope', min: 1, max: 9, defaultValue: 3, format: whole, title: 'How slowly each band falls' },
      swap: { label: 'Swap', min: 0, max: 1, defaultValue: 0, format: (v) => (v > 0.5 ? 'Sample shapes clipboard' : 'Clipboard shapes sample'), title: 'Which of the two is the voice' },
      highBand: { label: 'High Band', min: 0, max: 100, defaultValue: 25, format: whole, title: 'Extra level of the top band, for consonants' },
      q: { label: 'Band Width', min: 1, max: 20, defaultValue: 5, format: whole, title: 'Higher is narrower and more robotic' },
      volume,
    },
    run: withClip((x, m, v, rate) => vocode(x, m, rate, v as VocoderOptions)) },
  selectiveEqualiser: { label: 'Selective Equaliser', title: 'Ten bands set by the clipboard: the sample takes on the tone colour of what was copied', clipboard: true,
    knobs: { amount: { ...depth('0% is the sample alone, 100% is fully coloured'), label: 'Amount' } },
    run: withClip((x, m, v, rate) => selectiveEqualise(x, m, rate, v.amount / 100)) },
  pasteMixStretched: { label: 'Paste Mix Stretched', title: 'Mix the clipboard over the selection or the whole sample, stretched to its length', clipboard: true,
    knobs: { level: { label: 'Level', min: 0, max: 200, defaultValue: 100, format: percent, title: 'Level of the clipboard' } },
    run: withClip((x, m, v) => mixPaste(x, m, 'stretch', v.level / 100)) },
  pasteMixRepeated: { label: 'Paste Mix Repeated', title: 'Mix the clipboard over the selection or the whole sample at its own pitch, repeated until the end', clipboard: true,
    knobs: { level: { label: 'Level', min: 0, max: 200, defaultValue: 100, format: percent, title: 'Level of the clipboard' } },
    run: withClip((x, m, v) => mixPaste(x, m, 'wrap', v.level / 100)) },
} satisfies Record<string, SampleEffect>;

export type SampleEffectId = keyof typeof SAMPLE_EFFECTS;
