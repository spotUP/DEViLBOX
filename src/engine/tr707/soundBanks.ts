/**
 * Sound banks of the TR-707: other sample data at the addresses of its voice ROM, so the chip itself does not change.
 *
 * Voice ROM (IC34 + IC35, 64 KB), from wasm/chip-players/mame-wasm/tr707/TR707Synth.cpp:
 * - Address = voice << 13 | counter: eight blocks of 8192 bytes. The counter runs at 25 kHz, so a block lasts 0.328 s.
 * - Bass, Snare, Rimshot / Cowbell and Handclap / Tambourine hold two sounds byte by byte: even addresses the first,
 *   odd addresses the second, 4096 samples each at 12.5 kHz. The toms and the hi-hat hold one sound of 8192 samples.
 * - Unsigned 8 bit, inverted: signal = (128 - byte) / 128. Silence is 0x80.
 * - No end marker. The counter stops at 8192, which addresses the first byte again and holds it: a sound starts with
 *   0x80 and fades to 0x80.
 * - After the ROM each voice has an RC envelope (time constant: bass, toms and handclap 0.22 s, snare and rimshot 0.10 s,
 *   scaled by Decay), its own band-pass, its level and a 15.9 kHz low-pass. Closed and open hi-hat are one sample; the
 *   hat envelope (14 or 185 ms) makes the difference.
 * - Crash (IC19) and ride (IC22) follow at 0x10000 and 0x18000: 32768 samples each at 25 kHz, the upper 6 bits are used.
 */
import type { IO808DrumType, IO808Params } from '@engine/io808/IO808Synth';
import type { TR909DrumType, TR909Params } from '@engine/tr909/TR909Synth';
import { fetchFile, loadOnce } from '@engine/audio/loadOnce';
import { loadROM as loadStoredROM } from '@engine/mame/MAMEROMStore';

export const TR707_VOICES_SIZE = 0x10000;
export const TR707_ROM_SIZE = 0x20000;
const BLOCK = 0x2000, CYMBAL = 0x8000;

/** First byte, distance between samples, and the MIDI note that plays the sound. */
export const TR707_VOICE_SLOTS = {
  bass1: { offset: 0x0000, step: 2, note: 36 },
  bass2: { offset: 0x0001, step: 2, note: 35 },
  snare1: { offset: 0x2000, step: 2, note: 38 },
  snare2: { offset: 0x2001, step: 2, note: 40 },
  lowTom: { offset: 0x4000, step: 1, note: 41 },
  midTom: { offset: 0x6000, step: 1, note: 47 },
  hiTom: { offset: 0x8000, step: 1, note: 50 },
  hiHat: { offset: 0xA000, step: 1, note: 46 },
  rimshot: { offset: 0xC000, step: 2, note: 37 },
  cowbell: { offset: 0xC001, step: 2, note: 56 },
  handclap: { offset: 0xE000, step: 2, note: 39 },
  tambourine: { offset: 0xE001, step: 2, note: 54 },
  crash: { offset: 0x10000, step: 1, note: 49 },
  ride: { offset: 0x18000, step: 1, note: 51 },
} as const;
export type TR707Voice = keyof typeof TR707_VOICE_SLOTS;

/** Byte addresses of a sound in the ROM, in playing order. */
export function slotAddresses(voice: TR707Voice): number[] {
  const { offset, step } = TR707_VOICE_SLOTS[voice];
  const size = offset < TR707_VOICES_SIZE ? BLOCK : CYMBAL;
  return Array.from({ length: size / step }, (_, i) => offset + i * step);
}

