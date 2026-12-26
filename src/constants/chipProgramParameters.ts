/**
 * The knob values of the programs built into the MAME chips, copied from the tables and programChange() of
 * wasm/chip-players/mame-wasm/<chip>/<Chip>Synth.cpp. They are stored with the program, so the panel shows what plays
 * and a knob turned earlier does not outlive the choice. A knob that only some programs set has its declared default
 * in the others: that is what the chip has when such a program is loaded.
 *
 * Not here, because no knob holds the value: the per-stop decay times of the TMS36XX, the envelopes of the uPD933
 * (its knobs run 0-1, the chip takes 0-127) and of the VA synth, and the pitch of the TMS5220 phonemes, which its
 * programs do not set. The YMF271 has no programs in its source:
 * its table is written for this app, on the registers its wrapper sets for all four operators alike.
 */
type Knobs = Record<string, number>;

const table = (keys: readonly string[], rows: readonly (readonly number[])[]) => (program: number): Knobs => {
  const row = rows[program];
  return row ? Object.fromEntries(keys.map((key, i) => [key, row[i]])) : {};
};

/** The knob selects the same built-in sound as the program does */
const selector = (key: string) => (program: number): Knobs => ({ [key]: program });

/** Vowel or waveform `program`; `unvoiced` programs run on noise */
const voicedSelector = (key: string) => (program: number): Knobs => ({ [key]: program, voiced: program < 6 ? 1 : 0 });

const astrocade = table(['vibrato_speed', 'vibrato_depth', 'noise_am', 'noise_mod', 'noise_vol'], [
  [0, 0, 0, 0, 0],
  [1, 16, 0, 0, 0],
  [2, 32, 0, 0, 0],
  [0, 20, 0, 0, 0],
  [1, 8, 1, 0, 0x80],
  [0, 0, 1, 1, 0x60],
  [0, 48, 1, 0, 0x40],
  [0, 0, 1, 0, 0xff],
]);

/** Every knob of the SN76477 at its declared default: a program sets them all, so none is left over from the sound before */
const SN76477_START: Knobs = {
  vco_tune: 0, slf_freq: 88.5, noise_freq: 12757, vco_duty_cycle: 0.5, mixer_mode: 0, envelope_mode: 2,
  attack_time: 0.005, decay_time: 0.1, one_shot_time: 0.2, noise_filter_freq: 3446, amplitude: 0.8, vco_mode: 0, enable: 0,
};
const NOISE = 2, VCO_NOISE = 3, SLF_NOISE = 4, SLF_VCO = 6; // mixer modes
const ONE_SHOT = 1; // envelope mode
/** A hit: full level while the one-shot runs, then the decay */
const hit = (one_shot_time: number, decay_time: number): Knobs => ({ envelope_mode: ONE_SHOT, one_shot_time, attack_time: 0.001, decay_time });
/**
 * The sounds of the SN76477, in program order: the panel menu and the instrument list both come from this table.
 * Programs 0 to 4 keep their meaning, songs refer to them. With the SLF on the VCO the key is the lowest pitch of the
 * sweep, and the sweep starts at its top with every key. The SLF output is low while the pitch falls, so the
 * SLF and VCO mixer mode lets only the rising half through.
 */
