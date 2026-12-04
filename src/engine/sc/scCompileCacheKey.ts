import { sha256Hex } from '@/utils/sha256Hex';

/**
 * Key for the server's compiled-SynthDef cache (/sc/presets/:key).
 * Keyed by the exact source text, never the SynthDef name: names repeat
 * across presets and user code (bass, kick, saw), and a cached binary must
 * belong to the source it was compiled from.
 */
export function scCompileCacheKey(source: string): Promise<string> {
  return sha256Hex(new TextEncoder().encode(source));
}
