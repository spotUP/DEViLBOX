/**
 * The instruments of a Leggless Music Editor song are the samples of the file, under the number the grid shows.
 * The expected rows are what the player's own C code (third-party/nuade/players/legglessmusiceditor) gives for each song, not output of this importer.
 */
import { describe, it, expect } from 'vitest';
import { exportLME } from '@/lib/export/LMEExporter';
import { dedicatedEngineSynthType, retagInstrumentsForUadeAudio } from '../parsers/withFallback';
import { parseLMEFile, readLMEInstrument } from '../formats/LMEParser';
import { nuadePeak } from './helpers/nuadeNoteLevel';
import { expectPlayerSample, gridInstrumentsMissing, samplers, songFile, type PlayerRow } from './helpers/playerInstruments';

const FOLDER = 'leggless-music-editor/';

/** File, instrument slots, the player's samples. */
const SONGS: Array<[string, number, PlayerRow[]]> = [
  ['the punisher gameover.lme', 6, [
    [4, 3004, 0, 0, 'db47df383154b2d1c3f177b75cd269be', ''],
    [5, 2882, 0, 0, '6ad9ea532f05352f77cf50bcc7172560', ''],
  ]],
];

const load = (file: string) => parseLMEFile(songFile(FOLDER + file).slice().buffer, file);

describe.each(SONGS)('Leggless Music Editor %s: instruments hold the samples the player plays', (file, slots, player) => {
  it('has exactly the samples of the file', () => {
    const song = load(file);
    expect(song.instruments).toHaveLength(slots);
    expect(samplers(song).map((i) => i.id)).toEqual(player.map(([id]) => id));
    for (const row of player) expectPlayerSample(song, row);
  });

  it('an unedited song still saves the same bytes', async () => {
    expect(Buffer.compare(Buffer.from((await exportLME(load(file))).data), Buffer.from(songFile(FOLDER + file)))).toBe(0);
  });
});

/** Bytes of one instrument record, and the records' place in the file (lme_module.c). */
const RECORD = 0x3a;

describe('the punisher gameover.lme: the instruments the player generates', () => {
  const FILE = 'the punisher gameover.lme';
  const file = songFile(FOLDER + FILE);
  const view = new DataView(file.buffer, file.byteOffset, file.byteLength);
  const records = 0x28 + view.getUint32(0x28);

  it('names them after the format, with no UADE placeholder, also on the native engine', () => {
    const song = load(FILE);
    const types = ['LMESynth', 'LMESynth', 'LMESynth', 'Sampler', 'Sampler', 'LMESynth'];
    expect(song.instruments.map((i) => i.synthType)).toEqual(types);
    expect(song.instruments.map(dedicatedEngineSynthType)).toEqual(types);
    retagInstrumentsForUadeAudio(song, song.uadeEditableFileData!, FILE);
    expect(song.instruments.map((i) => i.synthType)).toEqual(types);
  });

  it('shows the values of the record in the file', () => {
    for (const index of [0, 1, 2, 5]) {
      const at = records + index * RECORD;
      const rows = new Map(readLMEInstrument(file, index)!.flatMap((g) => g.rows));
      expect(view.getUint16(at + 0x26)).toBe(1);
      expect(rows.get('Wave type')).toBe('Pulse, growing first');
      expect(rows.get('Wave length in bytes')).toBe(view.getUint16(at + 4) * 2);
      expect(rows.get('Volume')).toBe(view.getInt16(at + 6));
      expect(rows.get('Step per tick')).toBe(view.getInt16(at + 0x10));
      expect(rows.get('Attack maximum')).toBe(view.getInt16(at + 0x1e));
      expect(rows.get('Decay per tick')).toBe(view.getInt16(at + 0x22));
      expect(rows.get('Maximum width')).toBe(view.getInt16(at + 0x2c));
      expect(rows.get('First level')).toBe(view.getInt8(at + 0x33));
      expect(rows.get('Second level')).toBe(view.getInt8(at + 0x35));
    }
    expect(readLMEInstrument(file, 6)).toBeNull();
  });

  it('puts the number of each selected instrument in the grid', () => {
    const song = load(FILE);
    expect(gridInstrumentsMissing(song)).toEqual([]);
    // First event of voice 1: position list, pattern table, event flags with an instrument word.
    const pattern = view.getUint16(0x28 + view.getUint32(0x38)) & 0x7fff;
    const event = 0x28 + view.getUint32(0x30) + view.getUint32(0x28 + view.getUint32(0x2c) + 4 * pattern);
    expect(view.getUint16(event) & 2).toBe(2);
    expect(song.patterns[0].channels[0].rows[0].instrument).toBe(view.getUint16(event + 2) + 1);
  });

  it('every instrument sounds in the player', async () => {
    const peak = (index: number, stop = false) => {
      const song = new Uint8Array(file.length + 10);
      song.set(file);
      const out = new DataView(song.buffer);
      const data = 0x28 + view.getUint32(0x30);
      for (let p = 0x28 + view.getUint32(0x2c); p < data; p += 4) out.setUint32(p, file.length - data);
      // One event: select the instrument, 100 ticks, note 12; or a stop event. Then the pattern end.
      (stop ? [1, 100, 0x8000] : [2, index, 100, 12, 0x8000]).forEach((w, i) => out.setUint16(file.length + i * 2, w));
      return nuadePeak(song, FILE, 'legglessmusiceditor');
    };
    expect(await peak(0, true)).toBe(0);
    for (let i = 0; i < 6; i++) expect(await peak(i), `instrument ${i + 1}`).toBeGreaterThan(0.01);
  });
});