const SN76477_PROGRAMS: Array<[string, Knobs]> = [
  ['UFO', { slf_freq: 2, mixer_mode: SLF_VCO, vco_mode: 1, attack_time: 0.01, decay_time: 0.01 }],
  ['Laser', { slf_freq: 2.5, vco_mode: 1, ...hit(0.2, 0.05) }],
  ['Explosion', { noise_freq: 5000, noise_filter_freq: 500, mixer_mode: NOISE, ...hit(0.8, 0.5) }],
  ['Siren', { slf_freq: 1, vco_mode: 1, attack_time: 0.05, decay_time: 0.05 }],
  ['Engine', { noise_freq: 1000, noise_filter_freq: 200, slf_freq: 8, mixer_mode: SLF_NOISE, attack_time: 0.1, decay_time: 0.1 }],
  // Tones on the key
  ['Square Lead', {}],
  // A duty away from one half lowers the VCO (as on the chip): the tuning makes up for it
  ['Pulse Bass', { vco_duty_cycle: 0.25, vco_tune: 1.386 }],
  ['Soft Pad', { attack_time: 0.6 }],
  ['Tremolo', { slf_freq: 7, mixer_mode: SLF_VCO }],
  ['Noise Tone', { mixer_mode: VCO_NOISE, noise_freq: 97800, noise_filter_freq: 10000 }],
  ['Robot', { slf_freq: 25, vco_mode: 1 }],
  // Drums
  ['Kick Drum', { vco_tune: -24, slf_freq: 8, vco_mode: 1, ...hit(0.06, 0.05) }],
  ['Snare Drum', { mixer_mode: VCO_NOISE, noise_freq: 20000, noise_filter_freq: 5000, ...hit(0.04, 0.12) }],
  ['Hi-Hat', { mixer_mode: NOISE, noise_freq: 97800, noise_filter_freq: 10000, ...hit(0.01, 0.03) }],
  // Arcade and toy sounds
  ['Short Laser', { slf_freq: 6, vco_mode: 1, ...hit(0.08, 0.03) }],
  ['Heavy Laser', { slf_freq: 1.5, vco_mode: 1, mixer_mode: VCO_NOISE, noise_freq: 40000, noise_filter_freq: 8000, ...hit(0.33, 0.1) }],
  ['Phaser', { slf_freq: 9, vco_mode: 1 }],
  ['Small Explosion', { mixer_mode: NOISE, noise_freq: 12000, noise_filter_freq: 1500, ...hit(0.15, 0.2) }],
  ['Big Explosion', { mixer_mode: NOISE, noise_freq: 2000, noise_filter_freq: 150, ...hit(1, 1.5) }],
  ['Gun Shot', { mixer_mode: NOISE, noise_freq: 9000, noise_filter_freq: 2500, ...hit(0.03, 0.25) }],
  ['Alarm', { slf_freq: 3, mixer_mode: SLF_VCO, vco_mode: 1 }],
  ['Helicopter', { mixer_mode: SLF_NOISE, slf_freq: 14, noise_freq: 8000, noise_filter_freq: 1000 }],
  ['Steam Train', { mixer_mode: SLF_NOISE, slf_freq: 4, noise_freq: 20000, noise_filter_freq: 3000 }],
  ['Steam', { mixer_mode: NOISE, noise_freq: 60000, noise_filter_freq: 8000, attack_time: 0.2 }],
  ['Wind', { mixer_mode: NOISE, noise_freq: 8000, noise_filter_freq: 700, attack_time: 0.05 }],
  ['Surf', { mixer_mode: NOISE, noise_freq: 15000, noise_filter_freq: 1200, attack_time: 0.8 }],
  ['Bird', { vco_tune: 24, slf_freq: 11, mixer_mode: SLF_VCO, vco_mode: 1 }],
  ['Cricket', { vco_tune: 24, slf_freq: 30, mixer_mode: SLF_VCO }],
  ['Coin', { vco_tune: 24, ...hit(0.03, 0.5) }],
  ['Jump', { slf_freq: 5, mixer_mode: SLF_VCO, vco_mode: 1, ...hit(0.2, 0.02) }],
  ['Bomb Drop', { slf_freq: 0.75, vco_mode: 1, ...hit(0.7, 0.05) }],
];
export const SN76477_PROGRAM_NAMES = SN76477_PROGRAMS.map(([name]) => name);

/** Oscillator 1 and 2 wave, mix, detune in semitones, cutoff in Hz, resonance 0-4.5, filter envelope depth */
const VA_PROGRAMS = [
  [0, 1, 0.4, 0.1, 800, 1, 0.7],
  [1, 0, 0.3, 0.15, 4000, 0.8, 0.5],
  [0, 0, 0.5, 0.08, 3000, 0.3, 0.3],
  [0, 0, 0.5, 0.02, 1200, 0.6, 0.8],
  [0, 0, 0.5, 0.12, 5000, 0.2, 0.2],
  [0, 4, 0.3, 0.05, 6000, 1.5, 0.9],
  [2, 3, 0.4, 0.01, 3500, 0.4, 0.6],
  [0, 1, 0.5, 7, 500, 3.5, 0.9],
];
/** The knobs run 0-1: the inverse of KNOB_TO_NATIVE in VASynthSynth.ts */
const vaSynth = (program: number): Knobs => {
  const row = VA_PROGRAMS[program];
  if (!row) return {};
  const [osc1_wave, osc2_wave, osc_mix, semitones, hertz, resonance, filter_env_depth] = row;
  return {
    osc1_wave, osc2_wave, osc_mix, osc2_detune: semitones / 12,
    filter_cutoff: Math.log10(hertz / 20) / 3, filter_res: resonance / 4.5, filter_env_depth,
  };
};

