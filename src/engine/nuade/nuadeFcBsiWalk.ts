/**
 * Future Composer BSI ("FUCO"): the steps and note bytes the song plays, read through the nw_fcbsi_walk WASM entry,
 * which runs nuade's replayer (third-party/nuade/players/fcbsi/fcbsi.c). TypeScript only asks for the answer.
 */
import { heapBytes } from './nuadeModule';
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

export interface FcBsiWalk {
  steps: FcBsiStep[];
  notes: FcBsiNoteRead[];
}

const MAX_TICKS = 50 * 60 * 15;
const EVENT = 7;
const CAP = 4 + EVENT * 5 * 30000;

/** The song's steps and note bytes up to its end or loop, or null when nuade does not load the module. */
export async function fcBsiWalk(bytes: Uint8Array): Promise<FcBsiWalk | null> {
  const m = await nuadeImportModule();
  const data = heapBytes(m, bytes);
  const out = m._malloc(CAP * 4);
  try {
    const n = m._nw_fcbsi_walk(data, bytes.length, MAX_TICKS, out, CAP);
    if (n < 4) return null;
    const v = m.HEAP32.subarray(out >> 2, (out >> 2) + n);
    const steps: FcBsiStep[] = [];
    const notes: FcBsiNoteRead[] = [];
    for (let i = 4; i + EVENT <= n; i += EVENT) {
      if (v[i + 1] < 0) steps.push({ tick: v[i], ticks: v[i + 3] });
      else notes.push({ tick: v[i], voice: v[i + 1], at: v[i + 2], byte: v[i + 3], transpose: v[i + 4], instrument: v[i + 5], period: v[i + 6] });
    }
    return { steps, notes };
  } finally {
    m._free(out);
    m._free(data);
  }
}
