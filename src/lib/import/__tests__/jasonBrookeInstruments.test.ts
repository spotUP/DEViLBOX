/**
 * The instruments of a Jason Brooke song are the samples of the file, under the number the grid shows.
 * The expected rows are what the player's own C code (third-party/nuade/players/jasonbrooke) gives for each song, not output of this importer.
 */
import { describe, it, expect } from 'vitest';
import { exportJasonBrooke } from '@/lib/export/JasonBrookeExporter';
import { parseJasonBrookeFile } from '../formats/JasonBrookeParser';
import { expectPlayerSample, gridInstrumentsMissing, samplers, songFile, type PlayerRow } from './helpers/playerInstruments';

const FOLDER = 'jason-brooke/';

/** File, instrument slots, the player's samples. */
const SONGS: Array<[string, number, PlayerRow[]]> = [
  ['feud pal.jb', 5, [
    [1, 128, 0, 128, '5af9945f3d28ecf08812a278d05348cd', ''],
    [2, 128, 0, 128, 'f8e13c905b4e85bcb42404dde264e4b2', ''],
    [3, 128, 0, 128, '612bf020b13af2ed92e9779f5c040008', ''],
    [4, 128, 0, 128, 'a84dcfcbbbd3a458ee12bfb4245ec13f', ''],
    [5, 128, 0, 128, '47ebcdeda7e9c9f7bc60fe2b388c90ad', ''],
  ]],
  ['ikari warriors.jb', 13, [
    [3, 64, 0, 64, 'bf2933872506fd52b6a477d29ca1da31', ''],
    [4, 32, 0, 32, '21cc49750f06f0d2964e158b649a0c25', ''],
    [5, 128, 0, 128, '130ef08c33957559883ad3896d50e507', ''],
    [6, 32, 0, 32, '69c5b2437e4f68dd44c41afa3672d123', ''],
    [7, 16, 0, 16, '460a09b467a9dd96bd8e88dc7b4720e7', ''],
    [8, 26, 0, 26, 'e9f371eadddfb7ab0005b1aa2d2c1966', ''],
    [9, 6700, 0, 0, 'a8c27339b9bcda7c7e2b190ba7d18823', ''],
    [10, 3072, 0, 0, '7243d4634d618ed7a3f4210d37cb6ca0', ''],
    [11, 5422, 0, 0, '4c079ba71a9838d2a1f6ac32ace62e31', ''],
    [12, 2842, 0, 0, '281e828521ce3db8c286b23c31ab9b06', ''],
    [13, 10434, 0, 0, '09105ddf13c2696a3324843e48b0df05', ''],
  ]],
  ['ikari_warriors.jb', 13, [
    [3, 64, 0, 64, 'bf2933872506fd52b6a477d29ca1da31', ''],
    [4, 32, 0, 32, '21cc49750f06f0d2964e158b649a0c25', ''],
    [5, 128, 0, 128, '130ef08c33957559883ad3896d50e507', ''],
    [6, 32, 0, 32, '69c5b2437e4f68dd44c41afa3672d123', ''],
    [7, 16, 0, 16, '460a09b467a9dd96bd8e88dc7b4720e7', ''],
    [8, 26, 0, 26, 'e9f371eadddfb7ab0005b1aa2d2c1966', ''],
    [9, 6700, 0, 0, 'a8c27339b9bcda7c7e2b190ba7d18823', ''],
    [10, 3072, 0, 0, '7243d4634d618ed7a3f4210d37cb6ca0', ''],
    [11, 5422, 0, 0, '4c079ba71a9838d2a1f6ac32ace62e31', ''],
    [12, 2842, 0, 0, '281e828521ce3db8c286b23c31ab9b06', ''],
    [13, 10434, 0, 0, '09105ddf13c2696a3324843e48b0df05', ''],
  ]],
  ['pacland.jb', 27, [
    [1, 128, 0, 128, 'f09f35a5637839458e462e6350ecbce4', ''],
    [2, 128, 0, 128, 'bd51b4695fdac9edca4473dc3e266596', ''],
    [3, 128, 0, 128, '21dfa253eb94699bb27eae3d1e902437', ''],
    [4, 128, 0, 128, '43f18c191f1079c6b4e9a089230244b3', ''],
    [5, 128, 0, 128, 'b64c69c47340a3a9799d2084b75f72ea', ''],
    [6, 128, 0, 128, 'ed2121c82000fb2d74354a4c49ebe758', ''],
    [7, 128, 0, 128, '45bdc5032c531b8fa6241bf72a2ecd40', ''],
    [8, 128, 0, 128, '47e7c8e05045acd0322b454a06a8151f', ''],
    [9, 128, 0, 128, '2deff98af795edd7b37a5221702e4b77', ''],
    [10, 128, 0, 128, 'b94874f19390516142bcf3d47113f257', ''],
    [11, 128, 0, 128, '7014d7e2bac4271bb6fe8ef7a3648f26', ''],
    [12, 128, 0, 128, '0e373b0f820be9e46870b7306807bf39', ''],
    [13, 128, 0, 128, 'fcbf225f4baf55b2192fb177d75fcffb', ''],
    [14, 128, 0, 128, '1c881c18e7bdd9f13532a994b8598cae', ''],
    [15, 128, 0, 128, '403b1cd5bc77c2d9aa27570c0b92fec5', ''],
    [16, 128, 0, 128, '7f8ad5facf4648323cb650d3f43e8d51', ''],
    [17, 128, 0, 128, '4cfdd5030c06f6695dae5ac90339b5ab', ''],
    [18, 128, 0, 128, 'e10ac8b3ee6e738ccb1315b77243f1d5', ''],
    [19, 128, 0, 128, '21611329c20fd8fec6dcfc6dddb837ee', ''],
    [20, 128, 0, 128, 'd876b3b6aac9ea435c662b1979455422', ''],
    [21, 128, 0, 128, '68ca372d252a570a81aeb3dbe6e1f067', ''],
    [22, 128, 0, 128, '97b70672bdd2a685e07ccd4d5b83afa5', ''],
    [23, 128, 0, 128, '55abf947d6e8fd82bec854ebb2959e1f', ''],
    [24, 128, 0, 128, 'fadd5b625c30b8a47fc1326ccf27e75e', ''],
    [25, 128, 0, 128, '6b9a49dde75bfa96eecd6ab975352bb5', ''],
    [26, 128, 0, 128, 'e8b118cde056c74df517765fac2b6604', ''],
    [27, 128, 0, 128, '2a0670a74f780eb3f27d999b3d8fceaf', ''],
  ]],
  ['world darts.jb', 8, [
    [1, 128, 0, 128, '5af9945f3d28ecf08812a278d05348cd', ''],
    [2, 128, 0, 128, '528eda7b24d8d8eaa547f1671346b0c0', ''],
    [3, 128, 0, 128, 'f8e13c905b4e85bcb42404dde264e4b2', ''],
    [4, 128, 0, 128, '612bf020b13af2ed92e9779f5c040008', ''],
    [5, 128, 0, 128, '52fdd524e61380075e148848496c2565', ''],
    [6, 128, 0, 128, 'cde162866a3254402991577df43c3bd0', ''],
    [7, 128, 0, 128, '7203f7fadb54cd08e2ad8cb477c52fa0', ''],
    [8, 128, 0, 128, '6939e238365faf6d6ac95c06584e76c1', ''],
  ]],
];

const load = (file: string) => parseJasonBrookeFile(songFile(FOLDER + file).slice().buffer, file);

describe.each(SONGS)('Jason Brooke %s: instruments hold the samples the player plays', (file, slots, player) => {
  it('has exactly the samples of the file', () => {
    const song = load(file);
    expect(song.instruments).toHaveLength(slots);
    expect(samplers(song).map((i) => i.id)).toEqual(player.map(([id]) => id));
    expect(gridInstrumentsMissing(song)).toEqual([]);
    for (const row of player) expectPlayerSample(song, row);
  });

  it('an unedited song still saves the same bytes', async () => {
    expect(Buffer.compare(Buffer.from((await exportJasonBrooke(load(file))).data), Buffer.from(songFile(FOLDER + file)))).toBe(0);
  });
});
