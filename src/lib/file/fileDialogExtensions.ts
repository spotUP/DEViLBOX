/** Every extension the app opens: one list for the drop route, the file dialog and the native picker. */
import { getFormatExtensions } from '@/lib/import/FormatRegistry';
import { UADE_EXTENSIONS } from '@/lib/import/uadeExtensions';
import { isSpeedySystemFormat } from '@lib/import/formats/SpeedySystemParser';
import { presetFileExtensions } from '@/lib/presetImport';

export const PROJECT_JSON_EXTENSIONS = ['.json', '.dbox'];

export const FILE_DIALOG_EXTENSIONS = [...new Set([
  ...PROJECT_JSON_EXTENSIONS, '.dbx', '.xml', '.mid', '.midi', '.dbpat',
  // DEViLBOX instruments, SunVox patches and projects, Behringer TD-3 patterns
  '.dbi', '.sunsynth', '.sunvox', '.sqs', '.seq',
  // Audio samples
  '.wav', '.mp3', '.ogg', '.flac', '.aiff', '.aif', '.m4a', '.iff', '.8svx',
  // Synth preset files (DX7 / CZ SysEx, ...)
  ...presetFileExtensions(),
  ...getFormatExtensions(),
  ...[...UADE_EXTENSIONS].map((e) => `.${e}`),
])];

/** The same list for showOpenFilePicker, which throws on an extension with other characters or over 16 long. */
export const NATIVE_PICKER_EXTENSIONS = FILE_DIALOG_EXTENSIONS.filter((e) => /^\.[a-z0-9+.]{0,14}[a-z0-9+]$/i.test(e));

// Sonix instrument (.instr / .ss) and tech-routine (.tech: FORM/MIDI/SampledSound/
// Synthesis) files are companions of a .smus/.snx/.tiny song, never standalone modules.
// Loading them as a song fails (UADE "could not play: MIDI.tech"); they still travel
// as companions so the Sonix WASM memfs can resolve them.
export function isCompanionOnly(filename: string): boolean {
  return /\.(instr|ss|tech)$/i.test(filename);
}

/** .ss is also the Speedy System song extension, so the content decides which one a file is. */
export async function isCompanionFile(file: File): Promise<boolean> {
  if (!isCompanionOnly(file.name)) return false;
  return !(/\.ss$/i.test(file.name) && isSpeedySystemFormat(await file.slice(0, 0x200).arrayBuffer())); // the check reads 272 bytes
}
