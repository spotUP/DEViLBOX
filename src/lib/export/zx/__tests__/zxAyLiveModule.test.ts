/**
 * The app's ZX Spectrum tape carries the song as loaded. Until 2026-12-23 the export wrote the arcade Scramble file
 * first, so the tape lost grooves, second speeds, the tick rate, ADSR and LFO macros, release points and most effects.
 */
import { beforeAll, describe, expect, it } from 'vitest';
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { useFormatStore, useInstrumentStore, useTrackerStore } from '@stores';
import type { TrackerSong } from '@engine/TrackerReplayer';
import { DEFAULT_FURNACE } from '@/types/instrument/defaults';
import type { FurnaceConfig, InstrumentConfig } from '@/types/instrument';
import { EMPTY_CELL, type Pattern } from '@/types/tracker';
import { parseFurnaceSong, type FurnaceModule } from '../../../import/formats/FurnaceSongParser';
import { servePublicWasm } from '../../../../test/servePublicWasm';
import { furnaceToZx, type FurPlayer } from '../furSong';
import { liveAyModule } from '../zxPt3Export';

const root = join(__dirname, '../../../../..');
const dir = join(root, 'public/data/songs/furnace/ay8910');
const player = JSON.parse(readFileSync(join(root, 'public/zx/furplayer.json'), 'utf8')) as FurPlayer;
const names = readdirSync(dir).filter((f) => f.endsWith('.fur'));
const read = (name: string): Uint8Array<ArrayBuffer> => new Uint8Array(readFileSync(join(dir, name)));
const direct = (name: string): Promise<FurnaceModule> => parseFurnaceSong(read(name).buffer);
/** Song data for the player; PT3 songs (non-linear pitch) never reach it. */
const zx = (m: FurnaceModule, subsong = 0): string => {
  const s = furnaceToZx(m, player, { subsong });
  return [s.common, ...s.banks].map((b) => Buffer.from(b).toString('hex')).join('|') + `@${s.ticks}`;
};

async function open(name: string): Promise<TrackerSong> {
  const { parseModuleToSong } = await import('@lib/import/parseModuleToSong');
  const song = await parseModuleToSong(new File([read(name)], name));
  useTrackerStore.setState({ patterns: song.patterns, patternOrder: song.songPositions });
  useInstrumentStore.setState({ instruments: song.instruments });
  useFormatStore.setState({ furnaceNative: song.furnaceNative, furnaceFileData: song.furnaceFileData, furnaceActiveSubsong: 0 });
  return song;
}

describe('ZX Spectrum tape of the live AY song', () => {
  beforeAll(() => servePublicWasm());

  it.each(names)('%s goes out as loaded', async (name) => {
    await open(name);
    const live = await liveAyModule();
    expect(zx(live.module, live.subsong) === zx(await direct(name))).toBe(true);
  }, 60_000);

  it.each(names)('%s keeps everything else after a grid edit', async (name) => {
    const song = await open(name);
    const sub = song.furnaceNative!.subsongs[0];
    const pat = sub.orders[0][0];
    const row = sub.channels[0].patterns.get(pat)!.rows[0];
    row.vol = row.vol === 7 ? 8 : 7;
    const live = await liveAyModule();
    const want = await direct(name);
    want.patterns.get(`0_0_${pat}`)!.rows[0].volume = row.vol;
    expect(zx(live.module, live.subsong) === zx(want)).toBe(true);
  }, 60_000);

  it('a song composed for the AY goes out through the module writer, macros included', async () => {
    const pat = { id: 'p0', name: 'p0', length: 16, channels: Array.from({ length: 3 }, (_, i) => ({ id: `c${i}`, name: `Ch ${i + 1}`, rows: Array.from({ length: 16 }, () => ({ ...EMPTY_CELL })), muted: false, solo: false, collapsed: false, volume: 100, pan: 0, instrumentId: null, color: null })) } as Pattern;
    pat.channels[0].rows[0] = { ...EMPTY_CELL, note: 49, instrument: 1 };
    const arp = { code: 1, type: 1, mode: 0, data: [0, 4, 7, 12, 7, 4], loop: 1, release: 4, delay: 2, speed: 3 };
    const inst = { id: 1, name: 'Lead', type: 'synth', synthType: 'FurnaceAY', furnace: { ...DEFAULT_FURNACE, chipType: 12, divInsType: 6, operators: [], macros: [arp], opMacros: [], wavetables: [] } as FurnaceConfig } as unknown as InstrumentConfig;
    useTrackerStore.setState({ patterns: [pat], patternOrder: [0] });
    useInstrumentStore.setState({ instruments: [inst] });
    useFormatStore.setState({ furnaceNative: null, furnaceFileData: null, furnaceActiveSubsong: 0 });
    const { module } = await liveAyModule();
    expect(module.systems).toEqual([0x80]);
    const macro = module.instruments[0].macros.find((x) => x.code === 1);
    expect(macro).toMatchObject({ data: arp.data, loop: 1, release: 4, delay: 2, speed: 3 });
  });
});
