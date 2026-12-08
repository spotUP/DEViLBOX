/**
 * The shipped Future Player module a standalone instrument (no FP song loaded) plays from: its first
 * instrument's player pointer is the key's voice, its detail struct takes the instrument's config.
 */
import { parseFuturePlayerFile } from '@/lib/import/formats/FuturePlayerParser';

export const FP_TEMPLATE_URL = '/data/songs/future-player/hybris.fp';

export interface FpTemplateInstrument { instrPtr: number; detailPtr: number }

export function fpTemplateInstrument(buffer: ArrayBuffer): FpTemplateInstrument | null {
  const song = parseFuturePlayerFile(buffer.slice(0), 'hybris.fp');
  for (const inst of song.instruments) {
    const instrPtr = inst.metadata?.fpInstrPtr;
    const detailPtr = inst.futurePlayer?.detailPtr;
    if (typeof instrPtr === 'number' && instrPtr > 0 && typeof detailPtr === 'number') return { instrPtr, detailPtr };
  }
  return null;
}
