/**
 * The instruments of a Mark II song are the samples of the file, under the number the grid shows.
 * The expected rows are what the player's own C code (third-party/nuade/players/markii) gives for the song, not output of this importer.
 */
import { it, expect } from 'vitest';
import { parseMarkIIFile } from '../formats/MarkIIParser';
import { soundlessSlotIds } from '@/lib/instruments/soundlessSlots';
import { samplePcm8 } from '@/lib/export/chipRamSamplePatch';
import { retagInstrumentsForUadeAudio } from '../parsers/withFallback';
import { expectPlayerSample, gridInstrumentsMissing, samplers, songFile, type PlayerRow } from './helpers/playerInstruments';

const PLAYER: PlayerRow[] = [
  [2, 19330, 0, 19330, 'a2e6e2722552882b604c2ff20dc7a57b', ''],
  [3, 9184, 0, 9184, '6021d5ea9a742ac9e0ad3089d1838e0b', ''],
  [4, 2400, 0, 2400, '6864d9e9ae4982c76cb00b3de37739e6', ''],
  [5, 1568, 0, 1568, '684b3d4647880f10c81c7e176475f337', ''],
  [6, 2054, 0, 2054, '027f3bdd1832e6cd617d09e7f938dab3', ''],
  [7, 2016, 0, 2016, '38cc3fb1762bf7a754edf0060f3508d6', ''],
  [8, 3588, 0, 3588, 'b6e6e32f7fd2914d8c50dcab032fa905', ''],
  [9, 8768, 0, 8768, '77122ecbc323d5e5ba73e5ad94bc6334', ''],
  [10, 5002, 0, 5002, 'a99ebec2914d5741c4d83f07af663caa', ''],
  [11, 4130, 0, 4130, '671c00e619fb69c83aef906af8d3c882', ''],
  [12, 3648, 0, 3648, '5a5c0044b59a658ac0e87d1f2900d47b', ''],
  [13, 19746, 0, 19746, 'd177b589f57f2f3d9e7688e056e5678a', ''],
  [14, 3968, 0, 3968, 'dcf6344900a99c8aac410ac046611368', ''],
  [15, 17920, 0, 17920, 'c05c4441e9f3f3378b852eff2696251a', ''],
  [16, 5120, 0, 5120, '98498492261deef29fe6c3653fa2a684', ''],
  [17, 6592, 0, 6592, 'a4cf44a9bffdf70104abfa8233629768', ''],
  [18, 512, 0, 512, '04281c41a16645c56e5ef8e735633e4a', ''],
  [19, 7352, 0, 7352, '1e9ab59c4c6c2f05c5fcb81debc98826', ''],
  [20, 7168, 0, 7168, '3b430b084b8e23935b4b192070f0d9d3', ''],
  [21, 5374, 0, 5374, '7bac49a40a4539687d92b6386cb51dd2', ''],
  [22, 8478, 0, 8478, '037894be24eff633e5d641de145c1eac', ''],
  [23, 7668, 0, 7668, 'b8b258bb38cc91c75fa021ecb7dc049c', ''],
];

it('Mark II astarrsonix.mk2: instruments hold the samples the player plays', () => {
  const song = parseMarkIIFile(songFile('mark-ii/astarrsonix.mk2').slice().buffer, 'astarrsonix.mk2');
  expect(samplers(song).map((i) => i.id)).toEqual([1, ...PLAYER.map(([id]) => id)]);
  for (const row of PLAYER) expectPlayerSample(song, row);
  expect(gridInstrumentsMissing(song)).toEqual([]);
});

it('Mark II astarrsonix.mk2: slot 1 is the empty sound its steps play, not a sample that fails to sound', () => {
  const file = songFile('mark-ii/astarrsonix.mk2');
  const song = parseMarkIIFile(file.slice().buffer, 'astarrsonix.mk2');
  retagInstrumentsForUadeAudio(song, file.slice().buffer, 'astarrsonix.mk2');
  const played = song.patterns.flatMap((p) => p.channels.flatMap((c) => c.rows)).filter((r) => r.instrument === 1);
  expect(played.length).toBeGreaterThan(0);
  // The first entry of the sample table: offset 0, length 1 word, and that word is zero in the file.
  expect([...file.subarray(0x396, 0x39e)]).toEqual([0, 0, 0, 0, 0, 0, 0, 1]);
  expect([...file.subarray(0x72fa, 0x72fc)]).toEqual([0, 0]);
  const slot = song.instruments[0];
  expect([slot.id, slot.name, slot.synthType, slot.metadata?.emptySound]).toEqual([1, '', 'Sampler', true]);
  expect(samplePcm8(slot.sample!)!.every((byte) => byte === 0)).toBe(true);
  expect([...soundlessSlotIds(song.instruments)]).toEqual([1]);
  expect(song.instruments.filter((i) => i.metadata?.emptySound).map((i) => i.id)).toEqual([1]);
});
