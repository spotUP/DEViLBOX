/**
 * The playlist analyser renders a Modland song on this machine, with its partner files in the render message: a TFMX
 * mdat without its smpl fails with "file not found /uade/smpl.*". FRED and TFMX go there like every other format.
 * Real analyser, companion resolver and pipeline; the render worker records what it is sent, Modland is a stubbed fetch.
 *
 * Regression 2026-05-09: the partner files were downloaded after the render and never handed to it.
 */
import 'fake-indexeddb/auto';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { useDJPlaylistStore } from '@/stores/useDJPlaylistStore';
import { isAmigaFormat } from '@/workers/dj-render/amigaFormats';
import { analyzePlaylist } from '../DJPlaylistAnalyzer';
import { cacheSong } from '../DJSongCache';
import { corpusTrackerSong } from '../autodj/testing/corpus';

interface RenderMessage { type: string; id: string; filename: string; fileBuffer: ArrayBuffer; companions?: Array<{ filename: string; buffer: ArrayBuffer }> }

let renders: RenderMessage[] = [];
let requests: string[] = [];

/** Takes the render and fails it: what it was sent is all this test needs. */
class RecordingWorker {
  onmessage: ((e: { data: unknown }) => void) | null = null;
  postMessage(msg: RenderMessage) {
    if (msg.type !== 'render') return;
    renders.push(msg);
    setTimeout(() => this.onmessage?.({ data: { type: 'renderError', id: msg.id, error: 'recorded' } }), 0);
  }
  terminate() {}
}

const text = (b: ArrayBuffer) => new TextDecoder().decode(b);

/** Analyses one Modland song from a folder holding `files`; every file's bytes are its own path. */
async function analyse(dir: string, name: string, files: string[]): Promise<void> {
  vi.stubGlobal('fetch', async (input: string) => {
    const url = new URL(String(input), 'http://localhost');
    requests.push(url.pathname);
    if (url.pathname.endsWith('/modland/list')) return Response.json({ files: files.map((f) => ({ filename: f, full_path: `${dir}/${f}` })) });
    if (url.pathname.endsWith('/modland/download')) return new Response(url.searchParams.get('path')!);
    if (url.pathname.includes('/analysis/lookup/')) return Response.json({ found: false });
    return new Response('{}', { status: 404 });
  });
  const fileName = `modland:${dir}/${name}`;
  cacheSong(fileName, corpusTrackerSong());
  useDJPlaylistStore.getState().importPlaylists([{ id: name, name, createdAt: 0, updatedAt: 0, tracks: [
    { id: 't', fileName, trackName: name, format: 'MOD', bpm: 0, duration: 0, addedAt: 0 },
  ] }]);
  await analyzePlaylist(name);
}

describe('the playlist analyser and the partner files of a song', () => {
  beforeEach(() => {
    renders = [];
    requests = [];
    vi.stubGlobal('Worker', RecordingWorker);
  });
  afterEach(() => vi.unstubAllGlobals());

  it('a TFMX song is rendered here, once, together with its smpl file', async () => {
    const dir = 'TFMX/Chris Huelsbeck';
    await analyse(dir, 'mdat.turrican', ['mdat.turrican', 'smpl.turrican', 'mdat.other', 'smpl.other']);
    expect(renders.map((m) => m.filename)).toEqual(['mdat.turrican']);
    expect(text(renders[0].fileBuffer)).toBe(`${dir}/mdat.turrican`);
    expect(renders[0].companions?.map((c) => [c.filename, text(c.buffer)])).toEqual([['smpl.turrican', `${dir}/smpl.turrican`]]);
    expect(isAmigaFormat('mdat.turrican'), 'the worker plays it with UADE').toBe(true);
    expect(requests.filter((path) => path.includes('/render/')), 'rendered on the server').toEqual([]);
  }, 30_000);

  it('a FRED song is rendered here, once', async () => {
    await analyse('Fred Editor/x', 'song.fred', ['song.fred']);
    expect(renders.map((m) => m.filename)).toEqual(['song.fred']);
    expect(isAmigaFormat('song.fred'), 'the worker plays it with UADE').toBe(true);
    expect(requests.filter((path) => path.includes('/render/')), 'rendered on the server').toEqual([]);
  }, 30_000);
});
