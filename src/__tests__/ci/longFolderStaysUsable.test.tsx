/**
 * Owner 2026-12-23: "the file dialog freezes devilbox a lot". Opening songs/nsf (5189 files) held the page 26 s in
 * the companion scan and 1.4 s in drawing, and a server that did not answer left "Loading..." on screen for good.
 */
import { describe, it, expect, afterEach, beforeEach, vi } from 'vitest';
import { render, cleanup, fireEvent, act, waitFor } from '@testing-library/react';
import { FileBrowser } from '@components/dialogs/FileBrowser';
import { resetFileBrowserMemory, updateFileBrowserMemory } from '@components/dialogs/fileBrowserMemory';
import * as serverFS from '@/lib/serverFS';
import { companionFilesIn, partnerlessFilesIn } from '@/lib/import/companionResolver';

const names = Array.from({ length: 5000 }, (_, i) => `${i < 4000 ? 'a' : 'z'} tune ${String(i).padStart(4, '0')}.nsf`);
const listing = (dir: string, files: string[]) => files.map((name) => ({ name, path: `${dir}/${name}`, isDirectory: false }));
const settled = () => act(() => new Promise<void>((done) => { setTimeout(done, 50); }));
const open = () => render(<FileBrowser isOpen mode="load" onClose={() => {}} onLoad={() => {}} onLoadTrackerModule={async () => {}} />);

beforeEach(() => {
  resetFileBrowserMemory();
  updateFileBrowserMemory({ fileSource: 'demo', currentPath: 'songs/nsf' });
  vi.spyOn(serverFS, 'isServerFSAvailable').mockResolvedValue(true);
  vi.spyOn(serverFS, 'isManifestAvailable').mockResolvedValue(true);
});
afterEach(() => { cleanup(); vi.restoreAllMocks(); vi.unstubAllGlobals(); resetFileBrowserMemory(); });

describe('file dialog on a long folder or a silent server', () => {
  it('draws a bounded number of rows, and a letter jump still selects a row far away', async () => {
    vi.spyOn(HTMLElement.prototype, 'offsetHeight', 'get').mockImplementation(function (this: HTMLElement) {
      return this.hasAttribute('data-index') ? 48 : 600;
    });
    vi.spyOn(HTMLElement.prototype, 'offsetWidth', 'get').mockReturnValue(800);
    vi.spyOn(Element.prototype, 'scrollHeight', 'get').mockReturnValue(5000 * 58);
    const scrollTo = vi.fn();
    HTMLElement.prototype.scrollTo = scrollTo as never;
    const list = async (dir: string) => listing(dir, names);
    vi.spyOn(serverFS, 'listManifestDirectory').mockImplementation(list);
    vi.spyOn(serverFS, 'listServerDirectory').mockImplementation(list);
    const { container, findByText } = open();
    const first = await findByText(names[0]);
    await settled();
    const rows = container.querySelectorAll('[data-index]').length;
    expect(rows).toBeGreaterThan(5);
    expect(rows).toBeLessThan(100);
    fireEvent.keyDown(first, { key: 'z' });
    await waitFor(() => expect(Math.max(...scrollTo.mock.calls.map(([to]) => (to as { top: number }).top))).toBeGreaterThan(4000 * 48));
    // Closing the dialog right after a jump: a frame still waiting must not reach into the closed list
    const frames: FrameRequestCallback[] = [];
    vi.spyOn(window, 'requestAnimationFrame').mockImplementation((frame) => frames.push(frame));
    scrollTo.mockClear();
    fireEvent.keyDown(first, { key: 'z' });
    await waitFor(() => expect(scrollTo).toHaveBeenCalled());
    cleanup();
    for (let n = 0; frames.length > 0 && n < 100; n++) frames.shift()!(0);
  });

  it('shows the bundled files while the server does not answer, and keeps them out of the next folder', async () => {
    const late: ((v: serverFS.ServerFileEntry[]) => void)[] = [];
    vi.spyOn(serverFS, 'listManifestDirectory').mockImplementation(async (dir) =>
      dir === 'songs' ? [{ name: 'nsf', path: 'songs/nsf', isDirectory: true }] : listing(dir, ['one.nsf']));
    vi.spyOn(serverFS, 'listServerDirectory').mockImplementation(() => new Promise((done) => { late.push(done); }));
    const { findByText, queryByText } = open();
    await waitFor(() => expect(late.length).toBeGreaterThan(0));
    await findByText('one.nsf');
    expect(queryByText('Loading...')).toBeNull();
    fireEvent.click(await findByText('.. (back)'));
    await findByText('nsf');
    late[0](listing('songs/nsf', ['late.nsf']));
    await settled();
    expect(queryByText('late.nsf')).toBeNull();
  });

  it('gives a server listing that never comes a time limit', async () => {
    const fetched = vi.fn(async (_url: string, _init?: RequestInit) => new Response('[]'));
    vi.stubGlobal('fetch', fetched);
    await serverFS.listServerDirectory('songs/nsf');
    expect(fetched.mock.calls[0][1]?.signal).toBeInstanceOf(AbortSignal);
  });

  it('finds the companions of a folder without scanning it once per file', () => {
    // Counted, not timed: a scan per file calls toLowerCase millions of times here.
    const lower = vi.spyOn(String.prototype, 'toLowerCase');
    const siblings = [...names.slice(0, 2000), 'mdat.x', 'smpl.x'];
    const companions = companionFilesIn({ siblings }, (n) => n.startsWith('mdat.'));
    partnerlessFilesIn({ siblings });
    const calls = lower.mock.calls.length;
    lower.mockRestore();
    expect([...companions]).toEqual(['smpl.x']);
    expect(calls).toBeLessThan(siblings.length * 100);
  });
});
