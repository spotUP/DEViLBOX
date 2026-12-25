/**
 * FM operator model shared by the Furnace instrument editor and the algorithm diagram.
 *
 * Two orders exist for the four operators of an OPN / OPM class chip:
 *
 *  - storage order: the order of `FurnaceConfig.operators`, of the Furnace file and of
 *    the chip registers. Index 0, 1, 2, 3 hold Yamaha operators 1, 3, 2, 4.
 *  - display order: operators 1, 2, 3, 4 as the chip manual and Furnace's editor number
 *    them. Display position i shows storage index `FM_FOUR_OPERATOR_DISPLAY_ORDER[i]`
 *    (Furnace `opOrder` in gui/insEdit.cpp).
 *
 * Everything a person reads (operator numbers, carrier or modulator, the diagram) uses
 * display numbers 1-4. Operator 1 is the feedback operator and operator 4 is always a
 * carrier (Furnace `opIsOutput` in gui/insEdit.cpp, `isOutput` in
 * engine/platform/fmsharedbase.h).
 */

import type { FurnaceConfig, FurnaceOperatorConfig } from '@typedefs/instrument';

export interface FmAlgorithm {
  /** Modulation pairs [from, to], displayed operator numbers. */
  modulations: ReadonlyArray<readonly [number, number]>;
  /** Displayed operator numbers that reach the output. */
  carriers: ReadonlyArray<number>;
}

/** The eight algorithms of the four-operator Yamaha chips (OPN, OPM, OPZ families). */
export const FM_FOUR_OPERATOR_ALGORITHMS: ReadonlyArray<FmAlgorithm> = [
  { modulations: [[1, 2], [2, 3], [3, 4]], carriers: [4] },
  { modulations: [[1, 3], [2, 3], [3, 4]], carriers: [4] },
  { modulations: [[1, 4], [2, 3], [3, 4]], carriers: [4] },
  { modulations: [[1, 2], [2, 4], [3, 4]], carriers: [4] },
  { modulations: [[1, 2], [3, 4]], carriers: [2, 4] },
  { modulations: [[1, 2], [1, 3], [1, 4]], carriers: [2, 3, 4] },
  { modulations: [[1, 2]], carriers: [2, 3, 4] },
  { modulations: [], carriers: [1, 2, 3, 4] },
];

/** The two connections of a two-operator chip: operator 1 modulates 2, or both sound. */
export const FM_TWO_OPERATOR_ALGORITHMS: ReadonlyArray<FmAlgorithm> = [
  { modulations: [[1, 2]], carriers: [2] },
  { modulations: [], carriers: [1, 2] },
];

/** The four-operator algorithms of the OPL3 (Furnace `isOutputL` in engine/platform/opl.cpp). */
export const FM_OPL_FOUR_OPERATOR_ALGORITHMS: ReadonlyArray<FmAlgorithm> = [
  { modulations: [[1, 2], [2, 3], [3, 4]], carriers: [4] },
  { modulations: [[2, 3], [3, 4]], carriers: [1, 4] },
  { modulations: [[1, 2], [3, 4]], carriers: [2, 4] },
  { modulations: [[2, 3]], carriers: [1, 3, 4] },
];

const INS_TYPE_OPL = 14;
const INS_TYPE_OPL_DRUMS = 32;

/**
 * How many operators an OPL instrument has. `ops` alone does not tell: a new instrument and the presets inherit
 * `ops: 4` from the YM2612 default, so four counts only on an instrument whose Furnace type is OPL.
 */
export function oplOperatorCount(config: Pick<FurnaceConfig, 'chipType' | 'divInsType' | 'furnaceIndex' | 'ops'>): 2 | 4 {
  const insType = config.divInsType ?? (config.furnaceIndex !== undefined ? config.chipType : undefined);
  if (insType === INS_TYPE_OPL_DRUMS) return 4;
  return insType === INS_TYPE_OPL && config.ops === 4 ? 4 : 2;
}

/** Displayed operator number that carries the self-feedback loop. */
export const FM_FEEDBACK_OPERATOR = 1;

