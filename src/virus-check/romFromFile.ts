/**
 * The ROM in the file the user chose: the file itself, or the one inside a zip (owner 2027-01-01: "I can't upload
 * the roms as zips"). Unpacked in this browser. Which file of a zip is the ROM is decided by checkRom's rules.
 */
import { checkRom, type RomReport } from './romCheck';

export interface ChosenRom { name: string; bytes: Uint8Array; rom: RomReport }

export async function romFromFile(fileName: string, bytes: Uint8Array): Promise<ChosenRom> {
  if (bytes[0] !== 0x50 || bytes[1] !== 0x4b) return { name: fileName, bytes, rom: checkRom(bytes, fileName) };
  const no = (message: string): ChosenRom => ({ name: fileName, bytes, rom: { ok: false, message } });

  const { default: JSZip } = await import('jszip');
  const turnedAway: Array<{ name: string; message: string; size: number }> = [];
  try {
    const zip = await JSZip.loadAsync(bytes);
    for (const entry of Object.values(zip.files)) {
      const name = entry.name.split('/').pop() ?? entry.name;
      // What a Mac adds to a zip beside the files
      if (entry.dir || name.startsWith('.') || entry.name.startsWith('__MACOSX/')) continue;
      const inside = await entry.async('uint8array');
      const rom = checkRom(inside, name);
      if (rom.ok) return { name: `${fileName}: ${name}`, bytes: inside, rom };
      turnedAway.push({ name, message: rom.message, size: inside.length });
    }
  } catch (error) {
    const why = error instanceof Error ? error.message : String(error);
    return no(/encrypted/i.test(why) ? 'This zip has a password. Unpack it and choose the .bin file inside.' : `This zip could not be opened: ${why}`);
  }
  if (turnedAway.length === 0) return no('This zip holds no files.');
  // The largest file is the likeliest ROM: its fault is the one worth reading
  const likeliest = turnedAway.reduce((a, b) => (b.size > a.size ? b : a));
  return no(`No Virus A, B or C ROM in this zip (${turnedAway.length} ${turnedAway.length === 1 ? 'file' : 'files'}). ${likeliest.name}: ${likeliest.message}`);
}
