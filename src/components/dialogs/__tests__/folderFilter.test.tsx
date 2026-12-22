/**
 * Owner 2026-12-22: the box above the file list is a filter for the folder on
 * screen. Left on, it made the next folder look empty. Letter jumps in the list
 * must land fast, however far away the row is.
 */
import { describe, it, expect, afterEach, beforeEach, vi } from 'vitest';
import { render, cleanup, fireEvent, waitFor, act } from '@testing-library/react';
import { FileBrowser } from '../FileBrowser';
import { glideRowIntoView, GLIDE_MS } from '../glideRowIntoView';
import { resetFileBrowserMemory, updateFileBrowserMemory } from '../fileBrowserMemory';
import * as serverFS from '@/lib/serverFS';

const noop = () => {};
const TREE: Record<string, string[]> = {
  songs: ['alpha/', 'beta.mod', 'gamma.xm'],
  'songs/alpha': ['one.mod', 'two.mod'],
  words: ['abc/', 'ahx/', 'aon/', 'xm/'],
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

// The list loads again once the server answers and replaces its rows: hold no row before that.
const settled = () => act(() => new Promise<void>((done) => { setTimeout(done, 50); }));

describe('letter jump', () => {
  it('highlights the row it lands on, a folder as well as a file', async () => {
    const { findByText, getByRole } = open();
    await settled();
    const folder = (await findByText('alpha')).closest('[data-file-row]') as HTMLElement;
    const file = (await findByText('beta.mod')).closest('[data-file-row]') as HTMLElement;
    fireEvent.keyDown(folder, { key: 'a' });
    await waitFor(() => expect(folder.className).toContain('border-accent-primary'));
    expect((getByRole('button', { name: 'Load' }) as HTMLButtonElement).disabled).toBe(true);
    const later = Date.now() + 1000; // a pause, or a and b are one word
    vi.spyOn(Date, 'now').mockReturnValue(later);
    fireEvent.keyDown(file, { key: 'b' });
    await waitFor(() => expect(file.className).toContain('border-accent-primary'));
    expect(folder.className).not.toContain('border-accent-primary');
    expect((getByRole('button', { name: 'Load' }) as HTMLButtonElement).disabled).toBe(false);
  });

  it('reads letters typed fast as one word, the same letter again as next', async () => {
    updateFileBrowserMemory({ fileSource: 'demo', currentPath: 'words' });
    let now = 10_000;
    vi.spyOn(Date, 'now').mockImplementation(() => now);
    const { findByText } = open();
    await settled();
    const row = (await findByText('ahx')).closest('[data-file-row]') as HTMLElement;
    const selected = () => [...document.querySelectorAll('[data-file-row]')]
      .filter((r) => r.className.includes('border-accent-primary')).map((r) => r.textContent);
    const type = (word: string) => [...word].forEach((key) => { now += 150; fireEvent.keyDown(row, { key }); });
    type('ahx');
    expect(selected()).toEqual(['ahx']);
    type('q'); // no "ahxq": stays, does not start over at q
    expect(selected()).toEqual(['ahx']);
    now += 1000;
    type('x');
    expect(selected()).toEqual(['xm']);
    now += 1000;
    type('aaa');
    expect(selected()).toEqual(['aon']);
    type('a');
    expect(selected()).toEqual(['abc']);
  });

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
