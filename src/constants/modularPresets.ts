/**
 * Modular Synth Presets
 *
 * Factory patches for the modular synthesis engine.
 */

import type { ModularModuleInstance, ModularPatchConfig } from '../types/modular';

/**
 * Init Patch - Basic subtractive synthesis voice
 * VCO → VCF → VCA → Output
 * ADSR → VCA (amplitude envelope)
 * ADSR2 → VCF cutoff (filter envelope)
 */
export const MODULAR_INIT_PATCH: ModularPatchConfig = {
  modules: [
    {
      id: 'vco1',
      descriptorId: 'VCO',
      label: 'VCO 1',
      parameters: {
        waveform: 1, // Sawtooth
        detune: 0,
        octave: 0,
        pulseWidth: 0.5,
      },
      position: { x: 50, y: 100 },
      rackSlot: 0,
    },
    {
      id: 'vcf1',
      descriptorId: 'VCF',
      label: 'VCF 1',
      parameters: {
        type: 0, // Lowpass
        cutoff: 2000,
        resonance: 2,
        keyTracking: 0.5,
      },
      position: { x: 250, y: 100 },
      rackSlot: 1,
    },
    {
      id: 'vca1',
      descriptorId: 'VCA',
      label: 'VCA 1',
      parameters: {
        gain: 1,
        bias: 0,
      },
      position: { x: 450, y: 100 },
      rackSlot: 2,
    },
    {
      id: 'adsr1',
      descriptorId: 'ADSR',
      label: 'Amp Env',
      parameters: {
        attack: 0.01,
        decay: 0.2,
        sustain: 0.7,
        release: 0.5,
      },
      position: { x: 450, y: 300 },
      rackSlot: 3,
    },
    {
      id: 'adsr2',
      descriptorId: 'ADSR',
      label: 'Filter Env',
      parameters: {
        attack: 0.02,
        decay: 0.3,
        sustain: 0.3,
        release: 0.4,
      },
      position: { x: 250, y: 300 },
      rackSlot: 4,
    },
    {
      id: 'output1',
      descriptorId: 'Output',
      label: 'Output',
      parameters: {
        level: 0.8,
        pan: 0,
      },
      position: { x: 650, y: 100 },
      rackSlot: 5,
    },
  ],
  connections: [
    // Audio path: VCO → VCF → VCA → Output
    {
      id: 'conn1',
      source: { moduleId: 'vco1', portId: 'output' },
      target: { moduleId: 'vcf1', portId: 'input' },
      amount: 1,
    },
    {
      id: 'conn2',
      source: { moduleId: 'vcf1', portId: 'output' },
      target: { moduleId: 'vca1', portId: 'input' },
      amount: 1,
    },
    {
      id: 'conn3',
      source: { moduleId: 'vca1', portId: 'output' },
      target: { moduleId: 'output1', portId: 'input' },
      amount: 1,
    },
    // Amplitude envelope: ADSR1 → VCA CV
    {
      id: 'conn4',
      source: { moduleId: 'adsr1', portId: 'output' },
      target: { moduleId: 'vca1', portId: 'cv' },
      amount: 1,
    },
    // Filter envelope: ADSR2 → VCF cutoff
    {
      id: 'conn5',
      source: { moduleId: 'adsr2', portId: 'output' },
      target: { moduleId: 'vcf1', portId: 'cutoff' },
      amount: 0.5,
    },
  ],
  polyphony: 1,
  viewMode: 'rack',
};

// Builder: each preset is a list of modules and a list of cables. Positions, ids of the cables and rack slots follow.

type Spec = Pick<ModularModuleInstance, 'id' | 'descriptorId' | 'label' | 'parameters'>;
/** [source, target port, amount]. The source port is `output` when only the module is named. */
type Cable = [string, string, number?];

const [SINE, SAW, SQUARE, TRIANGLE] = [0, 1, 2, 3];
const [WHITE, PINK, BROWN] = [0, 1, 2];
const [SOFT, HARD, TUBE, FUZZ, FOLD] = [0, 1, 2, 3, 4];
/** Arpeggiator rate knob: at 120 BPM an eighth is 0.25 s and a sixteenth 0.125 s. */
const [EIGHTH, SIXTEENTH] = [0.6, 0.8];
const [UP, UP_DOWN, CHORD] = [0, 2, 6];

const osc = (id: string, label: string, waveform: number, octave = 0, detune = 0, pulseWidth = 0.5): Spec =>
  ({ id, descriptorId: 'VCO', label, parameters: { waveform, detune, octave, pulseWidth } });
const filter = (type: number) => (id: string, label: string, cutoff: number, resonance = 0, keyTracking = 0): Spec =>
  ({ id, descriptorId: 'VCF', label, parameters: { type, cutoff, resonance, keyTracking } });
const [lowpass, highpass, bandpass, notch] = [0, 1, 2, 3].map(filter);
const amp = (id = 'amp', label = 'Amp', gain = 1, bias = 0): Spec =>
  ({ id, descriptorId: 'VCA', label, parameters: { gain, bias } });
const env = (id: string, label: string, attack: number, decay: number, sustain: number, release: number): Spec =>
  ({ id, descriptorId: 'ADSR', label, parameters: { attack, decay, sustain, release } });
const ampEnv = (attack: number, decay: number, sustain: number, release: number): Spec =>
  env('ampEnv', 'Amp Envelope', attack, decay, sustain, release);
const lfo = (id: string, label: string, waveform: number, rate: number, depth = 1, bipolar = 1): Spec =>
  ({ id, descriptorId: 'LFO', label, parameters: { waveform, rate, depth, bipolar } });
const noise = (id: string, label: string, type: number): Spec =>
  ({ id, descriptorId: 'Noise', label, parameters: { type } });
const shaper = (id: string, label: string, curve: number, drive: number, mix = 1, bias = 0): Spec =>
  ({ id, descriptorId: 'Waveshaper', label, parameters: { drive, mix, curve, bias } });
const ring = (id: string, label: string, frequency: number, internalOsc: number, mix = 1): Spec =>
  ({ id, descriptorId: 'RingModulator', label, parameters: { frequency, mix, internalOsc } });
const delay = (id: string, label: string, time: number, feedback: number, mix: number): Spec =>
  ({ id, descriptorId: 'Delay', label, parameters: { time, feedback, mix } });
const reverb = (size: number, decay: number, damping: number, mix: number, predelay = 0.05): Spec =>
  ({ id: 'reverb', descriptorId: 'Reverb', label: 'Reverb', parameters: { size, decay, damping, mix, predelay } });
const hold = (id: string, label: string, slew = 0): Spec =>
  ({ id, descriptorId: 'SampleHold', label, parameters: { slew } });
const arp = (rate: number, pattern: number, octaves: number, gateLength: number): Spec =>
  ({ id: 'arp', descriptorId: 'Arpeggiator', label: 'Arpeggiator', parameters: { rate, pattern, octaves, gateLength } });
const keys = (): Spec => ({ id: 'keys', descriptorId: 'MIDIIn', label: 'Keyboard', parameters: {} });
const out = (id = 'out', label = 'Output', pan = 0): Spec =>
  ({ id, descriptorId: 'Output', label, parameters: { level: 1, pan } });

/**
 * A constant voltage that stays after the key is released: Sample & Hold keeps the open key gate.
 * Into a pitch input it tunes an oscillator to any interval. The amounts are octaves.
 */
const INTERVALS: Spec[] = [keys(), hold('interval', 'Interval Voltage')];
const INTERVAL_CABLE: Cable = ['keys.gate', 'interval.input'];
const [MINOR_THIRD, TRITONE, FIFTH] = [3 / 12, 6 / 12, 7 / 12];
/** The part of a frequency ratio that the octave switch cannot reach. */
const ratio = (value: number) => Math.log2(value) % 1;

/** An envelope into both inputs of a VCA is squared: it falls fast first and then slowly, as a struck body does. */
const DECAY_CURVE = amp('curve', 'Decay Curve');
const DECAY_CURVE_CABLES: Cable[] = [['ampEnv', 'curve.input'], ['ampEnv', 'curve.cv'], ['curve', 'amp.cv']];

const CONTROL_MODULES = ['ADSR', 'LFO', 'SampleHold', 'Arpeggiator', 'MIDIIn'];
const COLUMNS = 6;

function build(polyphony: number, level: number, modules: Spec[], cables: Cable[]): ModularPatchConfig {
  // Sound modules fill the upper rows and control modules the rows below them.
  const isControl = (m: Spec) => CONTROL_MODULES.includes(m.descriptorId);
  const sound = modules.filter((m) => !isControl(m));
  const soundCells = Math.ceil(sound.length / COLUMNS) * COLUMNS;
  return {
    modules: [...sound, ...modules.filter(isControl)].map((m, slot) => {
      const cell = slot < sound.length ? slot : slot - sound.length + soundCells;
      return {
        ...m,
        parameters: m.descriptorId === 'Output' ? { ...m.parameters, level } : { ...m.parameters },
        position: { x: 50 + 200 * (cell % COLUMNS), y: 100 + 200 * Math.floor(cell / COLUMNS) },
        rackSlot: slot,
      };
    }),
    connections: cables.map(([from, to, amount = 1]) => {
      const [[sourceId, sourcePort = 'output'], [targetId, targetPort]] = [from.split('.'), to.split('.')];
      return {
        id: `${sourceId}.${sourcePort}-${to}`,
        source: { moduleId: sourceId, portId: sourcePort },
        target: { moduleId: targetId, portId: targetPort },
        amount,
      };
    }),
    polyphony,
    viewMode: 'rack',
  };
}

export const MODULAR_PRESET_CATEGORIES = [
  'Start', 'Bass', 'Acid', 'Leads', 'Pads', 'Keys', 'Bells', 'Plucks', 'Drums', 'Arpeggios and Sequences',
  'Dub and Effects', 'Drones',
] as const;
export type ModularPresetCategory = (typeof MODULAR_PRESET_CATEGORIES)[number];

export interface ModularPreset {
  /** Saved songs may name it: never rename a key. */
  key: string;
  label: string;
  category: ModularPresetCategory;
  patch: ModularPatchConfig;
}

/** `level` matches the loudness of the presets to each other: measured with tools/modular-presets. */
const preset = (
  key: string, label: string, category: ModularPresetCategory, polyphony: number, level: number,
  modules: Spec[], cables: Cable[],
): ModularPreset => ({ key, label, category, patch: build(polyphony, level, modules, cables) });

