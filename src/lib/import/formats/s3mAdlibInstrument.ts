/** AdLib instruments of a Scream Tracker 3 module (OpenMPT soundlib/S3MTools.cpp, S3MSampleHeader::ConvertToMPT). */
import type { InstrumentConfig } from '@/types/instrument';
import { moduleOPLInstrument } from './oplRegisters';

/** Instrument `id` (from 1) of the module as an OPL synth with the file's registers; null when it is not an AdLib one or the file is no S3M (the soundlib also calls .fmt and .667 S3M). */
export function s3mAdlibInstrument(file: Uint8Array, id: number, name: string): InstrumentConfig | null {
  if (String.fromCharCode(...file.subarray(0x2C, 0x30)) !== 'SCRM') return null;
  const u16 = (at: number): number => file[at] | (file[at + 1] << 8);
  const at = u16(0x60 + u16(0x20) + (id - 1) * 2) * 16;
  // Type 1 is a sample, 2 melodic, 3-7 the drums.
  if (id > u16(0x22) || at === 0 || at + 80 > file.length || file[at] < 2 || file[at] > 7) return null;
  const regs = file.slice(at + 16, at + 27);
  regs[8] &= 3; // an OPL2 has four waveforms
  regs[9] &= 3;
  return moduleOPLInstrument(id, name, regs);
}
