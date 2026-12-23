/**
 * A song added to the playlist from the DJ file browser failed to analyse with "not in cache": the row held only the
 * file's name. Its bytes are stored before the row is added.
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';

const holder = vi.hoisted(() => ({ cached: [] as Array<{ name: string; bytes: number; rowsThen: number }>, rows: (): number => 0 }));

vi.mock('@/engine/dj/DJEngine', () => ({ getDJEngine: () => null, getDJEngineIfActive: () => null }));
vi.mock('@/engine/dj/DJTrackLoader', () => ({ parseDeckFile: async () => ({ bpm: 0, isUADE: false }), loadFileToDeck: async () => ({ cached: false }) }));
vi.mock('@/engine/dj/DJAudioCache', async (orig) => ({
  ...(await orig<typeof import('@/engine/dj/DJAudioCache')>()),
  cacheSourceFile: async (bytes: ArrayBuffer, name: string) => { holder.cached.push({ name, bytes: bytes.byteLength, rowsThen: holder.rows() }); },
}));

import { useDJPlaylistStore } from '@/stores/useDJPlaylistStore';
import { DJFileBrowser } from '../DJFileBrowser';

describe('the DJ file browser', () => {
  afterEach(cleanup);

  it('stores the bytes of a song before it adds the song to the playlist', async () => {
    const id = useDJPlaylistStore.getState().createPlaylist('from the browser');
    const tracks = () => useDJPlaylistStore.getState().playlists.find((p) => p.id === id)!.tracks;
    holder.rows = () => tracks().length;
    useDJPlaylistStore.setState({ activePlaylistId: id });
    const { container } = render(<DJFileBrowser />);
    const file = new File([new Uint8Array(32)], 'mine.dbx');
    fireEvent.change(container.querySelector('input[type="file"]')!, { target: { files: [file] } });
    fireEvent.click(await screen.findByTitle('Add to active playlist'));
    await waitFor(() => expect(tracks().map((t) => t.fileName)).toEqual(['mine.dbx']));
    expect(holder.cached).toEqual([{ name: 'mine.dbx', bytes: 32, rowsThen: 0 }]);
  });
});