const YMOPQ_OPERATOR_KEYS = ['multiple', 'detune', 'total_level', 'attack_rate', 'decay_rate', 'sustain_rate', 'sustain_level', 'release_rate', 'waveform', 'ksr', 'am_enable'];
const YMOPQ_CHANNEL_KEYS = ['algorithm', 'feedback', 'lfo_rate', 'lfo_pm_sens', 'lfo_am_sens', 'reverb'];
/** Channel values in the order of YMOPQ_CHANNEL_KEYS, then operators 1 to 4 in the order of YMOPQ_OPERATOR_KEYS */
const YMOPQ_PROGRAMS: Array<[number[], number[][]]> = [
  [[5, 6, 0, 0, 0, 0], [[1, 32, 40, 31, 12, 5, 5, 6, 0, 1, 0], [4, 32, 20, 31, 14, 4, 4, 7, 0, 1, 0], [1, 33, 35, 31, 10, 3, 3, 6, 0, 1, 0], [1, 32, 0, 31, 8, 2, 2, 5, 0, 1, 0]]], // E.Piano
  [[3, 5, 0, 0, 0, 0], [[1, 32, 35, 31, 10, 3, 4, 5, 0, 0, 0], [1, 32, 30, 28, 8, 2, 3, 4, 0, 0, 0], [1, 32, 40, 31, 12, 5, 5, 6, 0, 0, 0], [1, 32, 0, 31, 6, 1, 2, 4, 0, 0, 0]]], // Brass
  [[2, 3, 3, 2, 0, 1], [[2, 32, 40, 20, 5, 2, 5, 4, 0, 0, 0], [1, 32, 30, 18, 4, 1, 3, 3, 0, 0, 0], [2, 33, 35, 22, 6, 2, 5, 5, 0, 0, 0], [1, 32, 0, 20, 3, 1, 2, 3, 0, 0, 0]]], // Strings
  [[0, 6, 0, 0, 0, 0], [[1, 32, 30, 31, 15, 8, 8, 8, 0, 0, 0], [2, 32, 25, 31, 18, 10, 10, 9, 0, 0, 0], [1, 32, 35, 31, 20, 12, 10, 10, 0, 0, 0], [1, 32, 0, 31, 10, 5, 3, 6, 0, 0, 0]]], // Bass
  [[7, 0, 0, 0, 0, 0], [[1, 32, 20, 31, 0, 0, 0, 7, 0, 0, 0], [2, 32, 25, 31, 0, 0, 0, 7, 0, 0, 0], [3, 32, 30, 31, 0, 0, 0, 7, 0, 0, 0], [4, 32, 35, 31, 0, 0, 0, 7, 0, 0, 0]]], // Organ
  [[4, 5, 2, 3, 0, 0], [[1, 32, 30, 31, 10, 4, 5, 6, 0, 0, 0], [1, 32, 5, 31, 8, 3, 3, 5, 0, 0, 0], [2, 32, 35, 31, 12, 5, 6, 6, 0, 0, 0], [1, 32, 5, 31, 6, 2, 2, 4, 0, 0, 0]]], // Lead
  [[2, 2, 4, 1, 1, 1], [[2, 32, 45, 15, 3, 1, 4, 2, 0, 0, 1], [1, 32, 30, 12, 2, 0, 2, 2, 0, 0, 1], [2, 33, 40, 18, 4, 1, 5, 3, 0, 0, 0], [1, 32, 0, 15, 2, 0, 1, 2, 0, 0, 0]]], // Pad
  [[1, 4, 0, 0, 0, 0], [[5, 32, 35, 31, 3, 0, 3, 3, 0, 2, 0], [1, 32, 40, 31, 5, 1, 5, 5, 0, 2, 0], [7, 32, 30, 31, 2, 0, 2, 2, 0, 2, 0], [1, 32, 0, 31, 4, 0, 3, 3, 0, 2, 0]]], // Bell
];
const ymopq = (program: number): Knobs => {
  const patch = YMOPQ_PROGRAMS[program];
  if (!patch) return {};
  const [channel, operators] = patch;
  return Object.fromEntries([
    ...YMOPQ_CHANNEL_KEYS.map((key, i) => [key, channel[i]]),
    ...operators.flatMap((values, op) => YMOPQ_OPERATOR_KEYS.map((key, i) => [`op${op + 1}_${key}`, values[i]])),
  ]);
};

const msm5232Shared = table(['feet_mix', 'attack_rate', 'decay_rate', 'noise_enable', 'arm_mode'], [
  [0, 2, 6, 0, 1], [2, 3, 5, 0, 1], [3, 2, 4, 0, 1], [0, 4, 3, 0, 1], [0, 7, 2, 0, 0], [1, 0, 8, 0, 1], [0, 7, 1, 1, 0], [3, 5, 10, 0, 1],
]);