/** Storage index shown at each display position of a four-operator chip. */
export const FM_FOUR_OPERATOR_DISPLAY_ORDER: ReadonlyArray<number> = [0, 2, 1, 3];

/** Storage indices in the order the operators are displayed (operator 1 first). */
export function fmOperatorDisplayOrder(operatorCount: number): number[] {
  if (operatorCount === 4) return [...FM_FOUR_OPERATOR_DISPLAY_ORDER];
  return Array.from({ length: operatorCount }, (_, index) => index);
}

function fmAlgorithmTable(operatorCount: number, opl: boolean): ReadonlyArray<FmAlgorithm> {
  if (operatorCount === 2) return FM_TWO_OPERATOR_ALGORITHMS;
  return opl ? FM_OPL_FOUR_OPERATOR_ALGORITHMS : FM_FOUR_OPERATOR_ALGORITHMS;
}

/** The algorithm table entry for a chip with this many operators, index clamped into range. */
export function fmAlgorithm(algorithm: number, operatorCount: number, opl = false): FmAlgorithm {
  const table = fmAlgorithmTable(operatorCount, opl);
  const index = Math.max(0, Math.min(table.length - 1, Math.round(algorithm)));
  return table[index];
}

/** Storage indices of the operators that reach the output (derived from the algorithm table and the display order). */
export function fmCarrierStorageIndices(algorithm: number, operatorCount: number): number[] {
  const order = fmOperatorDisplayOrder(operatorCount);
  return fmAlgorithm(algorithm, operatorCount).carriers.map((operatorNumber) => order[operatorNumber - 1]).sort((a, b) => a - b);
}

/**
 * Operator data written as the chip manual numbers it (operator 1, 2, 3, 4) in storage order
 * (operator 1, 3, 2, 4). Four-operator lists swap entries 1 and 2; other lengths pass through.
 */
export function fmOperatorsFromManualOrder<T>(operators: ReadonlyArray<T>): T[] {
  const stored = [...operators];
  if (stored.length !== 4) return stored;
  const order = FM_FOUR_OPERATOR_DISPLAY_ORDER; // the swap is its own inverse
  return order.map((index) => stored[index]);
}

/** How many algorithms a chip with this many operators has. */
export function fmAlgorithmCount(operatorCount: number, opl = false): number {
  return fmAlgorithmTable(operatorCount, opl).length;
}

/** Whether the operator with this displayed number (1-based) reaches the output. */
export function isFmCarrier(algorithm: number, operatorNumber: number, operatorCount: number, opl = false): boolean {
  return fmAlgorithm(algorithm, operatorCount, opl).carriers.includes(operatorNumber);
}

/** One line for the algorithm, e.g. "1 carrier, 3 modulators". */
export function describeFmAlgorithm(algorithm: number, operatorCount: number, opl = false): string {
  const carriers = fmAlgorithm(algorithm, operatorCount, opl).carriers.length;
  const modulators = operatorCount - carriers;
  const count = (n: number, word: string) => `${n} ${word}${n === 1 ? '' : 's'}`;
  return modulators === 0
    ? `${count(carriers, 'carrier')}, no modulators`
    : `${count(carriers, 'carrier')}, ${count(modulators, 'modulator')}`;
}

export type FmOperatorParameter = Exclude<keyof FurnaceOperatorConfig, 'enabled'>;

/** Full English name of every operator parameter. */
export const FM_OPERATOR_PARAMETER_LABELS: Record<FmOperatorParameter, string> = {
  tl: 'Total Level',
  mult: 'Multiplier',
  dt: 'Detune',
  dt2: 'Coarse Detune',
  ar: 'Attack Rate',
  dr: 'Decay Rate',
  sl: 'Sustain Level',
  d2r: 'Sustain Rate',
  rr: 'Release Rate',
  rs: 'Rate Scaling',
  ksl: 'Key Scale Level',
  ws: 'Waveform',
  am: 'Amplitude Modulation',
  vib: 'Vibrato',
  sus: 'Sustain',
  ksr: 'Key Scale Rate',
  ssg: 'SSG Envelope',
  dam: 'Amplitude Depth',
  dvb: 'Vibrato Depth',
  egt: 'Fixed Frequency',
  kvs: 'Level Follows Volume',
};

