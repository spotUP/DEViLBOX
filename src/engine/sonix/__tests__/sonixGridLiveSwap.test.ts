/**
 * A grid cell edit on a playing Sonix / IFF SMUS song takes the 'engine-swap' route (Sonix descriptor liveSwap):
 * sendCellEditsToEngine -> applyEditedModuleToEngine -> SonixEngine.swapModule with the SMUS the exporter writes
 * (IffSmusExporter), so the edit is heard without Stop and Play.
 * Revert-check: drop `liveSwap: true` from the Sonix descriptor and the route is 'uade-module' (chip RAM of a UADE that is not playing) and the test fails.
 *
 * editedModuleForPlay is replaced by the exporter alone: the real one exports from the stores and re-parses,
 * which needs the app's stores loaded; the bytes it hands on are the exporter's.
 */
import { describe, it, expect, vi } from 'vitest';
import { readFileSync } from 'fs';
import { join } from 'path';
import type { TrackerSong } from '@/engine/TrackerReplayer';

const swapModule = vi.fn();
vi.mock('@/engine/sonix/SonixEngine', () => ({
  SonixEngine: { hasInstance: () => true, getInstance: () => ({ swapModule }) },
}));
vi.mock('@engine/replayer/editedModuleForPlay', () => ({
  editedModuleForPlay: async (song: TrackerSong) => {
    const { exportIffSmus } = await import('@/lib/export/IffSmusExporter');
    return new Uint8Array(await (await exportIffSmus(song)).data.arrayBuffer());
  },
}));

const FILE = join(process.cwd(), 'public/data/songs/iff-smus/Petri Alanko/Alanko1/Alanko1.smus');

describe('Sonix: a grid cell edit is swapped into the playing engine', () => {
  it('a note edit reaches SonixEngine.swapModule as the edited SMUS bytes', async () => {
    const { parseIffSmusFile } = await import('@lib/import/formats/IffSmusParser');
    const { liveEditRoute, sendCellEditsToEngine } = await import('@engine/replayer/liveCellEdits');
    const src = new Uint8Array(readFileSync(FILE));
    const song = await parseIffSmusFile(src.slice().buffer as ArrayBuffer, 'Alanko1.smus');
    // The Sonix engine plays a song that carries sonixFileData (the SMUS bytes).
    song.sonixFileData ??= src.slice().buffer as ArrayBuffer;
    expect(liveEditRoute(song)).toEqual({ route: 'engine-swap', engine: 'Sonix' });

    let at: { p: number; c: number; r: number } | null = null;
    for (let p = 0; p < song.patterns.length && !at; p++) for (let c = 0; c < song.numChannels && !at; c++) {
      const rows = song.patterns[p].channels[c].rows;
      for (let r = 0; r < rows.length; r++) if (rows[r].note > 0 && rows[r].note < 90 && rows[r].instrument > 0) { at = { p, c, r }; break; }
    }
    const { p, c, r } = at!;
    const cell = song.patterns[p].channels[c].rows[r];
    cell.note += 2;

    await sendCellEditsToEngine(song, [{ pattern: p, row: r, channel: c, cell }]);

    expect(swapModule).toHaveBeenCalledTimes(1);
    const [module, , songPath] = swapModule.mock.calls[0] as [ArrayBuffer, unknown, string];
    const sent = new Uint8Array(module);
    const diff = [...sent.keys()].filter((i) => sent[i] !== src[i]);
    expect(sent.length).toBe(src.length);
    expect(diff.length).toBe(1);
    expect(sent[diff[0]] - src[diff[0]]).toBe(2);
    expect(songPath).toBe('sonix/song');
  });
});
