/**
 * dfdAcidParams.ts - the DFD ACID ENGINE parameter table (drophlex, GPL-3.0), copied from PARAMS in
 * dfd-acid-wasm/upstream/dfd_acid.h. Index = upstream `enum P` (permanent ids). Values are in the engine's natural
 * units (Hz, seconds, dB, 0..1); the engine clamps and rounds stepped params itself. Single source for the config,
 * the knobs, the MIDI routes, the presets and the curve models.
 */

export interface DfdAcidParamInfo {
  /** upstream id, also the config key and the `dfdAcid.<id>` paramKey */
  id: string;
  label: string;
  lo: number;
  hi: number;
  def: number;
  /** 0 = continuous, n = n choices (2 = on/off switch) */
  steps: number;
  /** step-sequencer / generator / host params: unused in DEViLBOX, where the tracker is the sequencer */
  sequencer?: true;
}

export const DFD_ACID_PARAMS: readonly DfdAcidParamInfo[] = [
  { id: 'tune', label: 'Tune', lo: -12, hi: 12, def: 0, steps: 0 },
  { id: 'oct', label: 'Octave', lo: -2, hi: 2, def: 0, steps: 5 },
  { id: 'wave', label: 'Wave', lo: 0, hi: 1, def: 0, steps: 0 },
  { id: 'pw', label: 'Pulse Width', lo: 0.05, hi: 0.95, def: 0.5, steps: 0 },
  { id: 'sub', label: 'Sub', lo: 0, hi: 1, def: 0.15, steps: 0 },
  { id: 'noise', label: 'Noise', lo: 0, hi: 1, def: 0, steps: 0 },
  { id: 'cutoff', label: 'Cutoff', lo: 40, hi: 12000, def: 520, steps: 0 },
  { id: 'res', label: 'Resonance', lo: 0, hi: 1, def: 0.72, steps: 0 },
  { id: 'envmod', label: 'Envelope Mod', lo: 0, hi: 1, def: 0.6, steps: 0 },
  { id: 'decay', label: 'Decay', lo: 0.05, hi: 2.5, def: 0.45, steps: 0 },
  { id: 'accent', label: 'Accent', lo: 0, hi: 1, def: 0.65, steps: 0 },
  { id: 'glide', label: 'Slide Time', lo: 0.01, hi: 0.4, def: 0.06, steps: 0 },
  { id: 'drive', label: 'Drive', lo: 0, hi: 1, def: 0.25, steps: 0 },
  { id: 'drive2', label: 'Overdrive', lo: 0, hi: 1, def: 0.15, steps: 0 },
  { id: 'tone', label: 'Tone', lo: -1, hi: 1, def: 0, steps: 0 },
  { id: 'vcadecay', label: 'Amp Decay', lo: 0.1, hi: 6, def: 3, steps: 0 },
  { id: 'crush_on', label: 'Bit Crusher', lo: 0, hi: 1, def: 0, steps: 2 },
  { id: 'crush_bits', label: 'Crush Bits', lo: 2, hi: 16, def: 8, steps: 0 },
  { id: 'crush_rate', label: 'Crush Rate', lo: 0, hi: 1, def: 0.3, steps: 0 },
  { id: 'crush_mix', label: 'Crush Mix', lo: 0, hi: 1, def: 0.6, steps: 0 },
  { id: 'ring_on', label: 'Ring Modulator', lo: 0, hi: 1, def: 0, steps: 2 },
  { id: 'ring_freq', label: 'Ring Frequency', lo: 20, hi: 4000, def: 330, steps: 0 },
  { id: 'ring_mix', label: 'Ring Mix', lo: 0, hi: 1, def: 0.4, steps: 0 },
  { id: 'stut_on', label: 'Stutter', lo: 0, hi: 1, def: 0, steps: 2 },
  { id: 'stut_len', label: 'Stutter Length', lo: 0, hi: 3, def: 2, steps: 4 },
  { id: 'dyn_on', label: 'Dynamic Filter', lo: 0, hi: 1, def: 0, steps: 2 },
  { id: 'dyn_rate', label: 'Dynamic Rate', lo: 1, hi: 64, def: 16, steps: 0 },
  { id: 'dyn_depth', label: 'Dynamic Depth', lo: 0, hi: 1, def: 0.5, steps: 0 },
  { id: 'dyn_res', label: 'Dynamic Resonance', lo: 0, hi: 1, def: 0.4, steps: 0 },
  { id: 'mod_on', label: 'Modulation', lo: 0, hi: 1, def: 0, steps: 2 },
  { id: 'mod_type', label: 'Modulation Type', lo: 0, hi: 2, def: 0, steps: 3 },
  { id: 'mod_rate', label: 'Modulation Rate', lo: 0.02, hi: 8, def: 0.6, steps: 0 },
  { id: 'mod_depth', label: 'Modulation Depth', lo: 0, hi: 1, def: 0.5, steps: 0 },
  { id: 'mod_fb', label: 'Modulation Feedback', lo: 0, hi: 0.95, def: 0.3, steps: 0 },
  { id: 'mod_mix', label: 'Modulation Mix', lo: 0, hi: 1, def: 0.5, steps: 0 },
  { id: 'comp_on', label: 'Compressor', lo: 0, hi: 1, def: 1, steps: 2 },
  { id: 'comp_thr', label: 'Compressor Threshold', lo: -40, hi: 0, def: -14, steps: 0 },
  { id: 'comp_ratio', label: 'Compressor Ratio', lo: 1, hi: 20, def: 3, steps: 0 },
  { id: 'comp_make', label: 'Compressor Makeup', lo: 0, hi: 24, def: 4, steps: 0 },
  { id: 'dly_on', label: 'Delay', lo: 0, hi: 1, def: 1, steps: 2 },
  { id: 'dly_time', label: 'Delay Time', lo: 0, hi: 7, def: 2, steps: 8 },
  { id: 'dly_fb', label: 'Delay Feedback', lo: 0, hi: 0.95, def: 0.38, steps: 0 },
  { id: 'dly_tone', label: 'Delay Tone', lo: 0, hi: 1, def: 0.55, steps: 0 },
  { id: 'dly_mix', label: 'Delay Mix', lo: 0, hi: 1, def: 0.22, steps: 0 },
  { id: 'dly_ping', label: 'Ping-Pong', lo: 0, hi: 1, def: 1, steps: 2 },
  { id: 'rev_on', label: 'Reverb', lo: 0, hi: 1, def: 0, steps: 2 },
  { id: 'rev_size', label: 'Reverb Size', lo: 0, hi: 1, def: 0.6, steps: 0 },
  { id: 'rev_damp', label: 'Reverb Damping', lo: 0, hi: 1, def: 0.5, steps: 0 },
  { id: 'rev_mix', label: 'Reverb Mix', lo: 0, hi: 1, def: 0.18, steps: 0 },
  { id: 'volume', label: 'Volume', lo: -36, hi: 6, def: -6, steps: 0 },
  { id: 'swing', label: 'Swing', lo: 0, hi: 0.75, def: 0, steps: 0, sequencer: true },
  { id: 'bpm', label: 'Tempo', lo: 30, hi: 300, def: 132, steps: 0 },
  { id: 'quality', label: 'Quality', lo: 0, hi: 2, def: 1, steps: 3 },
  { id: 'morph', label: 'A/B Morph', lo: 0, hi: 1, def: 0, steps: 0, sequencer: true },
  { id: 'seed', label: 'Seed', lo: 0, hi: 65535, def: 1234, steps: 0, sequencer: true },
  { id: 'human', label: 'Humanize', lo: 0, hi: 1, def: 0, steps: 0, sequencer: true },
  { id: 'transpose', label: 'Transpose', lo: -24, hi: 24, def: 0, steps: 0, sequencer: true },
  { id: 'fill', label: 'Fill', lo: 0, hi: 1, def: 0, steps: 2, sequencer: true },
  { id: 'mute', label: 'Mute', lo: 0, hi: 1, def: 0, steps: 2, sequencer: true },
  { id: 'audio', label: 'Audio Out', lo: 0, hi: 1, def: 1, steps: 2, sequencer: true },
  { id: 'voice', label: 'Voice', lo: 0, hi: 2, def: 0, steps: 3 },
  { id: 'detune', label: 'Detune', lo: 0, hi: 1, def: 0.35, steps: 0 },
  { id: 'pdrop', label: 'Pitch Drop', lo: 0, hi: 24, def: 0, steps: 0 },
  { id: 'pdec', label: 'Pitch Drop Time', lo: 0.01, hi: 0.5, def: 0.08, steps: 0 },
  { id: 'fold', label: 'Filth', lo: 0, hi: 1, def: 0, steps: 0 },
  { id: 'pump_on', label: 'Pump', lo: 0, hi: 1, def: 0, steps: 2 },
  { id: 'pump', label: 'Pump Depth', lo: 0, hi: 1, def: 0.6, steps: 0 },
  { id: 'growl', label: 'Growl', lo: 0, hi: 1, def: 0, steps: 0 },
  { id: 'vowel', label: 'Vowel', lo: 0, hi: 1, def: 0.3, steps: 0 },
  { id: 'width', label: 'Width', lo: 0, hi: 1, def: 0, steps: 0 },];

