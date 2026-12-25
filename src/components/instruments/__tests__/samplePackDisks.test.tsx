/** The SoundTracker disks in the pack browser: listed, searchable, saved with the song, and a failed download is told. */
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';

vi.mock('@engine/ToneEngine', () => ({
  getToneEngine: () => ({ invalidateInstrument: () => {}, preloadInstruments: async () => {}, disposeAllInstruments: () => {} }),
}));
vi.mock('tone', async (original) => ({
  ...(await original<typeof import('tone')>()),
  start: async () => {},
  Player: class { toDestination() { return this; } start() {} stop() {} dispose() {} },
}));

import { notify, useInstrumentStore, useSamplePackStore } from '@stores';
import { snapshotSong } from '@/lib/song/snapshotSong';
import { SamplePackBrowser } from '../SamplePackBrowser';

const INDEX = { 'ST-01': [['Alien', 4]], 'ST-03': [['zorgblip', 4], ['other', 4]], 'ST-04': [['thing', 4]] };
let online = true;

beforeEach(() => {
  online = true;
  localStorage.clear();
  useSamplePackStore.setState({ stDiskPacks: [] });
  vi.stubGlobal('fetch', vi.fn(async (url: string) => {
    if (url.endsWith('st-disks.json')) return new Response(JSON.stringify(INDEX));
    if (!online) throw new TypeError('offline');
    return new Response(Int8Array.from([1, 2, 3, 4]).buffer);
  }));
});
afterEach(() => { cleanup(); vi.unstubAllGlobals(); vi.restoreAllMocks(); });

async function openDisk3(onClose: () => void): Promise<void> {
  render(<SamplePackBrowser onClose={onClose} embedded />);
  fireEvent.click(await screen.findByTitle('ST-03, by Unknown'));
}

it('lists each disk once and narrows the pack list with the search field', async () => {
  await openDisk3(() => {});
  expect(screen.getAllByTitle(/^ST-01,/)).toHaveLength(1);
  const search = screen.getByPlaceholderText('Search packs and samples...');
  fireEvent.change(search, { target: { value: 'zorgblip' } });
  expect(screen.getAllByTitle(/, by /).map((e) => e.title)).toEqual(['ST-03, by Unknown']);
  fireEvent.change(search, { target: { value: 'st-03' } });
  expect(screen.getAllByTitle(/, by /)).toHaveLength(1);
  expect(screen.getByText('other')).toBeTruthy(); // the disk's name shows all its samples
});

it('saves the sound in the song, so it opens again without internet', async () => {
  const onClose = vi.fn();
  await openDisk3(onClose);
  fireEvent.click(screen.getByText('zorgblip'));
  fireEvent.click(screen.getByRole('button', { name: 'Load Sample' }));
  await waitFor(() => expect(onClose).toHaveBeenCalled());

  online = false;
  const saved = JSON.parse(JSON.stringify(snapshotSong().instruments)) as ReturnType<typeof snapshotSong>['instruments'];
  useInstrumentStore.getState().loadInstruments(saved);
  const url = useInstrumentStore.getState().instruments.find((i) => i.name === 'zorgblip')!.sample!.url;
  const wav = Uint8Array.from(atob(url.replace('data:audio/wav;base64,', '')), (c) => c.charCodeAt(0));
  expect(Array.from(new Int16Array(wav.buffer.slice(44)))).toEqual([256, 512, 768, 1024]);
});

it('tells about a failed download, changes no instrument and stays open', async () => {
  const error = vi.spyOn(notify, 'error').mockImplementation(() => '');
  const onClose = vi.fn();
  await openDisk3(onClose);
  online = false;
  const before = useInstrumentStore.getState().instruments;
  fireEvent.click(screen.getByText('other'), { ctrlKey: true });
  fireEvent.click(screen.getByRole('button', { name: 'Load Sample' }));
  await waitFor(() => expect(error).toHaveBeenCalledWith(expect.stringContaining('Could not load the sample')));
  expect(onClose).not.toHaveBeenCalled();
  expect(useInstrumentStore.getState().instruments).toBe(before);
  await waitFor(() => expect(screen.queryByText('DECODING...')).toBeNull());
});
