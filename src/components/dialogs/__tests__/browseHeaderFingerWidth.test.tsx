/**
 * Phone, 30 December 2026: in Browse the sort headers "Size" and "Modified" were 20 and 41 px wide and "Go to top
 * folder" 30 px, all 44 px high. A finger needs 44 px both ways.
 *
 * happy-dom has no layout, so the test holds the class that makes the width: 44 px at least on a coarse pointer.
 */
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { cleanup, render } from '@testing-library/react';
import { FileBrowser } from '../FileBrowser';
import { resetFileBrowserMemory, updateFileBrowserMemory } from '../fileBrowserMemory';
import * as serverFS from '@/lib/serverFS';

const noop = () => {};
const size = vi.hoisted(() => ({ isPhone: true }));
vi.mock('@/contexts/ResponsiveContext', () => ({ useResponsiveSafe: () => size, useResponsive: () => size }));

beforeEach(() => {
  resetFileBrowserMemory();
  updateFileBrowserMemory({ fileSource: 'demo', currentPath: 'songs' });
  const list = async (dir: string) => [{ name: 'a.mod', path: `${dir}/a.mod`, isDirectory: false, size: 2048 }];
  vi.spyOn(serverFS, 'isServerFSAvailable').mockResolvedValue(true);
  vi.spyOn(serverFS, 'isManifestAvailable').mockResolvedValue(true);
  vi.spyOn(serverFS, 'listServerDirectory').mockImplementation(list as never);
  vi.spyOn(serverFS, 'listManifestDirectory').mockImplementation(list as never);
});
afterEach(() => { cleanup(); vi.restoreAllMocks(); resetFileBrowserMemory(); });

const WIDE = '[@media(pointer:coarse)]:min-w-[44px]';
const HIGH = '[@media(pointer:coarse)]:min-h-[44px]';

it('the sort headers and the top folder button are 44 px both ways for a finger', async () => {
  const { findByText } = render(<FileBrowser isOpen mode="load" onClose={noop} onLoad={noop} onLoadTrackerModule={async () => {}} />);
  await findByText('a.mod');
  for (const title of ['Sort by Size', 'Sort by Modified']) {
    const cell = document.querySelector(`button[title="${title}"]`) as HTMLElement;
    expect(cell.className.split(/\s+/), title).toEqual(expect.arrayContaining([WIDE, HIGH]));
  }
  // The name header takes the rest of the row, so its height is what counts.
  expect((document.querySelector('button[title="Sort by Name"]') as HTMLElement).className.split(/\s+/)).toEqual(expect.arrayContaining(['flex-1', HIGH]));
  const top = document.querySelector('button[aria-label="Go to top folder"]') as HTMLElement;
  expect(top.className.split(/\s+/)).toEqual(expect.arrayContaining([WIDE, HIGH]));
});
