/**
 * MarkIIExporter.ts - save a Mark II song: the module it was loaded from, with each edited grid note written into the
 * note byte of its sequence step and each edited instrument into the step's sample byte. The grid is a step reading of
 * the row table (MarkIIParser.ts); its `noteBytes` name the note byte of every step, the note it showed (0: a slide,
 * hold or tied step) and the row's transpose. A note typed on a step that showed none replaces the slide / hold byte
 * and clears the step's keep-DMA bit, so the step starts the note in every row that plays the sequence (a later tied
 * step then ties to the typed note). Same length, byte-exact where nothing was edited. A removed note, a note whose
 * byte would leave 0..$7F (bit 7 is the slide flag), hit the hold note $32 of the versions that have it, or leave the
 * period table, an instrument past the sample byte, and two different edits of one shared byte (a sequence played in
 * several rows) are warnings, not written.
 */
import type { TrackerSong } from '@/engine/TrackerReplayer';
import { editedCells } from '@/lib/song/gridBaseline';
import { identifyMarkII, markIIPeriodCount } from '@/lib/import/formats/MarkIIParser';

export interface MarkIIExportResult {
  data: Uint8Array;
  filename: string;
  warnings: string[];
}

const MAX_NOTE_BYTE = 0x7f;
const HOLD_NOTE = 0x32;

export async function exportMarkII(song: TrackerSong): Promise<MarkIIExportResult> {
  const src = song.uadeEditableFileData;
  if (!src) throw new Error('Mark II export needs the module the song was loaded from');
  const layout = song.uadeVariableLayout;
  if (!layout || layout.formatId !== 'markII') throw new Error('Mark II export needs the layout the song was loaded with');
  const name = (song.uadeEditableFileName ?? 'module.mk2').split('/').pop() ?? 'module.mk2';
  const loaded = new Uint8Array(src);
  const version = identifyMarkII(loaded);
  if (!version) throw new Error('Mark II export: unknown player version');
  const periodCount = markIIPeriodCount(loaded, version);
  const out = new Uint8Array(loaded);
  const at = new Map((layout.noteBytes ?? []).map((n) => [`${n.pattern}:${n.channel}:${n.row}`, n]));
  const written = new Map<number, number>();
  const warnings: string[] = [];
  for (const { pattern, row, channel, cell } of editedCells(song.patterns)) {
    const where = `pattern ${pattern} voice ${channel + 1} row ${row}`;
    const n = at.get(`${pattern}:${channel}:${row}`);
    if (!n) {
      if (cell.note !== 0) warnings.push(`${where}: a note where the player plays none is not written`);
      continue;
    }
    if (cell.note !== n.note) {
      const nb = (cell.note - 1 - (n.transpose ?? 0)) & 0xff;
      const prior = written.get(n.offset);
      // An equal byte already written was checked by the cell that shares it (its row may hold the note in range).
      if (prior === undefined && (cell.note === 0 || cell.note > periodCount || nb > MAX_NOTE_BYTE || (version.holdsNote && nb === HOLD_NOTE))) {
        warnings.push(`${where}: note ${cell.note} needs a note byte the player cannot play under this transpose; not written`);
        continue;
      }
      if (prior !== undefined && prior !== nb) {
        warnings.push(`${where}: shares its note byte with an earlier edit (a sequence played more than once); not written`);
        continue;
      }
      out[n.offset] = nb;
      written.set(n.offset, nb);
      if (n.note === 0) out[n.offset + 2] &= ~1; // parameter bit 0, keep DMA: a typed note starts
    }
    // The sample byte sits before the note byte; bit 7 is the slide flag in the versions that mask it.
    const sampleAt = n.offset - 1;
    const keep = version.masksSample ? 0x80 : 0;
    const sample = cell.instrument - 1;
    if (cell.note === 0 || cell.instrument === 0 || sample === (loaded[sampleAt] & ~keep & 0xff)) continue;
    const sb = (loaded[sampleAt] & keep) | sample;
    const priorSample = written.get(sampleAt);
    if (sample > (0xff & ~keep) || (priorSample !== undefined && priorSample !== sb)) {
      warnings.push(`${where}: instrument ${cell.instrument} cannot be written to the step's sample byte; not written`);
      continue;
    }
    out[sampleAt] = sb;
    written.set(sampleAt, sb);
  }
  return { data: out, filename: name, warnings };
}
