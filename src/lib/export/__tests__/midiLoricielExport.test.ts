/**
 * MIDI Loriciel save: the native export router picks MIDILoricielExporter for a song on the EaglePlayer, an
 * unedited song saves byte for byte (every corpus song with its SMPL bank), and grid edits come back on re-import.
 */
import { describe, it, expect } from 'vitest';
import { readFileSync, readdirSync } from 'fs';
import { join } from 'path';
import type { TrackerSong } from '@/engine/TrackerReplayer';
import { parseMIDILoricielFile, decodeMIDILoriciel } from '@/lib/import/formats/MIDILoricielParser';
import { exportMIDILoriciel } from '../MIDILoricielExporter';
import { selectNativeExporter } from '../nativeExportRouter';

const DIR = join(process.cwd(), 'public/data/songs/michel-winogradoff');
const SONGS = readdirSync(DIR).filter((f) => f.startsWith('MIDI.')).map((f) => f.slice(5));
const ab = (u: Uint8Array) => u.buffer.slice(u.byteOffset, u.byteOffset + u.byteLength) as ArrayBuffer;

/** The song as the import hands it to the EaglePlayer (withEaglePlayer.playOnEaglePlayer). */
function loadSong(tune: string): { song: TrackerSong; module: Uint8Array; bank: Uint8Array } {
  const module = new Uint8Array(readFileSync(join(DIR, `MIDI.${tune}`)));
  const bank = new Uint8Array(readFileSync(join(DIR, `SMPL.${tune}`)));
  const companions = new Map([[`SMPL.${tune}`, ab(bank)]]);
  const song = parseMIDILoricielFile(ab(module), `MIDI.${tune}`, companions);
  Object.assign(song, { eaglePlayerId: 'MIDILoriciel', eaglePlayerFileData: ab(module), eaglePlayerFileName: `MIDI.${tune}`, uadeCompanionFiles: companions });
  return { song, module, bank };
}

describe('MIDI Loriciel export', () => {
  it('the router dispatches to the MIDI Loriciel exporter', () => {
    expect(selectNativeExporter(loadSong(SONGS[0]).song)?.id).toBe('midiLoriciel');
  });

  it.each(SONGS)('%s: unedited save is byte-exact', async (tune) => {
    const { song, module } = loadSong(tune);
    const out = await exportMIDILoriciel(song);
    expect(out.warnings).toEqual([]);
    expect(out.filename).toBe(`MIDI.${tune}`);
    expect([...out.data]).toEqual([...module]);
  });

  it('a changed note and a cleared note are saved and read back', async () => {
    const { song, bank } = loadSong('Cartoons 2');
    const dec = decodeMIDILoriciel(new Uint8Array(song.eaglePlayerFileData!), bank);
    const per = dec.layout.rowsPerPattern;
    const [a, b] = dec.schedule.noteOns;
    const at = (n: typeof a) => { const row = Math.floor(n.row / dec.layout.speed); return { p: Math.floor(row / per), r: row % per, c: n.voice }; };
    const x = at(a);
    const y = at(b);
    expect(x.p !== y.p || x.r !== y.r || x.c !== y.c).toBe(true);
    const cellX = song.patterns[x.p].channels[x.c].rows[x.r];
    song.patterns[x.p].channels[x.c].rows[x.r] = { ...cellX, note: cellX.note + 2 };
    song.patterns[y.p].channels[y.c].rows[y.r] = { note: 0, instrument: 0, volume: 0, effTyp: 0, eff: 0, effTyp2: 0, eff2: 0 };

    const out = await exportMIDILoriciel(song);
    expect(out.warnings).toEqual([]);
    const after = decodeMIDILoriciel(out.data, bank);
    expect(after.grid[x.c][x.p * per + x.r].note).toBe(cellX.note + 2);
    expect(after.grid[y.c][y.p * per + y.r].note).toBe(0);
    expect(after.schedule.noteOns.length).toBe(dec.schedule.noteOns.length - 1);
  });
});
