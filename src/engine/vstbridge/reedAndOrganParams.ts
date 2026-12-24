/**
 * Parameter names of the tonewheel organ and the melodica: index = WASM parameter id.
 * The order is the parameter enum of juce-wasm/tonewheel/TonewheelOrganSynth.cpp and juce-wasm/melodica/MelodicaSynth.cpp.
 */
export const TONEWHEEL_PARAMETER_ORDER = [
  'drawbar16', 'drawbar513', 'drawbar8', 'drawbar4', 'drawbar223', 'drawbar2', 'drawbar135', 'drawbar113', 'drawbar1',
  'percussion', 'percussionFast', 'percussionSoft', 'click', 'vibratoType', 'vibratoDepth', 'overdrive', 'volume',
] as const;

export const MELODICA_PARAMETER_ORDER = [
  'breath', 'brightness', 'vibratoRate', 'vibratoDepth', 'detune', 'noise', 'portamento', 'attack', 'release', 'volume',
] as const;
