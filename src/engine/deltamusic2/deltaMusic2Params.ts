import type { DeltaMusic2Config } from '@/types/instrument';

/** The wave the editor shows and draws: the one its sound table started with when the song was read. */
export const deltaMusic2WaveNumber = (c: DeltaMusic2Config): number =>
  c.waveNumber ?? (c.table?.[0] === undefined || c.table[0] === 0xFF ? 0 : c.table[0]);

/** A wave drawn in the editor, as the replayer's `wave<n>Sample<i>` keys; none while the wave is the file's own. */
export function deltaMusic2DrawnWave(c: DeltaMusic2Config | undefined): Record<string, number> {
  if (!c?.waveDrawn || c.isSample) return {};
  const wave = deltaMusic2WaveNumber(c);
  return Object.fromEntries((c.waveformPCM ?? []).map((v, i) => [`wave${wave}Sample${i}`, v & 0xFF]));
}

/** The editor's instrument as the replayer's own set_instrument_param() keys. `table0`-`table47`: the sound table. */
export function deltaMusic2Params(c: DeltaMusic2Config | undefined): Record<string, number> {
  if (!c) return {};
  return Object.fromEntries([
    ['pitchBend', c.pitchBend],
    // One byte in the replayer: the table delay of a synth, the sample number of a sample.
    ...(c.isSample || c.tableDelay === undefined ? [] : [['sampleNumber', c.tableDelay]]),
    ...c.volTable.flatMap((v, i) => [[`volSpeed${i}`, v.speed], [`volLevel${i}`, v.level], [`volSustain${i}`, v.sustain]]),
    ...c.vibTable.flatMap((v, i) => [[`vibSpeed${i}`, v.speed], [`vibDelay${i}`, v.delay], [`vibSustain${i}`, v.sustain]]),
    ...Array.from(c.table ?? [], (v, i) => [`table${i}`, v]),
    ...Object.entries(deltaMusic2DrawnWave(c)),
  ]) as Record<string, number>;
}
