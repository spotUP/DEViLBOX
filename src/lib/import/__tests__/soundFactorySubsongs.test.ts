/**
 * Sound Factory files with several subsongs: the tune asked for is drawn, played and saved. No corpus song has a second subsong, so the
 * module is a real song plus one that starts the same streams on swapped voices (soundFactoryTickExactNuade checks it against the player).
 */
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { parseModuleToSong } from '@lib/import/parseModuleToSong';
import { parseSoundFactoryWithEffects } from '@lib/import/formats/SoundFactoryParser';
import { chooseFileSubsong, fileSubsongFormatByKey } from '@/lib/import/fileSubsongs';
import { exportSoundFactory } from '@/lib/export/SoundFactoryExporter';
import { WASM_ENGINES } from '@/engine/replayer/wasmEngineRegistry';
import { startWorklet } from '@/engine/__tests__/workletHarness';
import { withSwappedVoicesAsSecondSubsong } from '../formats/__tests__/soundFactoryTwoSubsongs';
import type { TrackerSong } from '@/engine/TrackerReplayer';

const file = new Uint8Array(readFileSync(resolve(process.cwd(), 'public/data/songs/soundfactory/goldrunner.psf')));
const two = withSwappedVoicesAsSecondSubsong(file);
const format = fileSubsongFormatByKey('soundFactory')!;
const ab = (b: Uint8Array) => b.slice().buffer as ArrayBuffer;
const notes = (song: TrackerSong) => song.patterns.map((p) => p.channels.map((c) => c.rows.map((r) => r.note)));
const load = (subsong: number) => chooseFileSubsong(format, ab(two), 'goldrunner.psf', subsong)
  .then(async (tunes) => (await import('@lib/import/formats/SoundFactoryParser')).parseSoundFactoryFile(two, 'goldrunner.psf', tunes)!);

describe('Sound Factory subsongs', () => {
  it('counts the voice masks in use; a song with one subsong gets no subsong switch', async () => {
    expect(await format.count(ab(file))).toBe(1);
    expect(await format.count(ab(two))).toBe(2);
    expect((await parseModuleToSong(new File([file], 'goldrunner.psf'))).fileSubsongs).toBeUndefined();
    const song = await parseModuleToSong(new File([new Uint8Array(two)], 'goldrunner.psf'));
    expect(song.fileSubsongs?.count).toBe(2);
    expect(song.fileSubsongs?.current).toBe(0);
  });

  it('draws the second subsong, and hands its number to the player', async () => {
    const song = await load(1);
    expect(notes(song)).toEqual(notes(parseSoundFactoryWithEffects(two, 'goldrunner.psf', 1)!.song));
    expect(JSON.stringify(notes(song)) === JSON.stringify(notes(await load(0)))).toBe(false);
    const row = WASM_ENGINES.find((d) => d.key === 'SoundFactory2Replayer')!;
    expect(row.getLoadArgs!(song)[3]).toBe(1);
  });

  it('saves the second subsong untouched as the same bytes, and a note edit in it as one byte', async () => {
    const song = await load(1);
    const save = async () => new Uint8Array(await (await exportSoundFactory(song)).data.arrayBuffer());
    expect(Buffer.from(await save()).equals(Buffer.from(two))).toBe(true);
    const layout = song.uadePatternLayout!;
    const places = song.patterns.flatMap((p, pi) => p.channels.flatMap((c, ch) => c.rows.flatMap((x, r) => (x.note ? [{ pi, ch, r, at: layout.getCellFileOffset!(pi, r, ch) }] : []))));
    const at = places[0].at;
    for (const { pi, ch, r } of places.filter((x) => x.at === at)) {
      const rows = song.patterns[pi].channels[ch].rows;
      rows[r] = { ...rows[r], note: rows[r].note + 1 };
    }
    const out = await save();
    expect(Array.from(out).flatMap((b, k) => (b !== two[k] ? [k] : []))).toEqual([at]);
  });

  it('stop and play again stays on the second subsong', async () => {
    (globalThis as { location?: unknown }).location ??= { href: '' }; // the wasm loader reads it
    const { proc, send } = await startWorklet('soundfactory', 'SoundFactory2');
    await send({ type: 'loadModule', moduleData: ab(two), rowStep: 1, totalRows: 0, loopRows: 0, subsong: 1 });
    const module = (proc as unknown as { module: { _sf_select_subsong: (h: number, s: number) => void } }).module;
    const select = module._sf_select_subsong;
    const asked: number[] = [];
    module._sf_select_subsong = (h, s) => { asked.push(s); select(h, s); };
    await send({ type: 'play' });
    await send({ type: 'stop' });
    expect(asked).toEqual([1]);
  });
});
