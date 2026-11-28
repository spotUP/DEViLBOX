/**
 * Render cap for UADE / nuade decks from the audacious-uade-tools song length
 * database (the one lookup in `@lib/songdb`).
 *
 * A song that loops forever never reports its end, so the offline render ran
 * to the 600 s ceiling: ten minutes of the same loop on the deck, a slow
 * render, and Auto DJ mixing out only near minute ten. The database knows
 * where the loop closes; the render stops there.
 *
 * Not found, a length of 0, the server offline or slow: the caller's cap is
 * returned unchanged (the render then ends on the engine's song-end signal,
 * on 4 s of silence, or at the ceiling, as before).
 */
import { computeSongDBHash, lookupSongDB, type SongDBResult } from '@lib/songdb';

const LOOKUP_TIMEOUT_MS = 1500;

export async function songdbCapSeconds(
  fileBuffer: ArrayBuffer,
  subsong: number,
  maxSeconds: number | undefined,
  lookup: (hash: string) => Promise<SongDBResult | null> = lookupSongDB,
): Promise<number | undefined> {
  // shortcut: the lookup does not return min_subsong, so only the default subsong
  // (entry 0, as songBranches.ts reads it) is capped; add min_subsong to the route to cover the rest.
  if (subsong > 0) return maxSeconds;
  const result = await Promise.race([
    lookup(computeSongDBHash(fileBuffer)).catch(() => null),
    new Promise<null>((resolve) => setTimeout(() => resolve(null), LOOKUP_TIMEOUT_MS)),
  ]);
  const seconds = (result?.subsongs[0]?.duration_ms ?? 0) / 1000;
  if (!(seconds > 0)) return maxSeconds;
  return maxSeconds === undefined ? seconds : Math.min(maxSeconds, seconds);
}
