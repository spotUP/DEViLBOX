// The editor's Bxx counts song positions ("+++" skip and "---" end markers dropped, OpenMPTConverter), the module's
// order list keeps the markers and its Bxx counts slots. A Bxx written back into the module must count slots, or an
// edited pattern in a song with markers jumps to the wrong order in playback and in the saved file.
import { beforeAll, expect, it, vi } from 'vitest';
import { shimOpenMptScriptTag } from './openMptShim';
import { readFixture } from './exporterHarness.shared';
import type { FormatEnginePreferences } from '@stores/useSettingsStore';
import type { TrackerSong } from '@engine/TrackerReplayer';

vi.mock('@engine/ToneEngine', () => ({ getToneEngine: () => ({}) }));

const FILE = 'src/__tests__/fixtures/classifier-corpus/bookworm-skaven.it'; // 254 skip markers between orders
const POSITION_JUMP = 0x0B;

async function load(bytes: ArrayBuffer): Promise<TrackerSong> {
  const { tryPCTrackerParse } = await import('@lib/import/parsers/PCTrackerParsers');
  const { adoptOpenMPTModule } = await import('@lib/import/wasm/OpenMPTConverter');
  const song = (await tryPCTrackerParse(bytes, 'song.it', 'song.it', {} as FormatEnginePreferences, 0))!;
  expect(song).toBeTruthy();
  await adoptOpenMPTModule(song);
  return song;
}

beforeAll(() => shimOpenMptScriptTag());

it('a Bxx typed into an IT with skip markers saves the slot of the position it names', async () => {
  const b = readFixture(FILE);
  const song = await load(b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength) as ArrayBuffer);
  const bridge = await import('@engine/libopenmpt/OpenMPTEditBridge');
  await bridge.moduleScanned();
  // The last position sits behind every skip marker, so its slot differs from its index.
  const target = song.songPositions.length - 1;
  expect(bridge.positionToSlot(target)).toBeGreaterThan(target);
  expect(bridge.slotToPosition(bridge.positionToSlot(target))).toBe(target);

  const pat = song.songPositions[0];
  const cell = { ...song.patterns[pat].channels[0].rows[0], effTyp: POSITION_JUMP, eff: target, effTyp2: 0, eff2: 0 };
  song.patterns[pat].channels[0].rows[0] = cell;
  await bridge.syncCellEdit(pat, 0, 0, cell, cell);

  const { exportNativeSong } = await import('../nativeExportRouter');
  const saved = await new Response((await exportNativeSong(song))!.data as BodyInit).arrayBuffer();
  const reloaded = await load(saved);
  const back = reloaded.patterns[pat].channels[0].rows[0];
  expect([back.effTyp, back.eff]).toEqual([POSITION_JUMP, target]);
});

it('an order edit in an IT with skip markers keeps every Bxx on the position it names', async () => {
  const b = readFixture(FILE);
  const song = await load(b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength) as ArrayBuffer);
  const bridge = await import('@engine/libopenmpt/OpenMPTEditBridge');
  const pat = song.songPositions[0];
  const target = song.songPositions.length - 1;
  const cell = { ...song.patterns[pat].channels[0].rows[0], effTyp: POSITION_JUMP, eff: target, effTyp2: 0, eff2: 0 };
  song.patterns[pat].channels[0].rows[0] = cell;
  await bridge.syncCellEdit(pat, 0, 0, cell, cell);
  // The appended position compacts the module's order list: slot = position from here on.
  song.songPositions = [...song.songPositions, song.songPositions[0]];

  const { exportNativeSong } = await import('../nativeExportRouter');
  const reloaded = await load(await new Response((await exportNativeSong(song))!.data as BodyInit).arrayBuffer());
  const jumps = (s: TrackerSong) => s.patterns.flatMap((p, pi) => p.channels.flatMap((c, ci) => c.rows.flatMap((r, ri) =>
    r.effTyp === POSITION_JUMP ? [`${pi}.${ci}.${ri}:${r.eff}`] : [])));
  expect(reloaded.songPositions).toEqual(song.songPositions);
  expect(jumps(reloaded)).toEqual(jumps(song));
  expect(jumps(song).length).toBeGreaterThan(0);
});
