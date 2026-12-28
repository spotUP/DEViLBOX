/** A render page that does not load, or stops answering, ends the render with its reason and leaves no page behind. */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { PAGE_READY_MS, PAGE_SILENT_MS, renderDeckSong, type SongRenderReply } from '../DJSongRender';

const pageWindow = { postMessage: vi.fn() };
const frames: Element[] = [];
const say = (data: SongRenderReply): void => {
  const event = new MessageEvent('message', { data });
  Object.defineProperty(event, 'source', { value: pageWindow });
  window.dispatchEvent(event);
};

describe('a song render page that never answers', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    pageWindow.postMessage.mockClear();
    frames.length = 0;
    const append = document.body.appendChild.bind(document.body);
    vi.spyOn(document.body, 'appendChild').mockImplementation((node) => {
      (node as unknown as Element).removeAttribute('src');
      Object.defineProperty(node, 'contentWindow', { value: pageWindow });
      frames.push(node as unknown as Element);
      return append(node);
    });
  });
  afterEach(() => { vi.useRealTimers(); vi.restoreAllMocks(); });

  it('rejects when the page does not start', async () => {
    const failed = expect(renderDeckSong(new ArrayBuffer(4), 'a.dbx', 10)).rejects.toThrow('did not start');
    await vi.advanceTimersByTimeAsync(PAGE_READY_MS);
    await failed;
    expect(frames).toHaveLength(1);
    expect(frames[0].isConnected).toBe(false);
  });

  it('rejects when the page stops answering, and counts from its last message', async () => {
    let ended = false;
    const run = renderDeckSong(new ArrayBuffer(4), 'a.dbx', 10).finally(() => { ended = true; });
    const failed = expect(run).rejects.toThrow('stopped answering');
    say({ type: 'ready' });
    expect(pageWindow.postMessage).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(PAGE_SILENT_MS - 1);
    say({ type: 'progress', progress: 0.1 });
    await vi.advanceTimersByTimeAsync(PAGE_SILENT_MS - 1);
    expect(ended).toBe(false);
    await vi.advanceTimersByTimeAsync(1);
    await failed;
    expect(frames[0].isConnected).toBe(false);
  });

  it('leaves no timer behind when the render is done', async () => {
    const run = renderDeckSong(new ArrayBuffer(4), 'a.dbx', 10);
    say({ type: 'done', left: new Float32Array(2), right: new Float32Array(2) });
    await run;
    expect(vi.getTimerCount()).toBe(0);
  });
});
