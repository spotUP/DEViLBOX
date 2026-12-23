/**
 * The 11 OPL2 register bytes an AdLib instrument is stored as, written into the OPL3 synth's config.
 *   [0] mod AM/VIB/EGT/KSR/MULT  [1] car    [2] mod KSL/TL  [3] car    [4] mod AR/DR  [5] car
 *   [6] mod SL/RR                [7] car    [8] mod wave    [9] car    [10] feedback / connection (0xC0)
 */
import type { InstrumentConfig } from '@/types/instrument';
import { DEFAULT_OPL3 } from '@/types/instrument';
import { totalLevelToLevel } from '@/engine/opl3/oplLevel';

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
