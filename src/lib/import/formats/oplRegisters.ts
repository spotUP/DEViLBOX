/**
 * The 11 OPL2 register bytes an AdLib instrument is stored as, written into the OPL3 synth's config.
 *   [0] mod AM/VIB/EGT/KSR/MULT  [1] car    [2] mod KSL/TL  [3] car    [4] mod AR/DR  [5] car
 *   [6] mod SL/RR                [7] car    [8] mod wave    [9] car    [10] feedback / connection (0xC0)
 */
import type { InstrumentConfig, OPL3Config } from '@/types/instrument';
import { DEFAULT_OPL3 } from '@/types/instrument';
import { levelToTotalLevel, totalLevelToLevel } from '@/engine/opl3/oplLevel';

export function makeOPLInstrument(id: number, name: string): InstrumentConfig {
  return {
    id, name, type: 'synth', synthType: 'OPL3',
    opl3: { ...DEFAULT_OPL3 },
    effects: [], volume: 64, pan: 0,
  };
}

export function applyOPLRegisters(inst: InstrumentConfig, regs: Uint8Array): void {
  const o = inst.opl3;
  if (!o) return;
  o.op1Tremolo = (regs[0] >> 7) & 1;
  o.op1Vibrato = (regs[0] >> 6) & 1;
  o.op1SustainHold = (regs[0] >> 5) & 1;
  o.op1KSR = (regs[0] >> 4) & 1;
  o.op1Multi = regs[0] & 0x0F;
  o.op2Tremolo = (regs[1] >> 7) & 1;
  o.op2Vibrato = (regs[1] >> 6) & 1;
  o.op2SustainHold = (regs[1] >> 5) & 1;
  o.op2KSR = (regs[1] >> 4) & 1;
  o.op2Multi = regs[1] & 0x0F;
  o.op1KSL = (regs[2] >> 6) & 0x03;
  o.op1Level = totalLevelToLevel(regs[2] & 0x3F); // OPL TL is inverted: 0=loud, 63=quiet → convert to 63=loud
  o.op2KSL = (regs[3] >> 6) & 0x03;
  o.op2Level = totalLevelToLevel(regs[3] & 0x3F);
  o.op1Attack = (regs[4] >> 4) & 0x0F;
  o.op1Decay = regs[4] & 0x0F;
  o.op2Attack = (regs[5] >> 4) & 0x0F;
  o.op2Decay = regs[5] & 0x0F;
  o.op1Sustain = (regs[6] >> 4) & 0x0F;
  o.op1Release = regs[6] & 0x0F;
  o.op2Sustain = (regs[7] >> 4) & 0x0F;
  o.op2Release = regs[7] & 0x0F;
  o.op1Waveform = regs[8] & 0x07;
  o.op2Waveform = regs[9] & 0x07;
  o.feedback = (regs[10] >> 1) & 0x07;
  o.connection = regs[10] & 0x01;
}

/**
 * The inverse of applyOPLRegisters: an OPL3 config as the 11 register bytes.
 */
export function encodeOPLRegisters(o: OPL3Config): Uint8Array {
  const bytes = new Uint8Array(11);
  bytes[0] = ((o.op1Tremolo ?? 0) & 1) << 7 | ((o.op1Vibrato ?? 0) & 1) << 6 |
    ((o.op1SustainHold ?? 0) & 1) << 5 | ((o.op1KSR ?? 0) & 1) << 4 | ((o.op1Multi ?? 0) & 0x0F);
  bytes[1] = ((o.op2Tremolo ?? 0) & 1) << 7 | ((o.op2Vibrato ?? 0) & 1) << 6 |
    ((o.op2SustainHold ?? 0) & 1) << 5 | ((o.op2KSR ?? 0) & 1) << 4 | ((o.op2Multi ?? 0) & 0x0F);
  bytes[2] = (((o.op1KSL ?? 0) & 0x03) << 6) | (levelToTotalLevel(o.op1Level ?? DEFAULT_OPL3.op1Level!) & 0x3F);
  bytes[3] = (((o.op2KSL ?? 0) & 0x03) << 6) | (levelToTotalLevel(o.op2Level ?? DEFAULT_OPL3.op2Level!) & 0x3F);
  bytes[4] = (((o.op1Attack ?? 0) & 0x0F) << 4) | ((o.op1Decay ?? 0) & 0x0F);
  bytes[5] = (((o.op2Attack ?? 0) & 0x0F) << 4) | ((o.op2Decay ?? 0) & 0x0F);
  bytes[6] = (((o.op1Sustain ?? 0) & 0x0F) << 4) | ((o.op1Release ?? 0) & 0x0F);
  bytes[7] = (((o.op2Sustain ?? 0) & 0x0F) << 4) | ((o.op2Release ?? 0) & 0x0F);
  bytes[8] = (o.op1Waveform ?? 0) & 0x07;
  bytes[9] = (o.op2Waveform ?? 0) & 0x07;
  bytes[10] = (((o.feedback ?? 0) & 0x07) << 1) | ((o.connection ?? 0) & 0x01);
  return bytes;
}

/** Composer 667 / 670 store feedback first, then all modulator bytes, then all carrier bytes: register i is file byte ORDER[i]. */
const COMPOSER_ORDER = [1, 6, 2, 7, 3, 8, 4, 9, 5, 10, 0];

export function composerToOPLRegisters(fm: ArrayLike<number>): Uint8Array {
  return Uint8Array.from(COMPOSER_ORDER, (at) => fm[at]);
}

export function oplToComposerRegisters(regs: ArrayLike<number>): Uint8Array {
  const fm = new Uint8Array(11);
  COMPOSER_ORDER.forEach((at, i) => { fm[at] = regs[i]; });
  return fm;
}

/** OpenMPT's middle-C speed: an AdLib instrument with this nC5Speed plays C-4 at 261.6 Hz (Sndmix.cpp, milliHertz). */
const OPENMPT_C5_SPEED = 8363;

/** An AdLib instrument of a module: the file's registers, and the module's own tuning when it is off concert pitch. */
export function moduleOPLInstrument(id: number, name: string, regs: Uint8Array, c5Speed = OPENMPT_C5_SPEED): InstrumentConfig {
  const inst = { ...makeOPLInstrument(id, name), volume: 0 }; // dB
  applyOPLRegisters(inst, regs);
  if (c5Speed > 0 && c5Speed !== OPENMPT_C5_SPEED) inst.opl3!.detune = 1200 * Math.log2(c5Speed / OPENMPT_C5_SPEED);
  return inst;
}
