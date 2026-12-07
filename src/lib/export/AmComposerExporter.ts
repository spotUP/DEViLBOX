/**
 * AmComposerExporter.ts - save an AM-Composer (.amc) song: the module it was loaded from with the four note streams
 * rebuilt from the grid (AmComposerParser.ts: one row per step). A cell that still reads like its loaded entry keeps
 * the entry's bytes, so an unedited song saves byte-exact. An edited note writes the ProTracker period of the note;
 * a note typed on an empty step adds an entry (instrument from the cell, else the voice's last one); a cleared note
 * removes its entry. When the streams change length, every offset behind them (effect streams, sample and loop
 * offsets, the long at $14) moves with them. Effect streams and samples are passed through.
 */
import type { TrackerSong } from '@/engine/TrackerReplayer';
import { noteToPeriod, periodToGridNote } from '@/lib/amiga/periodNotes';
import {
  AMC_INSTRUMENTS_OFFSET, AMC_INSTRUMENT_SIZE, AMC_ROWS_PER_PATTERN, AMC_STREAMS_OFFSET, AMC_VOICES, AMC_VOLUME_BASE,
  amcCell, readAmComposer, type AmcNote,
} from '@/lib/import/formats/AmComposerParser';

export interface AmComposerExportResult {
  data: Uint8Array;
  filename: string;
  warnings: string[];
}

const u32 = (b: Uint8Array, o: number): number => ((b[o] << 24) | (b[o + 1] << 16) | (b[o + 2] << 8) | b[o + 3]) >>> 0;
const put32 = (b: Uint8Array, o: number, v: number): void => { b[o] = v >>> 24; b[o + 1] = v >>> 16; b[o + 2] = v >>> 8; b[o + 3] = v; };

export async function exportAmComposer(song: TrackerSong): Promise<AmComposerExportResult> {
  const src = song.uadeEditableFileData;
  if (!src) throw new Error('AM-Composer export needs the module the song was loaded from');
  if (song.uadeVariableLayout?.formatId !== 'amComposer') throw new Error('AM-Composer export needs the layout the song was loaded with');
  const name = (song.uadeEditableFileName ?? 'module.amc').split('/').pop() ?? 'module.amc';
  const loaded = new Uint8Array(src);
  const m = readAmComposer(loaded);
  if (!m) throw new Error('AM-Composer export: the loaded module is not one the grid holds');
  const warnings: string[] = [];

  const streams = m.notes.map((list, ch) => {
    const loadedAt = new Map(list.map((n) => [n.step, n]));
    const out: AmcNote[] = [];
    let lastInstrument = 0;
    for (let step = 0; step < m.steps; step++) {
      const e = loadedAt.get(step);
      const cell = song.patterns[Math.floor(step / AMC_ROWS_PER_PATTERN)]?.channels[ch]?.rows[step % AMC_ROWS_PER_PATTERN];
      let n = e;
      if (cell) {
        const shown = e ? amcCell(e) : undefined;
        const same = shown ? cell.note === shown.note && cell.instrument === shown.instrument && cell.volume === shown.volume
          : cell.note === 0;
        if (!same) {
          const where = `voice ${ch + 1} step ${step}`;
          const period = e && periodToGridNote(e.period) === cell.note ? e.period : noteToPeriod(cell.note);
          const instrument = cell.instrument || (e ? e.instrument : lastInstrument || 1);
          if (cell.note === 0 && !(e && period === e.period)) n = undefined;
          else if (!period) warnings.push(`${where}: note ${cell.note} has no Amiga period; not written`);
          else if (instrument > m.numInstruments) warnings.push(`${where}: instrument ${instrument} is not in the module; not written`);
          else {
            const typed = cell.volume >= AMC_VOLUME_BASE && cell.volume <= AMC_VOLUME_BASE + 64;
            const volume = shown && cell.volume === shown.volume ? e!.volume : typed ? cell.volume - AMC_VOLUME_BASE : e ? e.volume : 64;
            n = { step, instrument, volume, period };
          }
        }
      }
      if (n) { out.push(n); lastInstrument = n.instrument; }
    }
    const bytes = new Uint8Array(out.length * 6 + 4);
    out.forEach((x, i) => bytes.set([x.step >> 8, x.step & 0xff, x.instrument, x.volume, x.period >> 8, x.period & 0xff], i * 6));
    bytes.set([m.steps >> 8, m.steps & 0xff, 0xff, 0xff], out.length * 6);
    return bytes;
  });

  const oldStart = m.noteOffsets[0];
  const oldEnd = m.noteOffsets[AMC_VOICES - 1] + m.noteSizes[AMC_VOICES - 1];
  const newSize = streams.reduce((s, x) => s + x.length, 0);
  const delta = newSize - (oldEnd - oldStart);
  const data = new Uint8Array(loaded.length + delta);
  data.set(loaded.subarray(0, oldStart));
  let at = oldStart;
  streams.forEach((bytes, v) => { data.set(bytes, at); put32(data, AMC_STREAMS_OFFSET + 4 * v, at); at += bytes.length; });
  data.set(loaded.subarray(oldEnd), at);
  if (delta !== 0) {
    // Every file offset that points behind the note streams moves with them.
    const moved = [0x14, ...Array.from({ length: AMC_VOICES }, (_, v) => AMC_STREAMS_OFFSET + 4 * (AMC_VOICES + v))];
    for (let i = 0; i < m.numInstruments; i++) moved.push(AMC_INSTRUMENTS_OFFSET + i * AMC_INSTRUMENT_SIZE, AMC_INSTRUMENTS_OFFSET + i * AMC_INSTRUMENT_SIZE + 6);
    for (const o of moved) { const v = u32(loaded, o); if (v >= oldEnd && v <= loaded.length) put32(data, o, v + delta); }
  }
  return { data, filename: name, warnings };
}
