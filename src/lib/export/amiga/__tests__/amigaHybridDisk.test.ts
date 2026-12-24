/**
 * An Amiga Hybrid song as an Amiga disk: the song on the disk is the edited one, a song the disk has no room for is
 * refused, and a song over the processor's budget is exported with a warning. The sound of the disk is checked by
 * tools/amiga-hybrid-disk.py --adf on the emulator.
 */
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { installWasmNodeFetches } from '@lib/import/__tests__/helpers/dwNodeFetch';
import { songBuffer } from '@/engine/__tests__/workletHarness';
import { parseAmigaHybridFile } from '@/lib/import/formats/AmigaHybridParser';
import { baselineOf, setGridBaseline } from '@/lib/song/gridBaseline';
import { useFormatStore } from '@/stores/useFormatStore';
import { useInstrumentStore } from '@/stores/useInstrumentStore';
import { useProjectStore } from '@/stores/useProjectStore';
import { useTrackerStore } from '@/stores/useTrackerStore';
import type { TrackerSong } from '@/engine/TrackerReplayer';
import { adfAvailableForLiveSong, adfTemplateFor, buildAdf, exportLiveSongAdf, type AdfManifest } from '../adfExport';

const DIR = 'public/data/songs/amiga-hybrid';
const manifest = JSON.parse(readFileSync('public/amiga-adf/manifest.json', 'utf8')) as AdfManifest;
const { moduleSlot, moduleLengthWord } = manifest.templates.AmigaHybrid;
let restoreFetch = (): void => {};
beforeAll(() => {
  restoreFetch = installWasmNodeFetches([['amiga-hybrid', 'AmigaHybrid']]);
  const wasmFetch = globalThis.fetch;
  vi.stubGlobal('fetch', async (url: string) => {
    const file = /amiga-adf\/(manifest\.json|AmigaHybrid\.adf)$/.exec(url);
    return file ? new Response(readFileSync(`public/amiga-adf/${file[1]}`)) : wasmFetch(url);
  });
});
afterAll(() => restoreFetch());

/** The song as the app holds it after loading, with this edit. */
async function open(name: string, edit: (song: TrackerSong) => void = () => {}): Promise<void> {
  const song = await parseAmigaHybridFile(songBuffer(`${DIR}/${name}`), name);
  useFormatStore.setState({
    amigaHybridFileData: song.amigaHybridFileData as ArrayBuffer, uadeEditableFileData: song.uadeEditableFileData as ArrayBuffer,
    uadeEditableFileName: name, uadePatternLayout: song.uadePatternLayout, songFormat: 'AmigaHybrid',
  } as never);
  setGridBaseline(baselineOf(song.patterns));
  edit(song);
  useTrackerStore.setState({ patterns: song.patterns, patternOrder: song.songPositions } as never);
  useInstrumentStore.setState({ instruments: song.instruments, currentInstrumentId: 1 } as never);
  useProjectStore.getState().setMetadata({ name: song.name });
}

function songOnDisk(disk: Uint8Array): Uint8Array {
  const length = new DataView(disk.buffer, disk.byteOffset).getUint32(moduleLengthWord.diskOffset);
  return disk.slice(moduleSlot.diskOffset, moduleSlot.diskOffset + length);
}

// The load check plays the whole song: slow on a busy machine.
describe('Amiga Hybrid song as an Amiga disk', { timeout: 120_000 }, () => {
  it('an unedited song is on the disk byte for byte, without a warning', async () => {
    await open('test-song.hyb');
    expect(await adfAvailableForLiveSong()).toBe(true);
    const disk = (await exportLiveSongAdf())!;
    expect(disk).toMatchObject({ template: 'AmigaHybrid', warnings: [] });
    expect(Buffer.from(songOnDisk(disk.data)).equals(Buffer.from(songBuffer(`${DIR}/test-song.hyb`)))).toBe(true);
  });

  it('a changed cell is in the song on the disk', async () => {
    await open('test-song.hyb', (song) => { Object.assign(song.patterns[0].channels[1].rows[5], { note: 40, instrument: 3 }); });
    const onDisk = songOnDisk((await exportLiveSongAdf())!.data);
    const back = await parseAmigaHybridFile(onDisk.slice().buffer as ArrayBuffer, 'back.hyb');
    expect(back.patterns[0].channels[1].rows[5]).toMatchObject({ note: 40, instrument: 3 });
    expect(Buffer.from(onDisk).equals(Buffer.from(songBuffer(`${DIR}/test-song.hyb`)))).toBe(false);
  });

  it('a song the disk has no room for is refused', async () => {
    const large = new Uint8Array(moduleSlot.maxBytes + 1);
    large.set(new TextEncoder().encode('HYB1'));
    expect(adfTemplateFor(large)).toBe('AmigaHybrid');
    await expect(buildAdf(large, 'large.hyb', manifest, async () => Uint8Array.from(readFileSync('public/amiga-adf/AmigaHybrid.adf')))).rejects.toThrow(/has room for/);
  });

  it('a song over 100 percent load is exported with a warning', async () => {
    await open('test-song-effects.hyb', (song) => {
      const synth = song.instruments.find((i) => i.amigaHybrid?.kind === 1)!.id;
      for (const p of song.patterns) {
        while (p.channels.length < 60) p.channels.push({ ...p.channels[0], id: `${p.id}-${p.channels.length}`, channelMeta: undefined, rows: structuredClone(p.channels[0].rows) });
        for (const c of p.channels) Object.assign(c.rows[0], { note: 49, instrument: synth });
      }
    });
    const disk = (await exportLiveSongAdf())!;
    expect(disk.warnings).toEqual([expect.stringMatching(/more than 100 percent of a 68060/)]);
    expect(songOnDisk(disk.data)[0x10]).toBe(60);
  });
});
