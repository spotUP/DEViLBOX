/**
 * Owner 2026-12-22: the box above the file list is a filter for the folder on
 * screen. Left on, it made the next folder look empty. Letter jumps in the list
 * must land fast, however far away the row is.
 */
import { describe, it, expect, afterEach, beforeEach, vi } from 'vitest';
import { render, cleanup, fireEvent, waitFor } from '@testing-library/react';
import { FileBrowser } from '../FileBrowser';
import { glideRowIntoView, GLIDE_MS } from '../glideRowIntoView';
import { resetFileBrowserMemory, updateFileBrowserMemory } from '../fileBrowserMemory';
import * as serverFS from '@/lib/serverFS';

const noop = () => {};
const TREE: Record<string, string[]> = {
  songs: ['alpha/', 'beta.mod', 'gamma.xm'],
  'songs/alpha': ['one.mod', 'two.mod'],
};

beforeEach(() => {
  resetFileBrowserMemory();
  updateFileBrowserMemory({ fileSource: 'demo', currentPath: 'songs' });
  const list = async (dir: string) => (TREE[dir.replace(/^\/|\/$/g, '')] ?? []).map((n) => ({
    name: n.replace('/', ''), path: `${dir}/${n.replace('/', '')}`, isDirectory: n.endsWith('/'), size: 1,
  }));
  vi.spyOn(serverFS, 'isServerFSAvailable').mockResolvedValue(true);
  vi.spyOn(serverFS, 'isManifestAvailable').mockResolvedValue(true);
  vi.spyOn(serverFS, 'listServerDirectory').mockImplementation(list as never);
  vi.spyOn(serverFS, 'listManifestDirectory').mockImplementation(list as never);
});
afterEach(() => { cleanup(); vi.restoreAllMocks(); vi.unstubAllGlobals(); resetFileBrowserMemory(); });

const open = () => render(<FileBrowser isOpen mode="load" onClose={noop} onLoad={noop} onLoadTrackerModule={async () => {}} />);

describe('folder filter', () => {
  it('filters the folder, and opening a folder shows all of its files', async () => {
    const { findByText, queryByText, getByLabelText } = open();
    await findByText('beta.mod');
    const box = getByLabelText('Filter this folder') as HTMLInputElement;
    fireEvent.change(box, { target: { value: 'ALPH' } });
    expect(queryByText('beta.mod')).toBeNull();
    fireEvent.click(await findByText('alpha'));
    await findByText('one.mod');
    expect(queryByText('two.mod')).toBeTruthy();
    expect(box.value).toBe('');
  });

  it('says so when the filter hides everything, and clears from there', async () => {
    const { findByText, getByLabelText, getByText } = open();
    await findByText('beta.mod');
    fireEvent.change(getByLabelText('Filter this folder'), { target: { value: 'zzz' } });
    fireEvent.click(getByText('Show all files'));
    await findByText('beta.mod');
  });

  it('is not remembered by the next opening', async () => {
    const first = open();
    await first.findByText('beta.mod');
    fireEvent.change(first.getByLabelText('Filter this folder'), { target: { value: 'gamma' } });
    first.unmount();
    const second = open();
    await waitFor(() => expect(second.queryByText('beta.mod')).toBeTruthy());
  });
});

describe('letter jump', () => {
  it('lands within the time limit from any distance, clear of the sticky row', () => {
    let now = 0;
    const frames: (() => void)[] = [];
    vi.spyOn(performance, 'now').mockImplementation(() => now);
    vi.stubGlobal('requestAnimationFrame', (f: () => void) => frames.push(f));
    vi.stubGlobal('cancelAnimationFrame', noop);
    vi.stubGlobal('matchMedia', () => ({ matches: false }));
    const box = document.createElement('div');
    const row = document.createElement('div');
    box.getBoundingClientRect = () => ({ top: 0, bottom: 400 }) as DOMRect;
    row.getBoundingClientRect = () => ({ top: 90_000, bottom: 90_040 }) as DOMRect;
    glideRowIntoView(box, row);
    now = GLIDE_MS;
    frames.shift()!();
    expect(box.scrollTop).toBe(90_040 - 400);
    expect(frames).toHaveLength(0);

    box.scrollTop = 1000;
    row.getBoundingClientRect = () => ({ top: 10, bottom: 50 }) as DOMRect;
    glideRowIntoView(box, row, 44);
    now += GLIDE_MS;
    frames.shift()!();
    expect(box.scrollTop).toBe(1000 - 34);
  });
});