export const MODULAR_PRESET_LIST: ModularPreset[] = [
  { key: 'init', label: 'Init', category: 'Start', patch: MODULAR_INIT_PATCH },

  // Bass

  preset('bass', 'Bass', 'Bass', 1, 1.03, [
    osc('saw', 'Saw', SAW), osc('sub', 'Sub Square', SQUARE, -1),
    lowpass('filter', 'Lowpass', 180, 8, 0.5), amp(), out(),
    env('filterEnv', 'Filter Envelope', 0.002, 0.28, 0.15, 0.15), ampEnv(0.003, 0.4, 0.75, 0.12),
  ], [
    ['saw', 'filter.input', 0.5], ['sub', 'filter.input', 0.45], ['filterEnv', 'filter.cutoff', 0.6],
    ['filter', 'amp.input'], ['ampEnv', 'amp.cv'], ['amp', 'out.input'],
  ]),
  preset('subBass', 'Sub Bass', 'Bass', 1, 0.51, [
    osc('sine', 'Sine', SINE), shaper('warmth', 'Warmth', SOFT, 0.15), amp(), out(),
    env('thumpEnv', 'Thump Envelope', 0.001, 0.05, 0, 0.05), ampEnv(0.004, 0.5, 0.8, 0.12),
  ], [
    ['sine', 'warmth.input', 0.6], ['thumpEnv', 'sine.pitch', 0.6], ['warmth', 'amp.input'],
    ['ampEnv', 'amp.cv'], ['amp', 'out.input'],
  ]),
  preset('reeseBass', 'Reese Bass', 'Bass', 1, 0.85, [
    osc('saw1', 'Saw Low', SAW, 0, -16), osc('saw2', 'Saw High', SAW, 0, 16), osc('sub', 'Sub Sine', SINE, -1),
    notch('sweep', 'Moving Notch', 500, 1.2), lowpass('filter', 'Lowpass', 900, 3, 0.3), amp(), out(),
    lfo('drift', 'Slow Drift', TRIANGLE, 0.35), ampEnv(0.01, 0.3, 0.9, 0.18),
  ], [
    ['saw1', 'sweep.input', 0.45], ['saw2', 'sweep.input', 0.45], ['drift', 'sweep.cutoff', 0.35],
    ['sweep', 'filter.input'], ['filter', 'amp.input'], ['sub', 'amp.input', 0.35],
    ['ampEnv', 'amp.cv'], ['amp', 'out.input'],
  ]),
  preset('fmBass', 'FM Bass', 'Bass', 1, 0.67, [
    osc('mod1', 'Modulator', SINE), osc('mod2', 'Upper Modulator', SINE, 1), amp('modAmp', 'Modulation Depth'),
    osc('carrier', 'Carrier', SINE), amp(), out(),
    env('modEnv', 'Modulation Envelope', 0.001, 0.22, 0.12, 0.1), ampEnv(0.002, 0.6, 0.5, 0.1),
  ], [
    ['mod1', 'modAmp.input', 0.7], ['mod2', 'modAmp.input', 0.7], ['modEnv', 'modAmp.cv'],
    ['modAmp', 'carrier.fm', 0.8], ['carrier', 'amp.input'], ['ampEnv', 'amp.cv'], ['amp', 'out.input'],
  ]),
  preset('rubberBass', 'Rubber Bass', 'Bass', 1, 1.23, [
    osc('pulse', 'Pulse', SQUARE), osc('sine', 'Body Sine', SINE), lowpass('filter', 'Lowpass', 420, 6, 0.4), amp(), out(),
    env('stretchEnv', 'Stretch Envelope', 0.03, 0.3, 0, 0.2), env('bendEnv', 'Bend Envelope', 0.001, 0.09, 0, 0.05),
    ampEnv(0.004, 0.55, 0.35, 0.14),
  ], [
    ['stretchEnv', 'pulse.pwm', 0.42], ['stretchEnv', 'filter.cutoff', 0.3], ['bendEnv', 'pulse.pitch', 0.25],
    ['bendEnv', 'sine.pitch', 0.25], ['pulse', 'filter.input', 0.5], ['filter', 'amp.input'], ['sine', 'amp.input', 0.45],
    ['ampEnv', 'amp.cv'], ['amp', 'out.input'],
  ]),
  preset('pickedBass', 'Picked Bass', 'Bass', 1, 0.77, [
    osc('string', 'String', TRIANGLE), osc('edge', 'String Edge', SAW), noise('pick', 'Pick Noise', WHITE),
    amp('pickAmp', 'Pick Amp'), lowpass('filter', 'Lowpass', 260, 2, 0.6), amp(), out(),
    env('pickEnv', 'Pick Envelope', 0.001, 0.025, 0, 0.02), env('filterEnv', 'Filter Envelope', 0.001, 0.5, 0, 0.12),
    ampEnv(0.002, 1.4, 0.1, 0.1),
  ], [
    ['string', 'filter.input', 0.6], ['edge', 'filter.input', 0.4], ['pick', 'pickAmp.input'], ['pickEnv', 'pickAmp.cv'],
    ['pickAmp', 'amp.input', 0.9], ['filterEnv', 'filter.cutoff', 0.55], ['filter', 'amp.input'],
    ['ampEnv', 'amp.cv'], ['amp', 'out.input'],
  ]),
  preset('wobbleBass', 'Wobble Bass', 'Bass', 1, 0.71, [
    osc('saw', 'Saw', SAW, 0, 6), osc('sub', 'Sub Square', SQUARE, -1), lowpass('filter1', 'Lowpass 1', 110, 6),
    lowpass('filter2', 'Lowpass 2', 160, 3), shaper('drive', 'Tube Drive', TUBE, 0.15), amp(), out(),
    keys(), lfo('wobble', 'Wobble', SINE, 4, 1, 0), ampEnv(0.004, 0.2, 0.95, 0.1),
  ], [
    ['keys.gate', 'wobble.sync'], ['wobble', 'filter1.cutoff', 0.75], ['wobble', 'filter2.cutoff', 0.75],
    ['saw', 'filter1.input', 0.4], ['sub', 'filter1.input', 0.35], ['filter1', 'filter2.input'], ['filter2', 'drive.input', 0.5],
    ['drive', 'amp.input'], ['ampEnv', 'amp.cv'], ['amp', 'out.input'],
  ]),

  // Acid

  preset('acidSaw', 'Acid Saw', 'Acid', 1, 1.15, [
    osc('saw', 'Saw', SAW), lowpass('filter1', 'Squelch Filter', 230, 19, 0.2), lowpass('filter2', 'Slope Filter', 420, 0, 0.2),
    shaper('drive', 'Drive', SOFT, 0.12), amp(), out(),
    env('filterEnv', 'Filter Envelope', 0.002, 0.26, 0, 0.1), ampEnv(0.002, 0.5, 0.6, 0.03),
  ], [
    ['saw', 'filter1.input', 0.25], ['filterEnv', 'filter1.cutoff', 0.62], ['filterEnv', 'filter2.cutoff', 0.62],
    ['filter1', 'filter2.input'], ['filter2', 'drive.input', 0.6], ['drive', 'amp.input'], ['ampEnv', 'amp.cv'], ['amp', 'out.input'],
  ]),
  preset('acidSquare', 'Acid Square Accent', 'Acid', 1, 1.88, [
    osc('square', 'Square', SQUARE), highpass('thin', 'Coupling', 90), lowpass('filter', 'Squelch Filter', 150, 21, 0.3),
    amp(), delay('echo', 'Slap Echo', 0.125, 0.25, 0.2), out(),
    keys(), env('filterEnv', 'Filter Envelope', 0.002, 0.42, 0.05, 0.1), ampEnv(0.002, 0.6, 0.5, 0.03),
  ], [
    ['square', 'thin.input', 0.8], ['thin', 'filter.input'], ['keys.velocity', 'filter.cutoff', 0.22],
    ['filterEnv', 'filter.cutoff', 0.55], ['filter', 'amp.input'], ['ampEnv', 'amp.cv'], ['amp', 'echo.input'], ['echo', 'out.input'],
  ]),
  preset('acidScream', 'Acid Scream', 'Acid', 1, 0.58, [
    osc('saw', 'Saw', SAW), lowpass('filter', 'Squelch Filter', 300, 24, 0.2), shaper('fuzz', 'Hard Drive', HARD, 0.35),
    highpass('thin', 'Bass Cut', 110, 2), lowpass('cabinet', 'Cabinet', 4200, 2), amp(), out(),
    env('filterEnv', 'Filter Envelope', 0.002, 0.35, 0.1, 0.1), ampEnv(0.002, 0.4, 0.8, 0.04),
  ], [
    ['saw', 'filter.input', 0.2], ['filterEnv', 'filter.cutoff', 0.65], ['filter', 'fuzz.input', 0.5], ['fuzz', 'thin.input', 0.7],
    ['thin', 'cabinet.input'], ['cabinet', 'amp.input'], ['ampEnv', 'amp.cv'], ['amp', 'out.input'],
  ]),
  preset('acidSequence', 'Acid Sequence', 'Acid', 1, 1.31, [
    osc('saw', 'Saw', SAW), lowpass('filter', 'Squelch Filter', 260, 18), amp(), delay('echo', 'Dotted Echo', 0.375, 0.4, 0.25), out(),
    arp(SIXTEENTH, UP_DOWN, 0.34, 0.5), lfo('sweep', 'Slow Sweep', SINE, 0.25),
    env('filterEnv', 'Filter Envelope', 0.002, 0.11, 0, 0.06), ampEnv(0.002, 0.12, 0.5, 0.03),
  ], [
    ['arp.cv', 'saw.pitch'], ['arp.gate', 'filterEnv.gate'], ['arp.gate', 'ampEnv.gate'], ['saw', 'filter.input', 0.5],
    ['filterEnv', 'filter.cutoff', 0.5], ['sweep', 'filter.cutoff', 0.2], ['filter', 'amp.input'], ['ampEnv', 'amp.cv'],
    ['amp', 'echo.input'], ['echo', 'out.input'],
  ]),
  preset('acidLiquid', 'Acid Liquid', 'Acid', 1, 1.99, [
    osc('square', 'Pulse', SQUARE, 0, 0, 0.35), osc('saw', 'Saw', SAW, 0, 8), bandpass('squelch', 'Squelch Band', 260, 7, 0.4),
    lowpass('body', 'Body', 220, 3, 0.4), amp('amp', 'Amp', 2), delay('chorus', 'Chorus', 0.012, 0.15, 0.45), out(),
    env('wowEnv', 'Wow Envelope', 0.09, 0.4, 0.15, 0.15), lfo('chorusLfo', 'Chorus Motion', SINE, 0.7), ampEnv(0.004, 0.5, 0.7, 0.08),
  ], [
    ['square', 'squelch.input', 0.9], ['saw', 'squelch.input', 0.9], ['square', 'body.input', 0.5], ['wowEnv', 'squelch.cutoff', 0.7],
    ['squelch', 'amp.input'], ['body', 'amp.input', 0.6], ['ampEnv', 'amp.cv'], ['chorusLfo', 'chorus.time', 0.004],
    ['amp', 'chorus.input'], ['chorus', 'out.input'],
  ]),

  // Leads

  preset('lead', 'Lead', 'Leads', 1, 1.07, [
    osc('saw1', 'Saw Low', SAW, 0, -7), osc('saw2', 'Saw High', SAW, 0, 7), osc('square', 'Octave Square', SQUARE, -1),
    lowpass('filter', 'Lowpass', 1500, 5, 0.6), amp(), amp('vibratoAmp', 'Vibrato Depth'),
    delay('echo', 'Echo', 0.33, 0.35, 0.22), out(),
    lfo('vibrato', 'Vibrato', SINE, 5.6), env('vibratoEnv', 'Vibrato Fade In', 0.9, 0.1, 1, 0.3),
    env('filterEnv', 'Filter Envelope', 0.005, 0.35, 0.3, 0.3), ampEnv(0.006, 0.3, 0.8, 0.2),
  ], [
    ['vibrato', 'vibratoAmp.input'], ['vibratoEnv', 'vibratoAmp.cv'], ['vibratoAmp', 'saw1.pitch', 0.025],
    ['vibratoAmp', 'saw2.pitch', 0.025], ['vibratoAmp', 'square.pitch', 0.025], ['saw1', 'filter.input', 0.4],
    ['saw2', 'filter.input', 0.4], ['square', 'filter.input', 0.25], ['filterEnv', 'filter.cutoff', 0.35],
    ['filter', 'amp.input'], ['ampEnv', 'amp.cv'], ['amp', 'echo.input'], ['echo', 'out.input'],
  ]),
  preset('vowelLead', 'Vowel Lead', 'Leads', 1, 1.03, [
    osc('voice', 'Voice', SAW), bandpass('formant1', 'Formant 1', 330, 6), bandpass('formant2', 'Formant 2', 900, 9),
    bandpass('formant3', 'Formant 3', 2700, 9), amp('amp', 'Amp', 1.5), reverb(0.4, 0.4, 0.5, 0.25), out(),
    env('mouthEnv', 'Mouth Envelope', 0.25, 0.45, 0.25, 0.3), lfo('vibrato', 'Vibrato', SINE, 5.2), ampEnv(0.04, 0.2, 0.9, 0.2),
  ], [
    ['vibrato', 'voice.pitch', 0.015], ['voice', 'formant1.input', 0.8], ['voice', 'formant2.input', 0.7],
    ['voice', 'formant3.input', 0.5], ['mouthEnv', 'formant1.cutoff', 0.25], ['mouthEnv', 'formant2.cutoff', 0.25],
    ['formant1', 'amp.input'], ['formant2', 'amp.input'], ['formant3', 'amp.input'], ['ampEnv', 'amp.cv'],
    ['amp', 'reverb.input'], ['reverb', 'out.input'],
  ]),
  preset('whistleLead', 'Whistle Lead', 'Leads', 1, 1, [
    osc('sine', 'Whistle', SINE, 1), noise('breath', 'Breath', WHITE), bandpass('breathBand', 'Breath Band', 523.25, 4, 1),
    amp(), amp('vibratoAmp', 'Vibrato Depth'), reverb(0.6, 0.6, 0.4, 0.35), out(),
    lfo('vibrato', 'Vibrato', SINE, 5.4), env('vibratoEnv', 'Vibrato Fade In', 0.7, 0.1, 1, 0.2),
    env('chiffEnv', 'Chiff Pitch', 0.001, 0.06, 0, 0.05), ampEnv(0.05, 0.2, 0.85, 0.15),
  ], [
    ['vibrato', 'vibratoAmp.input'], ['vibratoEnv', 'vibratoAmp.cv'], ['vibratoAmp', 'sine.pitch', 0.03],
    ['chiffEnv', 'sine.pitch', 0.15], ['breath', 'breathBand.input'], ['breathBand', 'amp.input'], ['sine', 'amp.input', 0.4],
    ['ampEnv', 'amp.cv'], ['amp', 'reverb.input'], ['reverb', 'out.input'],
  ]),
  preset('superSawLead', 'Super Saw Lead', 'Leads', 4, 0.38, [
    osc('saw1', 'Saw 1', SAW, 0, -22), osc('saw2', 'Saw 2', SAW, 0, 5), osc('saw3', 'Saw 3', SAW, 0, 16),
    osc('saw4', 'Saw 4', SAW, 0, -12), osc('saw5', 'Saw 5', SAW, 0, 0), osc('saw6', 'Saw 6', SAW, 0, 25),
    highpass('cutLeft', 'Bass Cut Left', 220, 0, 1), highpass('cutRight', 'Bass Cut Right', 220, 0, 1),
    amp('ampLeft', 'Amp Left'), amp('ampRight', 'Amp Right'), delay('echoLeft', 'Echo Left', 0.25, 0.3, 0.2),
    delay('echoRight', 'Echo Right', 0.375, 0.3, 0.2), out('outLeft', 'Output Left', -0.8), out('outRight', 'Output Right', 0.8),
    ampEnv(0.008, 0.3, 0.8, 0.25),
  ], [
    ['saw1', 'cutLeft.input', 0.3], ['saw2', 'cutLeft.input', 0.3], ['saw3', 'cutLeft.input', 0.3],
    ['saw4', 'cutRight.input', 0.3], ['saw5', 'cutRight.input', 0.3], ['saw6', 'cutRight.input', 0.3],
    ['cutLeft', 'ampLeft.input'], ['cutRight', 'ampRight.input'], ['ampEnv', 'ampLeft.cv'], ['ampEnv', 'ampRight.cv'],
    ['ampLeft', 'echoLeft.input'], ['ampRight', 'echoRight.input'], ['echoLeft', 'outLeft.input'], ['echoRight', 'outRight.input'],
  ]),
  preset('foldLead', 'Wave Folder Lead', 'Leads', 1, 0.79, [
    osc('sine', 'Sine', SINE), amp('foldAmp', 'Fold Depth', 1, 0.15), shaper('folder', 'Wave Folder', FOLD, 0.2),
    lowpass('filter', 'Lowpass', 5000, 2, 0.4), amp(), delay('echo', 'Echo', 0.28, 0.3, 0.18), out(),
    env('foldEnv', 'Fold Envelope', 0.01, 0.6, 0.35, 0.3), lfo('foldLfo', 'Fold Motion', TRIANGLE, 3.2), ampEnv(0.005, 0.3, 0.8, 0.18),
  ], [
    ['sine', 'foldAmp.input', 0.3], ['foldEnv', 'foldAmp.cv', 0.8], ['foldLfo', 'foldAmp.cv', 0.12], ['foldAmp', 'folder.input'],
    ['folder', 'filter.input', 0.6], ['filter', 'amp.input'], ['ampEnv', 'amp.cv'], ['amp', 'echo.input'], ['echo', 'out.input'],
  ]),
  preset('hollowLead', 'Hollow Lead', 'Leads', 1, 1.3, [
    osc('pulse', 'Pulse', SQUARE), osc('upper', 'Upper Triangle', TRIANGLE, 1, 5), bandpass('hollow', 'Hollow Band', 900, 0.8, 0.8),
    amp('amp', 'Amp', 1.5), delay('echo', 'Echo', 0.4, 0.4, 0.25), out(),
    lfo('width', 'Width Motion', TRIANGLE, 0.9), env('scoopEnv', 'Pitch Chirp', 0.001, 0.05, 0, 0.05), ampEnv(0.02, 0.25, 0.8, 0.25),
  ], [
    ['width', 'pulse.pwm', 0.3], ['scoopEnv', 'pulse.pitch', 0.5], ['pulse', 'hollow.input', 0.7], ['upper', 'hollow.input', 0.35],
    ['hollow', 'amp.input'], ['ampEnv', 'amp.cv'], ['amp', 'echo.input'], ['echo', 'out.input'],
  ]),

  // Pads

  preset('pad', 'Pad', 'Pads', 8, 0.34, [
    osc('saw1', 'Saw Low', SAW, 0, -9), osc('saw2', 'Saw High', SAW, 0, 9), osc('sub', 'Octave Triangle', TRIANGLE, -1),
    lowpass('filter', 'Lowpass', 500, 3, 0.4), amp(), reverb(0.7, 0.7, 0.4, 0.35), out(),
    lfo('drift', 'Slow Drift', SINE, 0.18), env('filterEnv', 'Filter Envelope', 1.4, 1.5, 0.6, 1.5), ampEnv(0.7, 0.6, 0.85, 1.6),
  ], [
    ['saw1', 'filter.input', 0.4], ['saw2', 'filter.input', 0.4], ['sub', 'filter.input', 0.45], ['drift', 'filter.cutoff', 0.12],
    ['filterEnv', 'filter.cutoff', 0.4], ['filter', 'amp.input'], ['ampEnv', 'amp.cv'], ['amp', 'reverb.input'], ['reverb', 'out.input'],
  ]),
  preset('stringEnsemble', 'String Ensemble', 'Pads', 8, 0.27, [
    osc('saw', 'Saw', SAW), osc('upper', 'Upper Saw', SAW, 1, 3), highpass('thin', 'Bass Cut', 260, 0, 0.5),
    lowpass('soft', 'Softener', 4500, 0, 0.3), amp(), delay('chorus1', 'Ensemble 1', 0.011, 0, 1), delay('chorus2', 'Ensemble 2', 0.017, 0, 1),
    delay('chorus3', 'Ensemble 3', 0.023, 0, 1), out('outLeft', 'Output Left', -0.7), out('outRight', 'Output Right', 0.7),
    lfo('slow1', 'Slow Motion 1', SINE, 0.55), lfo('slow2', 'Slow Motion 2', SINE, 0.71), lfo('fast', 'Fast Shimmer', SINE, 5.9),
    ampEnv(0.35, 0.3, 0.9, 0.7),
  ], [
    ['saw', 'thin.input', 0.5], ['upper', 'thin.input', 0.35], ['thin', 'soft.input'], ['soft', 'amp.input'], ['ampEnv', 'amp.cv'],
    ['slow1', 'chorus1.time', 0.003], ['slow2', 'chorus2.time', 0.003], ['slow1', 'chorus3.time', 0.004],
    ['fast', 'chorus1.time', 0.0003], ['fast', 'chorus3.time', 0.0003],
    ['amp', 'chorus1.input'], ['amp', 'chorus2.input'], ['amp', 'chorus3.input'],
    ['chorus1', 'outLeft.input', 0.7], ['chorus2', 'outLeft.input', 0.5], ['chorus2', 'outRight.input', 0.5], ['chorus3', 'outRight.input', 0.7],
  ]),
  preset('glassPad', 'Glass Pad', 'Pads', 8, 0.38, [
    osc('mod', 'Modulator', SINE, 2, 4), amp('modAmp', 'Modulation Depth', 2), osc('carrier', 'Carrier', SINE),
    osc('shine', 'Shine', SINE, 1, 6), amp('tremolo', 'Shine Tremolo', 1, 0.5), amp(), reverb(0.8, 0.85, 0.2, 0.45), out(),
    env('modEnv', 'Glass Envelope', 1.2, 1.8, 0.35, 1.5), lfo('tremoloLfo', 'Tremolo', SINE, 3.7), ampEnv(0.5, 0.8, 0.8, 2),
  ], [
    ['mod', 'modAmp.input'], ['modEnv', 'modAmp.cv'], ['modAmp', 'carrier.fm', 0.8], ['carrier', 'amp.input', 0.6],
    ['shine', 'tremolo.input'], ['tremoloLfo', 'tremolo.cv', 0.45], ['tremolo', 'amp.input', 0.35], ['ampEnv', 'amp.cv'],
    ['amp', 'reverb.input'], ['reverb', 'out.input'],
  ]),
  preset('choirPad', 'Choir Pad', 'Pads', 8, 0.72, [
    osc('voice1', 'Voice 1', SAW, 0, -11), osc('voice2', 'Voice 2', SAW, 0, 10), noise('breath', 'Breath', WHITE),
    bandpass('formant1', 'Formant 1', 600, 5), bandpass('formant2', 'Formant 2', 1040, 8), bandpass('formant3', 'Formant 3', 2450, 8),
    amp('amp', 'Amp', 2), delay('chorus', 'Chorus', 0.018, 0.1, 0.5), reverb(0.8, 0.75, 0.4, 0.4), out(),
    lfo('vibrato', 'Vibrato', SINE, 4.8), lfo('chorusLfo', 'Chorus Motion', SINE, 0.45), ampEnv(0.45, 0.4, 0.9, 1.2),
  ], [
    ['vibrato', 'voice1.pitch', 0.015], ['voice1', 'formant1.input', 0.5], ['voice2', 'formant1.input', 0.5],
    ['voice1', 'formant2.input', 0.4], ['voice2', 'formant2.input', 0.4], ['voice1', 'formant3.input', 0.3], ['breath', 'formant3.input', 0.8],
    ['formant1', 'amp.input'], ['formant2', 'amp.input'], ['formant3', 'amp.input'], ['ampEnv', 'amp.cv'],
    ['chorusLfo', 'chorus.time', 0.004], ['amp', 'chorus.input'], ['chorus', 'reverb.input'], ['reverb', 'out.input'],
  ]),
  preset('pulsePad', 'Pulse Width Pad', 'Pads', 8, 0.88, [
    osc('pulse1', 'Pulse Left', SQUARE, 0, -5), osc('pulse2', 'Pulse Right', SQUARE, 0, 5), lowpass('filterLeft', 'Lowpass Left', 1100, 2, 0.4),
    lowpass('filterRight', 'Lowpass Right', 1500, 2, 0.4), amp('ampLeft', 'Amp Left'), amp('ampRight', 'Amp Right'),
    out('outLeft', 'Output Left', -0.75), out('outRight', 'Output Right', 0.75),
    lfo('width1', 'Width Motion 1', TRIANGLE, 0.43), lfo('width2', 'Width Motion 2', TRIANGLE, 0.61), ampEnv(0.5, 0.5, 0.85, 1.4),
  ], [
    ['width1', 'pulse1.pwm', 0.36], ['width2', 'pulse2.pwm', 0.36], ['pulse1', 'filterLeft.input', 0.5], ['pulse2', 'filterRight.input', 0.5],
    ['filterLeft', 'ampLeft.input'], ['filterRight', 'ampRight.input'], ['ampEnv', 'ampLeft.cv'], ['ampEnv', 'ampRight.cv'],
    ['ampLeft', 'outLeft.input'], ['ampRight', 'outRight.input'],
  ]),
  preset('sweepPad', 'Resonant Sweep Pad', 'Pads', 8, 0.91, [
    osc('saw', 'Saw', SAW, 0, -6), osc('square', 'Square', SQUARE, -1, 6), lowpass('filter', 'Resonant Lowpass', 260, 15, 0.3),
    notch('phase', 'Phase Notch', 900, 1), amp(), delay('echo', 'Echo', 0.5, 0.45, 0.25), out(),
    env('sweepEnv', 'Sweep Envelope', 2, 2, 0.3, 2.5), lfo('phaseLfo', 'Phase Motion', TRIANGLE, 0.3), ampEnv(0.6, 0.5, 0.85, 2),
  ], [
    ['saw', 'filter.input', 0.3], ['square', 'filter.input', 0.2], ['sweepEnv', 'filter.cutoff', 0.75], ['filter', 'phase.input'],
    ['phaseLfo', 'phase.cutoff', 0.35], ['phase', 'amp.input'], ['ampEnv', 'amp.cv'], ['amp', 'echo.input'], ['echo', 'out.input'],
  ]),
  preset('airPad', 'Air Pad', 'Pads', 8, 1.91, [
    noise('wind', 'Wind', WHITE), bandpass('band1', 'Tuned Band', 261.63, 14, 1), bandpass('band2', 'Octave Band', 523.25, 14, 1),
    bandpass('band3', 'Fifth Band', 783.99, 14, 1), osc('sine', 'Core Sine', SINE),
    amp('amp', 'Amp', 2), reverb(0.9, 0.85, 0.35, 0.5), out(),
    ampEnv(0.9, 0.5, 0.9, 2.2),
  ], [
    ['wind', 'band1.input'], ['wind', 'band2.input', 0.8], ['wind', 'band3.input', 0.6], ['band1', 'amp.input'], ['band2', 'amp.input'],
    ['band3', 'amp.input'], ['sine', 'amp.input', 0.04], ['ampEnv', 'amp.cv'], ['amp', 'reverb.input'], ['reverb', 'out.input'],
  ]),

  // Keys

  preset('electricPiano', 'Electric Piano', 'Keys', 8, 0.27, [
    osc('mod', 'Body Modulator', SINE), amp('modAmp', 'Bark'), osc('body', 'Body', SINE),
    osc('tine', 'Tine', SINE, 2), amp('tineAmp', 'Tine Amp'), amp(), amp('panLeft', 'Tremolo Left', 1, 0.6),
    amp('panRight', 'Tremolo Right', 1, 0.6), out('outLeft', 'Output Left', -0.7), out('outRight', 'Output Right', 0.7),
    ...INTERVALS, env('barkEnv', 'Bark Envelope', 0.001, 0.5, 0.15, 0.2), env('tineEnv', 'Tine Envelope', 0.001, 0.25, 0, 0.15),
    lfo('tremoloLeft', 'Tremolo Motion Left', SINE, 4.1), lfo('tremoloRight', 'Tremolo Motion Right', SINE, 4.6), ampEnv(0.002, 1.8, 0.15, 0.3),
  ], [
    INTERVAL_CABLE, ['interval', 'tine.pitch', ratio(7)], ['mod', 'modAmp.input'], ['barkEnv', 'modAmp.cv'], ['modAmp', 'body.fm', 0.4],
    ['tine', 'tineAmp.input'], ['tineEnv', 'tineAmp.cv'], ['body', 'amp.input', 0.7], ['tineAmp', 'amp.input', 0.28], ['ampEnv', 'amp.cv'],
    ['amp', 'panLeft.input'], ['amp', 'panRight.input'], ['tremoloLeft', 'panLeft.cv', 0.35], ['tremoloRight', 'panRight.cv', 0.35],
    ['panLeft', 'outLeft.input'], ['panRight', 'outRight.input'],
  ]),
  preset('drawbarOrgan', 'Drawbar Organ', 'Keys', 8, 0.33, [
    osc('bar16', 'Drawbar 16', SINE, -1), osc('bar8', 'Drawbar 8', SINE), osc('bar513', 'Drawbar 5 1/3', SINE), osc('bar4', 'Drawbar 4', SINE, 1),
    amp('percAmp', 'Percussion'), amp(), delay('horn', 'Rotor Horn', 0.006, 0, 0.6), delay('drum', 'Rotor Drum', 0.009, 0, 0.6),
    out('outLeft', 'Output Left', -0.6), out('outRight', 'Output Right', 0.6),
    ...INTERVALS, env('percEnv', 'Percussion Envelope', 0.001, 0.2, 0, 0.1), lfo('hornLfo', 'Horn Speed', SINE, 6.7, 1),
    lfo('drumLfo', 'Drum Speed', SINE, 5.8, 1), ampEnv(0.003, 0.05, 0.95, 0.04),
  ], [
    INTERVAL_CABLE, ['interval', 'bar513.pitch', FIFTH], ['bar16', 'amp.input', 0.35], ['bar8', 'amp.input', 0.4], ['bar513', 'amp.input', 0.2],
    ['bar4', 'percAmp.input'], ['percEnv', 'percAmp.cv'], ['percAmp', 'amp.input', 0.45], ['bar4', 'amp.input', 0.12], ['ampEnv', 'amp.cv'],
    ['hornLfo', 'horn.time', 0.0004], ['drumLfo', 'drum.time', 0.0005], ['amp', 'horn.input'], ['amp', 'drum.input'],
    ['horn', 'outLeft.input'], ['drum', 'outRight.input'],
  ]),
  preset('clavinet', 'Clavinet', 'Keys', 8, 0.82, [
    osc('string', 'String', SQUARE, 0, 0, 0.14), osc('edge', 'String Edge', SAW, 0, 3), highpass('pickup', 'Pickup', 350, 3, 0.6),
    bandpass('wah', 'Velocity Wah', 700, 1.6, 0.4), amp('amp', 'Amp', 2), out(),
    keys(), env('wahEnv', 'Wah Envelope', 0.001, 0.22, 0.1, 0.05), ampEnv(0.001, 0.9, 0.05, 0.04),
  ], [
    ['string', 'pickup.input'], ['edge', 'pickup.input', 0.5], ['pickup', 'wah.input'], ['keys.velocity', 'wah.cutoff', 0.15],
    ['wahEnv', 'wah.cutoff', 0.4], ['wah', 'amp.input'], ['ampEnv', 'amp.cv'], ['amp', 'out.input'],
  ]),
  preset('reedPiano', 'Reed Piano', 'Keys', 8, 0.37, [
    osc('reed', 'Reed', TRIANGLE), osc('second', 'Second Harmonic', SINE, 1), amp('bite', 'Bite'), shaper('tube', 'Tube Amplifier', TUBE, 0.2, 1, 0.1),
    lowpass('speaker', 'Speaker', 2600, 2, 0.3), amp('tremolo', 'Tremolo', 1, 0.7), amp(), out(),
    env('biteEnv', 'Bite Envelope', 0.001, 0.7, 0.3, 0.2), lfo('tremoloLfo', 'Tremolo Motion', TRIANGLE, 5.4), ampEnv(0.002, 1.5, 0.1, 0.16),
  ], [
    ['reed', 'bite.input', 0.5], ['second', 'bite.input', 0.2], ['biteEnv', 'bite.cv'], ['bite', 'tube.input', 0.7], ['tube', 'speaker.input'],
    ['speaker', 'tremolo.input'], ['tremoloLfo', 'tremolo.cv', 0.25], ['tremolo', 'amp.input'], ['ampEnv', 'amp.cv'], ['amp', 'out.input'],
  ]),
  preset('houseOrgan', 'House Organ', 'Keys', 8, 0.52, [
    osc('mod', 'Knock Modulator', SINE, 1), amp('knock', 'Knock Depth'), osc('root', 'Root', SINE), osc('third', 'Third Harmonic', SINE, 1),
    osc('low', 'Low Octave', SQUARE, -1), lowpass('lowCut', 'Low Rounder', 220, 0, 0.8), amp(), reverb(0.3, 0.25, 0.5, 0.2), out(),
    ...INTERVALS, env('knockEnv', 'Knock Envelope', 0.001, 0.05, 0.08, 0.05), ampEnv(0.002, 0.35, 0.45, 0.09),
  ], [
    INTERVAL_CABLE, ['interval', 'third.pitch', FIFTH], ['mod', 'knock.input'], ['knockEnv', 'knock.cv'], ['knock', 'root.fm', 0.9],
    ['root', 'amp.input', 0.5], ['third', 'amp.input', 0.2], ['low', 'lowCut.input', 0.6], ['lowCut', 'amp.input'], ['ampEnv', 'amp.cv'],
    ['amp', 'reverb.input'], ['reverb', 'out.input'],
  ]),

  // Bells

  preset('fmBell', 'FM Bell', 'Bells', 8, 0.48, [
    osc('mod', 'Modulator 3.5', SINE, 1), amp('modAmp', 'Strike Depth', 2), osc('carrier', 'Carrier', SINE), osc('hum', 'Hum Tone', SINE, 0, 4),
    DECAY_CURVE, amp(), reverb(0.6, 0.7, 0.3, 0.3), out(),
    ...INTERVALS, env('modEnv', 'Strike Envelope', 0.001, 1.6, 0, 1.6), ampEnv(0.001, 2, 0, 2),
  ], [
    INTERVAL_CABLE, ['interval', 'mod.pitch', ratio(3.5)], ['mod', 'modAmp.input'], ['modEnv', 'modAmp.cv'], ['modAmp', 'carrier.fm', 0.65],
    ['carrier', 'amp.input', 0.6], ['hum', 'amp.input', 0.25], ...DECAY_CURVE_CABLES, ['amp', 'reverb.input'], ['reverb', 'out.input'],
  ]),
  preset('tubularBell', 'Tubular Bell', 'Bells', 8, 0.49, [
    osc('partial1', 'Prime', SINE), osc('partial2', 'Partial 2.76', SINE, 1), osc('partial3', 'Partial 5.4', SINE, 2), noise('hammer', 'Hammer', PINK),
    amp('highAmp', 'High Partials'), amp('hammerAmp', 'Hammer Amp'), DECAY_CURVE, amp(), reverb(0.75, 0.8, 0.45, 0.35), out(),
    ...INTERVALS, env('highEnv', 'High Partial Envelope', 0.001, 0.9, 0.1, 1), env('hammerEnv', 'Hammer Envelope', 0.001, 0.02, 0, 0.02),
    ampEnv(0.001, 2, 0.15, 3),
  ], [
    INTERVAL_CABLE, ['interval', 'partial2.pitch', ratio(2.76)], ['interval', 'partial3.pitch', ratio(5.4)], ['partial1', 'amp.input', 0.5],
    ['partial2', 'highAmp.input', 0.4], ['partial3', 'highAmp.input', 0.25], ['highEnv', 'highAmp.cv'], ['highAmp', 'amp.input'],
    ['hammer', 'hammerAmp.input'], ['hammerEnv', 'hammerAmp.cv'], ['hammerAmp', 'amp.input'], ...DECAY_CURVE_CABLES,
    ['amp', 'reverb.input'], ['reverb', 'out.input'],
  ]),
  preset('glockenspiel', 'Glockenspiel', 'Bells', 8, 0.47, [
    osc('bar', 'Bar', SINE, 1), osc('overtone', 'Bar Overtone', SINE, 2), amp('overtoneAmp', 'Overtone Amp', 1.5), DECAY_CURVE, amp(),
    delay('room', 'Room', 0.043, 0.35, 0.2), out(),
    ...INTERVALS, env('overtoneEnv', 'Overtone Envelope', 0.001, 0.16, 0, 0.1), ampEnv(0.001, 1.1, 0, 0.9),
  ], [
    INTERVAL_CABLE, ['interval', 'overtone.pitch', ratio(2.76)], ['overtone', 'overtoneAmp.input'], ['overtoneEnv', 'overtoneAmp.cv'],
    ['overtoneAmp', 'amp.input', 0.4], ['bar', 'amp.input', 0.6], ...DECAY_CURVE_CABLES, ['amp', 'room.input'], ['room', 'out.input'],
  ]),
  preset('gong', 'Gong', 'Bells', 4, 0.31, [
    osc('mod1', 'Modulator 1.41', SINE), osc('mod2', 'Modulator 2.76', SINE, 1), amp('modAmp', 'Bloom Depth', 2), osc('plate1', 'Plate', SINE, -1),
    osc('plate2', 'Upper Plate', SINE), DECAY_CURVE, amp(), reverb(0.9, 0.9, 0.5, 0.4), out(),
    ...INTERVALS, env('bloomEnv', 'Bloom Envelope', 0.25, 1.8, 0.1, 2.5), ampEnv(0.004, 2, 0.35, 4),
  ], [
    INTERVAL_CABLE, ['interval', 'mod1.pitch', TRITONE], ['interval', 'mod2.pitch', ratio(2.76)], ['interval', 'plate2.pitch', ratio(1.19)],
    ['mod1', 'modAmp.input', 0.7], ['mod2', 'modAmp.input', 0.6], ['bloomEnv', 'modAmp.cv'], ['modAmp', 'plate1.fm', 0.9], ['modAmp', 'plate2.fm', 0.6],
    ['plate1', 'amp.input', 0.5], ['plate2', 'amp.input', 0.35], ...DECAY_CURVE_CABLES, ['amp', 'reverb.input'], ['reverb', 'out.input'],
  ]),
  preset('musicBox', 'Music Box', 'Bells', 8, 0.46, [
    osc('tooth', 'Comb Tooth', TRIANGLE, 1), osc('twin', 'Twin Tooth', SINE, 2, 9), osc('mod', 'Tick Modulator', SINE, 2), amp('tick', 'Tick Depth', 2),
    lowpass('wood', 'Wood Box', 3800, 0, 0.3), amp(), reverb(0.25, 0.35, 0.4, 0.25), out(),
    ...INTERVALS, env('tickEnv', 'Tick Envelope', 0.001, 0.03, 0, 0.03), ampEnv(0.001, 0.8, 0, 0.7),
  ], [
    INTERVAL_CABLE, ['interval', 'mod.pitch', ratio(6.3)], ['mod', 'tick.input'], ['tickEnv', 'tick.cv'], ['tick', 'tooth.fm', 0.9],
    ['tooth', 'wood.input', 0.6], ['twin', 'wood.input', 0.2], ['wood', 'amp.input'], ['ampEnv', 'amp.cv'], ['amp', 'reverb.input'], ['reverb', 'out.input'],
  ]),
  preset('kalimba', 'Kalimba', 'Bells', 8, 0.33, [
    osc('tine', 'Tine', SINE), osc('overtone', 'Tine Overtone', SINE, 2), amp('overtoneAmp', 'Overtone Amp'), noise('thumb', 'Thumb', WHITE),
    amp('thumbAmp', 'Thumb Amp', 2), shaper('buzz', 'Shell Buzz', FUZZ, 0.12, 0.6), DECAY_CURVE, amp(), out(),
    ...INTERVALS, env('overtoneEnv', 'Overtone Envelope', 0.001, 0.12, 0, 0.1), env('thumbEnv', 'Thumb Envelope', 0.001, 0.05, 0, 0.04),
    ampEnv(0.001, 1, 0, 0.6),
  ], [
    INTERVAL_CABLE, ['interval', 'overtone.pitch', ratio(6.3)], ['overtone', 'overtoneAmp.input'], ['overtoneEnv', 'overtoneAmp.cv'],
    ['tine', 'buzz.input', 0.3], ['buzz', 'amp.input'], ['overtoneAmp', 'amp.input', 0.3], ['thumb', 'thumbAmp.input'], ['thumbEnv', 'thumbAmp.cv'],
    ['thumbAmp', 'amp.input'], ...DECAY_CURVE_CABLES, ['amp', 'out.input'],
  ]),

  // Plucks

  preset('filterPluck', 'Filter Pluck', 'Plucks', 8, 0.74, [
    osc('saw', 'Saw', SAW, 0, -5), osc('square', 'Square', SQUARE, 0, 5), lowpass('filter', 'Lowpass', 280, 7, 0.6), amp(),
    delay('echo', 'Echo', 0.375, 0.35, 0.25), out(),
    env('filterEnv', 'Filter Envelope', 0.001, 0.2, 0, 0.2), ampEnv(0.001, 0.6, 0, 0.35),
  ], [
    ['saw', 'filter.input', 0.4], ['square', 'filter.input', 0.3], ['filterEnv', 'filter.cutoff', 0.8], ['filter', 'amp.input'],
    ['ampEnv', 'amp.cv'], ['amp', 'echo.input'], ['echo', 'out.input'],
  ]),
  preset('nylonPluck', 'Nylon Pluck', 'Plucks', 8, 0.9, [
    osc('string', 'String', TRIANGLE), osc('edge', 'String Edge', SQUARE, 0, 0, 0.3), lowpass('damping', 'String Damping', 420, 1, 0.8),
    noise('finger', 'Finger', PINK), amp('fingerAmp', 'Finger Amp', 2), bandpass('body', 'Wood Body', 210, 3), DECAY_CURVE, amp(), out(),
    env('dampEnv', 'Damping Envelope', 0.001, 0.35, 0, 0.2), env('fingerEnv', 'Finger Envelope', 0.001, 0.05, 0, 0.04), ampEnv(0.001, 1.6, 0, 0.35),
  ], [
    ['string', 'damping.input', 0.4], ['edge', 'damping.input', 0.2], ['dampEnv', 'damping.cutoff', 0.55], ['damping', 'amp.input', 0.8],
    ['damping', 'body.input', 0.6], ['finger', 'fingerAmp.input'], ['fingerEnv', 'fingerAmp.cv'], ['fingerAmp', 'amp.input'], ['body', 'amp.input'],
    ...DECAY_CURVE_CABLES, ['amp', 'out.input'],
  ]),
  preset('koto', 'Koto', 'Plucks', 8, 0.65, [
    osc('string', 'String', SQUARE, 0, 0, 0.18), osc('silk', 'Silk', SAW, 1, 4), bandpass('bridge', 'Bridge', 1100, 1.5, 0.8),
    lowpass('damping', 'Damping', 900, 4, 0.6), DECAY_CURVE, amp('amp', 'Amp', 2), reverb(0.35, 0.4, 0.4, 0.2), out(),
    env('bendEnv', 'String Bend', 0.001, 0.14, 0, 0.1), env('dampEnv', 'Damping Envelope', 0.001, 0.5, 0, 0.3), ampEnv(0.001, 1.5, 0, 0.8),
  ], [
    ['bendEnv', 'string.pitch', 0.07], ['bendEnv', 'silk.pitch', 0.07], ['string', 'bridge.input', 0.7], ['silk', 'bridge.input', 0.25],
    ['string', 'damping.input', 0.4], ['dampEnv', 'damping.cutoff', 0.45], ['bridge', 'amp.input'], ['damping', 'amp.input', 0.7],
    ...DECAY_CURVE_CABLES, ['amp', 'reverb.input'], ['reverb', 'out.input'],
  ]),
  preset('pingPluck', 'Resonator Ping', 'Plucks', 8, 1.3, [
    noise('click', 'Click', WHITE), amp('clickAmp', 'Click Amp', 2), bandpass('ping1', 'Resonator', 261.63, 14, 1), bandpass('ping2', 'Octave Resonator', 523.25, 16, 1),
    bandpass('ping3', 'Twelfth Resonator', 784.88, 18, 1), osc('body', 'Body Tone', SINE),
    amp('lift', 'Ping Lift', 2, 1), amp('amp', 'Amp', 2), delay('echo', 'Echo', 0.19, 0.45, 0.3), out(),
    ...INTERVALS, env('clickEnv', 'Click Envelope', 0.001, 0.05, 0, 0.04), ampEnv(0.001, 1.2, 0, 0.8),
  ], [
    ['click', 'clickAmp.input'], ['clickEnv', 'clickAmp.cv'], ['clickAmp', 'ping1.input'], ['clickAmp', 'ping2.input'], ['clickAmp', 'ping3.input', 0.8],
    ['ping1', 'lift.input'], ['ping2', 'lift.input'], ['ping3', 'lift.input'], INTERVAL_CABLE, ['interval', 'lift.cv'], ['lift', 'amp.input'], ['body', 'amp.input', 0.1], ['ampEnv', 'amp.cv'], ['amp', 'echo.input'], ['echo', 'out.input'],
  ]),
  preset('trancePluck', 'Trance Pluck', 'Plucks', 8, 0.62, [
    osc('saw1', 'Saw Left', SAW, 0, -13), osc('saw2', 'Saw Right', SAW, 0, 13), osc('top', 'Octave Saw', SAW, 1),
    lowpass('filterLeft', 'Lowpass Left', 450, 4, 0.7), lowpass('filterRight', 'Lowpass Right', 450, 4, 0.7), amp('ampLeft', 'Amp Left'), amp('ampRight', 'Amp Right'),
    delay('echoLeft', 'Echo Left', 0.375, 0.45, 0.3), delay('echoRight', 'Echo Right', 0.25, 0.45, 0.3),
    out('outLeft', 'Output Left', -0.8), out('outRight', 'Output Right', 0.8),
    env('filterEnv', 'Filter Envelope', 0.001, 0.14, 0.05, 0.15), ampEnv(0.001, 0.4, 0.05, 0.25),
  ], [
    ['saw1', 'filterLeft.input', 0.5], ['saw2', 'filterRight.input', 0.5], ['top', 'filterLeft.input', 0.25], ['top', 'filterRight.input', 0.25],
    ['filterEnv', 'filterLeft.cutoff', 0.85], ['filterEnv', 'filterRight.cutoff', 0.85], ['filterLeft', 'ampLeft.input'], ['filterRight', 'ampRight.input'],
    ['ampEnv', 'ampLeft.cv'], ['ampEnv', 'ampRight.cv'], ['ampLeft', 'echoLeft.input'], ['ampRight', 'echoRight.input'],
    ['echoLeft', 'outLeft.input'], ['echoRight', 'outRight.input'],
  ]),

  // Drums: play them around C-4

  preset('percussion', 'Percussion', 'Drums', 1, 1.45, [
    osc('skin', 'Skin', SINE, -1), osc('rim', 'Rim Tone', TRIANGLE), amp('rimAmp', 'Rim Amp'), noise('slap', 'Slap Noise', WHITE),
    bandpass('slapBand', 'Slap Band', 1900, 0.6), amp('slapAmp', 'Slap Amp', 2), DECAY_CURVE, amp(), out(),
    ...INTERVALS, env('dropEnv', 'Pitch Drop', 0.001, 0.07, 0, 0.05), env('rimEnv', 'Rim Envelope', 0.001, 0.06, 0, 0.05),
    env('slapEnv', 'Slap Envelope', 0.001, 0.03, 0, 0.03), ampEnv(0.001, 0.5, 0, 0.5),
  ], [
    INTERVAL_CABLE, ['interval', 'rim.pitch', ratio(1.59)], ['dropEnv', 'skin.pitch', 0.7], ['skin', 'amp.input', 0.55], ['rim', 'rimAmp.input'],
    ['rimEnv', 'rimAmp.cv'], ['rimAmp', 'amp.input', 0.2], ['slap', 'slapBand.input'], ['slapBand', 'slapAmp.input'], ['slapEnv', 'slapAmp.cv'],
    ['slapAmp', 'amp.input'], ...DECAY_CURVE_CABLES, ['amp', 'out.input'],
  ]),
  preset('kick', 'Kick', 'Drums', 1, 0.68, [
    osc('body', 'Body', SINE, -2), shaper('drive', 'Drive', SOFT, 0.15), noise('click', 'Beater', WHITE), amp('clickAmp', 'Beater Amp', 2), amp(), out(),
    env('snapEnv', 'Pitch Snap', 0.001, 0.035, 0, 0.03), env('dropEnv', 'Pitch Drop', 0.001, 0.14, 0, 0.1),
    env('clickEnv', 'Beater Envelope', 0.001, 0.008, 0, 0.008), ampEnv(0.001, 0.45, 0, 0.45),
  ], [
    ['snapEnv', 'body.pitch'], ['snapEnv', 'body.fm'], ['dropEnv', 'body.pitch', 0.9], ['body', 'drive.input', 0.7], ['drive', 'amp.input'],
    ['click', 'clickAmp.input'], ['clickEnv', 'clickAmp.cv'], ['clickAmp', 'amp.input'], ['ampEnv', 'amp.cv'], ['amp', 'out.input'],
  ]),
  preset('snare', 'Snare', 'Drums', 1, 1.3, [
    osc('shell1', 'Shell Low', TRIANGLE, -1), osc('shell2', 'Shell High', SINE), amp('shellAmp', 'Shell Amp'), noise('wires', 'Snare Wires', WHITE),
    highpass('wireCut', 'Wire Bass Cut', 1400, 2), lowpass('wireTop', 'Wire Top', 9000), DECAY_CURVE, amp(), out(),
    env('dropEnv', 'Pitch Drop', 0.001, 0.04, 0, 0.03), env('shellEnv', 'Shell Envelope', 0.001, 0.13, 0, 0.12), ampEnv(0.001, 0.3, 0, 0.3),
  ], [
    ['dropEnv', 'shell1.pitch', 0.7], ['dropEnv', 'shell2.pitch', 0.5], ['shell1', 'shellAmp.input', 0.7], ['shell2', 'shellAmp.input', 0.4],
    ['shellEnv', 'shellAmp.cv'], ['shellAmp', 'out.input', 0.8], ['wires', 'wireCut.input'], ['wireCut', 'wireTop.input'], ['wireTop', 'amp.input'],
    ...DECAY_CURVE_CABLES, ['amp', 'out.input'],
  ]),
  preset('clap', 'Clap', 'Drums', 1, 1.85, [
    noise('hands', 'Hands', WHITE), bandpass('palm', 'Palm Band', 1150, 0.9), highpass('cut', 'Bass Cut', 500), amp('burstAmp', 'Burst Amp', 2),
    delay('bursts', 'Burst Repeats', 0.011, 0.55, 0.6), DECAY_CURVE, amp('lift', 'Clap Lift', 2, 1), amp('amp', 'Amp', 2), out(),
    ...INTERVALS, env('burstEnv', 'Burst Envelope', 0.001, 0.008, 0, 0.008), ampEnv(0.03, 0.28, 0, 0.28),
  ], [
    ['hands', 'palm.input'], ['palm', 'cut.input'], ['cut', 'lift.input'], INTERVAL_CABLE, ['interval', 'lift.cv'], ['lift', 'burstAmp.input'], ['burstEnv', 'burstAmp.cv'], ['burstAmp', 'bursts.input'],
    ['bursts', 'out.input'], ['lift', 'amp.input'], ...DECAY_CURVE_CABLES, ['amp', 'out.input', 0.8],
  ]),
  preset('hiHat', 'Hi-Hat', 'Drums', 1, 1.1, [
    osc('metal1', 'Metal 1', SQUARE, 2, 30), osc('metal2', 'Metal 2', SQUARE, 2, -70), ring('ring', 'Metal Ring', 0.9, 0), noise('sizzle', 'Sizzle', WHITE),
    highpass('cut1', 'High Pass 1', 7000, 2), highpass('cut2', 'High Pass 2', 6000), amp('lift', 'Metal Lift', 2, 1), DECAY_CURVE, amp('amp', 'Amp', 2), out(),
    ...INTERVALS, ampEnv(0.001, 0.12, 0, 0.12),
  ], [
    INTERVAL_CABLE, ['interval', 'metal1.pitch', 0.9], ['interval', 'metal2.pitch', TRITONE], ['metal1', 'metal2.fm', 0.5],
    ['metal1', 'ring.carrier', 0.6], ['metal2', 'ring.modulator', 0.8], ['ring', 'cut1.input'], ['sizzle', 'cut1.input', 0.35],
    ['cut1', 'cut2.input'], ['cut2', 'lift.input'], ['interval', 'lift.cv'], ['lift', 'amp.input'], ...DECAY_CURVE_CABLES, ['amp', 'out.input'],
  ]),
  preset('cowbell', 'Cowbell', 'Drums', 1, 1.36, [
    osc('bell1', 'Bell Low', SQUARE, 1), osc('bell2', 'Bell High', SQUARE, 1), bandpass('shell', 'Shell Band', 1000, 1.8, 0.6), highpass('cut', 'Bass Cut', 420),
    amp('strikeAmp', 'Strike Amp', 2), DECAY_CURVE, amp('amp', 'Amp', 2), out(),
    ...INTERVALS, env('strikeEnv', 'Strike Envelope', 0.001, 0.04, 0, 0.03), ampEnv(0.001, 0.45, 0, 0.35),
  ], [
    INTERVAL_CABLE, ['interval', 'bell2.pitch', FIFTH], ['bell1', 'shell.input', 0.9], ['bell2', 'shell.input', 0.9], ['shell', 'cut.input'],
    ['cut', 'strikeAmp.input'], ['strikeEnv', 'strikeAmp.cv'], ['strikeAmp', 'out.input', 0.6], ['cut', 'amp.input'], ...DECAY_CURVE_CABLES,
    ['amp', 'out.input', 0.7],
  ]),
  preset('cymbal', 'Cymbal', 'Drums', 2, 1.26, [
    osc('metal1', 'Metal 1', SQUARE, 1, 12), osc('metal2', 'Metal 2', SQUARE, 2, -30), osc('metal3', 'Metal 3', SQUARE, 2, 45), noise('wash', 'Wash', WHITE),
    bandpass('ping', 'Ping Band', 4200, 2), highpass('air', 'Air Band', 6500), amp('pingAmp', 'Ping Amp', 2), DECAY_CURVE, amp('amp', 'Amp', 2), out(),
    ...INTERVALS, env('pingEnv', 'Ping Envelope', 0.001, 0.35, 0, 0.3), ampEnv(0.002, 2, 0, 2),
  ], [
    INTERVAL_CABLE, ['interval', 'metal1.pitch', 0.31], ['interval', 'metal2.pitch', TRITONE], ['interval', 'metal3.pitch', 0.79],
    ['metal1', 'metal2.fm', 0.4], ['metal2', 'metal3.fm', 0.4], ['metal2', 'ping.input', 0.5], ['metal3', 'ping.input', 0.5], ['ping', 'pingAmp.input'],
    ['pingEnv', 'pingAmp.cv'], ['pingAmp', 'out.input', 0.5], ['metal3', 'air.input', 0.3], ['wash', 'air.input'], ['air', 'amp.input'],
    ...DECAY_CURVE_CABLES, ['amp', 'out.input'],
  ]),

  // Arpeggios and sequences: hold one key or a chord

  preset('pulseArpeggio', 'Pulse Arpeggio', 'Arpeggios and Sequences', 1, 0.98, [
    osc('pulse', 'Pulse', SQUARE), lowpass('filter', 'Lowpass', 700, 5), amp('amp', 'Amp', 2), delay('echo', 'Echo', 0.375, 0.4, 0.28), out(),
    arp(SIXTEENTH, UP, 0.67, 0.45), lfo('width', 'Width Motion', TRIANGLE, 0.4), env('filterEnv', 'Filter Envelope', 0.002, 0.12, 0, 0.08),
    ampEnv(0.002, 0.15, 0.3, 0.06),
  ], [
    ['arp.cv', 'pulse.pitch'], ['arp.gate', 'filterEnv.gate'], ['arp.gate', 'ampEnv.gate'], ['width', 'pulse.pwm', 0.35], ['pulse', 'filter.input', 0.8],
    ['filterEnv', 'filter.cutoff', 0.6], ['filter', 'amp.input'], ['ampEnv', 'amp.cv'], ['amp', 'echo.input'], ['echo', 'out.input'],
  ]),
  preset('bellArpeggio', 'Bell Arpeggio', 'Arpeggios and Sequences', 1, 0.44, [
    osc('mod', 'Modulator', SINE, 2), amp('modAmp', 'Strike Depth', 2), osc('carrier', 'Carrier', SINE), amp(), reverb(0.7, 0.7, 0.3, 0.4), out(),
    arp(EIGHTH, UP_DOWN, 0.67, 0.6), env('modEnv', 'Strike Envelope', 0.001, 0.12, 0, 0.1), ampEnv(0.001, 0.5, 0.2, 0.3),
  ], [
    ['arp.cv', 'mod.pitch'], ['arp.cv', 'carrier.pitch'], ['arp.gate', 'modEnv.gate'], ['arp.gate', 'ampEnv.gate'], ['mod', 'modAmp.input'],
    ['modEnv', 'modAmp.cv'], ['modAmp', 'carrier.fm', 0.8], ['carrier', 'amp.input', 0.7], ['ampEnv', 'amp.cv'], ['amp', 'reverb.input'], ['reverb', 'out.input'],
  ]),
  preset('sampleHoldSequence', 'Random Filter Sequence', 'Arpeggios and Sequences', 4, 0.81, [
    osc('saw', 'Saw', SAW, 0, -6), osc('square', 'Square', SQUARE, -1, 6), lowpass('filter', 'Random Lowpass', 700, 14, 0.3), noise('dice', 'Dice', WHITE),
    amp(), delay('echo', 'Echo', 0.375, 0.45, 0.25), out(),
    keys(), lfo('clock', 'Clock', SQUARE, 8, 1, 0), hold('random', 'Random Steps'), env('stepEnv', 'Step Envelope', 0.002, 0.1, 0.1, 0.05), ampEnv(0.003, 0.1, 1, 0.1),
    amp('stepAmp', 'Step Amp'),
  ], [
    ['keys.gate', 'clock.sync'], ['dice', 'random.input'], ['clock', 'random.clock'], ['random', 'filter.cutoff', 1], ['clock', 'stepEnv.gate'],
    ['stepEnv', 'stepAmp.cv'], ['saw', 'filter.input', 0.3], ['square', 'filter.input', 0.25], ['filter', 'stepAmp.input'], ['stepAmp', 'amp.input'],
    ['ampEnv', 'amp.cv'], ['amp', 'echo.input'], ['echo', 'out.input'],
  ]),
  preset('tranceGate', 'Trance Gate', 'Arpeggios and Sequences', 8, 0.53, [
    osc('saw1', 'Saw 1', SAW, 0, -14), osc('saw2', 'Saw 2', SAW, 0, 14), osc('saw3', 'Octave Saw', SAW, 1, 4), lowpass('filter', 'Lowpass', 2400, 4, 0.4),
    amp('gateAmp', 'Gate'), amp(), reverb(0.6, 0.55, 0.3, 0.25), out(),
    keys(), lfo('gate', 'Gate Rhythm', SQUARE, 8, 0.75, 0), lfo('accent', 'Accent Rhythm', SQUARE, 2.6667, 0.25, 0), lfo('sweep', 'Filter Sweep', SINE, 0.2), ampEnv(0.02, 0.3, 0.9, 0.4),
  ], [
    ['keys.gate', 'gate.sync'], ['keys.gate', 'accent.sync'], ['gate', 'gateAmp.cv'], ['accent', 'gateAmp.cv'], ['sweep', 'filter.cutoff', 0.2],
    ['saw1', 'filter.input', 0.4], ['saw2', 'filter.input', 0.4], ['saw3', 'filter.input', 0.25], ['filter', 'gateAmp.input'], ['gateAmp', 'amp.input'],
    ['ampEnv', 'amp.cv'], ['amp', 'reverb.input'], ['reverb', 'out.input'],
  ]),
  preset('berlinSequence', 'Berlin Sequence', 'Arpeggios and Sequences', 1, 0.77, [
    osc('saw', 'Saw', SAW, -1, -4), osc('pulse', 'Pulse', SQUARE, -1, 5, 0.4), lowpass('filter1', 'Lowpass 1', 320, 9), lowpass('filter2', 'Lowpass 2', 500, 2),
    amp(), delay('echoLeft', 'Echo Left', 0.375, 0.5, 0.35), delay('echoRight', 'Echo Right', 0.25, 0.5, 0.35),
    out('outLeft', 'Output Left', -0.7), out('outRight', 'Output Right', 0.7),
    arp(SIXTEENTH, UP, 1, 0.55), lfo('sweep', 'Slow Sweep', TRIANGLE, 0.09), env('filterEnv', 'Filter Envelope', 0.003, 0.14, 0, 0.1), ampEnv(0.003, 0.2, 0.4, 0.08),
  ], [
    ['arp.cv', 'saw.pitch'], ['arp.cv', 'pulse.pitch'], ['arp.gate', 'filterEnv.gate'], ['arp.gate', 'ampEnv.gate'], ['sweep', 'filter1.cutoff', 0.3],
    ['sweep', 'filter2.cutoff', 0.3], ['filterEnv', 'filter1.cutoff', 0.45], ['filterEnv', 'filter2.cutoff', 0.45], ['saw', 'filter1.input', 0.4],
    ['pulse', 'filter1.input', 0.3], ['filter1', 'filter2.input'], ['filter2', 'amp.input'], ['ampEnv', 'amp.cv'], ['amp', 'echoLeft.input'], ['amp', 'echoRight.input'],
    ['echoLeft', 'outLeft.input'], ['echoRight', 'outRight.input'],
  ]),
  preset('chordPulse', 'Chord Pulse', 'Arpeggios and Sequences', 8, 0.68, [
    osc('saw', 'Saw', SAW, 0, 7), osc('triangle', 'Triangle', TRIANGLE, -1), lowpass('filter', 'Lowpass', 500, 4, 0.4), amp(),
    delay('echo', 'Echo', 0.375, 0.35, 0.22), out(),
    arp(EIGHTH, CHORD, 0, 0.4), env('filterEnv', 'Filter Envelope', 0.002, 0.18, 0.1, 0.12), ampEnv(0.003, 0.2, 0.5, 0.12),
  ], [
    ['arp.gate', 'filterEnv.gate'], ['arp.gate', 'ampEnv.gate'], ['saw', 'filter.input', 0.5], ['triangle', 'filter.input', 0.5],
    ['filterEnv', 'filter.cutoff', 0.55], ['filter', 'amp.input'], ['ampEnv', 'amp.cv'], ['amp', 'echo.input'], ['echo', 'out.input'],
  ]),

  // Dub and effects

  preset('dubChord', 'Dub Chord', 'Dub and Effects', 1, 1.98, [
    osc('root', 'Root', SAW), osc('third', 'Minor Third', SAW), osc('fifth', 'Fifth', SAW), lowpass('filter', 'Lowpass', 420, 6, 0.3), highpass('cut', 'Bass Cut', 240),
    amp(), delay('echo', 'Tape Echo', 0.375, 0.6, 0.4), bandpass('tape', 'Tape Tone', 900, 0.7), reverb(0.7, 0.7, 0.55, 0.3), out(),
    ...INTERVALS, env('filterEnv', 'Filter Envelope', 0.002, 0.16, 0.05, 0.1), lfo('wow', 'Tape Wow', SINE, 0.6), ampEnv(0.002, 0.22, 0, 0.12),
  ], [
    INTERVAL_CABLE, ['interval', 'third.pitch', MINOR_THIRD], ['interval', 'fifth.pitch', FIFTH], ['root', 'filter.input', 0.35], ['third', 'filter.input', 0.35],
    ['fifth', 'filter.input', 0.35], ['filterEnv', 'filter.cutoff', 0.45], ['filter', 'cut.input'], ['cut', 'amp.input'], ['ampEnv', 'amp.cv'], ['wow', 'echo.time', 0.002],
    ['amp', 'echo.input'], ['echo', 'tape.input'], ['tape', 'reverb.input'], ['echo', 'reverb.input', 0.4], ['reverb', 'out.input'],
  ]),
  preset('siren', 'Dub Siren', 'Dub and Effects', 1, 1.23, [
    osc('horn', 'Horn', SQUARE), lowpass('filter', 'Lowpass', 1800, 6, 0.5), amp(), delay('echo', 'Tape Echo', 0.33, 0.6, 0.4), highpass('cut', 'Bass Cut', 200), out(),
    lfo('wail', 'Wail', TRIANGLE, 2.2), lfo('drift', 'Wail Speed Drift', SINE, 0.17), ampEnv(0.01, 0.1, 0.9, 0.12),
  ], [
    ['drift', 'wail.rate', 1], ['wail', 'horn.pitch', 0.45], ['wail', 'filter.cutoff', 0.15], ['horn', 'filter.input', 0.9], ['filter', 'amp.input'], ['ampEnv', 'amp.cv'],
    ['amp', 'echo.input'], ['echo', 'cut.input'], ['cut', 'out.input'],
  ]),
  preset('laserZap', 'Laser Zap', 'Dub and Effects', 1, 1.26, [
    osc('beam', 'Beam', SAW), osc('core', 'Beam Core', SINE), lowpass('filter', 'Lowpass', 700, 10), amp(), delay('echo', 'Echo', 0.21, 0.6, 0.4), out(),
    env('zapEnv', 'Zap Envelope', 0.001, 0.22, 0, 0.2), ampEnv(0.001, 0.32, 0, 0.3),
  ], [
    ['zapEnv', 'beam.pitch'], ['zapEnv', 'beam.fm'], ['zapEnv', 'core.pitch'], ['zapEnv', 'core.fm'], ['zapEnv', 'filter.cutoff', 0.8], ['beam', 'filter.input', 0.4],
    ['filter', 'amp.input'], ['core', 'amp.input', 0.5], ['ampEnv', 'amp.cv'], ['amp', 'echo.input'], ['echo', 'out.input'],
  ]),
  preset('echoBubbles', 'Echo Bubbles', 'Dub and Effects', 1, 0.81, [
    osc('bubble', 'Bubble', SINE, 1), amp('bubbleAmp', 'Bubble Amp'), noise('dice', 'Dice', WHITE), amp(), delay('echo', 'Echo', 0.29, 0.6, 0.4), reverb(0.6, 0.6, 0.4, 0.3), out(),
    lfo('clock', 'Bubble Clock', SQUARE, 6, 1, 0), hold('random', 'Random Pitch'), env('riseEnv', 'Bubble Rise', 0.07, 0.04, 0, 0.03), ampEnv(0.01, 0.1, 1, 0.1),
  ], [
    ['dice', 'random.input'], ['clock', 'random.clock'], ['clock', 'riseEnv.gate'], ['random', 'bubble.pitch', 1], ['riseEnv', 'bubble.pitch', 1], ['riseEnv', 'bubbleAmp.cv'],
    ['bubble', 'bubbleAmp.input'], ['bubbleAmp', 'amp.input'], ['ampEnv', 'amp.cv'], ['amp', 'echo.input'], ['echo', 'reverb.input'], ['reverb', 'out.input'],
  ]),
  preset('noiseRiser', 'Noise Riser', 'Dub and Effects', 1, 1.65, [
    noise('wind', 'Wind', WHITE), bandpass('sweep', 'Rising Band', 350, 5), osc('tone', 'Rising Tone', SAW, -1), lowpass('toneFilter', 'Tone Lowpass', 1200, 4), amp(),
    delay('flutter', 'Flutter', 0.09, 0.4, 0.3), out(),
    env('riseEnv', 'Rise Envelope', 2, 0.05, 1, 0.6), lfo('shake', 'Shake', TRIANGLE, 7), ampEnv(1.8, 0.1, 1, 0.5),
  ], [
    ['wind', 'sweep.input'], ['riseEnv', 'sweep.cutoff', 1], ['shake', 'sweep.cutoff', 0.08], ['riseEnv', 'tone.pitch'], ['riseEnv', 'tone.fm'], ['tone', 'toneFilter.input', 0.25],
    ['toneFilter', 'amp.input'], ['sweep', 'amp.input'], ['ampEnv', 'amp.cv'], ['amp', 'flutter.input'], ['flutter', 'out.input'],
  ]),
  preset('oceanWave', 'Ocean Wave', 'Dub and Effects', 1, 1.8, [
    noise('water', 'Water', PINK), noise('foam', 'Foam', WHITE), lowpass('surf', 'Surf', 450, 1), highpass('spray', 'Spray', 3500), amp('surfAmp', 'Surf Swell', 1, 0.5),
    amp('sprayAmp', 'Spray Swell', 1, 0.3), amp('ampLeft', 'Amp Left'), amp('ampRight', 'Amp Right'), out('outLeft', 'Output Left', -0.5), out('outRight', 'Output Right', 0.5),
    lfo('swell1', 'Swell 1', SINE, 0.23), lfo('swell2', 'Swell 2', SINE, 0.31), ampEnv(0.8, 0.5, 1, 2),
  ], [
    ['water', 'surf.input'], ['swell1', 'surf.cutoff', 0.35], ['swell1', 'surfAmp.cv', 0.45], ['surf', 'surfAmp.input'], ['foam', 'spray.input'], ['swell2', 'sprayAmp.cv', 0.3],
    ['spray', 'sprayAmp.input'], ['surfAmp', 'ampLeft.input'], ['sprayAmp', 'ampLeft.input', 0.3], ['surfAmp', 'ampRight.input', 0.8], ['sprayAmp', 'ampRight.input', 0.7],
    ['ampEnv', 'ampLeft.cv'], ['ampEnv', 'ampRight.cv'], ['ampLeft', 'outLeft.input'], ['ampRight', 'outRight.input'],
  ]),

  // Drones: play them low, around C-2

  preset('darkDrone', 'Dark Drone', 'Drones', 1, 0.54, [
    osc('saw1', 'Saw 1', SAW, 0, -10), osc('saw2', 'Saw 2', SAW, 0, 9), osc('sub', 'Sub', SINE, -1), lowpass('filter1', 'Lowpass 1', 220, 6), lowpass('filter2', 'Lowpass 2', 500, 0),
    amp(), reverb(0.95, 0.9, 0.6, 0.4), out(),
    lfo('drift1', 'Drift 1', SINE, 0.13), lfo('drift2', 'Drift 2', TRIANGLE, 0.29), ampEnv(1.2, 0.5, 1, 3),
  ], [
    ['saw1', 'filter1.input', 0.4], ['saw2', 'filter1.input', 0.4], ['drift1', 'filter1.cutoff', 0.3], ['drift2', 'filter2.cutoff', 0.2], ['filter1', 'filter2.input'],
    ['filter2', 'amp.input'], ['sub', 'amp.input', 0.3], ['ampEnv', 'amp.cv'], ['amp', 'reverb.input'], ['reverb', 'out.input'],
  ]),
  preset('metalDrone', 'Metal Drone', 'Drones', 1, 1.96, [
    osc('carrier', 'Carrier', TRIANGLE), osc('partner', 'Partner', SINE, 1), ring('ring', 'Ring Modulator', 0.4, 0), bandpass('plate', 'Plate Band', 700, 2.5),
    osc('root', 'Root', TRIANGLE), amp(), delay('comb', 'Metal Comb', 0.0076, 0.8, 0.5), reverb(0.85, 0.85, 0.3, 0.35), out(),
    ...INTERVALS, lfo('sweep', 'Plate Sweep', SINE, 0.21), ampEnv(0.9, 0.5, 1, 2.5),
  ], [
    INTERVAL_CABLE, ['interval', 'partner.pitch', ratio(2.76)], ['carrier', 'ring.carrier'], ['partner', 'ring.modulator'], ['ring', 'plate.input'], ['sweep', 'plate.cutoff', 0.3],
    ['plate', 'amp.input'], ['root', 'amp.input', 0.4], ['ampEnv', 'amp.cv'], ['amp', 'comb.input', 0.5], ['comb', 'reverb.input'], ['reverb', 'out.input'],
  ]),
  preset('fifthDrone', 'Fifth Drone', 'Drones', 1, 0.5, [
    osc('root', 'Root', SAW, 0, -4), osc('fifth', 'Fifth', SAW, 0, 4), osc('octave', 'Octave Pulse', SQUARE, 1, 0, 0.3), lowpass('filterLeft', 'Lowpass Left', 600, 7),
    lowpass('filterRight', 'Lowpass Right', 600, 7), amp('ampLeft', 'Amp Left'), amp('ampRight', 'Amp Right'), out('outLeft', 'Output Left', -0.7), out('outRight', 'Output Right', 0.7),
    ...INTERVALS, lfo('driftLeft', 'Drift Left', SINE, 0.17), lfo('driftRight', 'Drift Right', SINE, 0.23), lfo('width', 'Width Motion', TRIANGLE, 0.5), ampEnv(1, 0.5, 1, 2.5),
  ], [
    INTERVAL_CABLE, ['interval', 'fifth.pitch', FIFTH], ['width', 'octave.pwm', 0.2], ['root', 'filterLeft.input', 0.45], ['fifth', 'filterLeft.input', 0.2],
    ['octave', 'filterLeft.input', 0.15], ['root', 'filterRight.input', 0.35], ['fifth', 'filterRight.input', 0.35], ['driftLeft', 'filterLeft.cutoff', 0.35],
    ['driftRight', 'filterRight.cutoff', 0.35], ['filterLeft', 'ampLeft.input'], ['filterRight', 'ampRight.input'], ['ampEnv', 'ampLeft.cv'], ['ampEnv', 'ampRight.cv'],
    ['ampLeft', 'outLeft.input'], ['ampRight', 'outRight.input'],
  ]),
  preset('machineRoom', 'Machine Room', 'Drones', 1, 1.7, [
    osc('motor', 'Motor', SQUARE, 0, 0, 0.3), noise('rumble', 'Rumble', BROWN), amp('strokeAmp', 'Piston Stroke', 1, 0.35), lowpass('casing', 'Casing', 380, 8),
    noise('steam', 'Steam', WHITE), bandpass('steamBand', 'Steam Band', 3200, 1.5), amp('steamAmp', 'Steam Valve'), amp('amp', 'Amp', 2), reverb(0.5, 0.6, 0.6, 0.3), out(),
    lfo('piston', 'Piston', SAW, 3), lfo('valve', 'Valve', SQUARE, 0.75, 1, 0), ampEnv(0.6, 0.5, 1, 1.5),
  ], [
    ['motor', 'casing.input', 0.5], ['rumble', 'casing.input'], ['casing', 'strokeAmp.input'], ['piston', 'strokeAmp.cv', 0.35], ['piston', 'casing.cutoff', 0.15],
    ['steam', 'steamBand.input'], ['steamBand', 'steamAmp.input'], ['valve', 'steamAmp.cv'], ['strokeAmp', 'amp.input'], ['steamAmp', 'amp.input', 0.5],
    ['ampEnv', 'amp.cv'], ['amp', 'reverb.input'], ['reverb', 'out.input'],
  ]),
  preset('breathingDrone', 'Breathing Drone', 'Drones', 1, 1.14, [
    osc('mod', 'Modulator', SINE, 0, 3), amp('modAmp', 'Breath Depth', 1, 0.2), osc('carrier', 'Carrier', SINE), osc('carrier2', 'Octave Carrier', SINE, 1, 5),
    lowpass('filter', 'Lowpass', 1800, 2), amp(), delay('echo', 'Echo', 0.6, 0.5, 0.3), out(),
    lfo('breath', 'Breath', SINE, 0.2), lfo('flutter', 'Flutter', TRIANGLE, 0.47), ampEnv(1.1, 0.5, 1, 2.5),
  ], [
    ['mod', 'modAmp.input'], ['breath', 'modAmp.cv', 0.7], ['modAmp', 'carrier.fm', 0.9], ['modAmp', 'carrier2.fm', 0.5], ['flutter', 'filter.cutoff', 0.35],
    ['carrier', 'filter.input', 0.5], ['carrier2', 'filter.input', 0.25], ['filter', 'amp.input'], ['ampEnv', 'amp.cv'], ['amp', 'echo.input'], ['echo', 'out.input'],
  ]),
];

export const MODULAR_PRESETS: Record<string, ModularPatchConfig> =
  Object.fromEntries(MODULAR_PRESET_LIST.map(({ key, patch }) => [key, patch]));

/** The preset menu: one group for each category. */
export const MODULAR_PRESET_OPTIONS = MODULAR_PRESET_CATEGORIES.map((category) => ({
  label: category as string,
  options: MODULAR_PRESET_LIST.filter((p) => p.category === category).map(({ key, label }) => ({ value: key, label })),
}));
