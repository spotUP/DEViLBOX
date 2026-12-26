/**
 * Where the knobs of the older pages are stored, for the knobs whose page id is not the key of a control on the synth's
 * panel (those need no row: `routeOf` in parameterRouter.ts finds the panel control and its range).
 *
 * The ids stay as they are, because lanes in saved songs carry them. The ranges are those of the synth's editor. Every
 * row is `storeOnly` unless said otherwise: the store hands the value to the running synth in the synth's own units.
 */
import {
  DEFAULT_DELTAMUSIC1, DEFAULT_DELTAMUSIC2, DEFAULT_DIGMUG, DEFAULT_DRUM_MACHINE, DEFAULT_FC, DEFAULT_FUTUREPLAYER, DEFAULT_HIPPEL_COSO,
  DEFAULT_JAMCRACKER,
  DEFAULT_SONIC_ARRANGER, DEFAULT_SOUNDMON, DEFAULT_STARTREKKER_AM, DEFAULT_STEVE_TURNER, DEFAULT_SYMPHONIE,
} from '../../types/instrument/defaults';
import type { FurnaceMacro, InstrumentConfig } from '../../types/instrument';
import { FM_KNOB_FIELDS, fmOperatorKnob, type FmKnobField } from '../../lib/furnace/fmOperatorModel';
import { GEONKICK_KNOBS, geonkickKnobAt } from '../../engine/geonkick/geonkickKnobs';
import { odin2ToUnits } from '../../engine/vstbridge/odin2Units';
import { d50WithOldKnob } from '../../engine/d50/d50Patch';
import { D50_PARAMS, D50_PLAYING, d50ValueAt } from '../../engine/d50/d50Params';
import { furnaceEditorChipType } from '../../lib/furnace/furnaceEditorChipType';

/** An object only where one knob sets several keys of a block. */
type Stored = number | boolean | string | Record<string, unknown> | FurnaceMacro[];
export interface StoredKnobRoute {
  path: string;
  /** The value to store for a 0-1 turn; `stored` is what the instrument holds now. */
  valueAt: (turn: number, stored: unknown) => Stored;
  storeOnly?: true;
  /** Not storeOnly, and the synth's set() takes the value of `valueAt`, not the 0-1 turn. */
  setsUnits?: true;
}
type Entry = [id: string, route: StoredKnobRoute];
/** Key on the page, range in the config, and the config key where it is another one. */
type Range = [key: string, min: number, max: number, configKey?: string];

const inRange = (min: number, max: number) => (turn: number): number => min + turn * (max - min);
const whole = (min: number, max: number) => (turn: number): number => Math.round(min + turn * (max - min));
const choice = (...values: Stored[]) => (turn: number): Stored => values[Math.round(turn * (values.length - 1))];
const nibble = (shift: 0 | 4) => (turn: number, stored: unknown): number =>
  (Number(stored ?? 0) & (0xf0 >> shift)) | (Math.round(turn * 15) << shift);

const rows = (prefix: string, block: string, scale: typeof whole, ranges: Range[]): Entry[] =>
  ranges.map(([key, min, max, configKey = key]) => [`${prefix}.${key}`, { path: `${block}.${configKey}`, valueAt: scale(min, max), storeOnly: true }]);
const same = (max: number, keys: string[]): Range[] => keys.map((key) => [key, 0, max]);

const WAVEFORMS = choice('sine', 'square', 'sawtooth', 'triangle');

const fmStoredRoute = (chipType: number, operator: number, field: FmKnobField): StoredKnobRoute | null => {
  const knob = fmOperatorKnob(chipType, operator, field);
  return knob?.path ? { path: `furnace.${knob.path}`, valueAt: knob.stored, storeOnly: true } : null;
};

/**
 * Where an FM operator knob is stored depends on the chip of the instrument. Undefined: `id` is no such knob. Null: this
 * instrument holds no such setting, and the synth's set() decides what the turn does.
 */
