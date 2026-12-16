/** FM1-DUB-B: hamburger item -> dialog -> DUB-1 generator in Fm1Dub.wasm -> the tracker holds the events in its cells. */
import { describe, it, expect, afterEach, vi } from 'vitest';
import { render, cleanup, fireEvent, screen, waitFor } from '@testing-library/react';
import fs from 'fs';
import path from 'path';

vi.mock('@engine/ToneEngine', () => {
  const engine: unknown = new Proxy({}, { get: (_t, k) => () => (k === 'preloadInstruments' ? Promise.resolve() : undefined) });
  return { getToneEngine: () => engine, ToneEngine: { getInstance: () => engine } };
});
// The real store starts a Worker, which jsdom does not have.
vi.mock('@stores/useInstrumentTypeStore', () => {
  const state = { results: {}, resetClassified: () => undefined, classifyInstruments: () => undefined };
  const hook = (sel: (s: typeof state) => unknown) => sel(state);
  return { useInstrumentTypeStore: Object.assign(hook, { getState: () => state }) };
});
// The browser loader fetches public/fm1dub; the test reads the same files from disk.
vi.mock('@/engine/fm1dub/fm1dubWasm', async (orig) => {
  const m = await orig<typeof import('@/engine/fm1dub/fm1dubWasm')>();
  const dir = path.resolve(__dirname, '../../../../public/fm1dub');
  let cached: ReturnType<typeof m.readFm1DubWasmData> | null = null;
  return {
    ...m,
    loadFm1DubWasmData: () => (cached ??= m.readFm1DubWasmData(
      fs.readFileSync(path.join(dir, 'Fm1Dub.js'), 'utf8'), fs.readFileSync(path.join(dir, 'Fm1Dub.wasm')))),
  };
});
import { FT2Toolbar } from '@components/tracker/FT2Toolbar/FT2Toolbar';
import { useTrackerStore } from '@stores/useTrackerStore';
import { useInstrumentStore } from '@stores/useInstrumentStore';
import { FM1DUB_EV, loadFm1DubWasmData } from '@/engine/fm1dub/fm1dubWasm';

afterEach(cleanup);

describe('Generate Dub Techno Song from the hamburger menu', () => {
  it('creates the DUB-1 instruments and writes every generated event into the pattern cells', async () => {
    const { container } = render(<FT2Toolbar />);
    const burger = container.querySelector('svg.lucide-menu')?.closest('button');
    if (!burger) throw new Error('no hamburger button');
    fireEvent.click(burger);
    fireEvent.click(await screen.findByText('Generate Dub Techno Song...'));

    const piece = await screen.findByTitle('Piece');
    await waitFor(() => expect(screen.queryByRole('alert')?.textContent ?? piece.textContent).toContain('Basic'), { timeout: 10_000 });
    fireEvent.change(screen.getByLabelText('Bars'), { target: { value: '16' } });
    fireEvent.change(screen.getByLabelText('Seed (0 to 9999)'), { target: { value: '1' } });
    fireEvent.change(screen.getByLabelText('Intro length (bars, 0 = none)'), { target: { value: '0' } });
    fireEvent.click(screen.getByRole('button', { name: 'Generate' }));
    await screen.findByText('Song loaded into the tracker.', {}, { timeout: 20_000 });

    const instruments = useInstrumentStore.getState().instruments;
    expect(instruments.map((i) => [i.id, i.synthType, i.fm1dub?.voice])).toEqual([
      [1, 'Fm1Dub', 0], [2, 'Fm1Dub', 1], [3, 'Fm1Dub', 2], [4, 'Fm1Dub', 3], [5, 'Fm1Dub', 4], [6, 'Fm1Dub', 5], [7, 'Fm1Dub', 11], [8, 'Fm1Dub', 12],
    ]);
    const data = await loadFm1DubWasmData();
    expect(instruments[0]!.fm1dub!.params).toEqual(data.pieces[0]!.params);

    const { patterns, patternOrder } = useTrackerStore.getState();
    // 16 bars of 16 rows in 64-row patterns, and the last events' tail (with no intro the outro's tail runs past them)
    expect(patterns.length).toBeGreaterThanOrEqual(4);
    expect(patternOrder).toEqual(patterns.map((_, i) => i));
    const cell = (lane: number, row: number) => patterns[Math.floor(row / 64)]!.channels[lane]!.rows[row % 64]!;

    // Every note event is in its lane on its quantized row (the dialog's run was seed 1 of piece 0, no intro: every
    // part's fader up from row 0, so no note is silent for its whole life and none is left out).
    const song = await data.generate(0, 1, 16, 0);
    const rowFrames = (44100 * 60) / (data.pieces[0]!.params[data.index.tempo]! * 4);
    let checked = 0;
    for (const e of song.events) {
      const row = Math.round(e.time / rowFrames);
      if (row >= patterns.length * 64) continue; // rounds onto the row after the song's end: the writer drops it
      if (e.kind === FM1DUB_EV.chord) { expect(cell(0, row).instrument).toBe(1); checked++; }
      if (e.kind === FM1DUB_EV.ping) { expect(cell(1 + e.arg, row).instrument).toBe(2 + e.arg); checked++; }
      if (e.kind === FM1DUB_EV.bassOn) { expect(cell(5, row).instrument).toBe(6); checked++; }
      if (e.kind === FM1DUB_EV.drum) { expect(cell(6 + e.arg, row).instrument).toBe(7); checked++; }
    }
    expect(checked).toBeGreaterThan(100);
    // Bass gets note-offs; the chord stabs ring out (no OFF), and no note cell is at volume 00.
    const lane = (l: number) => patterns.flatMap((p) => p.channels[l]!.rows);
    expect(lane(5).some((c) => c.note === 97)).toBe(true);
    expect(lane(0).some((c) => c.note === 97)).toBe(false);
    for (const p of patterns) for (const ch of p.channels) for (const c of ch.rows) {
      if (c.note > 0 && c.note < 97) expect(c.volume).toBeGreaterThan(0x10);
    }
  }, 60_000);
});
