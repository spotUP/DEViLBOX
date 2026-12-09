/**
 * The Amiga narrator voice the user extracted from their own Workbench ADF.
 * Never shipped (Commodore tables are not redistributable): kept in localStorage, and for a
 * logged-in user also unlocked on their account (server keeps one copy, served only to
 * accounts that sent a matching narrator.device), so every device of theirs gets it.
 */
import { create } from 'zustand';
import type { VoiceData } from '@/engine/narrator/vendor/narrator/index';
import { narratorDeviceFromAdf, voiceFromNarratorDevice } from '@/engine/narrator/narratorVoiceFromAdf';
import { fetchNarratorVoice, unlockNarratorVoice } from '@lib/narratorVoiceApi';

const KEY = 'devilbox-narrator-voice-v1';

function load(): VoiceData | null {
  try {
    const raw = localStorage.getItem(KEY);
    return raw ? (JSON.parse(raw) as VoiceData) : null;
  } catch {
    return null;
  }
}

interface NarratorVoiceState {
  amigaVoice: VoiceData | null;
  /** Read devs/narrator.device from a Workbench ADF and keep its voice; logged in, also unlock it on the account. Throws with a user-facing message. */
  loadAdf: (adf: Uint8Array) => Promise<void>;
  /** Logged in and unlocked: take the account's voice. */
  syncFromAccount: () => Promise<void>;
  clear: () => void;
}

function keep(voice: VoiceData): void {
  localStorage.setItem(KEY, JSON.stringify(voice));
  useNarratorVoiceStore.setState({ amigaVoice: voice });
}

export const useNarratorVoiceStore = create<NarratorVoiceState>((set) => ({
  amigaVoice: typeof localStorage === 'undefined' ? null : load(),
  loadAdf: async (adf) => {
    const device = narratorDeviceFromAdf(adf);
    keep(voiceFromNarratorDevice(device));
    await unlockNarratorVoice(device); // throws the server's reason when the device is not a known 33.2 build
  },
  syncFromAccount: async () => {
    const voice = await fetchNarratorVoice().catch(() => null);
    if (voice) keep(voice);
  },
  clear: () => {
    localStorage.removeItem(KEY);
    set({ amigaVoice: null });
  },
}));
