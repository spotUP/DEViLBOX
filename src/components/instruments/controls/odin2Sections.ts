/**
 * What Odin2's knob view holds, and in which tab of a phone each card stands.
 *
 * One list for the view (Odin2Controls draws from it) and for the test that no control is lost: on a phone the
 * view was one page of 98 knobs, 5600 px high. Every knob is named by the engine's parameter name (osc1_vol,
 * fil1_freq); selectors are ValueTree properties.
 */
import type { Odin2SelectorTree } from '@engine/vstbridge/odin2Preset';

export interface Odin2KnobSpec { name: string; label: string; min?: number; max?: number; bipolar?: boolean; logarithmic?: boolean; unit?: string; step?: number }
export interface Odin2ToggleSpec { name: string; label: string }
export interface Odin2SelectorSpec { tree: Odin2SelectorTree; property: string; options: { value: string; label: string }[] }

export interface Odin2Card {
  title: string;
  knobs: Odin2KnobSpec[];
  /** Switches after the knobs. */
  toggles?: Odin2ToggleSpec[];
  /** A switch beside the title (an effect's On). */
  headToggle?: Odin2ToggleSpec;
  /** A type select beside the title. */
  selector?: Odin2SelectorSpec;
}

export interface Odin2Tab {
  /** The tab's name on a phone. */
  tab: string;
  cards: Odin2Card[];
}

/** Selector values are the engine's enum numbers (GlobalIncludes.h), not list positions. */
const OSC_TYPES = [
  { value: '2', label: 'Analog' }, { value: '3', label: 'Wavetable' }, { value: '4', label: 'Multi' },
  { value: '5', label: 'Vector' }, { value: '6', label: 'Chiptune' }, { value: '7', label: 'FM' },
  { value: '8', label: 'Phase Modulation' }, { value: '15', label: 'Noise' }, { value: '20', label: 'Wave Draw' },
  { value: '21', label: 'Chip Draw' }, { value: '22', label: 'Spectral Draw' },
];
const FILTER_TYPES = [
  { value: '1', label: 'Off' }, { value: '2', label: 'Low Pass 24' }, { value: '3', label: 'Low Pass 12' },
  { value: '4', label: 'Band Pass 24' }, { value: '5', label: 'Band Pass 12' }, { value: '6', label: 'High Pass 24' },
  { value: '7', label: 'High Pass 12' }, { value: '15', label: 'SEM 12' }, { value: '19', label: 'Diode' },
  { value: '24', label: 'Korg Low Pass' }, { value: '25', label: 'Korg High Pass' }, { value: '30', label: 'Comb' },
  { value: '35', label: 'Formant' }, { value: '40', label: 'Ring Modulator' },
];

const k = (name: string, label: string, extra: Partial<Odin2KnobSpec> = {}): Odin2KnobSpec => ({ name, label, ...extra });

const oscillator = (n: number): Odin2Card => ({
  title: `Oscillator ${n}`,
  selector: { tree: 'osc', property: `osc${n}_type`, options: OSC_TYPES },
  knobs: [
    k(`osc${n}_vol`, 'Volume', { unit: 'dB' }), k(`osc${n}_oct`, 'Octave', { step: 1 }), k(`osc${n}_semi`, 'Semitone', { bipolar: true, step: 1 }),
    k(`osc${n}_fine`, 'Fine', { bipolar: true, unit: 'ct' }), k(`osc${n}_position`, 'Position'), k(`osc${n}_pulsewidth`, 'Pulse Width'),
    k(`osc${n}_detune`, 'Detune'), k(`osc${n}_spread`, 'Spread'), k(`osc${n}_fm`, 'FM Amount'), k(`osc${n}_drift`, 'Drift'),
  ],
  toggles: [{ name: `osc${n}_reset`, label: 'Reset' }, ...(n > 1 ? [{ name: `osc${n}_sync`, label: 'Sync' }] : [])],
});

const filter = (n: number): Odin2Card => ({
  title: `Filter ${n}`,
  selector: { tree: 'misc', property: `fil${n}_type`, options: FILTER_TYPES },
  knobs: [
    k(`fil${n}_freq`, 'Frequency', { logarithmic: true, unit: 'Hz' }), k(`fil${n}_res`, 'Resonance'), k(`fil${n}_gain`, 'Gain', { unit: 'dB' }),
    k(`fil${n}_env`, 'Envelope', { bipolar: true }), k(`fil${n}_kbd`, 'Key Track'), k(`fil${n}_vel`, 'Velocity'), k(`fil${n}_saturation`, 'Saturation'),
  ],
});

