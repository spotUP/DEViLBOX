/**
 * The PCM sounds of a song, as the format's own nuade player finds them in the file and its companion files
 * (nuade_sample_get through the nw_sample WASM entry), as sampler instruments. TypeScript only asks for the answer.
 */
import type { InstrumentConfig } from '@/types';
import { AMIGA_RATE_AT_C2, createSamplerInstrument } from '@/lib/import/formats/AmigaUtils';
import { NuadeDriver } from './nuadeDriver';
import { nuadeImportModule } from './nuadeProbe';

export interface NuadeSongSample {
  /** 8-bit signed PCM. */
  pcm: Uint8Array;
  loopStart: number;
  /** 0 = no loop. */
  loopFrames: number;
}

/** Indexed by the player's sample number, null where it has no 8-bit PCM. Null when the player refuses the song. */
export async function nuadeSongSamples(
  bytes: Uint8Array, fileName: string, playerId: string, companions?: Map<string, ArrayBuffer>,
): Promise<(NuadeSongSample | null)[] | null> {
  const m = await nuadeImportModule().catch((e: unknown) => { console.warn('[nuade] not loaded:', e); return null; });
  if (!m) return null;
  const nu = NuadeDriver.fromModule(m);
  const out = m._malloc(6 * 4);
  try {
    nu.clearFiles();
    for (const [name, data] of companions ?? []) nu.addFile(name, new Uint8Array(data));
    nu.open(bytes, fileName, playerId);
    const samples = Array.from({ length: m._nw_sample_count() }, (_, n): NuadeSongSample | null => {
      if (!m._nw_sample(n, out)) return null;
      const [data, frames, bits, loopStart, loopFrames] = m.HEAP32.subarray(out >> 2, (out >> 2) + 5);
      return bits === 8 ? { pcm: m.HEAPU8.slice(data, data + frames), loopStart, loopFrames } : null;
    });
    nu.close();
    return samples;
  } catch (e) {
    console.warn(`[nuade] ${playerId} gives no samples for ${fileName}:`, e);
    return null;
  } finally {
    m._free(out);
  }
}

/**
 * One instrument per sample, numbered from 1; a number without PCM is an empty slot. `tuningOf` gives, per sample index,
 * how much faster than at the Paula period of the grid note the player reads the sample.
 */
export function samplerInstrumentsOf(samples: (NuadeSongSample | null)[], tuningOf: (index: number) => number = () => 1): InstrumentConfig[] {
  return samples.map((s, i) => {
    if (!s) return { id: i + 1, name: '', type: 'synth', synthType: 'Synth', effects: [], volume: 0, pan: 0 } as InstrumentConfig;
    const tuning = tuningOf(i);
    const config = createSamplerInstrument(i + 1, '', s.pcm, 64, Math.round(AMIGA_RATE_AT_C2 * tuning), s.loopStart, s.loopStart + s.loopFrames);
    // A period-played Sampler takes its pitch from periodMultiplier; the sample rate alone does not move it.
    const modPlayback = config.metadata?.modPlayback;
    if (modPlayback) modPlayback.periodMultiplier *= tuning;
    return config;
  });
}
