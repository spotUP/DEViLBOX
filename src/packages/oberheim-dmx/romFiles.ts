/**
 * romFiles.ts - the user's own ROM files of a DMX: recognised, put together to the image the engine takes, and kept in this
 * browser. Nothing of them is part of the app. Files and checksums: MAME src/mame/oberheim/dmx.cpp (ROM_START(obdmx)).
 */
import { loadROM } from '@engine/mame/MAMEROMStore';

export const ROM_KEY = 'oberheim-dmx';

/** The image: 0x2000 firmware, seven sample ROMs of 0x1000, 0x8000 cymbal. A part that is all zero is not there. */
export const FIRMWARE_SIZE = 0x2000, IMAGE_SIZE = 0x11000;

/** `sha1` finds a file whatever it is called; else its name and exact size do (another dump, the user's own sounds) */
export interface DmxRomFile { name: string; sha1?: string; size: number; offset: number }
const file = (name: string, sha1: string, offset: number): DmxRomFile => ({ name, sha1, size: 0x1000, offset });

/** Newest first: the first complete one is used. The debug firmware has one ROM, its other socket reads 0xff. */
export const FIRMWARES: ReadonlyArray<readonly DmxRomFile[]> = [
  [file('dmx_f0.u18', '74faf9c056c7e3eb89ed7657d8b64b1d3fe0ec22', 0), file('dmx_f1.u17', '74e7ae87cdcf9442cf76b696970c0efe52a30262', 0x1000)],
  [file('dmx_b0.u18', '29448b60d7f864b0a9df2a786b877feb7b019c05', 0), file('dmx_b1.u17', 'fffe4e6592dc586c0a0f03bed18308df38b991da', 0x1000)],
  [file('dmx_dbg.u18', '99a64b92f1520aaf2e7117b2fc75bdbd847f3a7f', 0)],
];

const CYMBAL = 0x9000;
export const SAMPLE_FILES: readonly DmxRomFile[] = [
  file('21kick.u7', '83b0e61e42c9d277f205f4ff5dfcb796c05084b8', 0x2000),
  file('snare6.u7', 'f65dcae905e0f7db9bf9324153ddd16a33dbdc8b', 0x3000),
  file('hat1a.u7', 'e97d65bfb2d98cbf463a92d12e2ab91938757d37', 0x4000),
  file('stom5.u7', '61a14da4d96db12b040ab9529208b165212b3693', 0x5000),
  file('sfltom2.u7', 'a85e72a9f87838c26538e5873f6938e51a517c90', 0x6000),
  file('stik.u7', '5648674854a8db80656bf729c4f353b75d101d7b', 0x7000),
  file('shake6.u7', 'd41c3357d486c398f882774130789c9756dfb9af', 0x8000),
  file('crash1.u12', '98702946e80892eb834433268164404fab3b0e28', CYMBAL),
  file('crash2.u11', '59c0af6c46c04ccd0eff90070de4fe08c5a47b42', CYMBAL + 0x1000),
  file('crash3.u10', 'baffb30659bb628d4fd9a382dc851683aad92b88', CYMBAL + 0x2000),
  file('crash4.u9', 'fe9f906f38ad9354d043794d6c22d07c78672261', CYMBAL + 0x3000),
  file('ride2a1.u8', '5f4681979c6339ff1c38dc90257d14a0a7516c52', CYMBAL + 0x4000),
  file('ride2a2.u7', '5e008c76f949a6357c1160e00d43631585702d45', CYMBAL + 0x5000),
  file('ride2a3.u6', '8abc2c6769bd315c489969486de02b567348ea94', CYMBAL + 0x6000),
  file('ride2a4.u5', '46e5f70da82f8845dd820cbcf942bd0e7e328d56', CYMBAL + 0x7000),
];

/**
 * The names the DMX bank of the TR-707 (engine/tr707/soundBanks) takes, so that one set serves both. There each sound is a
 * file: a ROM with two sounds is cut in half, the sound of the third variation first (voice_card.h clock()). No checksums
 * of that set are known here, so these go by name and size.
 */
