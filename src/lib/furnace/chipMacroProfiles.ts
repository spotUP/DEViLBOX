/**
 * Per-chip macro profiles for the native-player targets.
 *
 * A profile lists only the macros the target's driver plays, with the value
 * range the driver keeps and plain-English names for enumerated values. The
 * instrument editor passes it to MacroListEditor so the editor never offers a
 * macro the exported song would drop.
 *
 * NES: FamiStudio sound engine (src/lib/export/nes/famistudioSong.ts) reads
 * four envelopes per instrument: volume, arpeggio, duty and pitch. Pitch steps
 * are clamped to +-63 period units; envelopes stop at 240 frames.
 *
 * Game Boy: hUGEDriver (src/lib/export/gb/hugeSong.ts) turns volume, arpeggio,
 * duty and the first wave value into instrument tables; pitch, pan and phase
 * reset are dropped.
 *
 * Neo Geo: nullsound via ngdevkit furtool (src/lib/export/neogeo/neoGeoCompose.ts
 * lints the same rules). FM voices play no macros at all. SSG voices play
 * volume, arpeggio, mixer, envelope shape and auto-envelope, as plain sequences
 * with one shared loop, no release, no speed. ADPCM-B keeps a one-step
 * arpeggio; ADPCM-A is for sound effects and keeps a one-step volume.
 *
 * AY (ZX Spectrum PT3 in src/lib/export/zx/pt3Song.ts, Vectrex register
 * capture): PT3 samples and ornaments carry volume, arpeggio, noise and mixer
 * per tick with loop, speed and delay but no release; envelope macros keep
 * their first value per note. Pitch only reaches the Vectrex capture.
 */
import { FurnaceMacroType, type FurnaceConfig, type FurnaceMacro } from '@/types/instrument/furnace';

export interface MacroRange {
  min: number;
  max: number;
  bipolar: boolean;
}

/** First list code of the operator macro slots; global macros are 0-21, an operator has 20 slots. */
export const OPERATOR_MACRO_CODES = 100;
const SLOTS_PER_OPERATOR = 20;
const operatorMacroCode = (operator: number, slot: number): number => OPERATOR_MACRO_CODES + operator * SLOTS_PER_OPERATOR + slot;
/** sid3.cpp reads its noise arpeggio from `std.op[3].am`. */
export const SID3_NOISE_ARPEGGIO = operatorMacroCode(3, 0);

export interface ChipMacroProfile {
  /** Name per macro code; also the only codes offered by Add Macro. */
  labels: Readonly<Record<number, string>>;
  ranges: Readonly<Partial<Record<number, MacroRange>>>;
  /** Names for enumerated values, indexed by value. */
  valueNames?: Readonly<Partial<Record<number, readonly string[]>>>;
  /** Most steps the driver keeps, per macro code. */
  maxSteps?: Readonly<Partial<Record<number, number>>>;
  /** False when the driver drops release points. Default true. */
  allowRelease?: boolean;
  /** False when the driver drops macro speed. Default true. */
  allowSpeed?: boolean;
  /** One line shown above the macros: what the driver does with them. */
  note?: string;
}

/** Pulse duty cycles of the 2A03 and the Game Boy pulse channels, by duty value. */
export const PULSE_DUTY_NAMES = ['12.5%', '25%', '50%', '75%'] as const;

/** Fraction of the period the pulse is high, by duty value. */
export const PULSE_DUTY_FRACTIONS = [0.125, 0.25, 0.5, 0.75] as const;

export const NES_MACRO_PROFILE: ChipMacroProfile = {
  labels: {
    [FurnaceMacroType.VOL]: 'Volume',
    [FurnaceMacroType.ARP]: 'Arpeggio',
    [FurnaceMacroType.DUTY]: 'Duty Cycle / Noise Mode',
    [FurnaceMacroType.PITCH]: 'Pitch',
  },
  ranges: {
    [FurnaceMacroType.VOL]: { min: 0, max: 15, bipolar: false },
    [FurnaceMacroType.ARP]: { min: -24, max: 24, bipolar: true },
    [FurnaceMacroType.DUTY]: { min: 0, max: 3, bipolar: false },
    [FurnaceMacroType.PITCH]: { min: -63, max: 63, bipolar: true },
  },
  valueNames: {
    // On the noise channel only bit 0 counts: 0 long noise, 1 short (looped) noise.
    [FurnaceMacroType.DUTY]: ['12.5% (noise: long)', '25% (noise: short)', '50% (noise: long)', '75% (noise: short)'],
  },
};

