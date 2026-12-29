/**
 * Owner 2026-12-29, phone tour: in Browse the file names showed one letter at 390 px and
 * nothing at 320 px, because three fixed columns stood beside the name; "Open Folder..." was
 * off the edge and does nothing on iPhone Safari; Cancel and Load took room from the list
 * although one tap already loads on a touch screen.
 *
 * jsdom has no layout, so the tests hold what makes the layout right: the name is in its own
 * block that wraps below `sm`, the columns are `sm` and up only, the source row wraps.
 */
import { describe, it, expect, afterEach, beforeEach, vi } from 'vitest';
import { render, cleanup } from '@testing-library/react';
import { FileBrowser } from '../FileBrowser';
import { resetFileBrowserMemory, updateFileBrowserMemory } from '../fileBrowserMemory';
import * as serverFS from '@/lib/serverFS';

const noop = () => {};
const size = vi.hoisted(() => ({ isPhone: true }));
vi.mock('@/contexts/ResponsiveContext', () => ({ useResponsiveSafe: () => size, useResponsive: () => size }));
const LONG = 'a very long song name that never fits beside three columns (final mix 2).mod';

const touch = (coarse: boolean, isPhone = coarse) => { size.isPhone = isPhone; stubPointer(coarse); };
const stubPointer = (coarse: boolean) => vi.stubGlobal('matchMedia', (query: string) => ({
  matches: coarse && query.includes('pointer: coarse'), media: query,
  addEventListener: noop, removeEventListener: noop, addListener: noop, removeListener: noop, onchange: null, dispatchEvent: () => false,
}));

beforeEach(() => {
  resetFileBrowserMemory();
  updateFileBrowserMemory({ fileSource: 'demo', currentPath: 'songs' });
  const list = async (dir: string) => [
    { name: 'folder', path: `${dir}/folder`, isDirectory: true, size: 0 },
    { name: LONG, path: `${dir}/${LONG}`, isDirectory: false, size: 2048 },
  ];
  vi.spyOn(serverFS, 'isServerFSAvailable').mockResolvedValue(true);
  vi.spyOn(serverFS, 'isManifestAvailable').mockResolvedValue(true);
  vi.spyOn(serverFS, 'listServerDirectory').mockImplementation(list as never);
  vi.spyOn(serverFS, 'listManifestDirectory').mockImplementation(list as never);
});
afterEach(() => { cleanup(); vi.restoreAllMocks(); vi.unstubAllGlobals(); resetFileBrowserMemory(); });

const open = () => render(<FileBrowser isOpen mode="load" onClose={noop} onLoad={noop} onLoadTrackerModule={async () => {}} />);

describe('load dialog on a phone', () => {
  it('gives the file name its own wrapping block, with size under it below sm', async () => {
    touch(true);
    const { findByText } = open();
    const name = await findByText(LONG);
    expect(name.hasAttribute('data-file-name')).toBe(true);
    expect(name.className).toContain('break-words');
    expect(name.className).toContain('sm:truncate');
    expect(name.className).not.toMatch(/(^|\s)truncate/);
    const row = name.closest('[data-file-row]') as HTMLElement;
    // Size and date, where the list has them, stand under the name and only below sm.
    const meta = row.querySelector('[data-file-meta]');
    if (meta) expect(meta.className).toContain('sm:hidden');
    // Nothing of a fixed width stands beside the name below sm.
    const beside = [...name.parentElement!.parentElement!.children].filter((el) => el !== name.parentElement);
    for (const el of beside) {
      const fixed = el.className.split(/\s+/).filter((c) => /^w-(16|20)$/.test(c));
      if (fixed.length) expect(el.className).toContain('hidden sm:block');
    }
  });

  it('wraps the source row, and offers Open Folder only where the browser can open one', async () => {
    touch(true);
    const { findByText, queryByText, container } = open();
    await findByText(LONG);
    expect((container.ownerDocument.querySelector('[data-file-sources]') as HTMLElement).className).toContain('flex-wrap');
    expect(queryByText('Open Folder...')).toBeNull();
    cleanup();
    vi.stubGlobal('showOpenFilePicker', noop);
    vi.stubGlobal('showDirectoryPicker', noop);
    const again = open();
    await again.findByText(LONG);
    expect(again.queryByText('Open Folder...')).not.toBeNull();
  });

  it('has no Cancel and Load row on a phone, and keeps it for a mouse and on a tablet', async () => {
    touch(true);
    const onTouch = open();
    await onTouch.findByText(LONG);
    expect(document.querySelector('[data-file-footer]')).toBeNull();
    expect(onTouch.getByLabelText('Close')).toBeTruthy();
    cleanup();
    touch(true, false);
    const onTablet = open();
    await onTablet.findByText(LONG);
    expect(document.querySelector('[data-file-footer]')).not.toBeNull();
    cleanup();
    touch(false);
    const withMouse = open();
    await withMouse.findByText(LONG);
    expect(document.querySelector('[data-file-footer]')).not.toBeNull();
    expect(withMouse.getByText('Load')).toBeTruthy();
  });
});
