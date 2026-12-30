/**
 * ROM Upload Dialog Store
 * Manages state for the ROM upload dialog that appears when a ROM-dependent
 * MAME synth fails to auto-load its ROMs from /public/roms/.
 */

import { create } from 'zustand';
import { getInstrumentStoreRefOrNull } from './storeAccess';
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

/**
 * Why the dialog is asked for (owner 2026-12-30: it came up at startup over the Load Project dialog, and for the
 * DX7 while another synth was on screen).
 *  - 'loaded': a song or a synth found its ROM missing while loading. Opens nothing; the instrument is noted.
 *  - 'played': a note was played on the instrument. Opens when it is the current instrument or its editor is on
 *              screen: the user plays that one; a running song plays all of them.
 *  - 'opened': the instrument's editor was opened.
 *  - 'asked':  the user pressed a "Load ROM" button. Opens always, also after Skip.
 */
export type RomAskReason = 'loaded' | 'played' | 'opened' | 'asked';

interface RomDialogStore {
  pendingRomRequest: RomRequest | null;
  /** Instruments whose ROM was found missing, by id, with their synth type. */
  missingRoms: Record<number, string>;
  /** Synth types the user pressed Skip for; kept until the page is left, never saved. */
  skippedThisSession: Record<string, true>;
  /** The instrument whose editor is on screen. */
  openInstrumentId: number | null;
  showRomDialog: (request: RomRequest) => void;
  /** Close the dialog. `skipped`: the user closed it without a ROM, so playing and opening do not ask again. */
  dismissRomDialog: (skipped?: boolean) => void;
  /** The ROM of an instrument is there now. */
  romArrived: (instrumentId: number) => void;
}

export const useRomDialogStore = create<RomDialogStore>((set) => ({
  pendingRomRequest: null,
  missingRoms: {},
  skippedThisSession: {},
  openInstrumentId: null,

  showRomDialog: (request) => {
    set({ pendingRomRequest: request });
  },

  dismissRomDialog: (skipped = false) => {
    set((state) => ({
      pendingRomRequest: null,
      skippedThisSession: skipped && state.pendingRomRequest
        ? { ...state.skippedThisSession, [state.pendingRomRequest.synthType]: true }
        : state.skippedThisSession,
    }));
  },

  romArrived: (instrumentId) => {
    set((state) => {
      const synthType = state.missingRoms[instrumentId];
      if (synthType === undefined) return state;
      const missingRoms = { ...state.missingRoms };
      delete missingRoms[instrumentId];
      const skippedThisSession = { ...state.skippedThisSession };
      delete skippedThisSession[synthType];
      return { missingRoms, skippedThisSession };
    });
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

/** What the dialog says for a synth type; null when the type needs no ROM. */
export function romRequestOf(instrumentId: number, synthType: string): RomRequest | null {
  const synthPackage = SynthRegistry.packageOf(synthType);
  const other = synthPackage?.rom
    ? { name: synthPackage.name, romConfig: { requiredZip: synthPackage.rom.files, bankCount: 1 }, note: synthPackage.rom.note, optional: synthPackage.rom.optional ?? false }
    : OTHER_ROM_SYNTHS[synthType];
  const chipDef = CHIP_SYNTH_DEFS[synthType] ?? other;
  if (!chipDef?.romConfig) return null;
  return {
    instrumentId,
    synthType,
    chipName: chipDef.name,
    requiredZip: chipDef.romConfig.requiredZip,
    bankCount: chipDef.romConfig.bankCount,
    note: other?.note,
    optional: other?.optional,
  };
}

/**
 * Ask for the ROM of an instrument whose chip could not load it. The one path for song preload (ToneEngine), a
 * synth reporting a missing ROM (MAMEBaseSynth, DX7Synth and the others), a played note, an opened editor and the
 * "Load ROM" buttons. Whether the dialog opens depends on `reason` (RomAskReason). Returns false when the synth
 * type has no romConfig.
 */
export function showRomDialogForInstrument(instrumentId: number, synthType: string, reason: RomAskReason): boolean {
  const request = romRequestOf(instrumentId, synthType);
  if (!request) return false;
  const state = useRomDialogStore.getState();
  if (reason !== 'asked' && state.missingRoms[instrumentId] !== synthType) {
    useRomDialogStore.setState({ missingRoms: { ...state.missingRoms, [instrumentId]: synthType } });
  }
  // Found missing while loading: no dialog, unless that instrument's editor is the one on screen.
  if (reason === 'loaded' && state.openInstrumentId !== instrumentId) return true;
  if (reason !== 'asked' && state.skippedThisSession[synthType]) return true;
  // A held chord or a running pattern must not stack requests: one is already waiting for this instrument.
  if (state.pendingRomRequest?.instrumentId === instrumentId) return true;
  // A song plays every instrument; the user plays the current one. A note on another instrument (a pattern
  // running while a different synth is on screen) opens nothing.
  if (reason === 'played' && state.openInstrumentId !== instrumentId) {
    const current = (getInstrumentStoreRefOrNull()?.getState() as { currentInstrumentId?: number | null } | undefined)?.currentInstrumentId;
    if (current !== instrumentId) return true;
  }
  state.showRomDialog(request);
  return true;
}

/**
 * The editor of an instrument came on screen (null: it left). An instrument whose ROM was found missing asks for
 * it now, once: Skip is remembered for the session.
 */
export function romEditorOpened(instrumentId: number | null): void {
  const pending = useRomDialogStore.getState().pendingRomRequest;
  // Another instrument's editor is on screen now: a dialog still waiting for the one before goes with it.
  const stale = instrumentId !== null && pending !== null && pending.instrumentId !== instrumentId;
  useRomDialogStore.setState({ openInstrumentId: instrumentId, ...(stale ? { pendingRomRequest: null } : {}) });
  if (instrumentId === null) return;
  const synthType = useRomDialogStore.getState().missingRoms[instrumentId];
  if (synthType !== undefined) showRomDialogForInstrument(instrumentId, synthType, 'opened');
}
