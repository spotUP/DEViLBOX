/**
 * SunTronic raw rips: the score as the replayer reads it, through the nw_sun_walk WASM entry, which runs nuade's port of
 * the replayer (third-party/nuade/players/suntronic) and its own pattern reader. TypeScript only asks for the answer.
 */
import { heapBytes, type NuadeModule } from './nuadeModule';

/** SunItemKind of sun_internal.h. */
export const SUN_ITEM = { rowEnd: 0, instrument: 1, note: 2, command: 3 } as const;

export interface SunWalkItem {
  kind: number;
  /** File offset of the item's first byte; -1 when the replayer reads it from outside the file. */
  at: number;
  value: number;
  args: [number, number];
}

export interface SunRawStep {
  /** The step's number in the song's table. */
  index: number;
  transpose: number[];
  /** Per voice, per row (16): the items up to and including the row end. */
  voices: SunWalkItem[][][];
}

export interface SunRawTick {
  /** Period-table index in the high byte. */
  pitch: number;
  period: number;
  /** Synth instrument, 0-based; -1 before the first. */
  instrument: number;
  /** Added to the pitch every tick. */
  slide: number;
}

export interface SunRawWalk {
  generation: 'A' | 'B' | 'C';
  /** Every row played, up to the row the song returns to. */
  rows: Array<{ tick: number; step: number; row: number }>;
  loopRow: number;
  steps: SunRawStep[];
  /** The module's own period table, by note index. */
  periods: number[];
  samples: Array<{ at: number; length: number; loopStart: number; loopLength: number } | null>;
  /** Per player tick, per voice: the replayer's state after the tick. */
  ticks: SunRawTick[][];
}

const VOICES = 4;
const MAX_TICKS = 50 * 60 * 10;
const CAP = 1_000_000;

/** The walk, or null when nuade refuses the module (a replayer build it does not model) or the song never loops. */
export function sunWalkIn(m: NuadeModule, bytes: Uint8Array): SunRawWalk | null {
  const data = heapBytes(m, bytes);
  const out = m._malloc(CAP * 4);
  try {
    const n = m._nw_sun_walk(data, bytes.length, MAX_TICKS, out, CAP);
    if (n < 8) return null;
    const v = m.HEAP32.slice(out >> 2, (out >> 2) + n);
    const [generation, rowCount, loopRow, stepCount, periodCount, itemCount, sampleCount, tickCount] = v;
    if (loopRow < 0) return null;
    let i = 8;
    const list = <T>(count: number, read: () => T): T[] => Array.from({ length: count }, read);
    const next = (): number => v[i++];
    const rows = list(rowCount, () => ({ tick: next(), step: next(), row: next() }));
    const steps = list(stepCount, (): SunRawStep => ({
      index: next(), transpose: list(VOICES, next), voices: list(VOICES, () => list(16, (): SunWalkItem[] => [])),
    }));
    const periods = list(periodCount, next);
    for (let k = 0; k < itemCount; k++) {
      const row = steps[next()].voices[next()][next()];
      row.push({ kind: next(), at: next(), value: next(), args: [next(), next()] });
    }
    const samples = list(sampleCount, () => {
      const s = { at: next(), length: next(), loopStart: next(), loopLength: next() };
      return s.at < 0 ? null : s;
    });
    const ticks = list(tickCount, () => list(VOICES, (): SunRawTick => ({ pitch: next(), period: next(), instrument: next(), slide: next() })));
    return { generation: (['A', 'B', 'C'] as const)[generation], rows, loopRow, steps, periods, samples, ticks };
  } finally {
    m._free(out);
    m._free(data);
  }
}
