/**
 * Rings factory presets: one per upstream resonator model plus Disastrous Peace, named after the model
 * (the module has no named patches). Each preset is DEFAULT_RINGS with the model set.
 */
import { DEFAULT_RINGS, RINGS_MODEL_NAMES, type RingsConfig } from './RingsSynth';

const TWEAKS: Partial<RingsConfig>[] = [
  { structure: 0.25, brightness: 0.5, damping: 0.5 },                 // Modal Resonator
  { structure: 0.4, brightness: 0.6, damping: 0.6, polyphony: 1 },    // Sympathetic Strings
  { structure: 0.3, brightness: 0.6, damping: 0.55 },                 // Modulated Inharmonic String
  { structure: 0.4, brightness: 0.5, damping: 0.5 },                  // Two-Operator FM Voice
  { structure: 0.3, brightness: 0.6, damping: 0.6, polyphony: 1 },    // Sympathetic Strings Quantized
  { structure: 0.3, brightness: 0.5, damping: 0.7 },                  // String and Reverb
  { structure: 0.3, brightness: 0.5, damping: 0.6, polyphony: 2 },    // Disastrous Peace
];

export const RINGS_PRESETS: { name: string; config: RingsConfig }[] = RINGS_MODEL_NAMES.map((name, model) => ({
  name,
  config: { ...DEFAULT_RINGS, ...TWEAKS[model], model },
}));