const envelope = (n: number): Odin2Card => ({
  title: `Envelope ${n}`,
  knobs: [
    k(`env${n}_attack`, 'Attack', { logarithmic: true, unit: 's' }), k(`env${n}_decay`, 'Decay', { logarithmic: true, unit: 's' }),
    k(`env${n}_sustain`, 'Sustain'), k(`env${n}_release`, 'Release', { logarithmic: true, unit: 's' }),
  ],
  toggles: [{ name: `env${n}_loop`, label: 'Loop' }],
});

const effect = (title: string, on: string, knobs: Odin2KnobSpec[]): Odin2Card => ({ title, headToggle: { name: on, label: 'On' }, knobs });

export const ODIN2_TABS: Odin2Tab[] = [
  {
    tab: 'Master',
    cards: [{
      title: 'Master',
      knobs: [
        k('master', 'Master', { unit: 'dB' }), k('amp_gain', 'Amp Gain', { unit: 'dB' }), k('amp_pan', 'Amp Pan', { bipolar: true }),
        k('amp_velocity', 'Amp Velocity'), k('glide', 'Glide'), k('unison_detune', 'Unison Detune'), k('unison_width', 'Unison Width'),
        k('dist_boost', 'Distortion Boost'), k('dist_drywet', 'Distortion Mix'),
      ],
    }],
  },
  { tab: 'Oscillators', cards: [1, 2, 3].map(oscillator) },
  { tab: 'Filters', cards: [1, 2].map(filter) },
  { tab: 'Envelopes', cards: [1, 2, 3, 4].map(envelope) },
  {
    tab: 'Modulation',
    cards: [
      { title: 'LFOs', knobs: [1, 2, 3, 4].map((n) => k(`lfo${n}_freq`, `LFO ${n} Rate`, { logarithmic: true, unit: 'Hz' })) },
      { title: 'Arpeggiator', knobs: [], toggles: [{ name: 'arp_on', label: 'Arpeggiator' }, { name: 'arp_one_shot', label: 'One Shot' }] },
    ],
  },
  {
    tab: 'Effects',
    cards: [
      effect('Delay', 'delay_on', [k('delay_time', 'Time', { unit: 's' }), k('delay_feedback', 'Feedback'), k('delay_hp', 'High Pass'), k('delay_ducking', 'Ducking'), k('delay_dry', 'Dry'), k('delay_wet', 'Wet')]),
      effect('Reverb', 'reverb_on', [k('rev_delay', 'Pre Delay'), k('rev_mid_hall', 'Hall'), k('rev_hf_damp', 'Damping'), k('rev_eqgain', 'EQ Gain'), k('rev_eqfreq', 'EQ Frequency'), k('rev_drywet', 'Mix')]),
      effect('Phaser', 'phaser_on', [k('phaser_freq', 'Frequency'), k('phaser_feedback', 'Feedback'), k('phaser_rate', 'Rate'), k('phaser_mod', 'Depth'), k('phaser_drywet', 'Mix')]),
      effect('Flanger', 'flanger_on', [k('flanger_rate', 'Rate'), k('flanger_feedback', 'Feedback'), k('flanger_amount', 'Amount'), k('flanger_drywet', 'Mix')]),
      effect('Chorus', 'chorus_on', [k('chorus_rate', 'Rate'), k('chorus_amount', 'Amount'), k('chorus_feedback', 'Feedback'), k('chorus_drywet', 'Mix')]),
    ],
  },
];

/** Every engine parameter the view shows as a knob or a switch, in the order of the tabs. */
export const odin2ViewParams = (): string[] =>
  ODIN2_TABS.flatMap((t) => t.cards.flatMap((c) => [...(c.headToggle ? [c.headToggle.name] : []), ...c.knobs.map((s) => s.name), ...(c.toggles ?? []).map((s) => s.name)]));

/** Every type select of the view, as tree.property. */
export const odin2ViewSelectors = (): string[] =>
  ODIN2_TABS.flatMap((t) => t.cards.flatMap((c) => (c.selector ? [`${c.selector.tree}.${c.selector.property}`] : [])));
