/**
 * Old .fur time base: FurnaceSongParser folds timeBase + 1 into the speeds (fur.cpp), and Furnace .fur playback reads it
 * nowhere else (09/0F/EDxx values are not scaled), so the Banjo export must not multiply speeds or effect values by it again.
 */
import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { parseFurnaceSong } from '../../../import/formats/FurnaceSongParser';
import { furnaceToBanjo, type BanjoLayout } from '../banjoSong';

const root = join(__dirname, '../../../../..');
const layout = JSON.parse(readFileSync(join(root, 'public/sms/player.json'), 'utf8')) as BanjoLayout;
const load = async (timeBase: number) => {
  const b = readFileSync(join(root, 'public/data/songs/furnace/sn7/gg_silver_surfer_st1.fur'));
  const m = await parseFurnaceSong(b.buffer.slice(b.byteOffset, b.byteOffset + b.length) as ArrayBuffer);
  const s = m.subsongs[0];
  s.timeBase = timeBase; // parser output of an old file: speeds already multiplied, timeBase kept for display
  // Make sure the song carries speed and delay effects whatever the fixture holds.
  const row = m.patterns.get(`0_0_${s.orders[0][0]}`)!.rows[0];
  row.effects = [...row.effects, { type: 0x09, value: 3 }, { type: 0x0f, value: 4 }, { type: 0xed, value: 2 }];
  return m;
};

describe('Banjo export time base', () => {
  it('a song whose time base is already in its speeds exports the same bytes as the same speeds without one', async () => {
    const a = furnaceToBanjo(await load(0), 0, layout), b = furnaceToBanjo(await load(1), 0, layout);
    expect(Array.from(b.bytes)).toEqual(Array.from(a.bytes));
  });
});
