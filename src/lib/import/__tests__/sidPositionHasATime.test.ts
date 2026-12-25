/** SID-POSITION-JUMP: every position the importer made for a real tune has a time, and that time leads back to it. */
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { expect, it, vi } from 'vitest';

vi.mock('@stores/useNotificationStore', () => ({ notify: { error: vi.fn(), success: vi.fn(), warning: vi.fn(), info: vi.fn() } }));

import { parseSIDFile } from '@lib/import/formats/SIDParser';
import { flowRules } from '@/lib/tracker/flowRules';
import { songPositionAtMs, songTimeAt } from '@/lib/tracker/timeToPosition';

it('hubbard-commando.sid: position to time and back', async () => {
  const file = readFileSync(resolve(__dirname, '../../../../public/data/songs/sid/hubbard-commando.sid'));
  const song = await parseSIDFile(new Uint8Array(file).buffer, 'hubbard-commando.sid');
  const rules = flowRules(song);
  expect(song.songLength).toBeGreaterThan(3);
  let before = -1;
  for (let pos = 0; pos < song.songLength; pos++) {
    const at = songTimeAt(song, pos, 0, rules);
    expect(at, `position ${pos}`).not.toBeNull();
    expect(at!.ms).toBeGreaterThan(before);
    before = at!.ms;
    expect(songPositionAtMs(song, at!.ms + 1, rules)).toEqual({ songPos: pos, pattPos: 0 });
  }
}, 60000);
