/**
 * MIDILoricielExporter.ts - save an edited MIDI Loriciel song ("MIDI.<tune>", Standard MIDI File played by the
 * Loriciel eagleplayer with its SMPL.<tune> bank).
 *
 * The grid is the player's schedule of the MIDI file (MIDILoricielParser.ts). Starts from the song's module and
 * hands every grid cell that differs from the module's own reading to MIDILoricielEncoder, which moves MIDI events
 * so the player plays the edit. An unedited song saves byte-exact. Grid edits made while the song played on the
 * EaglePlayer are already in the module (eaglePlayerModuleEdits.ts); re-reading it finds no difference for those.
 *
 * Not stored (a warning says so): an edited cell that still differs in a re-read of the saved module - an edit the
 * encoder has no MIDI event for. The SMPL bank is not written; it stays the companion file beside the module.
 */
import type { TrackerSong } from '@/engine/TrackerReplayer';
import type { TrackerCell } from '@/types';
import { decodeMIDILoriciel, findLoricielBank, type DecodedMIDILoriciel } from '@/lib/import/formats/MIDILoricielParser';
import { encodeMIDILoricielGridEdits, type LoricielGridEdit } from '@/lib/import/formats/MIDILoricielEncoder';

const sameCell = (a: TrackerCell, b: TrackerCell): boolean =>
  a.note === b.note && a.instrument === b.instrument && a.volume === b.volume
  && a.effTyp === b.effTyp && a.eff === b.eff && (a.effTyp2 ?? 0) === (b.effTyp2 ?? 0) && (a.eff2 ?? 0) === (b.eff2 ?? 0);

/** Grid cells of `song` that differ from the module's reading `dec`, as pattern / row / channel edits. */
function gridEdits(song: TrackerSong, dec: DecodedMIDILoriciel): LoricielGridEdit[] {
  const per = dec.layout.rowsPerPattern;
  const edits: LoricielGridEdit[] = [];
  song.patterns.forEach((pattern, pi) => {
    pattern.channels.forEach((channel, c) => {
      channel.rows.forEach((cell, r) => {
        const shown = dec.grid[c]?.[pi * per + r];
        if (shown && cell && !sameCell(cell, shown)) edits.push({ pattern: pi, row: r, channel: c, cell });
      });
    });
  });
  return edits;
}

export async function exportMIDILoriciel(song: TrackerSong): Promise<{ data: Uint8Array; filename: string; warnings: string[] }> {
  const source = song.eaglePlayerFileData ?? song.uadeEditableFileData;
  if (song.eaglePlayerId !== 'MIDILoriciel' || !source) throw new Error('Not a MIDI Loriciel song loaded for editing');
  const name = fileName(song);
  const bank = findLoricielBank(name, song.uadeCompanionFiles);
  if (!bank) throw new Error('MIDI Loriciel: the song carries no SMPL bank');
  const module = new Uint8Array(source);
  const edits = gridEdits(song, decodeMIDILoriciel(module, bank));
  if (edits.length === 0) return { data: module.slice(), filename: name, warnings: [] };

  const data = encodeMIDILoricielGridEdits(module, bank, edits);
  // Only the edited cells count: the player re-allocates voices, so unedited cells may move as a result.
  const after = decodeMIDILoriciel(data, bank);
  const per = after.layout.rowsPerPattern;
  const left = edits.filter((e) => { const shown = after.grid[e.channel]?.[e.pattern * per + e.row]; return !shown || !sameCell(e.cell, shown); }).length;
  const warnings = left > 0 ? [`${left} edited cell(s) have no MIDI event the player would play; not stored`] : [];
  return { data, filename: name, warnings };
}

function fileName(song: TrackerSong): string {
  const name = song.eaglePlayerFileName ?? song.uadeEditableFileName ?? 'MIDI.song';
  return name.split('/').pop() ?? name;
}
