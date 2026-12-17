/**
 * Elements factory presets: one per upstream resonator model, named after the model (the module has no named patches).
 * Each preset is DEFAULT_ELEMENTS with the model set and the exciter placed where that model speaks clearly.
 */
import { DEFAULT_ELEMENTS, ELEMENTS_MODEL_NAMES, type ElementsConfig } from './ElementsSynth';

const TWEAKS: Partial<ElementsConfig>[] = [
  { strike: 0.8, geometry: 0.4, brightness: 0.5, damping: 0.6 },              // Modal Resonator
  // String: Geometry is the dispersion control here; 0.25 is its harmonic dead zone (string.h set_dispersion), so the note is in tune
  { strike: 0.7, bow: 0.3, geometry: 0.25, brightness: 0.6, damping: 0.7 },
  { strike: 0.6, geometry: 0.5, brightness: 0.55, damping: 0.7, space: 0.5 }, // Strings
];

export const ELEMENTS_PRESETS: { name: string; config: ElementsConfig }[] = ELEMENTS_MODEL_NAMES.map((name, model) => ({
  name,
  config: { ...DEFAULT_ELEMENTS, ...TWEAKS[model], model },
}));
