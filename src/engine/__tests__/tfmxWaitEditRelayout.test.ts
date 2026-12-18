/**
 * Known gap from e9d1b12b4: the TFMX grid is a time grid (row = pattern tick), but editing a wait value in the
 * grid wrote the new bytes and left every later row on its old tick.
 *
 * Real song through the real open path; the edit is the pattern editor's own cell edit (useTrackerStore.setCell).
 * The command after the edited wait must move by exactly the wait delta, and the edited cell keeps its row.
 */
import { describe, it, expect, vi, beforeAll } from 'vitest';
import { readFileSync } from 'node:fs';

vi.mock('@/engine/ToneEngine', () => {
  const engine = new Proxy({}, { get: () => () => Promise.resolve() });
  return { getToneEngine: () => engine };
});
vi.mock('@stores/useInstrumentTypeStore', () => ({
  useInstrumentTypeStore: { getState: () => ({ resetClassified: () => {}, classifyInstruments: () => {} }) },
}));
vi.mock('@/stores/useNotificationStore', () => ({ notify: { success: vi.fn(), error: vi.fn(), warning: vi.fn(), info: vi.fn() } }));
vi.mock('@/lib/modland/ModlandDetector', () => ({ checkModlandFile: vi.fn(async () => ({ found: true })), markKnownSource: vi.fn(), isKnownSource: () => true }));
vi.mock('@/lib/songdb', () => ({ computeSongDBHash: () => '', lookupSongDB: async () => null }));
vi.mock('@engine/TrackerReplayer', async (orig) => {
  const replayer: object = new Proxy({}, { get: () => () => undefined });
  return { ...(await orig<object>()), getTrackerReplayer: () => replayer, peekTrackerReplayer: () => null };
});

/**
 * Every command of grid pattern p in the stores: file offset -> the pattern tick it plays on. A row is the song's
 * step (owner 2026-12-17), so that tick is the row's tick plus the command's delay, and a row holds its first
 * command in the cell map and the later ones in gridStackOffsets.
 */
async function placed(p: number): Promise<Map<number, number>> {
  const { useFormatStore } = await import('@stores/useFormatStore');
  const { useTrackerStore } = await import('@stores/useTrackerStore');
  const layout = useFormatStore.getState().uadePatternLayout!, native = useFormatStore.getState().tfmxNative!;
  const ticks = native.gridRowTicks[p], delays = native.gridDelays?.[p] ?? [], stack = native.gridStackOffsets?.[p] ?? [];
  const at = new Map<number, number>();
  for (let ch = 0; ch < layout.numChannels; ch++) for (let row = 0; row < useTrackerStore.getState().patterns[p].length; row++) {
    const offset = layout.getCellFileOffset!(p, row, ch);
    if (offset >= 0) at.set(offset, ticks[row]);
  }
  for (let i = 0; i < stack.length; i += 3) at.set(stack[i], ticks[stack[i + 2]]);
  for (let i = 0; i < delays.length; i += 3) at.set(delays[i], at.get(delays[i])! + delays[i + 1]);
  return at;
}

const settle = () => new Promise((r) => setTimeout(r, 150));
const bytesOf = (rel: string): ArrayBuffer => {
  const b = readFileSync(rel);
  return b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength) as ArrayBuffer;
};