export function fmOperatorRoute(id: string, instrument: InstrumentConfig): StoredKnobRoute | null | undefined {
  const [, operator, field] = /^furnace\.fmOp([0-3])([A-Z]+)$/.exec(id) ?? [];
  if (!field) return undefined;
  const { synthType, furnace } = instrument;
  const route = fmStoredRoute(furnaceEditorChipType(synthType, furnace?.chipType ?? 0), Number(operator), field.toLowerCase() as FmKnobField);
  if (!route?.path.startsWith('furnace.esfm.')) return route;
  // An operator with a fixed frequency keeps the low byte of that frequency in the detune, and the chip ignores a detune.
  const own = furnace?.esfm?.operators[Number(operator)];
  return own && !own.fixed ? route : null;
}

const DUTY_MACRO = 2;
/** The duty is stored as a duty macro of one step. A macro with more steps is an animation of the instrument, and stays. */
const withDuty = (turn: number, stored: unknown): FurnaceMacro[] => {
  const macros = (stored ?? []) as FurnaceMacro[];
  const own = macros.find((m) => (m.code ?? m.type) === DUTY_MACRO);
  if (own && own.data.length > 1) return macros;
  const duty = { code: DUTY_MACRO, type: 0, loop: -1, release: -1, mode: 0, ...own, data: [Math.round(turn * 3)] };
  return own ? macros.map((m) => (m === own ? duty : m)) : [...macros, duty];
};

/** Bits of the live command, as the SID driver of Furnace reads them: 1 low pass, 2 band pass, 4 high pass. */
const withFilterMode = (turn: number, stored: unknown): Record<string, unknown> => {
  const bits = Math.round(turn * 7);
  const block = (stored ?? {}) as Record<string, unknown>;
  // lp, bp and hp are older names, which the encoder adds to the new ones
  return { ...block, ...('lp' in block && { lp: false, bp: false, hp: false }), filterLP: (bits & 1) !== 0, filterBP: (bits & 2) !== 0, filterHP: (bits & 4) !== 0 };
};
/** Bits of the live command: 1 triangle, 2 saw. The knob does not reach pulse and noise. */
const withSidWaveform = (turn: number, stored: unknown): Record<string, unknown> => {
  const bits = Math.round(turn * 3);
  return { ...(stored as object), triOn: (bits & 1) !== 0, sawOn: (bits & 2) !== 0, pulseOn: false, noiseOn: false };
};

// Not storeOnly: set() moves the note that sounds, the store the next one
const SID_KNOB_ROUTES: ReadonlyMap<string, StoredKnobRoute> = new Map<string, StoredKnobRoute>([
  ['furnace.cutoff', { path: 'furnace.c64.filterCutoff', valueAt: whole(0, 2047) }],
  ['furnace.resonance', { path: 'furnace.c64.filterResonance', valueAt: whole(0, 15) }],
  ['furnace.fineDuty', { path: 'furnace.c64.duty', valueAt: whole(0, 4095) }],
  ['furnace.filterMode', { path: 'furnace.c64', valueAt: withFilterMode }],
  ['furnace.duty', { path: 'furnace.c64', valueAt: withSidWaveform }],
]);
const DUTY_ROUTE: StoredKnobRoute = { path: 'furnace.macros', valueAt: withDuty };

/** The knobs of the Furnace chip pages whose place depends on the chip. Undefined: this chip stores no such setting. */
export function furnaceChipRoute(id: string, { synthType, furnace }: InstrumentConfig): StoredKnobRoute | undefined {
  if (!furnace) return undefined;
  if (synthType === 'FurnaceNES' || synthType === 'FurnaceGB') return id === 'furnace.duty' ? DUTY_ROUTE : undefined;
  const sid = synthType === 'FurnaceC64' || synthType === 'FurnaceSID6581' || synthType === 'FurnaceSID8580' || synthType === 'C64SID';
  return sid && furnace.c64 ? SID_KNOB_ROUTES.get(id) : undefined;
}

