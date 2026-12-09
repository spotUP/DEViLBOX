/**
 * GoatTracker table memory: find rows for an instrument's table program without
 * overwriting rows another instrument (or a loose, unreferenced program) uses.
 *
 * Tables hold 255 rows. Instrument pointers are 1-based (row = ptr - 1, 0 = none).
 * A program runs from its pointer up to and including its first 0xFF (jump/end) row.
 */

const TABLE_ROWS = 255;

/** 0-based rows of the program starting at 1-based `ptr`, through its 0xFF row. */
export function sequenceRows(left: Uint8Array, ptr: number): number[] {
  const rows: number[] = [];
  if (ptr <= 0 || ptr > TABLE_ROWS) return rows;
  for (let i = ptr - 1; i < TABLE_ROWS; i++) {
    rows.push(i);
    if (left[i] === 0xFF) break;
  }
  return rows;
}

/**
 * Rows the caller must not take: every row of another instrument's program, and any
 * nonzero row outside the caller's own program (loose data we cannot attribute).
 */
export function usedRowMask(left: Uint8Array, right: Uint8Array, otherPtrs: number[], ownPtr: number): boolean[] {
  const used = new Array<boolean>(TABLE_ROWS).fill(false);
  for (const p of otherPtrs) for (const r of sequenceRows(left, p)) used[r] = true;
  const own = new Set(sequenceRows(left, ownPtr));
  for (let i = 0; i < TABLE_ROWS; i++) {
    if (!own.has(i) && (left[i] !== 0 || right[i] !== 0)) used[i] = true;
  }
  return used;
}

/** First 0-based start row of `length` consecutive free rows, or -1. */
export function findFreeRun(used: boolean[], length: number, from = 0): number {
  for (let start = from; start + length <= used.length; start++) {
    let ok = true;
    for (let j = 0; j < length; j++) if (used[start + j]) { ok = false; break; }
    if (ok) return start;
  }
  return -1;
}

export interface SequenceAllocation {
  /** 1-based pointer for the new program, 0 when the table is full */
  ptr: number;
  /** 0-based rows of the caller's old program that the new program does not cover (clear them) */
  freedRows: number[];
}

/**
 * Pick rows for a program of `length` rows (including its 0xFF end row).
 * Keeps the instrument's own pointer when the program still fits there; rows shared
 * with another instrument count as taken, so an edit never changes the other sound.
 */
export function allocateSequence(
  left: Uint8Array,
  right: Uint8Array,
  otherPtrs: number[],
  ownPtr: number,
  length: number,
): SequenceAllocation {
  if (length <= 0 || length > TABLE_ROWS) return { ptr: 0, freedRows: [] };
  const used = usedRowMask(left, right, otherPtrs, ownPtr);
  let start = -1;
  if (ownPtr > 0 && findFreeRun(used, length, ownPtr - 1) === ownPtr - 1) start = ownPtr - 1;
  if (start < 0) start = findFreeRun(used, length);
  if (start < 0) return { ptr: 0, freedRows: [] };
  const freedRows = sequenceRows(left, ownPtr).filter(r => !used[r] && (r < start || r >= start + length));
  return { ptr: start + 1, freedRows };
}