export const GB_MACRO_PROFILE: ChipMacroProfile = {
  labels: {
    [FurnaceMacroType.VOL]: 'Volume',
    [FurnaceMacroType.ARP]: 'Arpeggio',
    [FurnaceMacroType.DUTY]: 'Duty Cycle / Noise Length',
    [FurnaceMacroType.WAVE]: 'Waveform',
  },
  ranges: {
    [FurnaceMacroType.VOL]: { min: 0, max: 15, bipolar: false },
    [FurnaceMacroType.ARP]: { min: -24, max: 24, bipolar: true },
    [FurnaceMacroType.DUTY]: { min: 0, max: 3, bipolar: false },
    // hUGEDriver holds 16 waves.
    [FurnaceMacroType.WAVE]: { min: 0, max: 15, bipolar: false },
  },
  valueNames: {
    [FurnaceMacroType.DUTY]: PULSE_DUTY_NAMES,
  },
};

/** AY / YM2149 / YM2610 SSG mixer macro (bit 0 tone, bit 1 noise, bit 2 envelope), by value. */
export const AY_MIXER_NAMES = [
  'Off', 'Tone', 'Noise', 'Tone + Noise',
  'Envelope', 'Tone + Envelope', 'Noise + Envelope', 'Tone + Noise + Envelope',
] as const;

/** AY register 13 envelope shapes, by value. Bits: 0 hold, 1 alternate, 2 attack, 3 continue. */
export const AY_ENVELOPE_SHAPE_NAMES = [
  'Decay, Off', 'Decay, Off', 'Decay, Off', 'Decay, Off',
  'Attack, Off', 'Attack, Off', 'Attack, Off', 'Attack, Off',
  'Saw Down', 'Decay, Off', 'Triangle Down', 'Decay, Hold High',
  'Saw Up', 'Attack, Hold High', 'Triangle Up', 'Attack, Off',
] as const;

const SSG_RANGES = {
  [FurnaceMacroType.VOL]: { min: 0, max: 15, bipolar: false },
  [FurnaceMacroType.ARP]: { min: -24, max: 24, bipolar: true },
  [FurnaceMacroType.DUTY]: { min: 0, max: 31, bipolar: false },
  [FurnaceMacroType.WAVE]: { min: 0, max: 7, bipolar: false },
  [FurnaceMacroType.PITCH]: { min: -128, max: 127, bipolar: true },
  [FurnaceMacroType.EX2]: { min: 0, max: 15, bipolar: false },
  [FurnaceMacroType.EX3]: { min: 0, max: 15, bipolar: false },
  [FurnaceMacroType.ALG]: { min: 0, max: 15, bipolar: false },
  [FurnaceMacroType.EX5]: { min: 0, max: 65535, bipolar: false },
} as const;

const SSG_VALUE_NAMES = {
  [FurnaceMacroType.WAVE]: AY_MIXER_NAMES,
  [FurnaceMacroType.EX2]: AY_ENVELOPE_SHAPE_NAMES,
} as const;

/** YM2610 SSG voice on nullsound. */
export const SSG_NEOGEO_MACRO_PROFILE: ChipMacroProfile = {
  labels: {
    [FurnaceMacroType.VOL]: 'Volume',
    [FurnaceMacroType.ARP]: 'Arpeggio',
    // Vendored furtool reads it as noiseFreq (DEViLBOX patch, nss-ssg.s).
    [FurnaceMacroType.DUTY]: 'Noise Frequency',
    [FurnaceMacroType.WAVE]: 'Tone, Noise and Envelope',
    [FurnaceMacroType.EX2]: 'Envelope Shape',
    [FurnaceMacroType.EX3]: 'Auto Envelope Numerator',
    [FurnaceMacroType.ALG]: 'Auto Envelope Denominator',
  },
  ranges: SSG_RANGES,
  valueNames: SSG_VALUE_NAMES,
  allowRelease: false,
  allowSpeed: false,
  note: 'nullsound plays these as plain sequences: one loop point shared by all macros, no release, speed 1.',
};