type Recording<T, P> = Partial<Record<TR707Voice, { type: T } & P>>;
export interface TR707FileBank {
  label: string;
  /** Voice data in public/, written by tools/build-tr707-banks.ts. */
  file: string;
  /** What each sound was recorded from. A voice that is not here keeps the sound of the 707. */
  voices: Recording<IO808DrumType, IO808Params> | Recording<TR909DrumType, TR909Params> | Recording<string, object>;
  /** To be shown with the bank. */
  credit?: string;
}
/** A bank whose sounds are EPROM images of the user. They are never shipped: without them the 707 sounds play. */
export interface TR707UserBank {
  label: string;
  /** Key of the upload dialog, and the name the files are stored under in this browser. */
  rom: string;
  chipName: string;
  /** Mu-law images the .zip must hold, with their exact sizes. */
  files: Record<string, number>;
  /** The file each sound plays. A voice that is not here keeps the sound of the 707. */
  voices: Partial<Record<TR707Voice, string>>;
}
export type TR707SoundBank = TR707FileBank | TR707UserBank;

const CREDIT_727 = 'The 727 Sample Set was recorded and produced by Kent Williams chaircrusher@gmail.com';
/**
 * The 727 is the 707 with other ROMs: its sounds by the place of their keys. `type` is the recording, <type>-Orig.wav. The
 * hat is one sample with two envelopes, so the long whistle is also the short one.
 */
const LATIN = {
  lowTom: { type: 'Low-Conga' }, midTom: { type: 'Hi-Timbale' }, hiTom: { type: 'Low-Timbale' },
  rimshot: { type: 'Hi-Agogo' }, cowbell: { type: 'Low-Agogo' }, handclap: { type: 'Cabasa' }, tambourine: { type: 'Maracas' },
} satisfies Recording<string, object>;

/**
 * File names and sizes: the stock folders of the Aly James VPROM library. Toms by their measured pitch, the rest by name.
 * Not reachable, because the 707 has no free key: the cabasa of the LinnDrum and the LM-1, the conga of the LinnDrum.
 */
export const TR707_USER_BANKS: readonly TR707UserBank[] = [
  {
    label: 'DMX',
    rom: 'MAMETR707:DMX',
    chipName: 'TR707_DMX',
    files: {
      '21KICK.BIN': 4096, 'SNARE6.BIN': 4096, 'HAT1A.BIN': 4096, 'STOM5.BIN': 4096, 'SFLTOM2.BIN': 4096, 'CLAPS.bin': 2048,
      'RIM.bin': 2048, 'SHAKER.bin': 2048, 'TAMB.bin': 2048, 'CRASH.bin': 16384, 'RIDE.bin': 16384,
    },
    voices: {
      bass1: '21KICK.BIN', bass2: '21KICK.BIN', snare1: 'SNARE6.BIN', snare2: 'SNARE6.BIN',
      lowTom: 'SFLTOM2.BIN', midTom: 'STOM5.BIN', hiTom: 'STOM5.BIN', hiHat: 'HAT1A.BIN', rimshot: 'RIM.bin',
      cowbell: 'SHAKER.bin', handclap: 'CLAPS.bin', tambourine: 'TAMB.bin', crash: 'CRASH.bin', ride: 'RIDE.bin',
    },
  },
  {
    label: 'LinnDrum',
    rom: 'MAMETR707:LINNDRUM',
    chipName: 'TR707_LINNDRUM',
    files: {
      'bass1.bin': 4096, 'snare.bin': 4096, 'sstk1.bin': 4096, 'tom1.bin': 8192, 'tom6.bin': 8192, 'tom7.bin': 8192,
      'hihat.bin': 16384, 'cowbel.bin': 4096, 'clap.bin': 4096, 'tamb.bin': 4096, 'crash.bin': 32768, 'ride.bin': 32768,
    },
    voices: {
      bass1: 'bass1.bin', bass2: 'bass1.bin', snare1: 'snare.bin', snare2: 'snare.bin',
      lowTom: 'tom7.bin', midTom: 'tom6.bin', hiTom: 'tom1.bin', hiHat: 'hihat.bin', rimshot: 'sstk1.bin',
      cowbell: 'cowbel.bin', handclap: 'clap.bin', tambourine: 'tamb.bin', crash: 'crash.bin', ride: 'ride.bin',
    },
  },
  {
    label: 'LM-1',
    rom: 'MAMETR707:LM1',
    chipName: 'TR707_LM1',
    files: {
      'bas12.bin': 4096, 'sn12.bin': 4096, 'tom12.bin': 4096, 'cga12.bin': 4096, 'hat12.bin': 4096, 'rim.bin': 2048,
      'cow.bin': 2048, 'clp12.bin': 4096, 'tmb12.bin': 4096,
    },
    voices: {
      bass1: 'bas12.bin', bass2: 'bas12.bin', snare1: 'sn12.bin', snare2: 'sn12.bin',
      lowTom: 'tom12.bin', midTom: 'tom12.bin', hiTom: 'cga12.bin', hiHat: 'hat12.bin', rimshot: 'rim.bin',
      cowbell: 'cow.bin', handclap: 'clp12.bin', tambourine: 'tmb12.bin',
    },
  },
];