/** One knob for several drums of a kit (0-100, as on its panel). */
const drums = (names: string[], key: string) => (turn: number, stored: unknown): Stored => {
  const kit = (stored ?? {}) as Record<string, object | undefined>;
  return { ...kit, ...Object.fromEntries(names.map((name) => [name, { ...kit[name], [key]: turn * 100 }])) };
};
/** The JamCracker flags, and the two switches its exporter and panel read beside them. */
const jamFlag = (bit: 1 | 2) => (turn: number, stored: unknown): Stored => {
  const block = (stored ?? {}) as Record<string, unknown>;
  const flags = turn >= 0.5 ? Number(block.flags ?? 0) | bit : Number(block.flags ?? 0) & ~bit;
  return { ...block, flags, isAM: (flags & 2) !== 0, hasLoop: (flags & 1) !== 0 };
};
const TOMS = ['tomLow', 'tomMid', 'tomHigh'];

/** The knobs of the WaveSabre page (made for the Slaughter) that the Falcon has under another key; its carrier envelope is the amplitude. */
export const FALCON_KNOB_ROUTES: ReadonlyMap<string, StoredKnobRoute> = new Map(rows('waveSabre', 'wavesabre.falcon', inRange, [
  ['waveform', 0, 1, 'osc1Waveform'], ['ampAttack', 0, 1, 'attack1'], ['ampDecay', 0, 1, 'decay1'], ['ampSustain', 0, 1, 'sustain1'], ['ampRelease', 0, 1, 'release1'],
]));

