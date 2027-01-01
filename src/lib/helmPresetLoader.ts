export interface HelmPresetFile {
  settings?: Record<string, number>;
}

/** Helm's controls by name, in PARAM_DEFS order (juce-wasm/helm/HelmWASM.cpp): index = WASM parameter id. */
export const HELM_PARAMETER_ORDER = [
  'volume', 'polyphony', 'legato', 'velocity_track', 'pitch_bend_range', 'portamento',
  'portamento_type', 'osc_1_waveform', 'osc_1_volume', 'osc_1_transpose', 'osc_1_tune', 'osc_1_unison_voices',
  'osc_1_unison_detune', 'unison_1_harmonize', 'osc_2_waveform', 'osc_2_volume', 'osc_2_transpose', 'osc_2_tune',
  'osc_2_unison_voices', 'osc_2_unison_detune', 'unison_2_harmonize', 'sub_waveform', 'sub_volume', 'sub_shuffle',
  'sub_octave', 'cross_modulation', 'noise_volume', 'osc_feedback_amount', 'osc_feedback_transpose',
  'osc_feedback_tune', 'filter_on', 'cutoff', 'resonance', 'filter_drive', 'filter_blend', 'filter_style',
  'filter_shelf', 'keytrack', 'fil_attack', 'fil_decay', 'fil_sustain', 'fil_release', 'fil_env_depth',
  'formant_on', 'formant_x', 'formant_y', 'amp_attack', 'amp_decay', 'amp_sustain', 'amp_release', 'mod_attack',
  'mod_decay', 'mod_sustain', 'mod_release', 'mono_lfo_1_waveform', 'mono_lfo_1_frequency', 'mono_lfo_1_amplitude',
  'mono_lfo_1_sync', 'mono_lfo_1_tempo', 'mono_lfo_1_retrigger', 'mono_lfo_2_waveform', 'mono_lfo_2_frequency',
  'mono_lfo_2_amplitude', 'mono_lfo_2_sync', 'mono_lfo_2_tempo', 'mono_lfo_2_retrigger', 'poly_lfo_waveform',
  'poly_lfo_frequency', 'poly_lfo_amplitude', 'poly_lfo_sync', 'poly_lfo_tempo', 'num_steps', 'step_frequency',
  'step_sequencer_sync', 'step_sequencer_tempo', 'step_sequencer_retrigger', 'step_smoothing', 'delay_on',
  'delay_frequency', 'delay_feedback', 'delay_dry_wet', 'delay_sync', 'delay_tempo', 'distortion_on',
  'distortion_type', 'distortion_drive', 'distortion_mix', 'reverb_on', 'reverb_feedback', 'reverb_damping',
  'reverb_dry_wet', 'stutter_on', 'stutter_frequency', 'stutter_sync', 'stutter_tempo',
  'stutter_resample_frequency', 'stutter_resample_sync', 'stutter_resample_tempo', 'stutter_softness', 'arp_on',
  'arp_frequency', 'arp_gate', 'arp_octaves', 'arp_pattern', 'arp_sync', 'arp_tempo', 'beats_per_minute',
  'step_seq_00', 'step_seq_01', 'step_seq_02', 'step_seq_03', 'step_seq_04', 'step_seq_05', 'step_seq_06',
  'step_seq_07', 'step_seq_08', 'step_seq_09', 'step_seq_10', 'step_seq_11', 'step_seq_12', 'step_seq_13',
  'step_seq_14', 'step_seq_15', 'step_seq_16', 'step_seq_17', 'step_seq_18', 'step_seq_19', 'step_seq_20',
  'step_seq_21', 'step_seq_22', 'step_seq_23', 'step_seq_24', 'step_seq_25', 'step_seq_26', 'step_seq_27',
  'step_seq_28', 'step_seq_29', 'step_seq_30', 'step_seq_31',
] as const;

/** What a patch can modulate with, in MOD_SOURCES order (HelmWASM.cpp). */
const HELM_MOD_SOURCES = [
  'mono_lfo_1', 'mono_lfo_2', 'poly_lfo', 'step_sequencer', 'amp_envelope', 'fil_envelope', 'mod_envelope', 'velocity',
  'note', 'random', 'aftertouch', 'mod_wheel', 'pitch_wheel',
];

