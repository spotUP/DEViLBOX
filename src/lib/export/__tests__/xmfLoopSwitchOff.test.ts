// Regression: XMFExporter read `loop || loopType forward/pingpong`, so a loop switched off (loopType stays 'forward') still exported as a loop.
import { expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { parseXMFFile } from '@lib/import/formats/XMFParser';
import { exportXMF } from '../XMFExporter';

const src = new Uint8Array(readFileSync('public/templates/xmf.xmf'));

async function roundTrip(loop: boolean) {
  const song = parseXMFFile(src, 'xmf.xmf')!;
  delete song.xmfFileData; // the built path, where the sample header comes from the config
  const i = song.instruments.findIndex((x) => x.sample?.audioBuffer);
  song.instruments[i].sample = { ...song.instruments[i].sample!, loop, loopType: 'forward', loopStart: 10, loopEnd: 100 };
  const out = new Uint8Array(await (await exportXMF(song)).data.arrayBuffer());
  return parseXMFFile(out, 'x.xmf')!.instruments[i].sample!;
}

it('a loop switched off exports as no loop', async () => {
  expect((await roundTrip(false)).loop).toBeFalsy();
});

it('a loop switched on still exports', async () => {
  const s = await roundTrip(true);
  expect(s.loop).toBe(true);
  expect(s.loopEnd).toBeGreaterThan(s.loopStart);
});