/** The value of the `sound_bank` parameter is the index, saved in songs: add new banks at the end. 0 is the machine's own ROM. */
export const TR707_SOUND_BANKS: readonly [{ label: string }, ...TR707SoundBank[]] = [
  { label: 'TR-707' },
  {
    label: 'Our TR-808',
    file: '/tr707/bank-808.raw',
    voices: {
      bass1: { type: 'kick' }, bass2: { type: 'kick', tone: 90, decay: 20 },
      snare1: { type: 'snare' }, snare2: { type: 'snare', tone: 80, snappy: 90 },
      lowTom: { type: 'tomLow' }, midTom: { type: 'tomMid' }, hiTom: { type: 'tomHigh' },
      hiHat: { type: 'openHat' }, rimshot: { type: 'rimshot' }, cowbell: { type: 'cowbell' }, handclap: { type: 'clap' },
    } satisfies Recording<IO808DrumType, IO808Params>,
  },
  {
    label: 'Our TR-909',
    file: '/tr707/bank-909.raw',
    voices: {
      bass1: { type: 'kick' }, bass2: { type: 'kick', tune: 80, decay: 20, attack: 90 },
      snare1: { type: 'snare' }, snare2: { type: 'snare', tune: 80, tone: 80, snappy: 90 },
      lowTom: { type: 'tomLow' }, midTom: { type: 'tomMid' }, hiTom: { type: 'tomHigh' },
      hiHat: { type: 'openHat' }, rimshot: { type: 'rimshot' }, handclap: { type: 'clap' },
    } satisfies Recording<TR909DrumType, TR909Params>,
  },
  {
    label: 'TR-727',
    file: '/tr707/bank-727.raw',
    credit: CREDIT_727,
    voices: {
      ...LATIN,
      bass1: { type: 'Hi-Bongo' }, bass2: { type: 'Low-Bongo' }, snare1: { type: 'Hi-Conga-Mute' }, snare2: { type: 'Hi-Conga-Open' },
      hiHat: { type: 'Long-Whistle' }, crash: { type: 'Quijada' }, ride: { type: 'Star-Chime' },
    } satisfies Recording<string, object>,
  },
  // Drums and cymbals of the 707 with the hand percussion of the 727: our own choice of sounds
  { label: 'TR-707 + 727', file: '/tr707/bank-727.raw', credit: CREDIT_727, voices: LATIN },
  ...TR707_USER_BANKS,
];

/** Decoded user ROMs of this session, by ROM key: every TR-707 shares them, also when they could not be saved. */
const userBanks = new Map<string, Uint8Array>();

/** Bytes a bank's data must have: the cymbals lie behind the voices. */
const bankSize = (bank: TR707SoundBank): number => ('crash' in bank.voices || 'ride' in bank.voices ? TR707_ROM_SIZE : TR707_VOICES_SIZE);

