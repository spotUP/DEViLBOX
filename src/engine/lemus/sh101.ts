/**
 * The SH-101 of the lemus project: its table and presets. Same order as lemus-wasm/src/machines/sh101_params.inc.
 * CC numbers: Roland's SH-01A chart, as upstream takes them. Audit: thoughts/shared/research/lemus-sh101-parameter-audit-2026-12-28.md
 */
import type { LemusMachine, LemusParam } from './lemusMachines';

const OFF_ON = ['Off', 'On'] as const;
const slider = (key: string, name: string, section: string, def: number, cc?: number): LemusParam =>
  ({ key, name, section, min: 0, max: 10, def, continuous: true, ...(cc !== undefined && { cc }) });
const choice = (key: string, name: string, section: string, def: number, choices: readonly string[], cc?: number): LemusParam =>
  ({ key, name, section, min: 0, max: choices.length - 1, def, choices, ...(cc !== undefined && { cc }) });
const button = (key: string, name: string): LemusParam =>
  ({ key, name, section: 'Sequencer and Arpeggiator', min: 0, max: 1, def: 0, choices: OFF_ON, needsRom: true, button: true });

const SH101_PARAMS: readonly LemusParam[] = [
  slider('lfo_rate', 'LFO Rate', 'Modulator', 5, 3),
  { ...choice('lfo_wave', 'LFO Waveform', 'Modulator', 0, ['Triangle', 'Square', 'Random', 'Noise'], 12), hint: 'Random needs the CPU ROM: without it the wave stands still.' },
  slider('vco_mod', 'VCO Modulation', 'VCO', 0, 13),
  choice('range', 'VCO Range', 'VCO', 1, ["16'", "8'", "4'", "2'"], 14),
  slider('pulse_width', 'Pulse Width', 'VCO', 0, 15),
  choice('pwm_source', 'Pulse Width Source', 'VCO', 1, ['LFO', 'Manual', 'Envelope'], 16),
  slider('pulse_level', 'Pulse Level', 'Source Mixer', 0, 19),
  slider('saw_level', 'Sawtooth Level', 'Source Mixer', 10, 20),
  slider('sub_level', 'Sub Oscillator Level', 'Source Mixer', 4, 21),
  slider('noise_level', 'Noise Level', 'Source Mixer', 0, 23),
  choice('sub_mode', 'Sub Oscillator', 'Source Mixer', 1, ['1 Octave Down', '2 Octaves Down', '2 Octaves Down Pulse'], 22),
  slider('cutoff', 'Filter Frequency', 'Filter', 3.5, 74),
  slider('resonance', 'Filter Resonance', 'Filter', 3, 71),
  slider('vcf_env', 'Filter Envelope', 'Filter', 5, 24),
  slider('vcf_mod', 'Filter Modulation', 'Filter', 0, 25),
  slider('vcf_kybd', 'Filter Keyboard', 'Filter', 5, 26),
  choice('vca_mode', 'Amplifier', 'Amplifier and Envelope', 0, ['Envelope', 'Gate'], 28),
  slider('attack', 'Attack', 'Amplifier and Envelope', 0, 73),
  slider('decay', 'Decay', 'Amplifier and Envelope', 4, 75),
  slider('sustain', 'Sustain', 'Amplifier and Envelope', 3, 30),
  slider('release', 'Release', 'Amplifier and Envelope', 2, 72),
  choice('trigger', 'Envelope Trigger', 'Amplifier and Envelope', 0, ['Gate and Trigger', 'Gate', 'LFO'], 29),
  slider('volume', 'Volume', 'Output', 7),
  { ...slider('tune', 'Tune', 'Output', 0, 76), min: -5, max: 5 },
  slider('portamento', 'Portamento', 'Portamento', 0, 5),
  choice('porta_mode', 'Portamento Mode', 'Portamento', 2, ['On', 'Auto', 'Off'], 31),
  slider('bend_vco', 'Bender to VCO', 'Bender', 2, 18),
  slider('bend_vcf', 'Bender to Filter', 'Bender', 0, 27),
  slider('lfo_mod_depth', 'Bender LFO Modulation', 'Bender', 5, 17),
  choice('transpose', 'Transpose', 'Output', 1, ['Low', 'Middle', 'High'], 77),
  { ...slider('bender', 'Bender', 'Bender', 0), min: -1, max: 1 },
  choice('mod_push', 'Bender Push', 'Bender', 0, OFF_ON, 1),
  choice('hold_pedal', 'Hold Pedal', 'Output', 0, OFF_ON, 64),
  choice('power', 'Power', 'Output', 1, OFF_ON),
  button('btn_load', 'Load'),
  button('btn_play', 'Play'),
  button('btn_arp_down', 'Arpeggio Down'),
  button('btn_arp_updown', 'Arpeggio Up and Down'),
  button('btn_arp_up', 'Arpeggio Up'),
  button('btn_hold', 'Hold'),
  button('btn_key_transpose', 'Key Transpose'),
  { ...choice('sync', 'Sync to Song', 'Sequencer and Arpeggiator', 0, OFF_ON), needsRom: true },
  { ...choice('sync_clock', 'Sync Step', 'Sequencer and Arpeggiator', 3, ['1/4', '1/8', '1/8 Triplet', '1/16', '1/16 Triplet', '1/32']), needsRom: true },
];

