/**
 * The Amiga narrator voice the user extracted from their own Workbench ADF.
 * Kept in localStorage only (never shipped: Commodore tables are not redistributable).
 */
import { create } from 'zustand';
import type { VoiceData } from '@/engine/narrator/vendor/narrator/index';
import { voiceFromAdf } from '@/engine/narrator/narratorVoiceFromAdf';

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
  /** Read devs/narrator.device from a Workbench ADF and keep its voice. Throws with a user-facing message. */
  loadAdf: (adf: Uint8Array) => void;
  clear: () => void;
}

export const useNarratorVoiceStore = create<NarratorVoiceState>((set) => ({
  amigaVoice: typeof localStorage === 'undefined' ? null : load(),
  loadAdf: (adf) => {
    const voice = voiceFromAdf(adf);
    localStorage.setItem(KEY, JSON.stringify(voice));
    set({ amigaVoice: voice });
  },
  clear: () => {
    localStorage.removeItem(KEY);
    set({ amigaVoice: null });
  },
}));
