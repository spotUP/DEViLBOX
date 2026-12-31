/**
 * OB-Xf parameter ids, in OBXfParam enum order (juce-wasm/obxf/OBXfWASM.cpp): index = WASM param id.
 * Names are the OB-Xf preset XML attribute names (and the JUCE UI parameter ids).
 */
export const OBXF_PARAMETER_ORDER = [
  'Volume', 'Transpose', 'Tune', 'Polyphony', 'HQMode', 'UnisonVoices', 'Portamento', 'Unison', 'UnisonDetune',
  'EnvLegatoMode', 'NotePriority', 'Osc1Pitch', 'Osc2Pitch', 'Osc2Detune', 'Osc1SawWave', 'Osc1PulseWave',
  'Osc2SawWave', 'Osc2PulseWave', 'OscPW', 'Osc2PWOffset', 'OscSync', 'OscCrossmod', 'OscBrightness', 'Osc1Mix',
  'Osc2Mix', 'RingModMix', 'NoiseMix', 'NoiseColor', 'FilterCutoff', 'FilterResonance', 'Filter4PoleMode',
  'FilterMode', 'FilterEnvAmount', 'FilterKeyFollow', 'Filter2PoleBPBlend', 'Filter2PolePush', 'Filter4PoleXpander',
  'FilterXpanderMode', 'FilterEnvInvert', 'FilterEnvAttack', 'FilterEnvDecay', 'FilterEnvSustain', 'FilterEnvRelease',
  'FilterEnvAttackCurve', 'VelToFilterEnv', 'AmpEnvAttack', 'AmpEnvDecay', 'AmpEnvSustain', 'AmpEnvRelease',
  'AmpEnvAttackCurve', 'VelToAmpEnv', 'EnvToPitchAmount', 'EnvToPitchBothOscs', 'EnvToPitchInvert', 'EnvToPWAmount',
  'EnvToPWBothOscs', 'EnvToPWInvert', 'LFO1Rate', 'LFO1TempoSync', 'LFO1ModAmount1', 'LFO1ModAmount2', 'LFO1Wave1',
  'LFO1Wave2', 'LFO1Wave3', 'LFO1PW', 'LFO1ToOsc1Pitch', 'LFO1ToOsc2Pitch', 'LFO1ToFilterCutoff', 'LFO1ToOsc1PW',
  'LFO1ToOsc2PW', 'LFO1ToVolume', 'LFO2Rate', 'LFO2TempoSync', 'LFO2ModAmount1', 'LFO2ModAmount2', 'LFO2Wave1',
  'LFO2Wave2', 'LFO2Wave3', 'LFO2PW', 'LFO2ToOsc1Pitch', 'LFO2ToOsc2Pitch', 'LFO2ToFilterCutoff', 'LFO2ToOsc1PW',
  'LFO2ToOsc2PW', 'LFO2ToVolume', 'PitchBendUp', 'PitchBendDown', 'BendOsc2Only', 'VibratoRate', 'VibratoWave',
  'PortamentoSlop', 'FilterSlop', 'EnvelopeSlop', 'LevelSlop', 'PanVoice1', 'PanVoice2', 'PanVoice3', 'PanVoice4',
  'PanVoice5', 'PanVoice6', 'PanVoice7', 'PanVoice8', 'VoiceReassign', 'Osc2Keytrack',
] as const;

/** Preset/config name to WASM param id. */
export const OBXF_PARAM_ID: Record<string, number> = Object.fromEntries(OBXF_PARAMETER_ORDER.map((name, id) => [name, id]));

/** Where the engine of this app starts from another value than the drawn editor of OB-Xf (its Init patch). */
export const OBXF_ENGINE_START: Record<string, number> = {
  Polyphony: 0.25, UnisonVoices: 0.25, OscPW: 0.5,
  LFO1Wave2: 0, LFO1Wave3: 0, LFO1PW: 0.5, LFO2Wave2: 0, LFO2Wave3: 0, LFO2PW: 0.5,
};
