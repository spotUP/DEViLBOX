import type { DeltaMusic2Config } from '@/types/instrument';

/** The editor's instrument as the replayer's own set_instrument_param() keys. The 48-byte wave table has no key there. */
export function deltaMusic2Params(c: DeltaMusic2Config | undefined): Record<string, number> {
  if (!c) return {};
  return Object.fromEntries([
    ['pitchBend', c.pitchBend],
    ...c.volTable.flatMap((v, i) => [[`volSpeed${i}`, v.speed], [`volLevel${i}`, v.level], [`volSustain${i}`, v.sustain]]),
    ...c.vibTable.flatMap((v, i) => [[`vibSpeed${i}`, v.speed], [`vibDelay${i}`, v.delay], [`vibSustain${i}`, v.sustain]]),
  ]) as Record<string, number>;
}