/**
 * Key scale level in order of strength (0, 1.5, 3, 6 dB per octave) for the stored register bits, and back: the OPL
 * chips and ESFM have the two bits swapped, so Furnace's slider goes through this table (`kslMap`). The OPLL counts in
 * order and does not use it.
 */
const OPL_KEY_SCALE_ORDER: ReadonlyArray<number> = [0, 2, 1, 3];

export function oplKeyScaleSwap(value: number): number {
  return OPL_KEY_SCALE_ORDER[Math.round(value) & 3];
}

export interface SsgEnvelopeShape {
  /** Register value: 0 is off, 8-15 are the eight shapes (bit 3 enables). */
  value: number;
  label: string;
}

/**
 * SSG envelope generator shapes of the OPN family. Bits: 4 = attack (inverted start),
 * 2 = alternate, 1 = hold.
 */
export const SSG_ENVELOPE_SHAPES: ReadonlyArray<SsgEnvelopeShape> = [
  { value: 0, label: 'Off' },
  { value: 8, label: 'Repeating Fall' },
  { value: 9, label: 'Fall, Hold Low' },
  { value: 10, label: 'Fall and Rise, Repeating' },
  { value: 11, label: 'Fall, Hold High' },
  { value: 12, label: 'Repeating Rise' },
  { value: 13, label: 'Rise, Hold High' },
  { value: 14, label: 'Rise and Fall, Repeating' },
  { value: 15, label: 'Rise, Hold Low' },
];

/**
 * Operator detune (`FurnaceOperatorConfig.dt`) holds Furnace's own value: 0..7, where 3 is no
 * detune, 0..2 are -3..-1 and 4..6 are +1..+3. 7 is the chip's second "no detune" setting, which
 * Furnace labels +4. Everything signed (preset tables, knobs) and every register value goes
 * through the functions below. An OPZ operator with a fixed frequency (`egt`) keeps the raw
 * frequency block 0..7 in the same field.
 */
export const FM_DETUNE_NONE = 3;

/** Chip register bits (DT1) for each stored value: Furnace `dtTable`, engine/platform/fmsharedbase.h. */
const FM_DETUNE_REGISTER: ReadonlyArray<number> = [7, 6, 5, 0, 1, 2, 3, 4];

/** Stored value for a signed detune, -3..+4 with 0 for none. */
export function fmDetuneFromSigned(signed: number): number {
  return Math.max(0, Math.min(7, Math.round(signed) + FM_DETUNE_NONE));
}

/** Signed detune of a stored value. The chip uses the low three bits only. */
export function fmDetuneToSigned(stored: number): number {
  return (stored & 7) - FM_DETUNE_NONE;
}

/** Register bits (DT1, 0..7) that Furnace writes for a stored value. */
export function fmDetuneToRegister(stored: number): number {
  return FM_DETUNE_REGISTER[stored & 7];
}

/** Stored value for register bits read from a chip voice (MDX, PMD). */
export function fmDetuneFromRegister(bits: number): number {
  return FM_DETUNE_REGISTER.indexOf(bits & 7);
}

/** Signed display for detune values: "+2", "0", "-1". */
export function formatSignedValue(value: number): string {
  const rounded = Math.round(value);
  return rounded > 0 ? `+${rounded}` : String(rounded);
}

/** What each operator field can hold on a chip (Furnace gui/insEdit.cpp). `dt` is the signed detune, stored as 0..7. */
export interface ChipParameterRanges {
  tl: { min: number; max: number };
  ar: { min: number; max: number };
  dr: { min: number; max: number };
  d2r: { min: number; max: number };
  rr: { min: number; max: number };
  sl: { min: number; max: number };
  mult: { min: number; max: number };
  dt: { min: number; max: number };
  dt2?: { min: number; max: number };
  rs: { min: number; max: number };
  ksl?: { min: number; max: number };
  ws?: { min: number; max: number };
  hasD2R: boolean;
  hasSSG: boolean;
  hasWS: boolean;
  hasDT2: boolean;
  isOPZ: boolean;
  /** ESFM: no algorithm; every operator routes itself. Amplitude and vibrato depth are one bit per operator. */
  isESFM?: boolean;
  opCount: number;
}

