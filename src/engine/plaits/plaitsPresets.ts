/**
 * Plaits factory presets: one per upstream engine, named after the engine (the module has no named patches).
 * Each preset is DEFAULT_PLAITS with the engine set and the knobs placed where that engine speaks clearly.
 * Drums and plucked engines keep TRIG patched (internal decay envelope pings the LPG); drones patch LEVEL.
 */
import { DEFAULT_PLAITS, PLAITS_ENGINE_NAMES, type PlaitsConfig } from './PlaitsSynth';

const TWEAKS: Partial<PlaitsConfig>[] = [
  { timbre: 0.6, morph: 0.4, harmonics: 0.3, decay: 0.6 },                      // Classic Waveshapes with Filter
  { timbre: 0.4, harmonics: 0.4, morph: 0.3 },                                  // Phase Distortion
  { harmonics: 0.0, timbre: 0.5, morph: 0.4 },                                  // Six-Op FM 1
  { harmonics: 0.3, timbre: 0.5, morph: 0.4 },                                  // Six-Op FM 2
  { harmonics: 0.6, timbre: 0.5, morph: 0.4 },                                  // Six-Op FM 3
  { harmonics: 0.2, timbre: 0.5, morph: 0.5, timbreAmount: 0.7 },               // Wave Terrain
  { harmonics: 0.3, timbre: 0.6, morph: 0.3, triggerPatched: 0, levelPatched: 1, release: 0.45 }, // String Machine
  { harmonics: 0.2, timbre: 0.7, morph: 0.5 },                                  // Chiptune
  { harmonics: 0.25, timbre: 0.6, morph: 0.7, decay: 0.55 },                    // Virtual Analog
  { harmonics: 0.4, timbre: 0.6, morph: 0.5 },                                  // Waveshaping
  { harmonics: 0.5, timbre: 0.4, morph: 0.5, timbreAmount: 0.75 },              // Two-Operator FM
  { harmonics: 0.4, timbre: 0.5, morph: 0.3 },                                  // Granular Formant
  { harmonics: 0.4, timbre: 0.5, morph: 0.5 },                                  // Harmonic
  { harmonics: 0.0, timbre: 0.4, morph: 0.5, morphAmount: 0.7 },                // Wavetable
  { harmonics: 0.3, timbre: 0.4, morph: 0.3, triggerPatched: 0, levelPatched: 1, release: 0.4 }, // Chords
  { harmonics: 0.0, timbre: 0.5, morph: 0.3, decay: 0.7 },                      // Speech
  { harmonics: 0.3, timbre: 0.6, morph: 0.6, triggerPatched: 0, levelPatched: 1, release: 0.5 }, // Granular Cloud
  { harmonics: 0.3, timbre: 0.6, morph: 0.7, decay: 0.4 },                      // Filtered Noise
  { harmonics: 0.4, timbre: 0.5, morph: 0.5, decay: 0.6 },                      // Particle Noise
  { harmonics: 0.3, timbre: 0.5, morph: 0.6 },                                  // Inharmonic String
  { harmonics: 0.5, timbre: 0.5, morph: 0.6 },                                  // Modal Resonator
  { harmonics: 0.5, timbre: 0.4, morph: 0.6, frequency: 0.375 },                 // Analog Bass Drum
  { harmonics: 0.4, timbre: 0.5, morph: 0.5 },                                  // Analog Snare Drum
  { harmonics: 0.6, timbre: 0.7, morph: 0.4 },                                  // Analog Hi-Hat
];

export const PLAITS_PRESETS: { name: string; config: PlaitsConfig }[] = PLAITS_ENGINE_NAMES.map((name, engine) => ({
  name,
  config: { ...DEFAULT_PLAITS, ...TWEAKS[engine], engine },
}));
