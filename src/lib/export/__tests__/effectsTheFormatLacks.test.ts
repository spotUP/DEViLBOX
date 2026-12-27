/**
 * An effect a format has no command for was cut to the format's 4 bits and became another command (14 33 played as 04 33) in the
 * per-cell writers: live edits, and edits saved into a loaded module. It must be left out, and named when the file is saved.
 */
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import type { TrackerSong } from '@/engine/TrackerReplayer';
import type { TrackerCell } from '@/types';
import { baselineOf, setGridBaseline } from '@/lib/song/gridBaseline';
import { getCellFileOffset } from '@/engine/uade/UADEPatternEncoder';
import { encodeIMSCell } from '@/engine/uade/encoders/IMSEncoder';
import { encodeKRISCell } from '@/engine/uade/encoders/KRISEncoder';
import { encodeUNICCell } from '@/engine/uade/encoders/UNICEncoder';
import { encodeStartrekkerAMCell } from '@/engine/uade/encoders/StartrekkerAMEncoder';
import { encodeDTM204Cell } from '@/engine/uade/encoders/DTMEncoder';
import { encodeMODCell } from '@/engine/uade/encoders/MODEncoder';
import { encodeQCCell } from '@/engine/uade/encoders/QuadraComposerEncoder';
import { encodeNRUCell } from '@/engine/uade/encoders/NRUEncoder';
import { encodeMTMCell } from '@/engine/uade/encoders/MTMEncoder';
import { encodePreTrackerCell, patchPreTrackerCells } from '../PreTrackerExporter';
import { exportNRU } from '../NRUExporter';
import { exportMTM } from '../MTMExporter';
import { exportSTM } from '../STMExporter';
import { exportFAR } from '../FARExporter';
import { parseNRUFile } from '@/lib/import/formats/NRUParser';
import { parseMTMFile } from '@/lib/import/formats/MTMParser';
import { parseSTMFile } from '@/lib/import/formats/STMParser';
import { parseFARFile } from '@/lib/import/formats/FARParser';
import { parsePreTrackerFile } from '@/lib/import/formats/PreTrackerParser';

const cell = (effTyp: number, eff: number): TrackerCell => ({ note: 37, instrument: 1, volume: 0, effTyp, eff, effTyp2: 0, eff2: 0 });
const bytesOf = (path: string): ArrayBuffer => Uint8Array.from(readFileSync(path)).buffer;
const effectWarnings = (warnings: string[]): string[] => warnings.filter((w) => w.startsWith('Effect ')).map((w) => w.split(' has no ')[0]);

describe('an effect above 0F is not written as another command', () => {
  const encoders: Array<[string, (c: TrackerCell) => Uint8Array | number[]]> = [
    ['IMS', encodeIMSCell], ['KRIS', encodeKRISCell], ['UNIC', encodeUNICCell], ['StarTrekker AM', encodeStartrekkerAMCell],
    ['DTM 2.04', encodeDTM204Cell], ['DTM with ProTracker cells, and MOD', encodeMODCell], ['Quadra Composer', encodeQCCell],
    ['NoiseRunner', encodeNRUCell], ['MultiTracker', encodeMTMCell], ['PreTracker', encodePreTrackerCell],
  ];
  it.each(encoders)('%s', (_name, encode) => {
    const none = [...encode(cell(0, 0))];
    expect([...encode(cell(0x14, 0x33))]).toEqual(none);
    expect([...encode(cell(0x10, 0x20))]).toEqual(none);
    expect([...encode(cell(0x04, 0x34))]).not.toEqual(none);
  });
});