/** The ROM of the 707 with the sounds of a bank written over it. */
export function overlayBank(rom: Uint8Array, bank: TR707SoundBank, data: Uint8Array): Uint8Array {
  const from = 'file' in bank ? bank.file : bank.rom;
  if (data.length < bankSize(bank)) throw new Error(`${from} has ${data.length} bytes, not ${bankSize(bank)}`);
  const image = rom.slice();
  for (const voice of Object.keys(bank.voices) as TR707Voice[]) {
    for (const at of slotAddresses(voice)) image[at] = data[at];
  }
  return image;
}

/** Address of each file in the stored image of a user bank: one after the other. */
export function romFileOffsets(bank: TR707UserBank): Record<string, number> {
  let next = 0;
  return Object.fromEntries(Object.entries(bank.files).map(([name, size]) => [name, (next += size) - size]));
}

/**
 * Mu-law byte of a drum EPROM as a signal of -1 to 1: bit 7 set is positive, bits 6-4 the segment, bits 3-0 the step, not
 * inverted as in telephone G.711. Measured on the stock kits of the Aly James VPROM library: only this reading makes every
 * tuned sound smooth and lets it die away to zero.
 */
export function decodeMuLaw(byte: number): number {
  const size = ((((byte & 15) * 2 + 33) << ((byte >> 4) & 7)) - 33) / 8031;
  return byte & 128 ? size : -size;
}

/**
 * The files of a user bank in the layout of the 707's ROM. No source states the clock of these EPROMs, so none is claimed:
 * every sound runs on the 707's own 25 kHz clock, and in the 12.5 kHz slots two samples are averaged into one. A sound that
 * is longer than its slot fades out over the last 40 ms.
 */
export function buildUserBank(bank: TR707UserBank, stored: Uint8Array): Uint8Array {
  const offsets = romFileOffsets(bank);
  const data = new Uint8Array(TR707_ROM_SIZE).fill(0x80);
  for (const [voice, name] of Object.entries(bank.voices) as [TR707Voice, string][]) {
    const signal = Array.from(stored.subarray(offsets[name], offsets[name] + bank.files[name]), decodeMuLaw);
    const { step } = TR707_VOICE_SLOTS[voice];
    const addresses = slotAddresses(voice);
    const count = addresses.length, used = Math.min(count, signal.length / step);
    const fade = signal.length / step > count ? 1000 / step : 0;
    // The first byte stays silent: the counter rests on it after the sound
    for (let i = 1; i < used; i++) {
      const value = step === 2 ? (signal[2 * i] + signal[2 * i + 1]) / 2 : signal[i];
      data[addresses[i]] = 128 - Math.round(value * Math.min(1, fade ? (count - 1 - i) / fade : 1) * 127);
    }
  }
  return data;
}

export const userBankOf = (rom: string): TR707UserBank | undefined => TR707_USER_BANKS.find((bank) => bank.rom === rom);

/** Take the ROM files the user loaded for a bank, in the layout of romFileOffsets. */
export function setUserBankROM(rom: string, stored: Uint8Array): void {
  const bank = userBankOf(rom);
  if (!bank) throw new Error(`${rom} is not a sound bank of the TR-707`);
  userBanks.set(rom, buildUserBank(bank, stored));
}

const files = new Map<string, Promise<Uint8Array>>();

/** The ROM for bank `index`, made from the ROM of the 707. Null when the user has not loaded the ROM files of the bank. */
export async function loadBankROM(index: number, rom: Uint8Array): Promise<Uint8Array | null> {
  const bank = TR707_SOUND_BANKS[index];
  if ('file' in bank) {
    const data = await loadOnce(files, bank.file, async () => new Uint8Array(await (await fetchFile(bank.file)).arrayBuffer()));
    return overlayBank(rom, bank, data);
  }
  if (!('rom' in bank)) return rom.slice();
  if (!userBanks.has(bank.rom)) {
    const stored = await loadStoredROM(bank.chipName);
    if (!stored) return null;
    if (!userBanks.has(bank.rom)) setUserBankROM(bank.rom, stored);
  }
  return overlayBank(rom, bank, userBanks.get(bank.rom)!);
}
