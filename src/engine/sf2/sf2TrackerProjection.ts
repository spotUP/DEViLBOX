/**
 * SID Factory II song in the shared tracker store, so Grid, Piano Roll and Matrix draw and edit it.
 * Same pattern as gtTrackerProjection (GoatTracker).
 *
 * Single source of truth stays useSF2Store (sequences + order lists). The tracker store holds a projection:
 *
 *   tracker pattern p = SF2 order position p (the row SF2View's order list shows),
 *   channel t         = the sequence track t's order list names at p.
 *
 * Note mapping: SF2 note byte n (1 = C-0) is tracker note n. A hold row (0x7E) draws empty;
 * a rest (0) right after a sounding row draws as key-off, a rest after silence draws empty.
 *
 * A grid edit (useTrackerStore.setCell) writes useSF2Store.setSequenceCell; the store subscription
 * here re-projects and writes every changed sequence into the running SF2Engine (C64 RAM).
 * That subscription also carries SF2View's own sequence edits into the engine: before it, no
 * sequence edit reached the engine (useSF2SequenceSync was never mounted).
 *
 * shortcut: note and instrument only. SF2 commands are table indices with no XM meaning, so effects
 * are neither projected nor written back; SF2View stays the command editor. Order-list transposes
 * are not reported through playTranspose, same as SF2View's sequence display.
 */
import type { Pattern, TrackerCell } from '@/types';
import { emptyPattern } from '@/lib/import/formats/Sc68Parser';
import { NOTE_OFF_VALUE } from '@/lib/tracker/noteValue';
import { useSF2Store, type SF2OrderList, type SF2SeqEvent } from '@/stores/useSF2Store';
import { setProjectedPatterns, followPlayingPosition } from '@/engine/gtultra/gtTrackerProjection';

const SF2_HOLD = 0x7e;
const SF2_LAST_NOTE = 0x5f; // B-7, the highest note SF2View names
const SF2_MAX_INSTRUMENT = 32;

const sounding = (n: number) => n === SF2_HOLD || (n >= 1 && n <= 0x6f);

/** SF2 note byte -> tracker note. `prevNote` is the byte one row above (0 at the top). */
export function sf2NoteToTracker(n: number, prevNote: number): number {
  if (n >= 1 && n <= SF2_LAST_NOTE) return n;
  if (n === 0 && sounding(prevNote)) return NOTE_OFF_VALUE;
  return 0;
}

/** SF2 instrument byte -> tracker instrument (fill rows, tie markers and "no change" draw empty). */
export function sf2InstrumentToTracker(i: number): number {
  return i >= 1 && i <= SF2_MAX_INSTRUMENT ? i : 0;
}

/** Build the tracker patterns (one per order position) from the SF2 store data. */
export function projectSF2Song(orderLists: SF2OrderList[], sequences: Map<number, SF2SeqEvent[]>): Pattern[] {
  const tracks = orderLists.length;
  const positions = Math.max(1, ...orderLists.map((o) => o.entries.length));
  const out: Pattern[] = [];
  for (let pos = 0; pos < positions; pos++) {
    const seqs = orderLists.map((o) => {
      const e = o.entries[pos];
      return e ? sequences.get(e.seqIdx) : undefined;
    });
    const pattern = emptyPattern(tracks, Math.min(256, Math.max(1, ...seqs.map((s) => s?.length ?? 0))));
    pattern.id = `sf2-pos-${pos}`;
    pattern.name = `Position ${pos.toString(16).toUpperCase().padStart(2, '0')}`;
    pattern.channels.forEach((c, t) => {
      c.name = `Track ${t + 1}`;
      const seq = seqs[t];
      if (!seq) return;
      for (let row = 0; row < seq.length && row < c.rows.length; row++) {
        const cell: TrackerCell = c.rows[row];
        cell.note = sf2NoteToTracker(seq[row].note, row > 0 ? seq[row - 1].note : 0);
        cell.instrument = sf2InstrumentToTracker(seq[row].instrument);
      }
    });
    out.push(pattern);
  }
  return out;
}

