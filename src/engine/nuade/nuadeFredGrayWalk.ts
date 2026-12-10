/**
 * Fred Gray: the note bytes a subsong reads, read through the nw_fg_walk WASM entry, which runs nuade's replayer
 * (third-party/nuade/players/fredgray/fredgray.c) with its note hook (nuade-wasm/patches/0006-fredgray-note-hook.patch).
 * The notes are bytes in step-indexed tables, not code operands, so each event is one table byte at one tick.
 * TypeScript only asks for the answer.
 */
import { heapBytes } from './nuadeModule';
import { nuadeImportModule } from './nuadeProbe';

export interface FgNoteRead {
  tick: number;
  voice: number;
  /** File offset of the note byte. */
  at: number;
  byte: number;
  /** The high nibble is the vibrato row, the low nibble the note. */
  nibble: boolean;
  /** The track's note offset, added at play time. */
  offset: number;
  /** The Paula period this byte's note plays at (track offset, note mask and song transpose applied; byte 0 and a rest
   *  read as note 0, the pitch a note typed there lands on); 0 when none. */
  period: number;
}

export interface FgWalk {
  noteMask: number;
  /** Bit 6 of a note byte is a rest. */
  hasRest: boolean;
  events: FgNoteRead[];
}

const MAX_TICKS = 50 * 60 * 15;
const EVENT = 7;
const CAP = 4 + EVENT * 40000;

/** The note bytes subsong `subsong` reads up to its end, or null when nuade does not load the module or the subsong. */
export async function fredGrayWalk(bytes: Uint8Array, subsong: number): Promise<FgWalk | null> {
  const m = await nuadeImportModule();
  const data = heapBytes(m, bytes);
  const out = m._malloc(CAP * 4);
  try {
    const n = m._nw_fg_walk(data, bytes.length, subsong, MAX_TICKS, out, CAP);
    if (n < 4) return null;
    const v = m.HEAP32.subarray(out >> 2, (out >> 2) + n);
    const fileBase = v[2];
    const events: FgNoteRead[] = [];
    for (let i = 4; i + EVENT <= n; i += EVENT) {
      events.push({
        tick: v[i], voice: v[i + 1], at: fileBase + v[i + 2], byte: v[i + 3], nibble: v[i + 4] === 1, offset: v[i + 5], period: v[i + 6],
      });
    }
    return { noteMask: v[0], hasRest: v[1] === 1, events };
  } finally {
    m._free(out);
    m._free(data);
  }
}
