/**
 * Future Composer BSI ("FUCO"): the steps and note bytes the song plays, read through the nw_fcbsi_walk WASM entry,
 * which runs nuade's replayer (third-party/nuade/players/fcbsi/fcbsi.c). TypeScript only asks for the answer.
 */
import { heapBytes, type NuadeModule } from './nuadeModule';
import { nuadeImportModule } from './nuadeProbe';

export interface FcBsiStep {
  tick: number;
  /** Ticks this step lasts (speed + 1). */
  ticks: number;
}

export interface FcBsiNoteRead {
  tick: number;
  voice: number;
  /** File offset of the note byte (0x00..0x2F). */
  at: number;
  byte: number;
  /** The sequence transpose added at play time. */
  transpose: number;
  instrument: number;
  /** The Paula period of byte + transpose, without the slide. */
  period: number;
}

/** An instrument's 8-bit PCM in the module (fcbsi_instrument_pcm), in bytes; null where it has none. */
export interface FcBsiSample {
  at: number;
  length: number;
  loopStart: number;
  /** 0 = no loop. */
  loopLength: number;
}

export interface FcBsiWalk {
  steps: FcBsiStep[];
  notes: FcBsiNoteRead[];
  /** Indexed by instrument number. */
  samples: (FcBsiSample | null)[];
}

const MAX_TICKS = 50 * 60 * 15;
const EVENT = 7;
const CAP = 4 + EVENT * 5 * 30000 + 4 * 64;

/** The song's steps and note bytes up to its end or loop, or null when nuade does not load the module. */
export async function fcBsiWalk(bytes: Uint8Array): Promise<FcBsiWalk | null> {
  return fcBsiWalkIn(await nuadeImportModule(), bytes);
}

/** The same walk in a wasm module that is already loaded. */
export function fcBsiWalkIn(m: NuadeModule, bytes: Uint8Array): FcBsiWalk | null {
  const data = heapBytes(m, bytes);
  const out = m._malloc(CAP * 4);
  try {
    const n = m._nw_fcbsi_walk(data, bytes.length, MAX_TICKS, out, CAP);
    if (n < 4) return null;
    const v = m.HEAP32.subarray(out >> 2, (out >> 2) + n);
    const steps: FcBsiStep[] = [];
    const notes: FcBsiNoteRead[] = [];
    const end = 4 + v[0] * EVENT;
    for (let i = 4; i + EVENT <= end; i += EVENT) {
      if (v[i + 1] < 0) steps.push({ tick: v[i], ticks: v[i + 3] });
      else notes.push({ tick: v[i], voice: v[i + 1], at: v[i + 2], byte: v[i + 3], transpose: v[i + 4], instrument: v[i + 5], period: v[i + 6] });
    }
    const samples: (FcBsiSample | null)[] = [];
    for (let k = 0, i = end; k < v[3]; k++, i += 4) {
      samples.push(v[i] < 0 ? null : { at: v[i], length: v[i + 1], loopStart: v[i + 2], loopLength: v[i + 3] });
    }
    return { steps, notes, samples };
  } finally {
    m._free(out);
    m._free(data);
  }
}