export const CHIP_ESFM = 49;

/** Operator ranges of a DEViLBOX chip id (0 OPN, 1 OPM, 2 OPL, 11 OPLL, 22 OPZ, 49 ESFM). */
export function getChipParameterRanges(chipType: number): ChipParameterRanges {
  // OPN/OPN2/OPNA/OPNB (YM2612, YM2608, YM2610)
  if ([0, 13, 14].includes(chipType)) {
    return {
      tl: { min: 0, max: 127 },
      ar: { min: 0, max: 31 },
      dr: { min: 0, max: 31 },
      d2r: { min: 0, max: 31 },
      rr: { min: 0, max: 15 },
      sl: { min: 0, max: 15 },
      mult: { min: 0, max: 15 },
      dt: { min: -3, max: 4 },
      rs: { min: 0, max: 3 },
      hasD2R: true,
      hasSSG: true,
      hasWS: false,
      hasDT2: false,
      isOPZ: false,
      opCount: 4,
    };
  }

  // OPM (YM2151)
  if (chipType === 1) {
    return {
      tl: { min: 0, max: 127 },
      ar: { min: 0, max: 31 },
      dr: { min: 0, max: 31 },
      d2r: { min: 0, max: 31 },
      rr: { min: 0, max: 15 },
      sl: { min: 0, max: 15 },
      mult: { min: 0, max: 15 },
      dt: { min: -3, max: 4 },
      dt2: { min: 0, max: 3 },
      rs: { min: 0, max: 3 },
      hasD2R: true,
      hasSSG: false,
      hasWS: false,
      hasDT2: true,
      isOPZ: false,
      opCount: 4,
    };
  }

  // OPL/OPL2/OPL3 (YMF262, YM3812), ESFM (same operator registers)
  if ([2, 23, 26, CHIP_ESFM].includes(chipType)) {
    // The Y8950 is an OPL1 class chip: sine only, Furnace writes no waveform register for it (opl.cpp, oplType 1).
    const hasWS = chipType !== 23;
    return {
      tl: { min: 0, max: 63 },
      ar: { min: 0, max: 15 },
      dr: { min: 0, max: 15 },
      d2r: { min: 0, max: 0 }, // OPL has no D2R
      rr: { min: 0, max: 15 },
      sl: { min: 0, max: 15 },
      mult: { min: 0, max: 15 },
      dt: { min: 0, max: 0 }, // OPL has no detune
      rs: { min: 0, max: 0 }, // OPL uses KSL instead
      ksl: { min: 0, max: 3 },
      ws: hasWS ? { min: 0, max: 7 } : undefined,
      hasD2R: false,
      hasSSG: false,
      hasWS,
      hasDT2: false,
      isOPZ: false,
      isESFM: chipType === CHIP_ESFM,
      opCount: 4,
    };
  }

  // OPLL (YM2413)
  if (chipType === 11) {
    return {
      tl: { min: 0, max: 63 }, // Modulator: 63, Carrier: 15
      ar: { min: 0, max: 15 },
      dr: { min: 0, max: 15 },
      d2r: { min: 0, max: 0 },
      rr: { min: 0, max: 15 },
      sl: { min: 0, max: 15 },
      mult: { min: 0, max: 15 },
      dt: { min: 0, max: 0 },
      rs: { min: 0, max: 0 },
      ksl: { min: 0, max: 3 },
      hasD2R: false,
      hasSSG: false,
      hasWS: false,
      hasDT2: false,
      isOPZ: false,
      opCount: 2,
    };
  }

  // OPZ (YM2414)
  if (chipType === 22) {
    return {
      tl: { min: 0, max: 127 },
      ar: { min: 0, max: 31 },
      dr: { min: 0, max: 31 },
      d2r: { min: 0, max: 31 },
      rr: { min: 0, max: 15 },
      sl: { min: 0, max: 15 },
      mult: { min: 0, max: 15 },
      dt: { min: -3, max: 4 },
      dt2: { min: 0, max: 3 },
      rs: { min: 0, max: 3 },
      ksl: { min: 0, max: 3 }, // envelope shift on this chip (tx81z.cpp:645)
      ws: { min: 0, max: 7 },
      hasD2R: true,
      hasSSG: false,
      hasWS: true,
      hasDT2: true,
      isOPZ: true,
      opCount: 4,
    };
  }

  // Default (OPN-style)
  return {
    tl: { min: 0, max: 127 },
    ar: { min: 0, max: 31 },
    dr: { min: 0, max: 31 },
    d2r: { min: 0, max: 31 },
    rr: { min: 0, max: 15 },
    sl: { min: 0, max: 15 },
    mult: { min: 0, max: 15 },
    dt: { min: -3, max: 4 },
    rs: { min: 0, max: 3 },
    hasD2R: true,
    hasSSG: true,
    hasWS: false,
    hasDT2: false,
    isOPZ: false,
    opCount: 4,
  };
}

