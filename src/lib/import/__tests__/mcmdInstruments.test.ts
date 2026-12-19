/**
 * The instruments of a MCMD song are the samples of the file, under the number the grid shows.
 * The expected rows are what the player's own C code (third-party/nuade/players/mcmd) gives for each song, under the volume sequence that plays the sample, not output of this importer.
 */
import { describe, it, expect } from 'vitest';
import { exportMcmd } from '@/lib/export/McmdExporter';
import { parseMcmdFile } from '../formats/MCMDParser';
import { expectPlayerSample, gridInstrumentsMissing, samplers, songFile, type PlayerRow } from './helpers/playerInstruments';

const FOLDER = 'mcmd/';

/** File, instrument slots, the player's samples. */
const SONGS: Array<[string, number, PlayerRow[]]> = [
  ['ep-trmonsterbusiness.mcmd', 7, [
    [1, 32, 0, 32, 'fa875f301f20239a825b8096d3672689', 'MC-01:FRECT_D'],
    [2, 3426, 0, 0, '29f4749734c35997397caf3a232f9ccf', 'MC-01:G-DRUM'],
    [3, 3554, 0, 0, '24a12a9ab54ce4f3793b5327af53762b', 'MC-01:G-KAGGE'],
    [4, 16, 0, 16, '883bade600849d06c1f8562345855e20', 'MC-01:3ECK_HI'],
    [5, 16, 0, 16, '883bade600849d06c1f8562345855e20', 'MC-01:3ECK_HI'],
    [6, 16, 0, 16, '883bade600849d06c1f8562345855e20', 'MC-01:3ECK_HI'],
    [7, 16, 0, 16, '883bade600849d06c1f8562345855e20', 'MC-01:3ECK_HI'],
  ]],
  ['- unknown/ep-trmonsterbusiness.mcmd', 7, [
    [1, 32, 0, 32, 'fa875f301f20239a825b8096d3672689', 'MC-01:FRECT_D'],
    [2, 3426, 0, 0, '29f4749734c35997397caf3a232f9ccf', 'MC-01:G-DRUM'],
    [3, 3554, 0, 0, '24a12a9ab54ce4f3793b5327af53762b', 'MC-01:G-KAGGE'],
    [4, 16, 0, 16, '883bade600849d06c1f8562345855e20', 'MC-01:3ECK_HI'],
    [5, 16, 0, 16, '883bade600849d06c1f8562345855e20', 'MC-01:3ECK_HI'],
    [6, 16, 0, 16, '883bade600849d06c1f8562345855e20', 'MC-01:3ECK_HI'],
    [7, 16, 0, 16, '883bade600849d06c1f8562345855e20', 'MC-01:3ECK_HI'],
  ]],
  ['- unknown/endless piracy crack intro.mcmd', 24, [
    [1, 32, 0, 32, 'cb2aa8560cf110b214aee5e3489dcea4', 'MC-01:RECT_D_E'],
    [2, 16, 0, 16, '883bade600849d06c1f8562345855e20', 'MC-01:3ECK_HI'],
    [3, 16, 0, 16, '883bade600849d06c1f8562345855e20', 'MC-01:3ECK_HI'],
    [4, 16, 0, 16, '883bade600849d06c1f8562345855e20', 'MC-01:3ECK_HI'],
    [5, 1602, 1024, 578, '4116e93e53ea946bd0b6b3ea738154e7', 'MC-01:WBASS3'],
    [6, 3426, 0, 0, '29f4749734c35997397caf3a232f9ccf', 'MC-01:G-DRUM'],
    [8, 32, 0, 32, 'b69cc01d4d967e087c294c78059def0e', 'MC-01:RECT_D_D'],
    [9, 32, 0, 32, '095fd5422375b922b9578c77de4b206f', 'MC-01:FRECT_7'],
    [10, 16, 0, 16, '883bade600849d06c1f8562345855e20', 'MC-01:3ECK_HI'],
    [11, 16, 0, 16, '883bade600849d06c1f8562345855e20', 'MC-01:3ECK_HI'],
    [12, 16, 0, 16, '883bade600849d06c1f8562345855e20', 'MC-01:3ECK_HI'],
    [13, 32, 0, 32, 'b69cc01d4d967e087c294c78059def0e', 'MC-01:RECT_D_D'],
    [14, 16, 0, 16, '883bade600849d06c1f8562345855e20', 'MC-01:3ECK_HI'],
    [15, 16, 0, 16, '883bade600849d06c1f8562345855e20', 'MC-01:3ECK_HI'],
    [16, 16, 0, 16, '883bade600849d06c1f8562345855e20', 'MC-01:3ECK_HI'],
    [17, 16, 0, 16, '883bade600849d06c1f8562345855e20', 'MC-01:3ECK_HI'],
    [18, 16, 0, 16, '883bade600849d06c1f8562345855e20', 'MC-01:3ECK_HI'],
    [19, 16, 0, 16, '883bade600849d06c1f8562345855e20', 'MC-01:3ECK_HI'],
    [20, 16, 0, 16, '883bade600849d06c1f8562345855e20', 'MC-01:3ECK_HI'],
    [21, 32, 0, 32, 'b69cc01d4d967e087c294c78059def0e', 'MC-01:RECT_D_D'],
    [22, 32, 0, 32, 'cb2aa8560cf110b214aee5e3489dcea4', 'MC-01:RECT_D_E'],
    [23, 32, 0, 32, '8d84d910c51c73637aaaaa75a9da5397', 'MC-01:FRECT_D'],
    [24, 16, 0, 16, '883bade600849d06c1f8562345855e20', 'MC-01:3ECK_HI'],
  ]],
  ['Zymox/ep-bbsintro91.mcmd', 22, [
    [1, 32, 0, 32, '643f494dce01754546b6419f8088c5ef', 'MC-01:FRECT_6'],
    [2, 13734, 13448, 284, '65d260dead891cb7e140151b8a584a71', 'MC-01:BASS_AMI'],
    [3, 9924, 0, 0, 'cec7442824e34e28e0f6560e5176d5da', 'MC-01:MOLL_AMI'],
    [4, 8096, 0, 0, '2603b9703f4a31845e5b9e0d8942fcef', 'MC-01:NEN_BDR'],
    [5, 9560, 0, 0, '04e34642c6f13eceaa2866f74a090a86', 'MC-01:NEN_SDR'],
    [6, 560, 0, 0, 'a95a73a7e2a63e00bd74bb2077bbcad4', 'MC-01:DOWNPING'],
    [7, 32, 0, 32, 'b8290398e0d729284ca73140a8044b33', 'MC-01:FRECT_1'],
    [8, 32, 0, 32, 'b8290398e0d729284ca73140a8044b33', 'MC-01:FRECT_1'],
    [9, 32, 0, 32, 'b8290398e0d729284ca73140a8044b33', 'MC-01:FRECT_1'],
    [10, 16, 0, 16, 'beb39ee61bd19ba3ce4f6a9b1c6dd071', 'MC-01:RECT_M_3'],
    [11, 32, 0, 32, '4caac8297ce9eb816139b46a6b5c7ef6', 'MC-01:RECT_D_0'],
    [12, 32, 0, 32, 'b8290398e0d729284ca73140a8044b33', 'MC-01:FRECT_1'],
    [13, 16, 0, 16, '4ad8c4eb78cf2de7ddb4090e1ff2e7f8', 'MC-01:RECT_M_2'],
    [14, 16, 0, 16, 'beb39ee61bd19ba3ce4f6a9b1c6dd071', 'MC-01:RECT_M_3'],
    [15, 10284, 0, 0, '0482fedc4211c41e4ea4f72162599f82', 'MC-01:DUR_AMI'],
    [16, 2330, 0, 0, '825c0e7b4f7d323a67c910c3394b648e', 'MC-01:NEN_HIHAT'],
    [17, 4512, 0, 0, '02a02f32cb3b5ed01ad859b006add685', 'MC-01:NEN_BDR+HIHT'],
    [18, 16, 0, 16, '81c47e7121b9b66d5523a159d61ec2bf', 'MC-01:SAEGE2'],
    [19, 13734, 13448, 284, '65d260dead891cb7e140151b8a584a71', 'MC-01:BASS_AMI'],
    [20, 32, 0, 32, 'b8290398e0d729284ca73140a8044b33', 'MC-01:FRECT_1'],
    [21, 9924, 0, 0, 'cec7442824e34e28e0f6560e5176d5da', 'MC-01:MOLL_AMI'],
    [22, 560, 0, 0, 'a95a73a7e2a63e00bd74bb2077bbcad4', 'MC-01:DOWNPING'],
  ]],
  ['Zymox/ep-crenchantedland.mcmd', 24, [
    [1, 32, 0, 32, 'cb2aa8560cf110b214aee5e3489dcea4', 'MC-01:RECT_D_E'],
    [2, 16, 0, 16, '883bade600849d06c1f8562345855e20', 'MC-01:3ECK_HI'],
    [3, 16, 0, 16, '883bade600849d06c1f8562345855e20', 'MC-01:3ECK_HI'],
    [4, 16, 0, 16, '883bade600849d06c1f8562345855e20', 'MC-01:3ECK_HI'],
    [5, 1602, 1024, 578, '4116e93e53ea946bd0b6b3ea738154e7', 'MC-01:WBASS3'],
    [6, 3426, 0, 0, '29f4749734c35997397caf3a232f9ccf', 'MC-01:G-DRUM'],
    [7, 3554, 0, 0, '24a12a9ab54ce4f3793b5327af53762b', 'MC-01:G-KAGGE'],
    [8, 32, 0, 32, 'b69cc01d4d967e087c294c78059def0e', 'MC-01:RECT_D_D'],
    [9, 32, 0, 32, '095fd5422375b922b9578c77de4b206f', 'MC-01:FRECT_7'],
    [10, 16, 0, 16, '883bade600849d06c1f8562345855e20', 'MC-01:3ECK_HI'],
    [11, 16, 0, 16, '883bade600849d06c1f8562345855e20', 'MC-01:3ECK_HI'],
    [12, 16, 0, 16, '883bade600849d06c1f8562345855e20', 'MC-01:3ECK_HI'],
    [13, 32, 0, 32, 'b69cc01d4d967e087c294c78059def0e', 'MC-01:RECT_D_D'],
    [14, 16, 0, 16, '883bade600849d06c1f8562345855e20', 'MC-01:3ECK_HI'],
    [15, 16, 0, 16, '883bade600849d06c1f8562345855e20', 'MC-01:3ECK_HI'],
    [16, 16, 0, 16, '883bade600849d06c1f8562345855e20', 'MC-01:3ECK_HI'],
    [17, 16, 0, 16, '883bade600849d06c1f8562345855e20', 'MC-01:3ECK_HI'],
    [18, 16, 0, 16, '883bade600849d06c1f8562345855e20', 'MC-01:3ECK_HI'],
    [19, 16, 0, 16, '883bade600849d06c1f8562345855e20', 'MC-01:3ECK_HI'],
    [20, 16, 0, 16, '883bade600849d06c1f8562345855e20', 'MC-01:3ECK_HI'],
    [21, 32, 0, 32, 'b69cc01d4d967e087c294c78059def0e', 'MC-01:RECT_D_D'],
    [22, 32, 0, 32, 'cb2aa8560cf110b214aee5e3489dcea4', 'MC-01:RECT_D_E'],
    [23, 32, 0, 32, '8d84d910c51c73637aaaaa75a9da5397', 'MC-01:FRECT_D'],
    [24, 16, 0, 16, '883bade600849d06c1f8562345855e20', 'MC-01:3ECK_HI'],
  ]],
];

