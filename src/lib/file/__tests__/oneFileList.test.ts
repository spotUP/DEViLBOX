// One list for drop, dialog and picker; the dialog sends what is not a song where a drop sends it.
import { it, expect, vi } from 'vitest';

const loadFile = vi.hoisted(() => vi.fn(async () => ({ success: true as const, message: '' })));
vi.mock('@/lib/file/UnifiedFileLoader', async (importOriginal) => ({ ...(await importOriginal<object>()), loadFile }));
const openSong = vi.hoisted(() => vi.fn());
const classifySong = vi.hoisted(() => vi.fn(async () => null));
vi.mock('@/lib/song/openSong', () => ({ openSong, classifySong }));

import { NATIVE_PICKER_EXTENSIONS } from '@/lib/file/fileDialogExtensions';
import { openUserSong } from '@/lib/song/openUserSong';

it('offers what only the drop used to take', () => {
  for (const e of ['.json', '.dbox', '.dbi', '.sunsynth', '.sqs', '.seq', '.ss', '.wav', '.xml']) expect(NATIVE_PICKER_EXTENSIONS).toContain(e);
});

it('a .xml from the dialog goes to the file loader, not the song route', async () => {
  await openUserSong(new File(['<x/>'], 'a.xml'), 'filebrowser', undefined, vi.fn());
  expect(loadFile).toHaveBeenCalled();
  expect(openSong).not.toHaveBeenCalled();
});

it('a .json is a project only when it holds patterns', async () => {
  const real = await vi.importActual<typeof import('@/lib/song/openSong')>('@/lib/song/openSong');
  expect(await real.classifySong(new File(['{"patterns":[]}'], 'a.json'))).toBe('project');
  expect(await real.classifySong(new File(['{"name":"meta"}'], 'a.json'))).not.toBe('project');
});
