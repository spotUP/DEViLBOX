/**
 * User SoundFont store: imported .sf2 bytes (and packed .sfz bundles, see sfizz/sfzBundle) keyed by their SHA-256.
 *
 * The instrument config keeps only { hash, name } (decision D1); the bytes
 * live in the devilbox-soundfonts-v1 Cache bucket so a reload finds them, and
 * a song export embeds them (embeddedUserSoundFonts) so the song carries its
 * own fonts to another machine.
 */
import { sha256Hex } from '@/utils/sha256Hex';
import { openCache } from './gmSoundFont';

export interface UserSoundFontRef {
  hash: string;
  name: string;
}

const keyOf = (hash: string): string => `/user-soundfonts/${hash}`;

/**
 * Bytes seen this session (imported, read from the cache or restored from a
 * song), so a song export can embed them without an async read.
 * shortcut: a font never touched this session is not embedded; read the cache asynchronously if export ever goes async.
 */
const loaded = new Map<string, Uint8Array>();

/** Store the bytes; returns their hash. */
export async function putUserSoundFont(bytes: Uint8Array): Promise<string> {
  const hash = await sha256Hex(bytes);
  if (!loaded.has(hash)) {
    loaded.set(hash, bytes.slice());
    const cache = await openCache();
    await cache?.put(keyOf(hash), new Response(bytes.slice().buffer as ArrayBuffer)).catch(() => undefined);
  }
  return hash;
}

/** The bytes of a stored font (a copy the caller may transfer), or null when neither this session nor the cache has it. */
export async function getUserSoundFont(hash: string): Promise<Uint8Array | null> {
  let bytes = loaded.get(hash);
  if (!bytes) {
    const cache = await openCache();
    const res = await cache?.match(keyOf(hash)).catch(() => undefined);
    if (!res) return null;
    bytes = new Uint8Array(await res.arrayBuffer());
    loaded.set(hash, bytes);
  }
  return bytes.slice();
}

const toBase64 = (u8: Uint8Array): string => {
  let s = '';
  for (let i = 0; i < u8.length; i += 0x8000) s += String.fromCharCode(...u8.subarray(i, i + 0x8000));
  return btoa(s);
};

const fromBase64 = (b64: string): Uint8Array => Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));

/** Base64 bytes of each hash this session knows, for a song export. */
export function embeddedUserSoundFonts(hashes: Iterable<string>): Record<string, string> | undefined {
  const out: Record<string, string> = {};
  for (const hash of hashes) {
    const bytes = loaded.get(hash);
    if (bytes) out[hash] = toBase64(bytes);
  }
  return Object.keys(out).length ? out : undefined;
}

/**
 * Put the fonts a song carries back into the store. Synchronous so every song reader (savedSongToApply) has the
 * bytes before it builds instruments; the cache write and the hash check run behind.
 */
export function restoreEmbeddedUserSoundFonts(fonts: Record<string, string> | undefined): void {
  if (!fonts) return;
  for (const [hash, b64] of Object.entries(fonts)) {
    if (loaded.has(hash)) continue;
    const bytes = fromBase64(b64);
    loaded.set(hash, bytes);
    void sha256Hex(bytes).then(async (actual) => {
      if (actual !== hash) { loaded.delete(hash); console.warn(`[userSoundFonts] embedded font ${hash} does not match its bytes`); return; }
      const cache = await openCache();
      await cache?.put(keyOf(hash), new Response(bytes.slice().buffer as ArrayBuffer)).catch(() => undefined);
    });
  }
}