/** The controls Helm lets a source move: every one it makes with createMonoModControl or createPolyModControl. */
const HELM_MOD_DESTINATIONS: ReadonlySet<string> = new Set([
  'volume', 'polyphony', 'velocity_track', 'pitch_bend_range', 'portamento', 'osc_1_waveform', 'osc_1_volume',
  'osc_1_transpose', 'osc_1_tune', 'osc_1_unison_voices', 'osc_1_unison_detune', 'osc_2_waveform', 'osc_2_volume',
  'osc_2_transpose', 'osc_2_tune', 'osc_2_unison_voices', 'osc_2_unison_detune', 'sub_waveform', 'sub_volume',
  'sub_shuffle', 'cross_modulation', 'noise_volume', 'osc_feedback_amount', 'osc_feedback_transpose',
  'osc_feedback_tune', 'cutoff', 'resonance', 'filter_drive', 'filter_blend', 'keytrack', 'fil_attack', 'fil_decay',
  'fil_sustain', 'fil_release', 'fil_env_depth', 'formant_x', 'formant_y', 'amp_attack', 'amp_decay', 'amp_sustain',
  'amp_release', 'mod_attack', 'mod_decay', 'mod_sustain', 'mod_release', 'mono_lfo_1_waveform',
  'mono_lfo_1_frequency', 'mono_lfo_1_amplitude', 'mono_lfo_2_waveform', 'mono_lfo_2_frequency',
  'mono_lfo_2_amplitude', 'poly_lfo_waveform', 'poly_lfo_frequency', 'poly_lfo_amplitude', 'num_steps',
  'step_frequency', 'step_smoothing', 'delay_frequency', 'delay_feedback', 'delay_dry_wet', 'distortion_drive',
  'distortion_mix', 'reverb_feedback', 'reverb_damping', 'reverb_dry_wet', 'stutter_frequency',
  'stutter_resample_frequency', 'stutter_softness', 'arp_frequency', 'arp_gate', 'arp_octaves', 'arp_pattern',
  'beats_per_minute', 'mono_lfo_1_tempo', 'mono_lfo_2_tempo', 'poly_lfo_tempo', 'step_sequencer_tempo', 'delay_tempo',
  'stutter_tempo', 'stutter_resample_tempo', 'arp_tempo',
]);

/** The key a modulation has among the instrument's parameters; its value is the amount, 0 is no connection. */
export const helmModulationKey = (source: string, destination: string) => `mod:${source}>${destination}`;

/** Name to WASM id of everything a Helm instrument stores: the controls, then the modulations (MOD_ID_BASE = 1000). */
export const HELM_PARAM_ID: Readonly<Record<string, number>> = Object.fromEntries([
  ...HELM_PARAMETER_ORDER.map((name, id) => [name, id] as const),
  ...HELM_MOD_SOURCES.flatMap((source, s) => HELM_PARAMETER_ORDER.flatMap((name, id) =>
    HELM_MOD_DESTINATIONS.has(name) ? [[helmModulationKey(source, name), 1000 * (s + 1) + id] as const] : [])),
]);

/** A modulation source by the name a person reads: in the list of the knob view and in the menus of the drawn editor. */
export const HELM_SOURCE_NAMES: Readonly<Record<string, string>> = {
  mono_lfo_1: 'Mono LFO 1', mono_lfo_2: 'Mono LFO 2', poly_lfo: 'Poly LFO', step_sequencer: 'Step sequencer',
  amp_envelope: 'Amplitude envelope', fil_envelope: 'Filter envelope', mod_envelope: 'Mod envelope',
  velocity: 'Velocity', note: 'Note', random: 'Random', aftertouch: 'Aftertouch', mod_wheel: 'Mod wheel',
  pitch_wheel: 'Pitch wheel',
};

const MOD_KEY = 'mod:';

export interface HelmModulation { key: string; source: string; destination: string; amount: number }

/** The modulations among an instrument's parameters: the ones with an amount, in the order they are stored. */
export function helmModulations(parameters: Record<string, unknown> | undefined): HelmModulation[] {
  return Object.entries(parameters ?? {}).flatMap(([key, amount]) => {
    if (!key.startsWith(MOD_KEY) || !(key in HELM_PARAM_ID) || typeof amount !== 'number' || !Number.isFinite(amount) || amount === 0) return [];
    const [source, destination] = key.slice(MOD_KEY.length).split('>');
    return [{ key, source, destination, amount }];
  });
}

/** The modulations as the drawn editor takes and reports them: one "source>destination=amount" a line. */
export const helmModulationLines = (parameters: Record<string, unknown> | undefined): string =>
  helmModulations(parameters).map((m) => `${m.source}>${m.destination}=${m.amount}`).join('\n');

/** What the drawn editor reports, as parameters of the instrument; amount 0: the connection is gone. */
export function helmModulationAmounts(lines: string): Record<string, number> {
  const amounts: Record<string, number> = {};
  for (const line of lines.split('\n')) {
    const at = line.lastIndexOf('=');
    const key = MOD_KEY + line.slice(0, at);
    const amount = Number(line.slice(at + 1));
    if (at > 0 && key in HELM_PARAM_ID && Number.isFinite(amount)) amounts[key] = amount;
  }
  return amounts;
}

export interface HelmParameterUpdate {
  paramId: number;
  value: number;
}

export function buildHelmParameterUpdates(preset: HelmPresetFile): HelmParameterUpdate[] {
  if (!preset.settings) {
    return [];
  }

  const updates: HelmParameterUpdate[] = [];
  for (const [parameterName, value] of Object.entries(preset.settings)) {
    const paramId = HELM_PARAM_ID[parameterName];
    if (paramId === undefined || typeof value !== 'number' || !Number.isFinite(value)) {
      continue;
    }
    updates.push({ paramId, value });
  }

  return updates;
}
