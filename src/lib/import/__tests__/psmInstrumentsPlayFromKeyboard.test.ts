/**
 * Epic Pinball's PSM played, but its instruments were silent from the computer
 * keyboard: PSMParser leaves the samples to libopenmpt, so its Sampler
 * instruments carried no PCM for the note preview. The import now fills them
 * from the OpenMPT sample of the same number.
 */
import { expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { shimOpenMptScriptTag } from '@lib/export/__tests__/openMptShim';

const NAME = 'Epic Pinball - Song 0 - Title.psm';

it('PSM instruments carry the PCM the keyboard preview plays', async () => {
  shimOpenMptScriptTag();
  const b = readFileSync(join(process.cwd(), 'public/data/songs/psm', NAME));
  const { parseModuleToSong } = await import('@lib/import/parseModuleToSong');
  const song = await parseModuleToSong(new File([b], NAME));
  const playable = song.instruments.filter(i => i.synthType === 'Sampler' && (i.sample?.audioBuffer?.byteLength ?? 0) > 44 && i.sample?.url?.startsWith('data:audio/wav'));
  expect(playable.length).toBe(song.instruments.length);
  expect(song.instruments.length).toBe(9);
}, 60000);