/**
 * Largest Total Level of an operator, numbered as displayed. The OPLL carrier has a four-bit level
 * (insEdit.cpp:4548); a larger one wraps on the chip.
 */
export function fmMaxTotalLevel(ranges: ChipParameterRanges, operatorNumber: number): number {
  const isOPLL = ranges.opCount === 2;
  return isOPLL && operatorNumber === 2 ? 15 : ranges.tl.max;
}

/** The operator settings that have a knob on the controller page and in automation lanes (`fmOp0TL`...). */
export const FM_KNOB_FIELDS = ['tl', 'ar', 'dr', 'sl', 'rr', 'dt', 'mult'] as const;
export type FmKnobField = (typeof FM_KNOB_FIELDS)[number];

export interface FmOperatorKnob {
  /** The value of Furnace's chip command for a 0-1 turn. Total Level is an attenuation: turn 1 is the loudest. */
  command: (turn: number) => number;
  /** Where a `FurnaceConfig` holds the setting. Null: an OPL instrument has two operators, so there is none to store. */
  path: string | null;
  /** The value the config holds for a 0-1 turn. */
  stored: (turn: number) => number;
}

/**
 * What the knob of an operator sets, live and in the instrument. `operator` is the number in the knob id and in the
 * chip command: display order on the four-operator chips (`orderedOps` in Furnace's engine/platform), register order
 * on ESFM and the two-operator chips. Null: the chip has no such setting.
 */
export function fmOperatorKnob(chipType: number, operator: number, field: FmKnobField): FmOperatorKnob | null {
  const ranges = getChipParameterRanges(chipType);
  const isOPLL = ranges.opCount === 2;
  const twoOperators = isOPLL || (ranges.ksl !== undefined && !ranges.isOPZ && !ranges.isESFM);
  // The OPLL takes every operator number above 0 for its carrier (opll.cpp).
  if (operator > (isOPLL ? 1 : 3)) return null;
  // ESFM detune is a signed byte of its own operator block, sent with 0x80 added (esfm.cpp:979).
  const esfmDetune = field === 'dt' && ranges.isESFM;
  const max = field === 'tl' ? fmMaxTotalLevel(ranges, operator + 1) : esfmDetune ? 255 : ranges[field].max - ranges[field].min;
  if (max === 0) return null;
  const command = (turn: number): number => Math.round((field === 'tl' ? 1 - turn : turn) * max);
  const index = twoOperators || ranges.isESFM ? operator : FM_FOUR_OPERATOR_DISPLAY_ORDER[operator];
  return {
    command,
    path: twoOperators && operator > 1 ? null : `${esfmDetune ? 'esfm.' : ''}operators.${index}.${field}`,
    stored: esfmDetune ? (turn) => command(turn) - 0x80 : command,
  };
}
