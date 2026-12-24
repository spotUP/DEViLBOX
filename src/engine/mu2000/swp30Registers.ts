/**
 * Yamaha SWP30 registers as the chip decodes them: `swp30_device::map` in src/engine/chips/mame/swp30.cpp.
 * A register is a 16-bit word at `channel * 0x40 + slot`; the control registers sit in slots 0x0e and 0x0f.
 */
export const SWP30_SLOT = {
  FILTER_1_A: 0x00,
  LEVEL_1: 0x01,       // low byte: dry level around the filters, an attenuation (0 = full, ff = mute)
  FILTER_2_A: 0x02,
  LEVEL_2: 0x03,
  FILTER_B: 0x04,
  LFO_AMPLITUDE: 0x05,
  ATTACK: 0x06,        // speed << 8 | start attenuation (0 = full level at once)
  DECAY_1: 0x07,       // speed << 8 | target attenuation
  DECAY_2: 0x08,
  RELEASE_VOLUME: 0x09, // release speed ^ 0x80 << 8 | voice attenuation; a non-zero high byte releases
  LFO_PITCH: 0x0a,
  PITCH: 0x11,         // signed 4.10 octaves, 0 = one sample per chip frame
  START_H: 0x12,       // samples before the loop; bit 30 of the pair = no loop
  START_L: 0x13,
  LOOP_H: 0x14,        // loop length in samples
  LOOP_L: 0x15,
  ADDRESS_H: 0x16,     // format << 30 | address in 32-bit words
  ADDRESS_L: 0x17,
  IIR_A1_0: 0x20,      // signed 3.13
  IIR_B1_0: 0x22,
  IIR_A0_0: 0x24,
  IIR_A1_1: 0x26,
  IIR_B1_1: 0x28,
  IIR_A0_1: 0x2a,
  ROUTE_2: 0x35,       // route mode bits 2, 1 and 0, one bit per output pair
  ROUTE_1: 0x36,
  ROUTE_0: 0x37,
} as const;

/** Key-on mask words for channels 0-15, 16-31, 32-47 and 48-63 (control registers 0x0f down to 0x0c). */
export const SWP30_KEYON_MASK = [0x1cf, 0x1ce, 0x18f, 0x18e] as const;
/** Any write starts the masked channels and clears the mask (control register 0x10). */
export const SWP30_KEYON = 0x20e;

/** ROM bank the wrapper reads the wave ROM from (ROM_BANK_SWP30_WAVE in mame_stubs.h). */
export const SWP30_WAVE_BANK = 4;
/** The chip makes one frame per 1/44100 s. */
const SWP30_RATE = 44100;

/** Where a sample lies in the wave ROM. */
export interface Swp30Sample {
  /** Address in 32-bit words. */
  address: number;
  /** 0 = 16-bit, 1 = 12-bit, 2 = 8-bit, 3 = 8-bit compressed. */
  format: 0 | 1 | 2 | 3;
  /** Samples played before the loop. */
  start: number;
  /** Loop length in samples, or null for a sample that plays once. */
  loop: number | null;
  /** MIDI note that plays the sample at 44100 Hz. */
  rootNote: number;
}

/**
 * The chip's reset values: 16-bit data from address 0, 1024-sample loop. No table of the MU2000's own samples
 * exists in the project, so this is the start of the ROM and not a named voice.
 */
export const SWP30_RESET_SAMPLE: Swp30Sample = { address: 0, format: 0, start: 0, loop: 0x400, rootNote: 60 };

/** Pitch register for `semitones` above the sample's own rate, in a host that renders `hostRate` frames a second. */
export function swp30Pitch(semitones: number, hostRate: number): number {
  const octaves = semitones / 12 - Math.log2(hostRate / SWP30_RATE);
  return Math.max(-0x2000, Math.min(0x1fff, Math.round(octaves * 0x400))) & 0x3fff;
}

/** 4.4 attenuation for an amplitude 0-1: the chip plays (1 - low / 32) / 2 ** high. */
export function swp30Attenuation(amplitude: number): number {
  if (amplitude <= 0) return 0xff;
  const a = Math.min(1, amplitude);
  const halvings = Math.floor(-Math.log2(a));
  return Math.min(0xff, halvings * 16 + Math.round((1 - a * 2 ** halvings) * 32));
}

type WriteRegister = (register: number, value: number) => void;

/** Start `channel`: open filters, organ envelope (full level until key-off), both sides of output pair 0. */
export function swp30KeyOn(write: WriteRegister, channel: number, sample: Swp30Sample, pitch: number, amplitude: number): void {
  const base = channel * 0x40;
  const put = (slot: number, value: number) => write(base + slot, value & 0xffff);
  const start = sample.start | (sample.loop === null ? 0x40000000 : 0);
  const loop = sample.loop ?? 0;
  const address = ((sample.format << 30) | sample.address) >>> 0;

  for (const slot of [SWP30_SLOT.FILTER_1_A, SWP30_SLOT.FILTER_2_A, SWP30_SLOT.FILTER_B, SWP30_SLOT.LFO_AMPLITUDE,
    SWP30_SLOT.LFO_PITCH, SWP30_SLOT.IIR_A1_0, SWP30_SLOT.IIR_B1_0, SWP30_SLOT.IIR_A1_1, SWP30_SLOT.IIR_B1_1]) put(slot, 0);
  put(SWP30_SLOT.LEVEL_1, 0xff00);
  put(SWP30_SLOT.LEVEL_2, 0xffff);
  put(SWP30_SLOT.IIR_A0_0, 0x2000);
  put(SWP30_SLOT.IIR_A0_1, 0x2000);
  put(SWP30_SLOT.ATTACK, 0x7f00);
  put(SWP30_SLOT.DECAY_1, 0x7f00);
  put(SWP30_SLOT.DECAY_2, 0x7f00);
  put(SWP30_SLOT.RELEASE_VOLUME, swp30Attenuation(amplitude));
  put(SWP30_SLOT.PITCH, pitch);
  put(SWP30_SLOT.START_H, start >>> 16);
  put(SWP30_SLOT.START_L, start);
  put(SWP30_SLOT.LOOP_H, loop >>> 16);
  put(SWP30_SLOT.LOOP_L, loop);
  put(SWP30_SLOT.ADDRESS_H, address >>> 16);
  put(SWP30_SLOT.ADDRESS_L, address);
  put(SWP30_SLOT.ROUTE_2, 0);
  put(SWP30_SLOT.ROUTE_1, 0);
  put(SWP30_SLOT.ROUTE_0, 1);
  write(SWP30_KEYON_MASK[channel >> 4], 1 << (channel & 15));
  write(SWP30_KEYON, 0);
}

/** Release `channel`; `amplitude` is the one its key-on used. Speed 0x50 reaches silence in about 0.1 s. */
export function swp30KeyOff(write: WriteRegister, channel: number, amplitude: number): void {
  write(channel * 0x40 + SWP30_SLOT.RELEASE_VOLUME, ((0x50 ^ 0x80) << 8) | swp30Attenuation(amplitude));
}