export const STORED_KNOB_ROUTES: Entry[] = [
  ...rows('tb303', 'tb303', inRange, [['tuning', 0, 1], ['volume', 0, 1], ['waveform', 0, 1, 'oscillator.waveformBlend'], ['delay.time', 0, 16], ['delay.feedback', 0, 1], ['delay.mix', 0, 1], ['distortion', 0, 100, 'overdrive.amount']]),
  ['dubsiren.oscillator.type', { path: 'dubSiren.oscillator.type', valueAt: WAVEFORMS, storeOnly: true }],
  ['dubsiren.lfo.type', { path: 'dubSiren.lfo.type', valueAt: WAVEFORMS, storeOnly: true }],
  ['spacelaser.laser.sweepCurve', { path: 'spaceLaser.laser.sweepCurve', valueAt: choice('exponential', 'linear'), storeOnly: true }],
  ['synare.oscillator2.enabled', { path: 'synare.oscillator2.enabled', valueAt: choice(false, true), storeOnly: true }],
  ...rows('synare', 'synare', inRange, [['oscillator2.detune', -24, 24]]),
  ['sam.singMode', { path: 'sam.singmode', valueAt: choice(false, true), storeOnly: true }],
  // Byte offsets of a DX7 voice (VCED); operator 6 comes first in it
  ...rows('dx7', 'dx7', whole, [
    ['algorithm', 0, 31, 'vced.134'], ['feedback', 0, 7, 'vced.135'],
    ['op1Level', 0, 99, 'vced.121'], ['op2Level', 0, 99, 'vced.100'], ['op3Level', 0, 99, 'vced.79'],
    ['op4Level', 0, 99, 'vced.58'], ['op5Level', 0, 99, 'vced.37'], ['op6Level', 0, 99, 'vced.16'],
    ['lfoSpeed', 0, 99, 'vced.137'], ['lfoDelay', 0, 99, 'vced.138'], ['lfoPMD', 0, 99, 'vced.139'], ['lfoAMD', 0, 99, 'vced.140'],
    ['lfoWaveform', 0, 5, 'vced.142'], ['transpose', 0, 48, 'vced.144'], ['program', 0, 31],
  ]),
  ...rows('drummachine', 'drumMachine', inRange, [['kick.tune', 30, 100, 'kick.pitch'], ['snare.tune', 100, 500, 'snare.pitch']]),
  ['drummachine.tone', { path: 'drumMachine', valueAt: drums(['kick', 'snare', 'hihat', 'clap', 'tom', 'cymbal'], 'tone'), storeOnly: true }],
  ...rows('polysynth', 'polySynth', whole, [['maxPolyphony', 1, 16, 'voiceCount']]),
  ['chipsynth.duty', { path: 'chipSynth.pulse.duty', valueAt: choice(12.5, 25, 50, 75), storeOnly: true }],
  ...rows('chipsynth', 'chipSynth', inRange, [['vibrato', 0, 100, 'vibrato.depth']]),
  ...rows('stringmachine', 'stringMachine', whole, [['voices', 2, 6, 'ensemble.voices']]),
  ...rows('formantsynth', 'formantSynth', inRange, [['formant1', 200, 2000, 'formants.f1'], ['formant2', 500, 4000, 'formants.f2']]),
  ...rows('granular', 'granular', inRange, [['overlap', 0, 100, 'grainOverlap']]),
  ...rows('wavetable', 'wavetable', inRange, [['tablePosition', 0, 100, 'morphPosition'], ['morphSpeed', 0.1, 20, 'morphLFORate']]),
  // Envelope times in ms, as in the instrument; the page shows seconds
  ...rows('harmonic', 'harmonicSynth', inRange, [
    ['filterCutoff', 20, 20000, 'filter.cutoff'], ['filterResonance', 0, 30, 'filter.resonance'],
    ['attack', 0, 2000, 'envelope.attack'], ['decay', 0, 2000, 'envelope.decay'], ['sustain', 0, 100, 'envelope.sustain'], ['release', 0, 5000, 'envelope.release'],
  ]),
  ...rows('monique', 'monique', inRange, [['filter1Reso', 0, 1, 'filter1Resonance'], ['filter1Dist', 0, 1, 'filter1Distortion'], ['envAttack', 0, 1, 'env4Attack'], ['envRelease', 0, 1, 'env4Release']]),
  ...rows('zyn', 'zynaddsubfx', inRange, same(1, ['eqLow', 'eqHigh'])),
  ...rows('tulle', 'tulle', inRange, same(1, ['position', 'spray', 'scan', 'size', 'density', 'attack', 'decay', 'release', 'cutoff', 'resonance', 'delaySend', 'reverbSend', 'volume'])),
  ...rows('bass303', 'bass303', inRange, same(1, ['cutoff', 'resonance', 'envMod', 'decay', 'accent', 'slide', 'drive', 'wave', 'tune', 'driveType', 'accentDecay', 'softAttack', 'ampDecay', 'lowCut', 'shaper', 'volume'])),
  ...rows('waveSabre', 'wavesabre.slaughter', inRange, same(1, ['waveform', 'pulseWidth', 'cutoff', 'resonance', 'filterType', 'filterEnvAmount', 'ampAttack', 'ampDecay', 'ampSustain', 'ampRelease', 'filterAttack', 'filterDecay', 'filterSustain'])),
  ...rows('tr909', 'tr909', inRange, [['snare.decay', 0, 100, 'snare.tone']]), // TONE is the decay of the snare's noise
  // The knobs of the panel that no knob page names, each under its own key.
  ...rows('tr909', 'tr909', inRange, same(100, [
    'snare.tone', ...TOMS.flatMap((tom) => [`${tom}.tune`, `${tom}.level`, `${tom}.decay`]),
    'closedHat.level', 'closedHat.decay', 'openHat.level', 'openHat.decay', 'crash.tune', 'ride.tune',
  ])),
  ['tr909.hihat.decay', { path: 'tr909', valueAt: drums(['closedHat', 'openHat'], 'decay'), storeOnly: true }],
  ['tr909.tom.tune', { path: 'tr909', valueAt: drums(TOMS, 'tune'), storeOnly: true }],
  ['tr909.tom.decay', { path: 'tr909', valueAt: drums(TOMS, 'decay'), storeOnly: true }],
  // Plug-in bridge: engine parameter names, in the units its setParameter takes. VSTBridgeSynth sets them after the patch.
  ...rows('vital', 'parameters.knobs', inRange, [
    ['osc1WaveFrame', 0, 256, 'osc_1_wave_frame'], ['filter1Cutoff', 8, 136, 'filter_1_cutoff'], ['filter1Reso', 0, 1, 'filter_1_resonance'],
    ['env1Attack', 0, 2.37842, 'env_1_attack'], ['env1Decay', 0, 2.37842, 'env_1_decay'], ['env1Sustain', 0, 1, 'env_1_sustain'], ['env1Release', 0, 2.37842, 'env_1_release'],
  ]),
  // Surge: engine ids, as its editors store them (usePatchKnobs.ts, SurgeHardwareUI.tsx); every parameter takes 0-1. Scene A.
  ...rows('surge', 'parameters.knobs', inRange, [
    ['osc1Type', 0, 1, '222'], ['filterCutoff', 0, 1, '308'], ['filterReso', 0, 1, '309'],
    ['envAttack', 0, 1, '320'], ['envDecay', 0, 1, '322'], ['envSustain', 0, 1, '324'], ['envRelease', 0, 1, '325'],
  ]),
  ...['osc1_vol', 'fil1_freq', 'fil1_res', 'env1_attack', 'env1_decay', 'env1_sustain', 'env1_release', 'master'].map((name): Entry =>
    [`odin2.${name}`, { path: `parameters.knobs.${name}`, valueAt: (turn) => odin2ToUnits(name, turn), storeOnly: true }]),
  // Not storeOnly: set() moves the running kick, and GeonkickSynth sets the stored values again after the preset
  ...Object.entries(GEONKICK_KNOBS).map(([key, range]): Entry =>
    [`geonkick.${key}`, { path: `geonkick.knobs.${key}`, valueAt: (turn) => geonkickKnobAt(range, turn), setsUnits: true }]),
  ...rows('oidos', 'oidos.synth', whole, [['seed', 0, 100], ['modes', 1, 100], ['fat', 1, 100], ['overtones', 0, 100]]),
  ...rows('oidos', 'oidos.synth', inRange, [
    ...same(1, ['width', 'decayLow', 'decayHigh', 'gain', 'attack', 'release']),
    ['sharpness', -80, 20], ['harmonicity', -1, 1], ['filterLow', -120, 120], ['filterHigh', -120, 120],
  ]),

  ...rows('furnace', 'furnace', whole, [
    ['fmALG', 0, 7, 'algorithm'], ['fmFB', 0, 7, 'feedback'],
  ]),
  // As on an OPN chip; `fmOperatorRoute` has the route for the chip of an instrument
  ...[0, 1, 2, 3].flatMap((op) => FM_KNOB_FIELDS.map((field): Entry => [`furnace.fmOp${op}${field.toUpperCase()}`, fmStoredRoute(0, op, field)!])),

  // ── Song formats: the ranges of their editors ─────────────────────────────────────────────────────────────────────
  ...rows('sidmon', 'sidMon', whole, [['vibDelay', 0, 255], ['vibSpeed', 0, 63], ['vibDepth', 0, 63], ['arpSpeed', 0, 15], ['filterCutoff', 0, 255], ['filterResonance', 0, 15]]),
  ...rows('sidmon1', 'sidmon1', whole, [
    ...same(255, ['attackSpeed', 'decaySpeed', 'sustain', 'releaseSpeed', 'phaseShift', 'phaseSpeed']), ...same(64, ['attackMax', 'decayMin', 'releaseMin']),
    ['finetune', 0, 1005], ['pitchFall', -128, 127],
  ]),
  ...rows('digmug', 'digMug', whole, [['waveBlend', 0, 63], ['waveSpeed', 0, 63], ['vibratoSpeed', 0, 63, 'vibSpeed'], ['vibratoDepth', 0, 63, 'vibDepth'], ['arpSpeed', 0, 15]]),
  ...rows('fc', 'fc', whole, [
    ['synthSpeed', 0, 15], ['vibSpeed', 0, 63], ['vibDepth', 0, 63],
    ...same(255, ['vibDelay', 'atkLength', 'decLength', 'relLength']), ...same(64, ['atkVolume', 'decVolume', 'sustVolume']),
  ]),
  ...rows('fred', 'fred', whole, [
    ['envelopeVol', 0, 64], ['attackSpeed', 1, 255], ['attackVolume', 0, 64, 'attackVol'], ['decaySpeed', 1, 255], ['decayVolume', 0, 64, 'decayVol'],
    ['sustainTime', 0, 255], ['releaseSpeed', 1, 255], ['releaseVolume', 0, 64, 'releaseVol'], ['vibratoDelay', 0, 255], ['vibratoSpeed', 0, 63], ['vibratoDepth', 0, 63],
    ['arpeggioSpeed', 1, 255], ['arpeggioLimit', 0, 16], ['pulseSpeed', 1, 255], ['pulseDelay', 0, 255], ['relative', 256, 4096],
  ]),
  ...rows('hippelcoso', 'hippelCoso', whole, [['volSpeed', 1, 16], ['vibratoSpeed', -128, 127, 'vibSpeed'], ['vibratoDepth', 0, 255, 'vibDepth'], ['vibratoDelay', 0, 255, 'vibDelay']]),
  ...rows('robhubbard', 'robHubbard', whole, [['sampleVolume', 0, 64], ['divider', 0, 255], ['vibratoIdx', 0, 255], ['relative', 256, 16383]]),
  ...rows('steveturner', 'steveTurner', whole, [
    ...same(255, ['env1Duration', 'env2Duration', 'oscLoop', 'vibratoDelay', 'vibratoSpeed', 'vibratoMaxDepth', 'initDelay', 'priority']),
    ['env1Delta', -128, 127], ['env2Delta', -128, 127], ['oscDelta', -128, 127], ['decayDelta', -128, 127], ['oscCount', 0, 65535], ['pitchShift', 0, 7], ['chain', 0, 32],
  ]),
  ...rows('davidwhittaker', 'davidWhittaker', whole, [['defaultVolume', 0, 64], ['vibratoSpeed', 0, 255], ['vibratoDepth', 0, 255], ['relative', 64, 2048]]),
  ...rows('symphonie', 'symphonie', whole, [['tune', -48, 48], ['fineTune', -128, 127], ['multiChannel', 0, 3], ['sampledFrequency', 4000, 48000], ['loopStart', 0, 6553600], ['loopLen', 0, 6553600]]),
  ['symphonie.noDsp', { path: 'symphonie.noDsp', valueAt: choice(false, true), storeOnly: true }],
  ...rows('deltamusic1', 'deltaMusic1', whole, [
    ...same(255, ['attackStep', 'attackDelay', 'decayStep', 'decayDelay', 'releaseStep', 'releaseDelay', 'vibratoWait', 'vibratoStep', 'vibratoLength', 'portamento']),
    ['sustain', 0, 65535], ['bendRate', -128, 127], ['tableDelay', 0, 127],
  ]),
  ...rows('deltamusic2', 'deltaMusic2', whole, [['pitchBend', 0, 65535]]),
  // The editor reaches 65535 for speed, level and portamento; the synth's own knob stops at 255, where they are playable
  ...rows('sonicarranger', 'sonicArranger', whole, [...same(255, ['vibratoSpeed', 'vibratoLevel', 'vibratoDelay', 'portamentoSpeed']), ['fineTuning', -128, 127], ['effect', 0, 17], ['effectArg1', 0, 127]]),
  ...rows('jamcracker', 'jamCracker', whole, [['phaseDelta', 0, 255]]),
  ['jamcracker.isAM', { path: 'jamCracker', valueAt: jamFlag(2), storeOnly: true }],
  ['jamcracker.hasLoop', { path: 'jamCracker', valueAt: jamFlag(1), storeOnly: true }],
  ...rows('futureplayer', 'futurePlayer', whole, [
    ...same(255, ['attackRate', 'attackPeak', 'decayRate', 'sustainLevel', 'sustainTarget', 'releaseRate', 'pitchMod1Delay', 'pitchMod2Delay', 'sampleMod1Delay']),
    ['sustainRate', 0, 127], ...same(7, ['pitchMod1Shift', 'pitchMod2Shift', 'sampleMod1Shift']),
  ]),
  ...rows('startrekker', 'startrekkerAM', whole, [['waveform', 0, 3], ['attackTarget', -256, 256], ['attackRate', 0, 256], ['decayTarget', -256, 256], ['decayRate', 0, 256], ['sustainCount', 0, 999], ['releaseRate', 0, 256], ['vibratoAmplitude', -256, 256, 'vibAmplitude'], ['attack2Target', -256, 256], ['attack2Rate', 0, 256], ['vibratoFreqStep', -256, 256, 'vibFreqStep'], ['periodShift', 0, 15]]),
  ...rows('gtultra', 'gtUltra', whole, [['firstwave', 0, 255], ['vibdelay', 0, 255], ['gatetimer', 0, 255]]),
  // Every value of the D-50's table. The three older ids set one value in all four partials or both tones.
  ...[...D50_PARAMS, ...D50_PLAYING].map((p): Entry => [`d50.${p.id}`, { path: `parameters.${p.key}`, valueAt: (turn) => d50ValueAt(p, turn), storeOnly: true }]),
  ...['cutoff', 'resonance', 'chorus'].map((key): Entry => [`d50.${key}`, { path: 'parameters', valueAt: (turn, stored) => d50WithOldKnob(stored, key, turn), storeOnly: true }]),
  // One byte holds attack and decay, one sustain and release
  ['gtultra.attack', { path: 'gtUltra.ad', valueAt: nibble(4), storeOnly: true }],
  ['gtultra.decay', { path: 'gtUltra.ad', valueAt: nibble(0), storeOnly: true }],
  ['gtultra.sustain', { path: 'gtUltra.sr', valueAt: nibble(4), storeOnly: true }],
  ['gtultra.release', { path: 'gtUltra.sr', valueAt: nibble(0), storeOnly: true }],
  // Not storeOnly: set() moves the voices that are sounding, the store the instrument
  ...rows('soundmon', 'soundMon', whole, [
    ['lfoSpeed', 0, 63, 'vibratoSpeed'], ['lfoDepth', 0, 63, 'vibratoDepth'], ['lfoDelay', 0, 255, 'vibratoDelay'], ['adsrSpeed', 0, 63, 'attackSpeed'], ['waveTable', 0, 15, 'waveType'],
  ]).map(([id, { path, valueAt }]): Entry => [id, { path, valueAt }]),
  ...rows('hively', 'hively', whole, [
    ['filterSpeed', 0, 63], ['filterLower', 0, 63, 'filterLowerLimit'], ['filterUpper', 0, 63, 'filterUpperLimit'],
    ['vibratoSpeed', 0, 63], ['vibratoDepth', 0, 15], ['squareSpeed', 0, 63],
  ]).map(([id, { path, valueAt }]): Entry => [id, { path, valueAt }]),
];

/** What a knob starts from when the instrument has no block of its synth yet, as the synth's editor does. */
export const EMPTY_BLOCK_START: Readonly<Record<string, object>> = {
  deltaMusic1: DEFAULT_DELTAMUSIC1, deltaMusic2: DEFAULT_DELTAMUSIC2, digMug: DEFAULT_DIGMUG, fc: DEFAULT_FC, futurePlayer: DEFAULT_FUTUREPLAYER,
  hippelCoso: DEFAULT_HIPPEL_COSO, sonicArranger: DEFAULT_SONIC_ARRANGER, soundMon: DEFAULT_SOUNDMON, startrekkerAM: DEFAULT_STARTREKKER_AM, steveTurner: DEFAULT_STEVE_TURNER,
  symphonie: DEFAULT_SYMPHONIE, drumMachine: DEFAULT_DRUM_MACHINE, jamCracker: DEFAULT_JAMCRACKER,
};
