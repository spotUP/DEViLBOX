// Regression: the native file picker had its own short list, so an exported .aps (and most formats) was greyed out.
import { it, expect, vi } from 'vitest';
import { act, renderHook } from '@testing-library/react';
import type * as FileSystemAccess from '@/lib/fileSystemAccess';

const pickFiles = vi.hoisted(() => vi.fn(async () => []));
vi.mock('@/lib/fileSystemAccess', async (original) => ({
  ...(await original<typeof FileSystemAccess>()), isFileSystemAccessSupported: () => true, pickFiles,
}));
import { useFileNavigation } from '@components/dialogs/useFileNavigation';
import { FILE_DIALOG_EXTENSIONS } from '@/lib/file/fileDialogExtensions';

it('the native file picker offers the formats the app opens, each written as showOpenFilePicker accepts it', async () => {
  const { result } = renderHook(() => useFileNavigation({
    isOpen: false, fileSource: 'local' as never, onLoad: vi.fn(), onClose: vi.fn(), suggestedFilename: 'a',
  }));
  await act(() => result.current.handleBrowseFiles());
  const [options] = pickFiles.mock.calls[0] as unknown as [{ types: { accept: Record<string, string[]> }[] }];
  const offered = options.types.flatMap((t) => Object.values(t.accept).flat());
  expect(offered).toContain('.aps');
  // WICG file system access: a suffix starts with ".", holds ASCII letters, digits, "+" and ".", no final ".", 16 at most
  const valid = (e: string) => /^\.[a-z0-9+.]*[a-z0-9+]$/i.test(e) && e.length <= 16;
  expect(offered.filter((e) => !valid(e))).toEqual([]);
  expect(offered).toEqual(FILE_DIALOG_EXTENSIONS.filter(valid));
});