/** YM2610 FM voice on nullsound: the patch is exported, macros are not. */
export const FM_NEOGEO_MACRO_PROFILE: ChipMacroProfile = {
  labels: {},
  ranges: {},
  note: 'nullsound plays no FM macros. Macros listed here are dropped on Neo Geo export.',
};

/** YM2610 ADPCM-B voice on nullsound. */
export const ADPCMB_NEOGEO_MACRO_PROFILE: ChipMacroProfile = {
  labels: { [FurnaceMacroType.ARP]: 'Tuning (semitones)' },
  ranges: { [FurnaceMacroType.ARP]: { min: -24, max: 24, bipolar: true } },
  maxSteps: { [FurnaceMacroType.ARP]: 1 },
  allowRelease: false,
  allowSpeed: false,
  note: 'ADPCM-B keeps one tuning step. The sample loop comes from the sample.',
};

/** YM2610 ADPCM-A voice: sound effects only on nullsound. */
export const ADPCMA_NEOGEO_MACRO_PROFILE: ChipMacroProfile = {
  labels: { [FurnaceMacroType.VOL]: 'Volume' },
  ranges: { [FurnaceMacroType.VOL]: { min: 0, max: 31, bipolar: false } },
  maxSteps: { [FurnaceMacroType.VOL]: 1 },
  allowRelease: false,
  allowSpeed: false,
  note: 'ADPCM-A plays sound effects only in nullsound, not song notes. It keeps one volume step (default 31).',
};

export const NEOGEO_MACRO_PROFILES = {
  fm: FM_NEOGEO_MACRO_PROFILE,
  ssg: SSG_NEOGEO_MACRO_PROFILE,
  adpcma: ADPCMA_NEOGEO_MACRO_PROFILE,
  adpcmb: ADPCMB_NEOGEO_MACRO_PROFILE,
} as const satisfies Record<string, ChipMacroProfile>;

/** AY-3-8910 voice: ZX Spectrum PT3 and the Vectrex capture. */
export const AY_MACRO_PROFILE: ChipMacroProfile = {
  labels: {
    [FurnaceMacroType.VOL]: 'Volume',
    [FurnaceMacroType.ARP]: 'Arpeggio',
    [FurnaceMacroType.DUTY]: 'Noise Period',
    [FurnaceMacroType.WAVE]: 'Tone, Noise and Envelope',
    [FurnaceMacroType.PITCH]: 'Pitch (Vectrex only)',
    [FurnaceMacroType.EX2]: 'Envelope Shape (first step on ZX)',
    [FurnaceMacroType.EX3]: 'Auto Envelope Numerator (first step on ZX)',
    [FurnaceMacroType.ALG]: 'Auto Envelope Denominator (first step on ZX)',
    [FurnaceMacroType.EX5]: 'Envelope Period (first step on ZX)',
  },
  ranges: SSG_RANGES,
  valueNames: SSG_VALUE_NAMES,
  // PT3 samples and ornaments hold at most 64 ticks.
  maxSteps: {
    [FurnaceMacroType.VOL]: 64, [FurnaceMacroType.ARP]: 64, [FurnaceMacroType.DUTY]: 64, [FurnaceMacroType.WAVE]: 64,
  },
  allowRelease: false,
  note: 'PT3 keeps loops, speed and delay, not release points. Envelope macros use their first step per note on ZX.',
};

const range = (max: number): MacroRange => ({ min: 0, max, bipolar: false });
const signed = (min: number, max: number): MacroRange => ({ min, max, bipolar: true });

/** The macros every tone chip reads. */
const TONE_LABELS = { [FurnaceMacroType.VOL]: 'Volume', [FurnaceMacroType.ARP]: 'Arpeggio', [FurnaceMacroType.PITCH]: 'Pitch' } as const;
const toneRanges = (volume: number) => ({
  [FurnaceMacroType.VOL]: range(volume), [FurnaceMacroType.ARP]: signed(-24, 24), [FurnaceMacroType.PITCH]: signed(-128, 127),
});

