// An unedited IT or S3M whose order list holds "+++" skip or "---" end markers was re-serialised on export, not
// written as its loaded bytes: the importers drop the markers from the song positions, the module keeps them, and
// syncSongStructure took the shorter list for an order edit (32 of 524 corpus songs, every one of them this cause).
import { beforeAll, expect, it, vi } from 'vitest';
import { shimOpenMptScriptTag } from './openMptShim';
import { readFixture } from './exporterHarness.shared';
import type { FormatEnginePreferences } from '@stores/useSettingsStore';
import type { TrackerSong } from '@engine/TrackerReplayer';

vi.mock('@engine/ToneEngine', () => ({ getToneEngine: () => ({}) }));

const FILES = {
  it: 'src/__tests__/fixtures/classifier-corpus/bookworm-skaven.it', // 254 skip markers between orders
  s3m: 'public/data/songs/ad-lib/Screamtracker 3 AdLib/_unknown/(opl2) rance 4.1 - bird.s3m', // 255 end marker mid-list
} as const;

const bufferOf = (b: Uint8Array): ArrayBuffer => b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength) as ArrayBuffer;

async function load(bytes: ArrayBuffer, name: string): Promise<TrackerSong> {
  const { tryPCTrackerParse } = await import('@lib/import/parsers/PCTrackerParsers');
  const { adoptOpenMPTModule } = await import('@lib/import/wasm/OpenMPTConverter');
  const song = (await tryPCTrackerParse(bytes, name, name, {} as FormatEnginePreferences, 0))!;
  expect(song).toBeTruthy();
  await adoptOpenMPTModule(song);
  return song;
}

async function exportBytes(song: TrackerSong): Promise<ArrayBuffer> {
  const { exportNativeSong } = await import('../nativeExportRouter');
  return new Response((await exportNativeSong(song))!.data as BodyInit).arrayBuffer();
}

beforeAll(() => shimOpenMptScriptTag());

it.each(Object.entries(FILES))('an unedited %s with order markers exports the bytes it was loaded from', async (format, rel) => {
  const source = bufferOf(readFixture(rel));
  const bytes = await exportBytes(await load(source.slice(0), `song.${format}`));
  expect(Buffer.compare(Buffer.from(bytes), Buffer.from(source))).toBe(0);
});

it.each(Object.entries(FILES))('an order edit in a %s with order markers still reaches the export', async (format, rel) => {
  const song = await load(bufferOf(readFixture(rel)), `song.${format}`);
  const positions = [...song.songPositions, song.songPositions[0]];
  song.songPositions = positions;
  const reloaded = await load(await exportBytes(song), `song.${format}`);
  expect(reloaded.songPositions).toEqual(positions);
});