const BANK_FILES: readonly DmxRomFile[] = [
  { name: '21kick.bin', size: 0x1000, offset: 0x2000 }, { name: 'snare6.bin', size: 0x1000, offset: 0x3000 },
  { name: 'hat1a.bin', size: 0x1000, offset: 0x4000 }, { name: 'stom5.bin', size: 0x1000, offset: 0x5000 }, { name: 'sfltom2.bin', size: 0x1000, offset: 0x6000 },
  { name: 'rim.bin', size: 0x800, offset: 0x7000 }, { name: 'tamb.bin', size: 0x800, offset: 0x7800 },
  { name: 'claps.bin', size: 0x800, offset: 0x8000 }, { name: 'shaker.bin', size: 0x800, offset: 0x8800 },
  { name: 'crash.bin', size: 0x4000, offset: CYMBAL }, { name: 'ride.bin', size: 0x4000, offset: CYMBAL + 0x4000 },
];

const holds = (image: Uint8Array | null | undefined, from: number, size: number): boolean => !!image && image.subarray(from, from + size).some((b) => b !== 0);
export const hasFirmware = (image: Uint8Array | null | undefined): boolean => holds(image, 0, FIRMWARE_SIZE);
const missingFrom = (image: Uint8Array): DmxRomFile[] => SAMPLE_FILES.filter((f) => !holds(image, f.offset, f.size));
export const hasSamples = (image: Uint8Array | null | undefined): boolean => image?.length === IMAGE_SIZE && missingFrom(image).length === 0;

const sha1 = async (data: Uint8Array): Promise<string> =>
  Array.from(new Uint8Array(await crypto.subtle.digest('SHA-1', data as BufferSource)), (b) => b.toString(16).padStart(2, '0')).join('');

/**
 * The image from an uploaded .zip or a single ROM file, laid over the one that is stored: a firmware can come later than
 * the sounds. Throws with the names of what is missing when the sounds are not complete.
 */
export async function readDmxRoms(fileName: string, bytes: ArrayBuffer, stored?: Uint8Array | null): Promise<Uint8Array> {
  let given: Array<{ name: string; data: Uint8Array }> = [{ name: fileName, data: new Uint8Array(bytes) }];
  if (fileName.toLowerCase().endsWith('.zip')) {
    const zip = await (await import('jszip')).default.loadAsync(bytes);
    given = await Promise.all(Object.values(zip.files).filter((f) => !f.dir).map(async (f) => ({ name: f.name, data: await f.async('uint8array') })));
  }
  const known = await Promise.all(given.map(async ({ name, data }) => ({
    name: name.split('/').at(-1)!.toLowerCase(), data, sha1: data.length === 0x1000 ? await sha1(data) : '',
  })));
  const find = (f: DmxRomFile): Uint8Array | undefined =>
    (known.find((g) => f.sha1 && g.sha1 === f.sha1) ?? known.find((g) => g.name === f.name && g.data.length === f.size))?.data;

  const image = new Uint8Array(IMAGE_SIZE);
  if (stored?.length === IMAGE_SIZE) image.set(stored);
  let found = 0;
  const firmware = FIRMWARES.find((files) => files.every(find));
  if (firmware) {
    image.fill(0xff, 0, FIRMWARE_SIZE);
    for (const f of firmware) image.set(find(f)!, f.offset);
    found++;
  }
  // The bank's files first: a ROM known by its checksum wins
  for (const f of [...BANK_FILES, ...SAMPLE_FILES]) {
    const data = find(f);
    if (data) { image.set(data, f.offset); found++; }
  }
  if (found === 0) throw new Error(`${fileName} holds no ROM file of the DMX`);
  const missing = missingFrom(image);
  if (missing.length > 0) throw new Error(`Still missing: ${missing.map((f) => f.name).join(', ')} (4096 bytes each)`);
  return image;
}

/** What the core's upload dialog asks for and hands the file to (SynthPackage.rom) */
export const DMX_ROM = {
  key: ROM_KEY,
  files: `One .zip with ${SAMPLE_FILES.map((f) => f.name).join(', ')}, and for its own sequencer and display ${FIRMWARES[0].map((f) => f.name).join(' and ')}`,
  note: 'The DMX is silent until you load the sample ROMs of your own unit. Each file has 4096 bytes and is known by its checksum or its name. The files stay in this browser and are not saved in the song.',
  read: async (fileName: string, bytes: ArrayBuffer): Promise<Uint8Array> => readDmxRoms(fileName, bytes, await loadROM(ROM_KEY).catch(() => null)),
};
