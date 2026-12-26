/**
 * The TB-303 models: which controls each one has, and what the engine gets for a control the chosen model lacks.
 * One table for the sound (DB303Synth) and for the drawn panel. Controls are named by their panel label.
 */
import type { TB303Model } from '@typedefs/instrument/tonejs';

/** A song that never stored a model has every control, as before models existed. */
export const DEFAULT_TB303_MODEL: TB303Model = 'everything';

const ORIGINAL = [
  'Engine', 'Preset', 'Tone', 'Cutoff', 'Resonance', 'Envelope Modulation', 'Decay', 'Accent', 'Level',
  'Waveform', 'Saw', 'Pulse', // the waveform switch is labelled with its position
];
const DEVIL_FISH = [
  ...ORIGINAL, 'Soft Attack', 'Normal Decay', 'Accent Decay', 'Filter Tracking', 'Overdrive Amount', 'Slide', 'Speed',
  'Muffler', 'Accent Sweep', 'High Resonance', 'Filter FM',
];

/** Controls present per model; 'all' = no control is missing. */
export const TB303_MODEL_CONTROLS: Readonly<Record<TB303Model, readonly string[] | 'all'>> = {
  original: ORIGINAL,
  devilFish: DEVIL_FISH,
  moddedOut: [...DEVIL_FISH, 'Sub Oscillator'],
  everything: 'all',
};

export function tb303ModelHasControl(model: TB303Model | undefined, label: string): boolean {
  const controls = TB303_MODEL_CONTROLS[model ?? DEFAULT_TB303_MODEL] ?? 'all';
  return controls === 'all' || controls.includes(label);
}

/**
 * Control -> engine parameter -> value that takes the mod out of the sound. DB303.wasm has no source here, so each
 * value was read from the engine's own memory and checked by rendering (2026-12-26). Not listed, because the engine
 * ignores them: Speed, Accent Sweep, High Resonance, Accent Attack, Slide Curve, Tempo Relative, Volume Envelope
 * Decay and Sustain. Silent once the parameters below are neutral: the Korg row (only the MissThang-20 filter reads
 * it), Sub Wave, LFO rate / contour / wave, and the other phaser, delay, chorus and overdrive knobs.
 * Oversampling is render quality, not a mod: it keeps its stored value on every model.
 */
export const TB303_NEUTRAL: Readonly<Record<string, Readonly<Record<string, number>>>> = {
  'Soft Attack': { softAttack: 0.25 },            // 0.3 * 10000^v ms = 3 ms, the engine's own value
  'Accent Decay': { accentDecay: Math.log(200 / 30) / Math.log(100) }, // 30 * 100^v ms = 200 ms, fixed on the hardware
  'Slide': { slideTime: 58 / 358 },               // 2 + 358 * v ms = 60 ms
  'Filter Tracking': { filterTracking: 0 },
  'Filter FM': { filterFmDepth: 0 },
  'Overdrive Amount': { overdrive: 0 },           // also what the Muffler sets
  'Overdrive Dry / Wet': { overdriveMix: 1 },
  'Overdrive Model': { overdriveModel: 0 },
  'Sub Oscillator': { subOscGain: 0 },
  'Sub Wave': { subOscBlend: 1 },
  'Pulse Width': { pulseWidth: 0 },               // 50 %
  'Pitch to Pulse Width': { pitchToPw: 1 },       // the engine starts at 1, and songs without the value play so
  'Bass': { passbandCompensation: Math.sqrt(0.9) }, // the engine's own 0.15 compensation
  'Rez': { resTracking: 0.3 },                    // the engine's own value
  'Saturation': { filterInputDrive: 0 },          // gain 1
  'Bite': { diodeCharacter: 0 },
  'Tension': { duffingAmount: 0, lfoStiffDepth: 0 },  // Mojo and LFO page both have a Tension and a Filter
  'Low Pass / Band Pass': { lpBpMix: 0 },
  'Stage Nonlinearity': { stageNLAmount: 0 },
  'Filter': { filterSelect: 0, lfoFilterDepth: 0 },   // the diode ladder
  'Pitch': { lfoPitchDepth: 0 },
  'Pulse Width Modulation': { lfoPwmDepth: 0 },
  'Accent Soft Attack': { accentSoftAttack: Math.log(5) / Math.log(100) }, // 100^v ms: the engine's own 5 ms
  'Ensemble': { ensembleAmount: 0 },
  'Dimension Mode': { chorusMode: 0 },
  'Phaser Mix': { phaserMix: 0 },
  'Delay Mix': { delayMix: 0 },
};

/** Engine start values that differ from the neutral one, for a mod that comes back in a song that never stored it. */
const ENGINE_START: Readonly<Record<string, number>> = { softAttack: 0, duffingAmount: 0.03, delayMix: 0.3 };

export const tb303EngineStart = (param: string, neutral: number): number => ENGINE_START[param] ?? neutral;

/** Engine parameters the model must not have, with their neutral values. Normal Decay is not here: it follows Decay. */
export function tb303HiddenParams(model: TB303Model | undefined): Readonly<Record<string, number>> {
  return Object.assign({}, ...Object.entries(TB303_NEUTRAL).filter(([label]) => !tb303ModelHasControl(model, label)).map(([, params]) => params));
}