/** SF2 sequence field writes for a grid edit at order position `pos`; empty when it lands outside the sequence. */
export function sf2CellWrites(
  pos: number, track: number, row: number, update: Partial<TrackerCell>,
  orderLists: SF2OrderList[], sequences: Map<number, SF2SeqEvent[]>,
): { seqIdx: number; field: 'note' | 'instrument'; value: number }[] {
  const entry = orderLists[track]?.entries[pos];
  const seq = entry ? sequences.get(entry.seqIdx) : undefined;
  if (!entry || !seq || row >= seq.length) return [];
  const seqIdx = entry.seqIdx;
  const writes: { seqIdx: number; field: 'note' | 'instrument'; value: number }[] = [];
  if (update.note !== undefined) {
    const n = update.note;
    // Cleared cell: keep the row above sounding (hold), or stay silent after a rest.
    if (n === 0) writes.push({ seqIdx, field: 'note', value: row > 0 && sounding(seq[row - 1].note) ? SF2_HOLD : 0 });
    else if (n === NOTE_OFF_VALUE) writes.push({ seqIdx, field: 'note', value: 0 });
    else if (n >= 1 && n <= SF2_LAST_NOTE) writes.push({ seqIdx, field: 'note', value: n });
  }
  if (update.instrument !== undefined && update.instrument >= 0 && update.instrument <= SF2_MAX_INSTRUMENT) {
    writes.push({ seqIdx, field: 'instrument', value: update.instrument });
  }
  return writes;
}

/** Grid edit -> useSF2Store sequence; the store subscription re-projects and writes the engine. */
export function sendSF2GridEdit(pos: number, track: number, row: number, update: Partial<TrackerCell>): void {
  const sf2 = useSF2Store.getState();
  for (const w of sf2CellWrites(pos, track, row, update, sf2.orderLists, sf2.sequences)) {
    sf2.setSequenceCell(w.seqIdx, row, w.field, w.value);
  }
}

/**
 * The PSID a play start loads: the loaded file's PSID header with the store's edited PRG behind it.
 * Edits live in useSF2Store; the song's PSID is the file as loaded, so loading it bare drops them.
 */
export function sf2PlaybackImage(psid: Uint8Array): Uint8Array {
  const prg = useSF2Store.getState().exportSF2File();
  if (!prg || prg.length > psid.length) return psid;
  const out = psid.slice();
  out.set(prg, out.length - prg.length);
  return out;
}

/** Write every sequence whose events changed into the running SF2Engine. */
async function writeChangedSequences(next: Map<number, SF2SeqEvent[]>, prev: Map<number, SF2SeqEvent[]>): Promise<void> {
  const { peekTrackerReplayer } = await import('@/engine/TrackerReplayer');
  const engine = peekTrackerReplayer()?.getSF2Engine?.();
  if (!engine?.canEdit) return;
  for (const [seqIdx, seq] of next) {
    if (prev.get(seqIdx) !== seq) engine.writeSequence(seqIdx, seq);
  }
}

let installed = false;

/** Keep the tracker store projected from useSF2Store while an SF2 song is active. Idempotent; installed when an SF2 song loads. */
export function installSF2TrackerProjection(): void {
  if (installed) return;
  installed = true;
  let timer: ReturnType<typeof setTimeout> | null = null;
  const project = async () => {
    timer = null;
    if ((await import('@/stores/useFormatStore')).useFormatStore.getState().editorMode !== 'sidfactory2') return;
    const s = useSF2Store.getState();
    if (s.loaded) await setProjectedPatterns(projectSF2Song(s.orderLists, s.sequences));
  };
  useSF2Store.subscribe((s, prev) => {
    if ((s.sequences !== prev.sequences || s.orderLists !== prev.orderLists || s.loaded !== prev.loaded) && !timer) {
      timer = setTimeout(() => { void project(); }, 16);
    }
    // An edit (or undo) on the loaded song: carry it into C64 RAM. A song load replaces the map wholesale; skip that.
    if (s.loaded && prev.loaded && s.sequences !== prev.sequences && s.orderLists === prev.orderLists) {
      void writeChangedSequences(s.sequences, prev.sequences);
    }
    if (s.playing && s.playbackPos.songPos !== prev.playbackPos.songPos) {
      void followPlayingPosition('sidfactory2', s.playbackPos.songPos);
    }
  });
  // Installed after the first song's store load (dynamic import): project that song now.
  timer = setTimeout(() => { void project(); }, 16);
}