describe('TFMX: a wait edit lays the time grid out again (mdat.turrican_bonus)', { timeout: 300000 }, () => {
  beforeAll(async () => {
    await import('@stores');
    const { setDevilboxAudioContext } = await import('@/utils/audio-context');
    setDevilboxAudioContext({ sampleRate: 44100, currentTime: 0 } as unknown as AudioContext);
  }, 300000);

  it('the command after an edited wait moves by the wait delta', async () => {
    const { openSong } = await import('@/lib/song/openSong');
    const r = await openSong({
      kind: 'bytes', name: 'mdat.turrican_bonus', bytes: bytesOf('public/data/songs/tfmx/mdat.turrican_bonus'),
      companions: new Map([['smpl.turrican_bonus', bytesOf('public/data/songs/tfmx/smpl.turrican_bonus')]]),
    }, { origin: 'mcp' });
    expect(r.ok, JSON.stringify(r)).toBe(true);

    const { useFormatStore } = await import('@stores/useFormatStore');
    const { useTrackerStore } = await import('@stores/useTrackerStore');
    const layout0 = useFormatStore.getState().uadePatternLayout!;
    const data = new Uint8Array(useFormatStore.getState().tfmxFileData!);
    expect(data.length).toBeGreaterThan(0);
    const ticks0 = useFormatStore.getState().tfmxNative!.gridRowTicks;
    const native0Step = useFormatStore.getState().tfmxNative!.gridTicksPerRow;

    // a Wait command (F3 bb, holds bb + 1 ticks) whose voice has a later command, with room to lengthen the wait
    let found: { p: number; ch: number; row: number; next: number } | null = null;
    const pats = useTrackerStore.getState().patterns;
    for (let p = 0; p < pats.length && !found; p++) {
      for (let ch = 0; ch < layout0.numChannels && !found; ch++) {
        const rows: number[] = [];
        for (let row = 0; row < pats[p].length; row++) if (layout0.getCellFileOffset!(p, row, ch) >= 0) rows.push(row);
        for (let i = 0; i + 1 < rows.length && !found; i++) {
          const off = layout0.getCellFileOffset!(p, rows[i], ch);
          const aa = data[off];
          // the wait is the row's first effect column (no delay column in front of it), so the edit below types on it
          if (aa === 0xF3 && data[off + 1] > 0 && data[off + 1] < 200 && pats[p].channels[ch].rows[rows[i]].effTyp === 0x0F) found = { p, ch, row: rows[i], next: rows[i + 1] };
        }
      }
    }
    expect(found, 'the song has a wait followed by a command').not.toBeNull();
    const { p, ch, row, next } = found!;
    const cell = pats[p].channels[ch].rows[row];
    expect(cell.effTyp, 'the wait shows as the 0F effect').toBe(0x0F);
    const delta = 7;
    const nextOffset = layout0.getCellFileOffset!(p, next, ch);
    const before = await placed(p);
    const tickOfNext = before.get(nextOffset)!;

    useTrackerStore.getState().setCell(ch, row, { effTyp: 0x0F, eff: cell.eff + delta }, p);
    await settle();

    const layout1 = useFormatStore.getState().uadePatternLayout!;
    const ticks1 = useFormatStore.getState().tfmxNative!.gridRowTicks;
    // Rows are the song's step, not ticks: the command that moved 7 ticks sits on a row with a delay, so its tick
    // is row tick + delay (placed), not the row tick alone.
    const after = await placed(p);
    expect(after.has(nextOffset), 'the following command is still in the grid').toBe(true);
    expect(after.get(nextOffset), 'it plays delta ticks later').toBe(tickOfNext + delta);
    expect(useFormatStore.getState().tfmxNative!.gridTicksPerRow, 'the row step stays').toBe(native0Step);
    expect(ticks1[p][row], 'the edited cell keeps its tick').toBe(ticks0[p][row]);
    expect(layout1.getCellFileOffset!(p, row, ch), 'the edited cell keeps its row').toBe(layout0.getCellFileOffset!(p, row, ch));
  });

  it('a delay edit moves its commands by the delta, live, and every other command keeps its tick', async () => {
    const { openSong } = await import('@/lib/song/openSong');
    const r = await openSong({
      kind: 'bytes', name: 'mdat.turrican_bonus', bytes: bytesOf('public/data/songs/tfmx/mdat.turrican_bonus'),
      companions: new Map([['smpl.turrican_bonus', bytesOf('public/data/songs/tfmx/smpl.turrican_bonus')]]),
    }, { origin: 'mcp' });
    expect(r.ok, JSON.stringify(r)).toBe(true);
    const { useFormatStore } = await import('@stores/useFormatStore');
    const { useTrackerStore } = await import('@stores/useTrackerStore');
    const { TFMX_DELAY_EFFTYP } = await import('@/types/tfmxNative');
    const data = new Uint8Array(useFormatStore.getState().tfmxFileData!).slice();
    const pats = useTrackerStore.getState().patterns;
    let moved = 0, tried = 0;
    for (let p = 0; p < pats.length && !moved; p++) {
      for (let ch = 0; ch < pats[p].channels.length && !moved; ch++) for (let row = 0; row < pats[p].length && !moved && tried < 12; row++) {
        const cell = pats[p].channels[ch].rows[row] as unknown as Record<string, number>;
        const slot = ['', '2', '3', '4', '5', '6', '7', '8'].find((n) => cell[`effTyp${n}`] === TFMX_DELAY_EFFTYP);
        if (slot === undefined) continue;
        tried++;
        const before = await placed(p);
        useTrackerStore.getState().setCell(ch, row, { [`effTyp${slot}`]: TFMX_DELAY_EFFTYP, [`eff${slot}`]: cell[`eff${slot}`] - 1 } as never, p);
        await settle();
        const now = new Uint8Array(useFormatStore.getState().tfmxFileData!);
        if (now.every((b, i) => b === data[i])) continue; // no wait byte can take this move
        const after = await placed(p);
        const earlier = [...before].filter(([o, tick]) => after.get(o) === tick - 1);
        const same = [...before].filter(([o, tick]) => after.get(o) === tick);
        expect(earlier.length, `pattern ${p} row ${row} column ${ch}`).toBeGreaterThan(0);
        expect(earlier.length + same.length, 'every other command keeps its tick').toBe(before.size);
        moved++;
      }
    }
    expect(moved, 'a delay was edited').toBe(1);
  });
});