/**
 * Chips without a native player: exactly the macros the chip core reads in its tick (`std.<name>.had` in
 * third-party/furnace-master/src/engine/platform). The editor offered all 22 types on every chip, and those the core
 * never reads did nothing.
 */
const SID_MACRO_PROFILE: ChipMacroProfile = { // c64.cpp
  labels: {
    ...TONE_LABELS, [FurnaceMacroType.DUTY]: 'Pulse Width', [FurnaceMacroType.WAVE]: 'Waveform (1 triangle, 2 saw, 4 pulse, 8 noise)',
    [FurnaceMacroType.ALG]: 'Filter Cutoff', [FurnaceMacroType.EX1]: 'Filter Mode (1 low, 2 band, 4 high, 8 voice 3 off)', [FurnaceMacroType.EX2]: 'Filter Resonance',
    [FurnaceMacroType.EX3]: 'Filter On', [FurnaceMacroType.EX4]: 'Special (1 gate, 2 sync, 4 ring, 8 test)',
    [FurnaceMacroType.EX5]: 'Attack', [FurnaceMacroType.EX6]: 'Decay', [FurnaceMacroType.EX7]: 'Sustain', [FurnaceMacroType.EX8]: 'Release',
  },
  ranges: {
    ...toneRanges(15), [FurnaceMacroType.DUTY]: range(4095), [FurnaceMacroType.WAVE]: range(15), [FurnaceMacroType.ALG]: range(2047),
    [FurnaceMacroType.EX1]: range(15), [FurnaceMacroType.EX2]: range(15), [FurnaceMacroType.EX3]: range(1), [FurnaceMacroType.EX4]: range(15),
    [FurnaceMacroType.EX5]: range(15), [FurnaceMacroType.EX6]: range(15), [FurnaceMacroType.EX7]: range(15), [FurnaceMacroType.EX8]: range(15),
  },
};
const CHIP_CORE_MACRO_PROFILES: Readonly<Record<string, ChipMacroProfile>> = {
  FurnaceC64: SID_MACRO_PROFILE,
  FurnaceSID6581: SID_MACRO_PROFILE,
  FurnaceSID8580: SID_MACRO_PROFILE,
  FurnaceN163: { // n163.cpp
    labels: { ...TONE_LABELS, [FurnaceMacroType.DUTY]: 'Wave Position', [FurnaceMacroType.WAVE]: 'Waveform', [FurnaceMacroType.EX1]: 'Wave Length' },
    ranges: { ...toneRanges(15), [FurnaceMacroType.DUTY]: range(255), [FurnaceMacroType.WAVE]: range(255), [FurnaceMacroType.EX1]: range(252) },
  },
  FurnaceFDS: { // fds.cpp
    labels: {
      ...TONE_LABELS, [FurnaceMacroType.WAVE]: 'Waveform', [FurnaceMacroType.EX1]: 'Modulation Depth', [FurnaceMacroType.EX2]: 'Modulation Speed', [FurnaceMacroType.EX3]: 'Modulation Position',
    },
    ranges: { ...toneRanges(32), [FurnaceMacroType.WAVE]: range(255), [FurnaceMacroType.EX1]: range(63), [FurnaceMacroType.EX2]: range(4095), [FurnaceMacroType.EX3]: range(127) },
  },
  FurnaceVIC: { // vic20.cpp
    labels: { ...TONE_LABELS, [FurnaceMacroType.DUTY]: 'On and Off', [FurnaceMacroType.WAVE]: 'Waveform' },
    ranges: { ...toneRanges(15), [FurnaceMacroType.DUTY]: range(1), [FurnaceMacroType.WAVE]: range(15) },
  },
  FurnaceNAMCO: { // namcowsg.cpp; its noise, pan and rear pan macros belong to other models of the chip
    labels: { ...TONE_LABELS, [FurnaceMacroType.WAVE]: 'Waveform' },
    ranges: { ...toneRanges(15), [FurnaceMacroType.WAVE]: range(255) },
  },
  FurnaceMSM5232: { // msm5232.cpp; it reads no pitch macro
    labels: {
      [FurnaceMacroType.VOL]: 'Volume', [FurnaceMacroType.ARP]: 'Arpeggio',
      [FurnaceMacroType.DUTY]: "Group Feet (1 16', 2 8', 4 4', 8 2', 16 sustain)",
      [FurnaceMacroType.EX1]: 'Group Attack', [FurnaceMacroType.EX2]: 'Group Decay', [FurnaceMacroType.EX3]: 'Noise',
    },
    ranges: {
      [FurnaceMacroType.VOL]: toneRanges(127)[FurnaceMacroType.VOL], [FurnaceMacroType.ARP]: toneRanges(127)[FurnaceMacroType.ARP],
      [FurnaceMacroType.DUTY]: range(31), [FurnaceMacroType.EX1]: range(5), [FurnaceMacroType.EX2]: range(11), [FurnaceMacroType.EX3]: range(1),
    },
  },
  FurnacePCE: { // pce.cpp
    labels: {
      ...TONE_LABELS, [FurnaceMacroType.DUTY]: 'Noise (channels 5 and 6)', [FurnaceMacroType.WAVE]: 'Waveform',
      [FurnaceMacroType.PAN_L]: 'Pan Left', [FurnaceMacroType.PAN_R]: 'Pan Right', [FurnaceMacroType.PHASE_RESET]: 'Phase Reset',
    },
    ranges: {
      ...toneRanges(31), [FurnaceMacroType.DUTY]: range(1), [FurnaceMacroType.WAVE]: range(255),
      [FurnaceMacroType.PAN_L]: range(15), [FurnaceMacroType.PAN_R]: range(15), [FurnaceMacroType.PHASE_RESET]: range(1),
    },
  },
  FurnaceSCC: { // scc.cpp
    labels: { ...TONE_LABELS, [FurnaceMacroType.WAVE]: 'Waveform' },
    ranges: { ...toneRanges(15), [FurnaceMacroType.WAVE]: range(255) },
  },
  FurnaceSNES: { // snes.cpp
    labels: {
      ...TONE_LABELS, [FurnaceMacroType.DUTY]: 'Noise Frequency', [FurnaceMacroType.WAVE]: 'Waveform',
      [FurnaceMacroType.PAN_L]: 'Pan Left', [FurnaceMacroType.PAN_R]: 'Pan Right',
      [FurnaceMacroType.EX1]: 'Special (1 noise, 2 echo, 4 pitch modulation, 8 invert right, 16 invert left)',
      [FurnaceMacroType.EX2]: 'Gain (0 to 127 direct, 128 fall, 160 fall by curve, 192 rise, 224 rise by curve)',
    },
    ranges: {
      ...toneRanges(127), [FurnaceMacroType.DUTY]: range(31), [FurnaceMacroType.WAVE]: range(255),
      [FurnaceMacroType.PAN_L]: range(127), [FurnaceMacroType.PAN_R]: range(127), [FurnaceMacroType.EX1]: range(31), [FurnaceMacroType.EX2]: range(255),
    },
  },
  FurnaceSID3: { // sid3.cpp
    labels: {
      ...TONE_LABELS, [FurnaceMacroType.DUTY]: 'Pulse Width',
      [FurnaceMacroType.WAVE]: 'Waveform (1 triangle, 2 saw, 4 pulse, 8 noise, 16 special; wave channel: wave number)',
      [FurnaceMacroType.ALG]: 'Special Wave', [FurnaceMacroType.EX1]: 'Modulation (1 phase, 2 sync, 4 ring)',
      [FurnaceMacroType.FB]: 'Phase Modulation Source', [FurnaceMacroType.FMS]: 'Ring Modulation Source', [FurnaceMacroType.AMS]: 'Sync Source',
      [FurnaceMacroType.PAN_L]: 'Pan Left', [FurnaceMacroType.PAN_R]: 'Pan Right', [FurnaceMacroType.PHASE_RESET]: 'Phase Reset',
      [FurnaceMacroType.EX2]: 'Attack', [FurnaceMacroType.EX3]: 'Decay', [FurnaceMacroType.EX4]: 'Sustain', [FurnaceMacroType.EX5]: 'Sustain Rate',
      [FurnaceMacroType.EX6]: 'Release', [FurnaceMacroType.EX7]: 'Noise Feedback Bits', [FurnaceMacroType.EX8]: 'Wave Mix Mode',
      // Its noise pitch macro (op[0].ar) is not offered: calcNoiseFreq() in sid3.h stores the value and never uses it.
      [SID3_NOISE_ARPEGGIO]: 'Noise Arpeggio (needs Separate Noise Pitch)',
    },
    ranges: {
      ...toneRanges(255), [FurnaceMacroType.DUTY]: range(65535), [FurnaceMacroType.WAVE]: range(255), [FurnaceMacroType.ALG]: range(57),
      [FurnaceMacroType.EX1]: range(7), [FurnaceMacroType.FB]: range(6), [FurnaceMacroType.FMS]: range(7), [FurnaceMacroType.AMS]: range(6),
      [FurnaceMacroType.PAN_L]: range(255), [FurnaceMacroType.PAN_R]: range(255), [FurnaceMacroType.PHASE_RESET]: range(1),
      [FurnaceMacroType.EX2]: range(255), [FurnaceMacroType.EX3]: range(255), [FurnaceMacroType.EX4]: range(255), [FurnaceMacroType.EX5]: range(255),
      [FurnaceMacroType.EX6]: range(255), [FurnaceMacroType.EX7]: range(0x3fffffff), [FurnaceMacroType.EX8]: range(4),
      [SID3_NOISE_ARPEGGIO]: signed(-24, 24),
    },
    valueNames: { [FurnaceMacroType.EX8]: ['8580 SID', 'Bitwise AND', 'Bitwise OR', 'Bitwise XOR', 'Sum of the Signals'] },
  },
  FurnaceVERA: { // vera.cpp
    labels: { ...TONE_LABELS, [FurnaceMacroType.DUTY]: 'Pulse Width', [FurnaceMacroType.WAVE]: 'Waveform', [FurnaceMacroType.PAN_L]: 'Pan (1 right, 2 left, 3 both)' },
    ranges: { ...toneRanges(63), [FurnaceMacroType.DUTY]: range(63), [FurnaceMacroType.WAVE]: range(3), [FurnaceMacroType.PAN_L]: range(3) },
    valueNames: { [FurnaceMacroType.WAVE]: ['Pulse', 'Saw', 'Triangle', 'Noise'] },
  },
};

