/**
 * What kind of file the user chose, before anything runs.
 *
 * The rules are upstream's own: the sizes and the place of the program blocks from virusLib/romfile.cpp
 * (ROMFile::readChunks), the model from the version text as virusLib/romloader.cpp reads it (ROMLoader::detectModel).
 * Nothing is guessed: a file that fails a rule is turned away with the rule it failed.
 */

export type VirusModel = 'A' | 'B' | 'C';

export type RomReport =
  | { ok: true; model: VirusModel; version: string; hasSounds: boolean; message: string }
  | { ok: false; message: string };

/** ROMFile::getRomSizeModelABC */
export const ROM_SIZE = 512 * 1024;
const FIRST_BLOCK = 0x18000;
const BLOCK_STEP = 0x8000;
const SIGNATURE = '(C)ACCESS [';

const text = (bytes: Uint8Array, from: number, to: number): string => String.fromCharCode(...bytes.subarray(from, to));
const count = (n: number): string => n.toLocaleString('en-US');

const find = (bytes: Uint8Array, needle: string, from = 0): number => {
  outer: for (let i = from; i + needle.length <= bytes.length; i++) {
    for (let k = 0; k < needle.length; k++) if (bytes[i + k] !== needle.charCodeAt(k)) continue outer;
    return i;
  }
  return -1;
};

/** ROMLoader::detectModel: the text in the second pair of brackets after "(C)ACCESS [", without its last letter */
const versionOf = (bytes: Uint8Array): string | null => {
  const key = find(bytes, SIGNATURE);
  if (key < 0) return null;
  const open = bytes.indexOf(0x5b, key + SIGNATURE.length + 1);
  if (open < 0) return null;
  const close = bytes.indexOf(0x5d, open + 1);
  if (close < 0) return null;
  return text(bytes, open + 1, close);
};

const modelOf = (version: string): VirusModel | null => {
  // upstream compares the text without its last letter
  const v = version.slice(0, -1).toLowerCase();
  const starts = (k: string) => v.startsWith(k);
  if (starts('vb') || starts('vcl') || starts('vrt')) return 'B';
  if (starts('vc') || starts('vr_6')) return 'C';
  if (starts('vr')) return 'B';
  if (starts('v2')) return 'A';
  return null;
};

/** ROMFile::readChunks for the A, B and C: the reason the program blocks cannot be read, or null */
const blockFault = (bytes: Uint8Array): string | null => {
  let last = 4;
  for (let i = 0; i <= last; i++) {
    const at = FIRST_BLOCK + i * BLOCK_STEP;
    if (at + 3 > bytes.length) return `program block ${i + 1} would start past the end of the file`;
    const id = bytes[at];
    // Virus A and old Virus B systems have one block less
    if (i === 0 && id === 3) last = 3;
    if (id !== last - i) return `program block ${i + 1} at byte ${count(at)} is marked ${id}, a ROM has ${last - i} there`;
    const words = (((bytes[at + 1] - 1) << 8) | bytes[at + 2]) & 0xffff;
    if (at + 3 + words * 3 > bytes.length) return `program block ${i + 1} says it is ${count(words)} words long, which runs past the end of the file`;
    if (i === 0 && words < 3) return 'the first program block is empty';
    if (i === 0) {
      const word = (k: number) => (bytes[at + 3 + k * 3] << 16) | (bytes[at + 4 + k * 3] << 8) | bytes[at + 5 + k * 3];
      if (word(0) === 0 || word(0) + 2 > words) return `the boot program in the first block says it is ${count(word(0))} words long, the block holds ${count(words)}`;
    }
  }
  return null;
};

export function checkRom(bytes: Uint8Array, fileName: string): RomReport {
  const size = bytes.length;
  const no = (message: string): RomReport => ({ ok: false, message });

  if (size === 0) return no('The file is empty.');
  if (text(bytes, 0, 2) === 'PK') return no('This is a zip archive. Unpack it and choose the .bin file inside.');
  if (text(bytes, 0, 4) === 'MThd' || /\.mid$/i.test(fileName)) {
    return no('This is a MIDI file, probably a system update for the Virus. This page needs the ROM itself: a .bin file of 524,288 bytes.');
  }
  if (size === 1024 * 1024 || (size >= 6 * 1024 * 1024 && size <= 9 * 1024 * 1024)) {
    return no(`This file has the size of Virus TI or Snow firmware (${count(size)} bytes). This page measures the Virus A, B and C only: the TI has two processors and is the last step of the plan.`);
  }

  const version = versionOf(bytes);
  if (size !== ROM_SIZE && size !== ROM_SIZE / 2) {
    if (version && size < ROM_SIZE) {
      return no(`The file is cut off: it has ${count(size)} bytes and a Virus A, B or C ROM has 524,288. It does carry the Access mark (${version}), so the copy or the download was not complete.`);
    }
    if (size < ROM_SIZE) return no(`The file has ${count(size)} bytes. A Virus A, B or C ROM has 524,288, and this file does not carry the Access mark either.`);
    return no(`The file has ${count(size)} bytes. A Virus A, B or C ROM has 524,288.`);
  }
  if (!version) return no('The file has the size of a Virus ROM but does not carry the Access mark "(C)ACCESS [". It is the ROM of another machine, or not a ROM.');

  const model = modelOf(version);
  if (!model) return no(`The file carries the Access mark, but its version "${version}" is none this page knows as a Virus A, B or C.`);

  const fault = blockFault(bytes);
  if (fault) return no(`This looks like a Virus ${model} ROM (${version}), but it is damaged: ${fault}.`);

  const hasSounds = size === ROM_SIZE;
  return {
    ok: true,
    model,
    version,
    hasSounds,
    message: hasSounds
      ? `Virus ${model} ROM, version ${version}.`
      : `Virus ${model} ROM, version ${version}, without the sounds (262,144 bytes). The firmware runs, but the chord may stay silent.`,
  };
}

/** virusLib::DeviceModel */
export const MODEL_NUMBER: Record<VirusModel, number> = { A: 0, B: 1, C: 2 };