const load = (file: string) => parseMcmdFile(songFile(FOLDER + file).slice().buffer, file);

describe.each(SONGS)('MCMD %s: instruments hold the samples the player plays', (file, slots, player) => {
  it('has exactly the samples of the file', () => {
    const song = load(file);
    expect(song.instruments).toHaveLength(slots);
    expect(samplers(song).map((i) => i.id)).toEqual(player.map(([id]) => id));
    expect(gridInstrumentsMissing(song)).toEqual([]);
    for (const row of player) expectPlayerSample(song, row);
  });

  it('an unedited song still saves the same bytes', async () => {
    expect(Buffer.compare(Buffer.from((await exportMcmd(load(file))).data), Buffer.from(songFile(FOLDER + file)))).toBe(0);
  });
});

it('tunes an instrument by the pitch value of its frequency sequence', () => {
  const rate = (file: string, id: number) => samplers(load(file)).find((i) => i.id === id)!.sample!.sampleRate;
  // 7: one tick an octave up, then its own pitch. 2: the drum plays period 428 itself. 3: the drum plays note 40, sixteen above C-2.
  expect(rate('ep-trmonsterbusiness.mcmd', 7)).toBe(8287);
  expect(rate('ep-trmonsterbusiness.mcmd', 2)).toBe(8287);
  expect(rate('ep-trmonsterbusiness.mcmd', 3)).toBe(20882);
});
