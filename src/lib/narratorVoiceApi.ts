/**
 * Account unlock for the Amiga narrator voice (server/src/routes/narrator.ts).
 * The server keeps one copy of the 33.2 tables; an account unlocks it by sending
 * the narrator.device bytes from the user's own Workbench disk.
 */
import { API_URL } from '@lib/apiBase';
import { useAuthStore } from '@stores/useAuthStore';
import type { VoiceData } from '@/engine/narrator/vendor/narrator/index';

function authHeader(): Record<string, string> | null {
  const { token } = useAuthStore.getState();
  return token ? { Authorization: `Bearer ${token}` } : null;
}

/** Prove ownership with the device bytes; returns the account's voice. Null when not logged in. */
export async function unlockNarratorVoice(device: Uint8Array): Promise<VoiceData | null> {
  const auth = authHeader();
  if (!auth) return null;
  const res = await fetch(`${API_URL}/narrator/unlock`, {
    method: 'POST',
    headers: { ...auth, 'Content-Type': 'application/octet-stream' },
    body: device as Uint8Array<ArrayBuffer>,
  });
  if (!res.ok) {
    const err = await res.json().catch(() => null) as { error?: string } | null;
    throw new Error(err?.error ?? `Amiga voice unlock failed (${res.status})`);
  }
  return res.json() as Promise<VoiceData>;
}

/** The account's unlocked voice, or null when not logged in / not unlocked. */
export async function fetchNarratorVoice(): Promise<VoiceData | null> {
  const auth = authHeader();
  if (!auth) return null;
  const res = await fetch(`${API_URL}/narrator/voice`, { headers: auth });
  return res.ok ? res.json() as Promise<VoiceData> : null;
}