/** Profile for a Furnace synth type, or null when the chip has none (every macro type is offered). */
export function chipMacroProfile(synthType: string | undefined): ChipMacroProfile | null {
  if (synthType === 'FurnaceNES') return NES_MACRO_PROFILE;
  if (synthType === 'FurnaceGB') return GB_MACRO_PROFILE;
  if (synthType === 'FurnaceAY') return AY_MACRO_PROFILE;
  return (synthType && CHIP_CORE_MACRO_PROFILES[synthType]) || null;
}

/** Macro slot: imported and preset macros carry `code`, editor-made ones `type` (the encoder reads code first). */
export const macroCode = (m: FurnaceMacro): number => m.code ?? m.type;

type MacroStore = Pick<FurnaceConfig, 'macros' | 'opMacroArrays'>;
const isListed = (profile: ChipMacroProfile | null, code: number): boolean => profile?.labels[code] !== undefined;

/** Operator macros the profile's list does not show under a name of their own; they stay in the operator tabs. */
export function unlistedOperatorMacros(config: MacroStore, profile: ChipMacroProfile | null): FurnaceMacro[][] {
  return (config.opMacroArrays ?? []).map((a, op) => (a ?? []).filter((m) => !isListed(profile, operatorMacroCode(op, macroCode(m)))));
}