/** Choice names of the stepped params, from the comments on `enum P` in dfd_acid.h */
export const DFD_ACID_CHOICES: Record<string, readonly string[]> = {
  oct: ['-2', '-1', '0', '+1', '+2'],
  stut_len: ['1/4', '1/8', '1/16', '1/32'],
  mod_type: ['Chorus', 'Flanger', 'Phaser'],
  dly_time: ['1/16', '1/8', '3/16', '1/4', '3/8', '1/2', '1/8 Triplet', '1/4 Dotted'],
  quality: ['1x', '2x', '4x'],
  voice: ['Acid', 'Dirty', 'Fidget'],
};

/** The params DEViLBOX drives, in index order */
export const DFD_ACID_LIVE_PARAMS = DFD_ACID_PARAMS.filter((p) => !p.sequencer);

export type DfdAcidConfig = Record<string, number>;

export const DEFAULT_DFD_ACID: DfdAcidConfig = Object.fromEntries(DFD_ACID_LIVE_PARAMS.map((p) => [p.id, p.def]));

export const dfdAcidParamIndex = (id: string): number => DFD_ACID_PARAMS.findIndex((p) => p.id === id);
export const dfdAcidParam = (id: string): DfdAcidParamInfo | undefined => DFD_ACID_PARAMS.find((p) => p.id === id);