describe('NoiseRunner', () => {
  const load = async () => (await parseNRUFile(bytesOf('public/data/songs/noiserunner/howiedavies.nru'), 'howiedavies.nru'))!;

  it('a cell without an effect does not read back as tone portamento', async () => {
    const back = (await load()).uadePatternLayout!.decodeCell!(encodeNRUCell(cell(0, 0)));
    expect([back.effTyp, back.eff]).toEqual([0, 0]);
  });

  it('names the effect it leaves out, in an edited and in a rebuilt module', async () => {
    const song = await load();
    const rows = song.patterns[0].channels[0].rows;
    rows[1] = cell(0x14, 0x33);
    expect(effectWarnings((await exportNRU(song)).warnings)).toEqual(['Effect 14']);

    const channels = song.patterns[0].channels.map((c, ch) => ({
      ...c, rows: c.rows.map((_, r) => (ch === 0 && r === 1 ? cell(0x14, 0x33) : { ...cell(0, 0), note: 0, instrument: 0 })),
    }));
    const rebuilt = await exportNRU({
      ...song, patterns: [{ ...song.patterns[0], channels }], songPositions: [0], songLength: 1,
      uadeEditableFileData: undefined, uadePatternLayout: undefined, libopenmptFileData: undefined,
    });
    expect(effectWarnings(rebuilt.warnings)).toEqual(['Effect 14']);
    const at = 1084 + 16;
    expect([...new Uint8Array(await rebuilt.data.arrayBuffer()).subarray(at, at + 2)]).toEqual([0x0C, 0]);
  });
});

it('PreTracker names the effect it leaves out', async () => {
  const file = bytesOf('public/data/songs/pretracker/the little things.prt');
  const { patterns } = await parsePreTrackerFile(file, 'a.prt');
  const p = patterns.findIndex((pat) => pat.importMetadata?.prtTrackMap?.[0]);
  patterns[p].channels[0].rows[0] = cell(0x14, 0x33);
  const warnings: string[] = [];
  await patchPreTrackerCells(new Uint8Array(file.slice(0)), patterns, warnings);
  expect(effectWarnings(warnings)).toEqual(['Effect 14']);
});

describe('edits saved into a loaded module', () => {
  type Save = (song: TrackerSong) => Promise<{ data: Uint8Array; warnings: string[] }>;
  type Parse = (b: ArrayBuffer, name: string) => Promise<TrackerSong>;

  /** Put these effects on empty cells of the module, save it, and read the same cells back. */
  async function roundTrip(path: string, parse: Parse, save: Save, effects: Array<[number, number]>) {
    const song = await parse(bytesOf(path), path);
    setGridBaseline(baselineOf(song.patterns));
    const layout = song.uadePatternLayout!;
    const used = new Set<number>();
    const places: Array<[number, number, number]> = [];
    song.patterns.forEach((pat, p) => pat.channels.forEach((ch, c) => ch.rows.forEach((was, r) => {
      const at = getCellFileOffset(layout, p, r, c);
      if (places.length === effects.length || at < 0 || used.has(at) || was.note || was.effTyp || was.eff || was.effTyp2) return;
      used.add(at);
      places.push([p, r, c]);
    })));
    expect(places).toHaveLength(effects.length);
    places.forEach(([p, r, c], i) => {
      const rows = song.patterns[p].channels[c].rows;
      rows[r] = { ...rows[r], effTyp: effects[i][0], eff: effects[i][1] };
    });
    const out = await save(song);
    const back = await parse(Uint8Array.from(out.data).buffer, path);
    return {
      effects: places.map(([p, r, c]) => { const x = back.patterns[p].channels[c].rows[r]; return [x.effTyp, x.eff]; }),
      named: effectWarnings(out.warnings).sort(),
    };
  }

  it('MultiTracker', async () => {
    const got = await roundTrip('public/data/songs/multi-tracker/anonymous in 4ce.mtm', parseMTMFile, exportMTM, [[0x14, 0x33], [0x04, 0x34], [0x08, 0x80]]);
    expect(got).toEqual({ effects: [[0, 0], [0x04, 0x34], [0, 0]], named: ['Effect 08 80', 'Effect 14'] });
  });

  it('Scream Tracker 2 keeps an arpeggio and does not turn a tempo into a speed', async () => {
    const got = await roundTrip('public/data/songs/scream-tracker-2/slideshow i.stm', parseSTMFile, exportSTM, [[0x14, 0x33], [0x04, 0x34], [0x00, 0x37], [0x0F, 0x7D]]);
    expect(got).toEqual({ effects: [[0, 0], [0x04, 0x34], [0x00, 0x37], [0, 0]], named: ['Effect 0F 7D', 'Effect 14'] });
  });

  it('Farandole Composer', async () => {
    const got = await roundTrip('public/data/songs/farandole-composer/m31.far', parseFARFile, exportFAR, [[0x14, 0x33], [0x01, 0xF4]]);
    expect(got).toEqual({ effects: [[0, 0], [0x01, 0xF4]], named: ['Effect 14'] });
  });
});
