/**
 * The instruments of a GlueMon song are the sounds its player makes (third-party/nuade/players/gluemon): one looped
 * wave per note voice, and eight drum commands on voice 4 when the header holds "RM".
 */
import { describe, expect, it } from 'vitest';
import { dedicatedEngineSynthType, retagInstrumentsForUadeAudio } from '../parsers/withFallback';
import { parseGlueMonFile, readGlueMonInstrument } from '../formats/GlueMonParser';
import { gridInstrumentsMissing, songFile } from './helpers/playerInstruments';
import { nuadePeak } from './helpers/nuadeNoteLevel';

const REST = 0xff;
const signed = (b: number) => (b << 24) >> 24;

/** The same module with one sound only: `byte` on the first row of every pattern in `lane`, rests everywhere else. */
function oneNote(raw: Uint8Array, lane: number, byte: number): Uint8Array {
  const out = raw.slice();
  const song = parseGlueMonFile(raw.slice().buffer, 'x.glue');
  const layout = song.uadePatternLayout!;
  for (let at = layout.patternDataFileOffset; at < layout.patternDataFileOffset + layout.numPatterns * layout.rowsPerPattern * 4; at++) out[at] = REST;
  for (let p = 0; p < layout.numPatterns; p++) out[layout.patternDataFileOffset + p * layout.rowsPerPattern * 4 + lane] = byte;
  return out;
}

describe.each([['memphis.glue', 11], ['gnu-song.glue', 4]])('GlueMon %s', (file, count) => {
  const raw = songFile(`gluemon/${file}`);
  const parse = () => parseGlueMonFile(raw.slice().buffer, file);

  it(`lists the ${count} instruments the player has under the format's type, not one UADE placeholder`, () => {
    const song = parse();
    const types = Array(count).fill('GlueMonSynth');
    expect(song.instruments.map((i) => [i.id, i.name])).toEqual(types.map((_, i) => [i + 1, '']));
    expect(song.instruments.map((i) => dedicatedEngineSynthType(i))).toEqual(types);
    retagInstrumentsForUadeAudio(song, song.uadeEditableFileData!, file);
    expect(song.instruments.map((i) => i.synthType)).toEqual(types);
  });

  it('the grid points every note at an instrument of the list', () => {
    const song = parse();
    expect(gridInstrumentsMissing(song)).toEqual([]);
    for (const pattern of song.patterns) {
      pattern.channels.forEach((channel, voice) => channel.rows.forEach((cell) => {
        const drums = count === 11 && voice === 3;
        if (drums && cell.note) expect(cell.instrument).toBeGreaterThanOrEqual(4);
        else if (cell.instrument) expect(cell.instrument).toBe(voice + 1);
      }));
    }
  });

  it('every instrument sounds in the player', async () => {
    const empty = await nuadePeak(oneNote(raw, 0, REST), file, 'gluemon');
    expect(empty).toBe(0);
    for (let i = 0; i < count; i++) {
      const drum = count === 11 && i >= 3;
      const module = oneNote(raw, drum ? 3 : i, drum ? 0xc8 + i - 3 : 0x30);
      expect(await nuadePeak(module, file, 'gluemon'), `instrument ${i + 1}`).toBeGreaterThan(0.01);
    }
  });
});

it('memphis.glue: the decoded values are the bytes of the file and the constants of the player', () => {
  const raw = songFile('gluemon/memphis.glue');
  const [envelope, wave] = readGlueMonInstrument(raw, 1)!;
  expect(envelope.rows).toEqual([['Start volume', 0x40], ['Volume decay per tick', 2], ['Decay stops at', 0]]);
  expect([raw[0x13], raw[0x14], raw[0x15]]).toEqual([0x40, 2, 0]);
  expect(wave.rows.map(([, v]) => v).join(' ')).toBe(Array.from(raw.subarray(0x3e, 0x5e), signed).join(' '));
  expect(readGlueMonInstrument(raw, 3)![0].rows).toEqual([
    ['Wave', 'Ramp'], ['Start period', 0x710], ['Period change per tick', 255], ['Start volume', 64], ['Volume decay per tick', 8],
  ]);
  expect(readGlueMonInstrument(raw, 5)![1].rows.map(([, v]) => v).join(' ')).toBe(Array.from(raw.subarray(0x7e, 0x9e), signed).join(' '));
  expect(readGlueMonInstrument(raw, 11)).toBeNull();
});
