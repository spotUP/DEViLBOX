/**
 * Wally Beben: a note typed on an empty row splits the event that sounds through that row (walkWallyBeben's step line).
 * The sounding event gets a duration byte for the steps up to the row, the new note follows it with a duration byte
 * for the rest, and the event after it gets the old duration back when it inherited it. The phrase is copied to the
 * end of the file and its phrase-table entry repointed (the file grows; the table is the only reference to a phrase),
 * so every pass that plays that phrase plays the split. Refused, nothing written: a note outside the 36-note period
 * table, an instrument other than the wave in force, a row no event sounds through, a duration over 63 steps, a
 * duration restore that falls in another phrase, and any result whose walk loses or moves an old event, changes the
 * song length, or does not put the note on that row.
 */
import { readWallyBebenStructure, walkWallyBeben, wallyBebenRowSteps, type WallyBebenEvent } from './WallyBebenParser';

const put32 = (d: Uint8Array, o: number, v: number): void => { d[o] = v >>> 24; d[o + 1] = (v >>> 16) & 0xff; d[o + 2] = (v >>> 8) & 0xff; d[o + 3] = v & 0xff; };
const ROWS = 64;

export interface WallyBebenAdd { pattern: number; channel: number; row: number; note: number; instrument: number }

/** The module with the note added, or a reason it was refused. */
export function addWallyBebenNote(file: Uint8Array, a: WallyBebenAdd): { data: Uint8Array } | { refused: string } {
  const st = readWallyBebenStructure(file);
  const tl = walkWallyBeben(file, st);
  const rowSteps = wallyBebenRowSteps(tl);
  const s = (a.pattern * ROWS + a.row) * rowSteps;
  const list = tl.events[a.channel] ?? [];
  const i = list.findIndex((e) => e.step <= s && s < e.step + e.steps);
  if (i < 0 || st.phraseTableStart < 0) return { refused: 'no event sounds through this row' };
  const e = list[i];
  if (e.step === s) return { refused: 'the row already holds a note' };
  const idx = a.note - 13; // amigaNoteToXM(b + 1)
  if (idx < 0 || idx > 0x23) return { refused: `note ${a.note} is not in the player's period table` };
  if (a.instrument !== 0 && a.instrument !== e.wave + 1) return { refused: 'a different instrument would need a wave command' };
  const d1 = s - e.step - 1, d2 = e.step + e.steps - s - 1;
  if (d1 > 0x3f || d2 > 0x3f) return { refused: 'a duration would pass 63 steps' };
  const k = e.phrase, start = st.phraseOffsets[k];
  // The phrase ends at the FF after its last reached note, past any wave / envelope bytes.
  let end = Math.max(...list.concat(...tl.events).filter((x) => x.phrase === k).map((x) => x.noteOff)) + 1;
  while (end < file.length && file[end] !== 0xff && file[end] > 0xbf) end++;
  if (end >= file.length || file[end] !== 0xff) return { refused: 'the phrase has bytes the walk never reaches' };
  const next: WallyBebenEvent | undefined = list[i + 1] ?? list[0];
  const edits: { at: number; del: number; ins: number[] }[] = [];
  if (next && next.durOff < 0 && d2 !== e.duration) {
    if (next.phrase !== k || next.noteOff <= e.noteOff || next.durAt >= end) return { refused: 'the next note inherits its duration from another phrase' };
    edits.push({ at: next.durAt, del: 0, ins: [0x80 | e.duration] });
  }
  edits.push({ at: e.noteOff + 1, del: 0, ins: [0x80 | d2, idx] });
  edits.push(e.durOff >= 0 ? { at: e.durOff, del: 1, ins: [0x80 | d1] } : { at: e.durAt, del: 0, ins: [0x80 | d1] });
  const body = Array.from(file.subarray(start, end + 1));
  for (const x of edits) body.splice(x.at - start, x.del, ...x.ins); // descending offsets: earlier edits keep later ones valid
  const at = file.length + (file.length & 1);
  const out = new Uint8Array(at + body.length + (body.length & 1));
  out.set(file);
  out.fill(0xff, at);
  out.set(body, at);
  put32(out, st.phraseTableStart + k * 4, (at + st.origin) >>> 0);
  // Guard: the walk keeps every old event (same voice, step, length outside the split phrase, note byte) and the song length.
  const now = walkWallyBeben(out, readWallyBebenStructure(out));
  if (now.totalSteps !== tl.totalSteps || wallyBebenRowSteps(now) !== rowSteps) return { refused: 'the song would change length' };
  for (let v = 0; v < 4; v++) {
    const got = new Map(now.events[v].map((x) => [x.step, x]));
    for (const x of tl.events[v]) {
      const y = got.get(x.step);
      if (!y || out[y.noteOff] !== file[x.noteOff] || (x.phrase !== k && y.steps !== x.steps)) return { refused: 'another note would move' };
    }
    for (const y of now.events[v]) if (!tl.events[v].some((x) => x.step === y.step) && (y.phrase !== k || out[y.noteOff] !== idx)) return { refused: 'another note would appear' };
  }
  const added = now.events[a.channel].find((x) => x.step === s);
  if (!added || out[added.noteOff] !== idx) return { refused: 'the note does not read back on that row' };
  return { data: out };
}
