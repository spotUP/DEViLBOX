/**
 * ROM Upload Dialog Store
 * Manages state for the ROM upload dialog that appears when a ROM-dependent
 * MAME synth fails to auto-load its ROMs from /public/roms/.
 */

import { create } from 'zustand';
import { CHIP_SYNTH_DEFS } from '../constants/chipParameters';
import { LEMUS_ROM_DIALOGS } from '../engine/lemus/lemusRom';
import { SynthRegistry } from '../engine/registry/SynthRegistry';
import { TR707_USER_BANKS } from '../engine/tr707/soundBanks';

export interface RomRequest {
  instrumentId: number;
  synthType: string;
  chipName: string;
  requiredZip: string;
  bankCount: number;
  /** Shown in place of the text about a silent synth and /public/roms/. */
  note?: string;
  /** The synth plays without it */
  optional?: boolean;
}

interface RomDialogStore {
  pendingRomRequest: RomRequest | null;
  showRomDialog: (request: RomRequest) => void;
  dismissRomDialog: () => void;
}

export const useRomDialogStore = create<RomDialogStore>((set) => ({
  pendingRomRequest: null,

  showRomDialog: (request) => {
    set({ pendingRomRequest: request });
  },

  dismissRomDialog: () => {
    set({ pendingRomRequest: null });
  },
}));

/** Synths outside CHIP_SYNTH_DEFS that need a ROM, and sound banks made from the user's ROM files. */
const OTHER_ROM_SYNTHS: Record<string, { name: string; romConfig: { requiredZip: string; bankCount: number }; note?: string; optional?: boolean }> = {
  ...LEMUS_ROM_DIALOGS,
  DX7: { name: 'DX7', romConfig: { requiredZip: 'DX7 firmware ROM (.bin, 16384 bytes)', bankCount: 1 } },
  ...Object.fromEntries(TR707_USER_BANKS.map((bank) => [bank.rom, {
    name: `The ${bank.label} bank of the TR-707`,
    romConfig: { requiredZip: `One .zip with ${Object.keys(bank.files).join(', ')}`, bankCount: 1 },
    note: 'Until you load your own ROM files, this bank plays the sounds of the TR-707. The files stay in this browser and are not saved in the song.',
  }])),
};

/**
 * Open the ROM upload dialog for an instrument whose chip could not load its ROM.
 * The one path for song preload (ToneEngine) and for a synth reporting a missing ROM
 * (MAMEBaseSynth._updateRomStatus, DX7Synth). Returns false when the synth type has no romConfig.
 */
export function showRomDialogForInstrument(instrumentId: number, synthType: string): boolean {
  const synthPackage = SynthRegistry.packageOf(synthType);
  const other = synthPackage?.rom
    ? { name: synthPackage.name, romConfig: { requiredZip: synthPackage.rom.files, bankCount: 1 }, note: synthPackage.rom.note, optional: synthPackage.rom.optional ?? false }
    : OTHER_ROM_SYNTHS[synthType];
  const chipDef = CHIP_SYNTH_DEFS[synthType] ?? other;
  if (!chipDef?.romConfig) return false;
  // A held chord or a running pattern must not stack requests: one is already waiting for this instrument.
  if (useRomDialogStore.getState().pendingRomRequest?.instrumentId === instrumentId) return true;
  useRomDialogStore.getState().showRomDialog({
    instrumentId,
    synthType,
    chipName: chipDef.name,
    requiredZip: chipDef.romConfig.requiredZip,
    bankCount: chipDef.romConfig.bankCount,
    note: other?.note,
    optional: other?.optional,
  });
  return true;
}
