/**
 * atek303Params.ts - the ATEK303 parameter table (fm1-dock ATEK303 by Javier / Animatek, Open303 by Robin Schmidt,
 * GPL-3.0-or-later). Index = the shim's param id in atek303-wasm/src/atek303_shim.c:
 *   0..6   the voice's controls (atek_voice.h AT_TUNING..AT_WAVE), knobs 0..1, Wave as the oscillator index 0..13
 *   7..17  the "Fine tuning" options (AT_OPT_*), each its choice index
 *   18..33 the effect chain (fx.h FX_*), knobs 0..1, types and delay time as their index
 * Single source for the config, the knobs, the MIDI routes, the presets and the curve models.
 */

export interface Atek303ParamInfo {
  /** config key and the `atek303.<id>` paramKey */
  id: string;
  label: string;
  lo: number;
  hi: number;
  def: number;
  /** 0 = continuous, n = n choices */
  steps: number;
  /** the choice names when steps > 0 */
  choices?: readonly string[];
}

/** atek_voice.c AT_OSC_NAME */
export const ATEK303_OSCILLATORS = [
  'Saw', 'Saw + Sub', 'Fat', 'Detune + Sub', 'Shine', 'Metal', 'Growl', 'Breath',
  'Wild', 'Octaves', 'Octave Up', 'Fifth Up', 'Square + Sub', 'Square',
] as const;

const knob = (id: string, label: string, def: number): Atek303ParamInfo => ({ id, label, lo: 0, hi: 1, def, steps: 0 });
const pick = (id: string, label: string, def: number, choices: readonly string[]): Atek303ParamInfo =>
  ({ id, label, lo: 0, hi: choices.length - 1, def, steps: choices.length, choices });

/** Defaults: at_init, AT_OPT_DEFAULT and fx_init. */
export const ATEK303_PARAMS: readonly Atek303ParamInfo[] = [
  knob('tuning', 'Tuning', 0.5),
  knob('cutoff', 'Cutoff', 0.35),
  knob('resonance', 'Resonance', 0.5),
  knob('envMod', 'Envelope Mod', 0.5),
  knob('decay', 'Decay', 0.4),
  knob('accent', 'Accent', 0.5),
  pick('wave', 'Oscillator', 13, ATEK303_OSCILLATORS),
  // atek_voice.h "Fine tuning" options
  pick('pulseWidth', 'Pulse Width', 0, ['44 %', '47 %', '50 %', '53 %', '56 %']),
  pick('squareDroop', 'Square Droop', 4, ['None', '8 Hz', '15 Hz', '30 Hz', '60 Hz']),
  pick('sawReset', 'Saw Reset', 3, ['1 us', '3 us', '8 us', '20 us']),
  pick('sawDroop', 'Saw Droop', 3, ['0.7 Hz', '3 Hz', '8 Hz', '15 Hz']),
  pick('filterDrive', 'Filter Drive', 1, ['0 dB', '+6 dB', '+12 dB']),
  pick('slideTime', 'Slide Time', 1, ['60 ms', '120 ms', '220 ms']),
  pick('autoLegato', 'Auto Legato', 1, ['Off', 'On']),
  pick('otaSaturation', 'OTA Saturation', 1, ['None', 'Soft', 'Hard']),
  pick('outputSaturation', 'Output Saturation', 1, ['None', 'Soft', 'Hard']),
  pick('drift', 'Analog Drift', 1, ['None', 'Subtle', 'Marked', 'Heavy']),
  pick('unit', 'Unit', 0, ['1', '2', '3', '4']),
  // fx.h effect chain: drive -> modulation -> delay -> reverb
  pick('driveType', 'Drive Type', 0, ['Off', 'Overdrive', 'Rat', 'Fuzz']),
  knob('drive', 'Drive', 0.5),
  knob('driveTone', 'Drive Tone', 0.6),
  knob('driveLevel', 'Drive Level', 0.6),
  pick('modType', 'Modulation Type', 0, ['Chorus', 'Flanger']),
  knob('modRate', 'Modulation Rate', 0.3),
  knob('modDepth', 'Modulation Depth', 0.5),
  knob('modMix', 'Modulation Mix', 0),
  pick('delayTime', 'Delay Time', 3, ['1/16', '1/8 Triplet', '1/8', '1/8 Dotted', '1/4', '1/4 Dotted']),
  knob('delayFeedback', 'Delay Feedback', 0.45),
  knob('delayTone', 'Delay Tone', 0.5),
  knob('delayMix', 'Delay Mix', 0),
  knob('reverbDecay', 'Reverb Decay', 0.6),
  knob('reverbDamp', 'Reverb Damping', 0.4),
  knob('reverbPreDelay', 'Reverb Pre-Delay', 0.2),
  knob('reverbMix', 'Reverb Mix', 0),
];

export type Atek303Config = Record<string, number>;

export const DEFAULT_ATEK303: Atek303Config = Object.fromEntries(ATEK303_PARAMS.map((p) => [p.id, p.def]));

export const atek303ParamIndex = (id: string): number => ATEK303_PARAMS.findIndex((p) => p.id === id);
export const atek303Param = (id: string): Atek303ParamInfo | undefined => ATEK303_PARAMS.find((p) => p.id === id);
