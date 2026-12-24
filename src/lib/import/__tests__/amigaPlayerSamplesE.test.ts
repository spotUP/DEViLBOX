/**
 * EMS v6 (perception.ems): its 64 instruments were empty, so a key was silent. The rows are the records of the song's
 * instrument table as the format's own player reads them (e6_module_sample in third-party/nuade/players/emsv6), cut out
 * of the file by hand, not the output of the importer. The other formats of this group have no song on disk.
 */
import { it, expect } from 'vitest';
import { installRealWebAudio, resolveWorkletsFromPublic, servePublicToFetch } from '@/test/audio/realWebAudio';
import { NuadeHeadless } from '@/engine/nuade/nuadeHeadless';
import { nuadeSongSamples } from '@/engine/nuade/nuadeSongSamples';
import { importThroughUade } from '@/engine/__tests__/uadeImportHarness';
import { SR, renderKeys } from '@/engine/__tests__/uadeKeyHarness';
import { xmNoteToToneJS } from '@/lib/xmConversions';
import { parseEMSv6File } from '../formats/EMSv6Parser';
import { expectPlayerSample, gridInstrumentsMissing, samplers, songFile, type PlayerRow } from './helpers/playerInstruments';

installRealWebAudio();
resolveWorkletsFromPublic();
servePublicToFetch();

const FILE = 'ems/perception.ems', NAME = 'perception.ems';

const ROWS: PlayerRow[] = [
  [1, 104, 0, 0, '3a9b5be0065efd41a78dffae998201a6', ''], [2, 200, 0, 0, 'a9e4a49cceea41e0423b1ce5cfea9e40', ''],
  [3, 200, 0, 0, 'fca0c2b65409221f48dda3e1dd9b3df3', ''], [4, 296, 0, 0, 'e45ae4ed26f1d36b4519a40f6e461ade', ''],
  [5, 200, 0, 0, 'f060c4664f334c23af927f909c81d057', ''], [6, 200, 0, 0, '8fa2904349efaa97f040bc4f6105180a', ''],
  [7, 200, 0, 0, 'd92553ed027958ebda2d250798d536e7', ''], [8, 200, 0, 0, '65b0fb8e2c935ebbdae7b61faead88aa', ''],
  [9, 200, 0, 0, '77fade0fba42f44e80afed9877f20628', ''],
];

const parse = async (bytes: Uint8Array) =>
  parseEMSv6File(bytes.slice().buffer, NAME, await nuadeSongSamples(bytes, NAME, 'emsv6'));

it('an EMS v6 song has the sounds of the player, under the numbers the grid uses', async () => {
  const song = await parse(songFile(FILE));
  expect(samplers(song).map((i) => i.id)).toEqual(ROWS.map((r) => r[0]));
  for (const row of ROWS) expectPlayerSample(song, row);
  expect(gridInstrumentsMissing(song)).toEqual([]);
  const used = new Set(song.patterns.flatMap((p) => p.channels.flatMap((c) => c.rows.filter((r) => r.note > 0).map((r) => r.instrument))));
  expect([...used].filter((id) => !samplers(song).some((i) => i.id === id))).toEqual([]);
}, 120_000);

it('the samples do not change the notes', async () => {
  const bytes = songFile(FILE);
  expect((await parse(bytes)).patterns.map((p) => p.channels)).toEqual(parseEMSv6File(bytes.slice().buffer, NAME).patterns.map((p) => p.channels));
}, 120_000);

it('opening the file reads the grid and sounds of the player and leaves the audio to UADE', async () => {
  const { song } = await importThroughUade(FILE);
  expect(song.uadeVariableLayout?.formatId).toBe('emsv6');
  expect(samplers(song).map((i) => i.id)).toEqual(ROWS.map((r) => r[0]));
  expect(song.uadeEditableFileName).toBe(NAME);
  expect(song.uadeEditableFileData?.byteLength).toBe(songFile(FILE).length);
}, 120_000);

const onset = (a: Float32Array): number => a.findIndex((v) => Math.abs(v) > 0.0005);

/** The strongest frequency in the 180 frames (3.75 ms) from the first sound on. */
function pitchOf(audio: Float32Array): number {
  const at = onset(audio);
  expect(at).toBeGreaterThanOrEqual(0);
  let best = { hz: 0, power: 0 };
  for (let hz = 200; hz < 8000; hz += 5) {
    let re = 0, im = 0;
    for (let n = 0; n < 180; n++) {
      re += audio[at + n] * Math.cos(2 * Math.PI * hz * n / SR);
      im += audio[at + n] * Math.sin(2 * Math.PI * hz * n / SR);
    }
    const power = re * re + im * im;
    if (power > best.power) best = { hz, power };
  }
  return best.hz;
}

it('a key sounds the pitch the song has at the grid note', async () => {
  // The song's own sounds are clicks of noise without a pitch, so a sine with a period of 25 bytes takes their place in
  // the file; the player and the importer both read it from there. Tracks 1 to 3 end at once: track 4 is alone in its output.
  const bytes = songFile(FILE);
  const v = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const subsong = 0x22 + v.getUint32(0x0e), table = subsong + v.getUint32(0x12) + v.getUint32(0x16);
  for (let i = 0; i < ROWS.length; i++) {
    const start = table + v.getUint32(table + i * 4);
    for (let k = 0; k < ROWS[i][1]; k++) v.setInt8(start + k, Math.round(100 * Math.sin(2 * Math.PI * k / 25)));
  }
  const song = await parse(bytes);
  for (let c = 0; c < 3; c++) v.setUint16(subsong + v.getUint32(subsong + 4 + c * 4), 0xfffe);
  const nu = await NuadeHeadless.create(SR);
  nu.open(bytes, NAME, 'emsv6');
  nu.start(0);
  const heard = pitchOf(nu.render(SR * 2, true).voices[1]); // Paula voice 1 plays the mix of the tracks 2 and 4.

  const cell = song.patterns[0].channels[3].rows.find((r) => r.note > 0)!;
  const key = pitchOf(await renderKeys(song.instruments.find((i) => i.id === cell.instrument)!, [{ note: xmNoteToToneJS(cell.note)!, at: 0 }], 0.5));
  const cents = 1200 * Math.log2(key / heard);
  console.log(`[player-samples-e] note ${cell.note} instrument ${cell.instrument}: song ${heard} Hz, key ${key} Hz, ${cents.toFixed(0)} cents`);
  expect(Math.abs(cents)).toBeLessThanOrEqual(50);
}, 120_000);