/** The macros of the list: the global ones, then the operator slots the profile names. */
export function listedMacros(config: MacroStore, profile: ChipMacroProfile | null): FurnaceMacro[] {
  const named = (config.opMacroArrays ?? []).flatMap((a, op) => (a ?? [])
    .map((m) => ({ ...m, code: operatorMacroCode(op, macroCode(m)) })).filter((m) => isListed(profile, m.code)));
  return named.length ? [...config.macros, ...named] : config.macros;
}

/** The reverse of `listedMacros`: an edited list back into the fields of `config`. */
export function storeListedMacros(config: MacroStore, profile: ChipMacroProfile | null, list: FurnaceMacro[]): MacroStore | Pick<MacroStore, 'macros'> {
  if (!Object.keys(profile?.labels ?? {}).some((c) => Number(c) >= OPERATOR_MACRO_CODES)) return { macros: list };
  const kept = unlistedOperatorMacros(config, profile);
  const opMacroArrays = [0, 1, 2, 3].map((op) => [
    ...(kept[op] ?? []),
    ...list.filter((m) => macroCode(m) >= operatorMacroCode(op, 0) && macroCode(m) < operatorMacroCode(op + 1, 0))
      .map((m) => ({ ...m, code: macroCode(m) - operatorMacroCode(op, 0), type: macroCode(m) - operatorMacroCode(op, 0) })),
  ]);
  return { macros: list.filter((m) => macroCode(m) < OPERATOR_MACRO_CODES), opMacroArrays };
}

