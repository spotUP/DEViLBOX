/** The ROMs of the lemus machines: the user's own dumps, kept in this browser (MAMEROMStore), never fetched. */
import type { ChipROMConfig } from '@engine/mame/MAMEROMLoader';
import { LEMUS_MACHINES, type LemusMachine } from './lemusMachines';

/** Where the store keeps it */
export const lemusRomKey = (machine: LemusMachine): string => `lemus-${machine.id}`;

const machines: ReadonlyArray<[string, LemusMachine]> = Object.entries(LEMUS_MACHINES);

/** Rows for the ROM loader and the upload dialog, by synth type */
export const LEMUS_ROM_CONFIGS: Record<string, ChipROMConfig> = Object.fromEntries(machines.flatMap(([type, machine]) => (machine.rom ? [[type, {
  chipName: lemusRomKey(machine),
  basePath: '',
  exact: true,
  files: [{ name: machine.rom.file, offset: 0, size: machine.rom.size, sha1: machine.rom.sha1, required: true }],
}]] : [])));

export const LEMUS_ROM_DIALOGS = Object.fromEntries(machines.flatMap(([type, machine]) => (machine.rom ? [[type, {
  name: `The CPU ROM of the ${machine.label}`,
  romConfig: { requiredZip: `${machine.rom.file} (${machine.rom.size} bytes), as it is or in a .zip`, bankCount: 1 },
  note: `${machine.rom.missing} The file stays in this browser and is not saved in the song.`,
  optional: true,
}]] : [])));
