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
 * - Crash and ride have their own ROMs and stay the same in every bank.
 */
import type { IO808DrumType, IO808Params } from '@engine/io808/IO808Synth';
import type { TR909DrumType, TR909Params } from '@engine/tr909/TR909Synth';
import { fetchFile, loadOnce } from '@engine/audio/loadOnce';

export const TR707_VOICES_SIZE = 0x10000;
const BLOCK = 0x2000;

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
} as const;
export type TR707Voice = keyof typeof TR707_VOICE_SLOTS;

/** Byte addresses of a sound in the voice ROM, in playing order. */
export function slotAddresses(voice: TR707Voice): number[] {
  const { offset, step } = TR707_VOICE_SLOTS[voice];
  return Array.from({ length: BLOCK / step }, (_, i) => offset + i * step);
}

type Recording<T, P> = Partial<Record<TR707Voice, { type: T } & P>>;
export interface TR707SoundBank {
  label: string;
  /** Voice data in public/, written by tools/build-tr707-banks.ts. */
  file: string;
  /** What each sound was recorded from. A voice that is not here keeps the sound of the 707. */
  voices: Recording<IO808DrumType, IO808Params> | Recording<TR909DrumType, TR909Params>;
}

/** The value of the `sound_bank` parameter is the index; 0 is the machine's own ROM. */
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
];

/** The voice ROM of the 707 with the sounds of a bank written over it. */
export function overlayBank(rom: Uint8Array, bank: TR707SoundBank, data: Uint8Array): Uint8Array {
  if (data.length !== TR707_VOICES_SIZE) throw new Error(`${bank.file} has ${data.length} bytes, not ${TR707_VOICES_SIZE}`);
  const image = rom.slice(0, TR707_VOICES_SIZE);
  for (const voice of Object.keys(bank.voices) as TR707Voice[]) {
    for (const at of slotAddresses(voice)) image[at] = data[at];
  }
  return image;
}

const files = new Map<string, Promise<Uint8Array>>();

/** Voice data for bank `index`, made from the voice ROM of the 707. */
export async function loadBankVoices(index: number, rom: Uint8Array): Promise<Uint8Array> {
  const bank = TR707_SOUND_BANKS[index];
  if (!('file' in bank)) return rom.slice(0, TR707_VOICES_SIZE);
  const data = await loadOnce(files, bank.file, async () => new Uint8Array(await (await fetchFile(bank.file)).arrayBuffer()));
  return overlayBank(rom, bank, data);
}
