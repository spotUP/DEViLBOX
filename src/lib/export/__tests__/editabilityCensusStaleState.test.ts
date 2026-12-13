// Regression: a census row must not export the previous row's song. An openSong row (bugmon/BOOM) left its SidMon1
// bytes in the format store and its grid baseline set; the next parseModuleToSong rows exported BOOM (16048 B) or
// diffed their grid against BOOM's baseline (sonic subspace.dtm patched every cell, first diff at 0xd33).
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { expect, it } from 'vitest';
import { useFormatStore } from '@stores/useFormatStore';
import { setGridBaseline } from '@/lib/song/gridBaseline';
import { measure } from '../../../../tools/editability-census';

const ROOT = path.resolve(import.meta.dirname, '../../../..');

it('exports each row from its own song, not the store or baseline the previous row left', async () => {
  const boom = readFileSync(path.join(ROOT, 'public/data/songs/bugmon/BOOM'));
  useFormatStore.setState({ uadeEditableFileData: boom.buffer.slice(boom.byteOffset, boom.byteOffset + boom.byteLength) });
  setGridBaseline([new Array(64 * 4).fill(12345)]);
  for (const rel of ['public/data/songs/digital-tracker-dtm/sonic subspace.dtm', 'public/data/songs/richard-joseph/Richard Joseph/aquatic games.sng']) {
    const row = await measure(rel);
    expect(row.roundtrip, `${rel}: ${row.diff ?? row.error ?? ''}`).toBe('byte-exact');
  }
}, 120_000);