/** First step of the macro in slot `code`, or undefined when the instrument has none. */
export function macroFirstStep(macros: readonly FurnaceMacro[], code: number): number | undefined {
  return macros.find((m) => macroCode(m) === code)?.data[0];
}

/** `macros` with the first step of slot `code` set to `value`; adds a one-step macro when the slot is empty. */
export function withMacroFirstStep(macros: readonly FurnaceMacro[], code: number, value: number): FurnaceMacro[] {
  const i = macros.findIndex((m) => macroCode(m) === code);
  if (i < 0) return [...macros, { code, type: code, data: [value], loop: -1, release: -1, mode: 0, speed: 1 }];
  const out = [...macros];
  out[i] = { ...macros[i], data: [value, ...macros[i].data.slice(1)] };
  return out;
}

/** AY envelope shape the mixer's envelope bit starts with when the instrument has none: repeating saw down. */
export const AY_DEFAULT_ENVELOPE_SHAPE = 8;

/**
 * `macros` with the AY mixer (WAVE macro, bit 2 = envelope) starting at `mixer`. Furnace's ay.cpp plays the
 * envelope bit with whatever shape and period the chip holds, which is shape 0 at period 0 after reset: a
 * decay to silence within a millisecond. So turning the envelope on also fills the empty shape slot (EX2)
 * and, when both auto-envelope slots (EX3, ALG) are empty, sets auto-envelope 1:1 so the envelope repeats
 * at the note's pitch, as an AY instrument in Furnace needs to be heard.
 */
export function withAyMixer(macros: readonly FurnaceMacro[], mixer: number): FurnaceMacro[] {
  let out = withMacroFirstStep(macros, FurnaceMacroType.WAVE, mixer);
  if ((mixer & 4) === 0) return out;
  if (macroFirstStep(out, FurnaceMacroType.EX2) === undefined) {
    out = withMacroFirstStep(out, FurnaceMacroType.EX2, AY_DEFAULT_ENVELOPE_SHAPE);
  }
  if (macroFirstStep(out, FurnaceMacroType.EX3) === undefined && macroFirstStep(out, FurnaceMacroType.ALG) === undefined) {
    out = withMacroFirstStep(withMacroFirstStep(out, FurnaceMacroType.EX3, 1), FurnaceMacroType.ALG, 1);
  }
  return out;
}

/** An AY panel control of the PSG hardware UI. */
export type AyPanelControl = 'source' | 'noise' | 'envelopeShape';

/**
 * An AY panel edit as the macros Furnace's ay.cpp plays: the Tone / Noise / Envelope source buttons
 * (value 0/1/2) set the mixer, the noise box toggles its noise bit, the shape knob is the EX2 macro.
 */
export function applyAyPanelControl(macros: readonly FurnaceMacro[], control: AyPanelControl, value: number): FurnaceMacro[] {
  const mixer = macroFirstStep(macros, FurnaceMacroType.WAVE) ?? 1;
  switch (control) {
    case 'source': return withAyMixer(macros, (1 << value) | (value !== 1 ? mixer & 2 : 0)); // the noise box's bit stays
    case 'noise': return withAyMixer(macros, value ? mixer | 2 : mixer & ~2);
    case 'envelopeShape': return withMacroFirstStep(macros, FurnaceMacroType.EX2, value);
  }
}