export const SH101: LemusMachine = {
  id: 'sh101',
  label: 'SH-101',
  maker: 'Roland',
  panel: { factory: 'createLemusSh101UI', width: 1254, height: 722 },
  params: SH101_PARAMS,
  steps: true,
  lamps: ['Gate', 'Load', 'Play', 'Arpeggio Down', 'Arpeggio Up and Down', 'Arpeggio Up', 'Hold', 'Key Transpose', 'Modulator'],
  ownLamps: ['Gate', 'Modulator'],
  rom: {
    file: 'tmp80c49p-6-7301.ic6', size: 2048, sha1: 'a84bb1758582dbb800001db3663eaf3fb9d0e25d',
    missing: 'The SH-101 plays in full without a ROM: every note, slider and switch. The sequencer, the arpeggiator, their buttons and the Random wave are a program in its CPU, which is not included. Load your own dump of it to use them.',
  },
  presets: [
    // Our own, all as loud as Default on one bass line: lemusRomMachines.test.ts
    { name: 'Default', values: {} },
    { name: 'Round Bass', values: { saw_level: 4, pulse_level: 8, sub_level: 8, cutoff: 2.5, resonance: 1, vcf_env: 4, decay: 5, sustain: 2, sub_mode: 0, volume: 5.8 } },
    { name: 'Acid Bass', values: { sub_level: 0, cutoff: 2.5, resonance: 8, vcf_env: 7, decay: 3.5, sustain: 0, porta_mode: 1, portamento: 2.5, volume: 5.8 } },
    { name: 'Sub Drop', values: { saw_level: 0, sub_level: 10, sub_mode: 0, cutoff: 3, resonance: 0, vcf_env: 2, decay: 6, sustain: 7, release: 4, volume: 6.5 } },
    { name: 'Pulse Width Lead', values: { saw_level: 0, pulse_level: 10, sub_level: 3, pwm_source: 0, pulse_width: 8, lfo_rate: 4.5, cutoff: 6, vcf_env: 3, sustain: 8, release: 3.5, volume: 6.7 } },
    { name: 'Glide Lead', values: { pulse_level: 7, sub_level: 2, cutoff: 6.5, resonance: 4, vcf_env: 3, sustain: 8, porta_mode: 1, portamento: 4.5, vco_mod: 0.6, lfo_rate: 6.5, release: 3, volume: 5.9 } },
    { name: 'Pluck', values: { saw_level: 7, pulse_level: 7, sub_level: 0, range: 2, cutoff: 3, resonance: 5, vcf_env: 7, decay: 2.2, sustain: 0, release: 2.5, volume: 6.7 } },
    { name: 'Soft Brass', values: { pulse_level: 4, sub_level: 2, resonance: 1, attack: 3, decay: 5, sustain: 7, release: 3, volume: 5.5 } },
    { name: 'Envelope Pulse', values: { saw_level: 0, pulse_level: 10, sub_level: 6, pwm_source: 2, pulse_width: 10, cutoff: 5, resonance: 5, vcf_env: 4, decay: 4.5, volume: 7.8 } },
    { name: 'Wind', values: { saw_level: 0, sub_level: 0, noise_level: 10, cutoff: 4.5, resonance: 8.5, vcf_env: 2, vcf_mod: 4, lfo_rate: 2.5, vcf_kybd: 10, attack: 4, sustain: 10, release: 5, volume: 5.2 } },
    { name: 'Self Oscillation', values: { saw_level: 0, sub_level: 0, noise_level: 1, cutoff: 5.2, resonance: 10, vcf_env: 0, vcf_kybd: 10, sustain: 10, decay: 5, release: 3, volume: 4.1 } },
    { name: 'Siren', values: { saw_level: 0, pulse_level: 10, sub_level: 0, lfo_wave: 1, lfo_rate: 4, vco_mod: 6, cutoff: 7, vcf_env: 0, sustain: 10, release: 3, volume: 6.5 } },
    { name: 'Noise Snap', values: { saw_level: 5, sub_level: 3, noise_level: 7, cutoff: 4, resonance: 6, vcf_env: 8, decay: 1.8, sustain: 0, release: 1.5, volume: 8.4 } },
  ],
};
