/**
 * PreTracker plays in its own WASM but carries the .prt for UADE too, so a grid edit went to UADE's chip RAM, which
 * is not playing. Only setCell had its own write: a cleared, pasted or linked cell was not heard until the next play.
 */
import { describe, it, expect, vi } from 'vitest';
import { loadSharedWorkletScripts, startWorklet, songBuffer } from './workletHarness';
import { PreTrackerEngine, preTrackerTransform } from '@/engine/pretracker/PreTrackerEngine';
import { parsePreTrackerFile } from '@/lib/import/formats/PreTrackerParser';
import { sendCellEditsToEngine } from '@/engine/replayer/liveCellEdits';

const FILE = 'public/data/songs/pretracker/the little things.prt';
type Module = { HEAPU8: Uint8Array };

/** Offset of `needle` in `hay`, searched from `from`; -1 when absent. */
const find = (hay: Uint8Array, needle: Uint8Array, from = 0): number => Buffer.from(hay.buffer, hay.byteOffset, hay.length).indexOf(needle, from);

describe('a cleared PreTracker cell while the song plays', () => {
  it('is cleared in the module the running replayer reads, and no other byte of the track changes', async () => {
    loadSharedWorkletScripts();
    const bytes = songBuffer(FILE);
    const song = await parsePreTrackerFile(bytes.slice(0), 'the little things.prt');
    const { proc, send } = await startWorklet('pretracker', 'PreTracker', preTrackerTransform, 'Pretracker');
    await send({ type: 'loadModule', moduleData: bytes.slice(0) });
    await send({ type: 'play' });
    const sent: Promise<void>[] = [];
    vi.spyOn(PreTrackerEngine, 'hasInstance').mockReturnValue(true);
    vi.spyOn(PreTrackerEngine, 'getInstance').mockReturnValue({
      setTrackCell: (track: number, row: number, pitchCtrl: number, instEffect: number, effectData: number) => {
        sent.push(send({ type: 'setTrackCell', track, row, pitchCtrl, instEffect, effectData }));
      },
    } as unknown as PreTrackerEngine);

    const pattern = song.patterns.findIndex((p) => p.channels.some((ch, c) => p.importMetadata?.prtTrackMap?.[c] && ch.rows.some((r) => r.note > 0)));
    const pat = song.patterns[pattern];
    const channel = pat.channels.findIndex((ch, c) => pat.importMetadata?.prtTrackMap?.[c] && ch.rows.some((r) => r.note > 0));
    const row = pat.channels[channel].rows.findIndex((r) => r.note > 0);
    const size = pat.length * 3;
    const at = new DataView(bytes).getUint32(8, false) + (pat.importMetadata!.prtTrackMap![channel] - 1) * size;

    // The replayer's own copies of the module: every place the whole track pool stands in its memory.
    const heap = () => (proc as unknown as { module: Module }).module.HEAPU8;
    const poolTail = new Uint8Array(bytes, at, size * 2).slice();
    const copies: number[] = [];
    for (let i = find(heap(), poolTail); i >= 0; i = find(heap(), poolTail, i + 1)) copies.push(i);
    expect(copies.length, 'the module is in the replayer memory').toBeGreaterThan(0);

    const cell = { ...pat.channels[channel].rows[row], note: 0, instrument: 0, volume: 0, effTyp: 0, eff: 0, effTyp2: 0, eff2: 0 };
    pat.channels[channel].rows[row] = cell;
    await sendCellEditsToEngine(song, [{ pattern, row, channel, cell }]);
    await Promise.all(sent);

    const want = poolTail.slice();
    want.fill(0, row * 3, row * 3 + 3);
    expect(copies.some((i) => Buffer.from(heap().slice(i, i + want.length)).equals(Buffer.from(want)))).toBe(true);
  }, 60000);
});