/** What the MSM5232 settings of one group hold when a program is chosen: the programs drive both groups alike */
const MSM5232_GROUPS: Knobs = {
  voice_assign: 0, group2_attack_rate: -1, group2_decay_rate: -1, group2_arm_mode: -1, group1_noise: 0, group2_noise: 0, solo_8: 0, solo_16: 0,
  ...Object.fromEntries([1, 2].flatMap((group) => [16, 8, 4, 2].flatMap((foot) => [[`group${group}_foot_${foot}`, -1], [`group${group}_level_${foot}`, 1]]))),
};
const msm5232 = (program: number): Knobs => {
  const shared = msm5232Shared(program);
  return 'feet_mix' in shared ? { ...shared, ...MSM5232_GROUPS } : {};
};

export const CHIP_PROGRAM_PARAMETERS: Record<string, (program: number) => Knobs> = {
  MAMEAstrocade: astrocade,
  MAMESN76477: (program) => (SN76477_PROGRAMS[program] ? { ...SN76477_START, ...SN76477_PROGRAMS[program][1] } : {}),
  MAMEMEA8000: table(['f1_index', 'f2_index', 'f3_index', 'bw_index'], [
    [27, 16, 5, 2], [8, 27, 7, 2], [15, 23, 5, 2], [18, 12, 5, 2], [10, 12, 5, 2], [23, 22, 5, 2], [21, 17, 5, 1], [18, 19, 3, 1],
  ]),
  MAMEMSM5232: msm5232,
  MAMESNKWave: selector('waveform'),
  MAMESP0250: voicedSelector('vowel'),
  MAMETMS36XX: table(['stop_enable'], [[0x3f], [0x02], [0x03], [0x3c], [0x0b], [0x36], [0x1b], [0x3f]]),
  MAMEVotrax: selector('phoneme'),
  MAMEYMOPQ: ymopq,
  MAMETIA: selector('audc_mode'),
  MAMEUPD931: table(['wave_a', 'wave_b', 'mirror', 'invert', 'mode_a', 'mode_b', 'key_scaling'], [
    [0, 0, 0, 0, 0, 0, 0], [1, 1, 0, 0, 0, 0, 1], [2, 2, 1, 0, 0, 0, 0], [3, 3, 0, 0, 0, 1, 0],
    [4, 4, 0, 1, 0, 2, 0], [5, 5, 0, 1, 0, 0, 0], [6, 6, 0, 0, 0, 3, 0], [7, 7, 1, 0, 0, 1, 0],
  ]),
  MAMEUPD933: table(['waveform1', 'waveform2', 'window', 'ring_mod'], [
    [6, 6, 0, 0], [0, 0, 2, 0], [4, 4, 0, 0], [2, 2, 1, 0], [1, 1, 0, 0], [5, 5, 3, 0], [2, 2, 0, 0], [7, 4, 0, 1],
  ]),
  MAMETMS5220: table(['energy_index', 'k1_index', 'k2_index', 'k3_index', 'noise_mode'], [
    [10, 20, 10, 8, 0], [10, 12, 28, 10, 0], [10, 16, 24, 9, 0], [10, 18, 8, 8, 0], [10, 14, 6, 7, 0], [10, 24, 18, 10, 0], [10, 18, 14, 8, 0], [8, 16, 20, 12, 1],
  ]),
  MAMES14001A: voicedSelector('preset'),
  MAMEVLM5030: voicedSelector('vowel'),
  MAMEHC55516: voicedSelector('preset'),
  MAMEVASynth: vaSynth,
  // E.Piano, Brass, Strings, Bass, Organ, Lead, Pad, Bell. `feedback` also sets the modulation depth: 0 is the
  // deepest. Waveforms 2, 3, 5 and 6 are not used: they carry a direct current.
  MAMEYMF271: table(['algorithm', 'feedback', 'waveform', 'tl', 'ar', 'd1r', 'd1l', 'd2r', 'rr', 'multiple', 'detune', 'lfo_freq', 'lfo_wave', 'pms', 'ams'], [
    [6, 1, 0, 10, 31, 9, 15, 0, 7, 1, 0, 0, 0, 0, 0],
    [0, 0, 0, 8, 12, 0, 0, 0, 9, 1, 0, 0, 0, 0, 0],
    [9, 0, 0, 11, 9, 0, 0, 0, 5, 1, 0, 160, 3, 1, 0],
    [14, 2, 0, 9, 31, 8, 15, 0, 10, 1, 0, 0, 0, 0, 0],
    [15, 3, 1, 14, 31, 0, 0, 0, 13, 1, 0, 0, 0, 0, 0],
    [0, 3, 4, 7, 31, 6, 15, 0, 8, 1, 0, 160, 3, 2, 0],
    [12, 5, 1, 14, 7, 0, 0, 0, 4, 1, 0, 136, 3, 0, 1],
    [8, 0, 0, 7, 31, 11, 2, 7, 4, 1, 0, 0, 0, 0, 0],
  ]),
};
