import type { InstrumentConfig } from '@/types/instrument';

/** A baked instrument without its session-only blob links (Lite: url, Pro: multiMap), so autoBakeInstruments prints it anew. */
export function withoutBlobPrints(inst: InstrumentConfig): InstrumentConfig {
  const { sample } = inst;
  if (!inst.metadata?.preservedSynth || !sample) return inst;
  const isBlob = (url: string | undefined) => !!url?.startsWith('blob:');
  if (!isBlob(sample.url) && !Object.values(sample.multiMap ?? {}).some(isBlob)) return inst;
  return { ...inst, sample: { ...sample, url: '', multiMap: undefined } };
}
