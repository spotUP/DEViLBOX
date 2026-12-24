/**
 * A grid edit on a Ron Klaren song lands in the Ron Klaren replayer as the
 * note that was typed.
 *
 * ronklaren.c had no rk_set_cell, so Ron Klaren songs stayed on UADE (edits
 * reach UADE through chip RAM) and the native replayer was never heard. Now
 * writeCellToChipRam hands RonKlarenEngine the cell's file offset and note;
 * the typed note goes out with the position's transpose, which the replayer removes; it keeps the command's wait
 * byte, the row's duration the grid derives its rows from.
 *
 * Drives writeCellToChipRam -> RonKlarenEngine.setCell -> the real worklet
 * and WASM, then reads the track command back with rk_get_cell.
 */
import { describe, it, expect, vi } from 'vitest';
import { startWorklet, songBuffer, stereoOutputs } from './workletHarness';
import { RonKlarenEngine } from '@engine/ronklaren/RonKlarenEngine';
import { writeCellToChipRam } from '@engine/uade/writeCellToChipRam';
import { getCellFileOffset } from '@engine/uade/UADEPatternEncoder';
import { parseRonKlarenFile } from '@lib/import/formats/RonKlarenParser';

type RkModule = { _rk_get_cell(h: number, offset: number): number; _rk_get_instrument_count(h: number): number };

const SONG = 'public/data/songs/ron-klaren/astra 2.rk';

describe('Ron Klaren live edit', () => {
  it('writes the typed note into the replayer and keeps the row duration', async () => {
    const { proc, send } = await startWorklet('ronklaren', 'RonKlaren');
    await send({ type: 'loadModule', moduleData: songBuffer(SONG) });
    const mod = proc.module as RkModule;
    const handle = proc.handle as number;

    const song = parseRonKlarenFile(new Uint8Array(songBuffer(SONG)), 'astra 2.rk')!;
    const layout = song.uadePatternLayout!;
    // The engine the store reaches, posting into the real worklet.
    const engine = Object.create(RonKlarenEngine.prototype) as RonKlarenEngine;
    (engine as unknown as { workletNode: { port: { postMessage(m: unknown): void } } }).workletNode = { port: { postMessage: (m) => { void send(m); } } };
    vi.spyOn(RonKlarenEngine, 'hasInstance').mockReturnValue(true);
    vi.spyOn(RonKlarenEngine, 'getInstance').mockReturnValue(engine);

    // A note cell on a transposed position: the grid and the track hold the typed note.
    let found: { p: number; r: number; ch: number; offset: number; raw: number; wait: number } | null = null;
    for (let p = 0; p < song.patterns.length && !found; p++) {
      for (let ch = 0; ch < 4 && !found; ch++) {
        song.patterns[p].channels[ch].rows.forEach((cell, r) => {
          if (found || cell.note <= 1) return;
          const offset = getCellFileOffset(layout, p, r, ch);
          if (offset < 0) return;
          const got = mod._rk_get_cell(handle, offset);
          const played = (got >> 8) + layout.entryTranspose!(p, r, ch);
          if (got >= 0 && played !== got >> 8 && played >= 0 && played + 2 < 70) found = { p, r, ch, offset, raw: got >> 8, wait: got & 0xff };
        });
      }
    }
    expect(found, 'a note cell on a transposed position').not.toBeNull();
    const { p, r, ch, offset, raw, wait } = found!;

    const cell = { ...song.patterns[p].channels[ch].rows[r], note: song.patterns[p].channels[ch].rows[r].note + 2 };
    await writeCellToChipRam(song, p, r, ch, cell);
    await new Promise((res) => setTimeout(res, 0));

    const after = mod._rk_get_cell(handle, offset);
    expect({ note: after >> 8, wait: after & 0xff }).toEqual({ note: raw + 2, wait });
  });

  it('a note typed on a blank song, cleared and typed again reaches the replayer each time', async () => {
    const BLANK = 'public/templates/ronklaren-blank.rk';
    const { proc, send } = await startWorklet('ronklaren', 'RonKlaren');
    await send({ type: 'loadModule', moduleData: songBuffer(BLANK) });
    const mod = proc.module as RkModule;
    const song = parseRonKlarenFile(new Uint8Array(songBuffer(BLANK)), 'ronklaren-blank.rk')!;
    const engine = Object.create(RonKlarenEngine.prototype) as RonKlarenEngine;
    (engine as unknown as { workletNode: { port: { postMessage(m: unknown): void } } }).workletNode = { port: { postMessage: (m) => { void send(m); } } };
    vi.spyOn(RonKlarenEngine, 'hasInstance').mockReturnValue(true);
    vi.spyOn(RonKlarenEngine, 'getInstance').mockReturnValue(engine);
    const at = getCellFileOffset(song.uadePatternLayout!, 0, 5, 1);
    const instrument = () => mod._rk_get_cell(proc.handle as number, at - 1) >> 8;
    const empty = song.patterns[0].channels[1].rows[5];
    expect(empty.note).toBe(0);
    expect(instrument()).toBe(0);
    for (const [cell, want] of [[{ ...empty, note: 37, instrument: 6 }, 5], [empty, 0], [{ ...empty, note: 39, instrument: 7 }, 6]] as const) {
      await writeCellToChipRam(song, 0, 5, 1, cell);
      await new Promise((res) => setTimeout(res, 0));
      expect(instrument()).toBe(want);
    }
    vi.restoreAllMocks();
  });

  it('plays a changed instrument from the edited row while the song plays', async () => {
    const song = parseRonKlarenFile(new Uint8Array(songBuffer(SONG)), 'astra 2.rk')!;
    const layout = song.uadePatternLayout!;
    // Three players of the same song: untouched, instrument edited, note edited (marks when the row plays).
    const players = await Promise.all([0, 1, 2].map(async () => {
      const w = await startWorklet('ronklaren', 'RonKlaren');
      await w.send({ type: 'loadModule', moduleData: songBuffer(SONG) });
      await w.send({ type: 'play' });
      return w;
    }));
    const mod = players[0].proc.module as RkModule;
    const handle = players[0].proc.handle as number;
    const instruments = mod._rk_get_instrument_count(handle);

    // A note cell, after the song's first row, that is the first one served by its SetInstrument byte (a byte
    // serves every following note until the next SetInstrument), so the edit is heard first at this row.
    const seen = new Set<number>();
    let found: { p: number; r: number; ch: number; at: number; old: number } | null = null;
    for (let p = 0; p < song.patterns.length && !found; p++) {
      for (let ch = 0; ch < 4 && !found; ch++) {
        song.patterns[p].channels[ch].rows.forEach((cell, r) => {
          if (found || cell.note <= 1) return;
          const probe = layout.effectPatches!(p, r, ch, { ...cell, instrument: cell.instrument + 1 }).patches;
          const at = probe.length > 0 ? probe[probe.length - 1][0] : -1;
          const got = at >= 0 ? mod._rk_get_cell(handle, at) : -1;
          if (got >= 0 && (got >> 8) === cell.instrument - 1 && !seen.has(at) && (p > 0 || r > 0)
            && cell.instrument < instruments && getCellFileOffset(layout, p, r, ch) >= 0) found = { p, r, ch, at, old: cell.instrument };
          seen.add(at);
        });
      }
    }
    expect(found, 'a note cell with a SetInstrument byte').not.toBeNull();
    const { p, r, ch, at, old } = found!;
    const row = song.patterns[p].channels[ch].rows[r];

    const frames = 128;
    const out = stereoOutputs(1, frames);
    const render = () => players.map((w) => { w.proc.process([], out); return (w.proc as unknown as { chBufs: Float32Array[] }).chBufs.map((b) => Array.from(b.subarray(0, frames))); });
    render(); // playing before the edit

    const edit = async (w: (typeof players)[number], cell: typeof row) => {
      const engine = Object.create(RonKlarenEngine.prototype) as RonKlarenEngine;
      (engine as unknown as { workletNode: { port: { postMessage(m: unknown): void } } }).workletNode = { port: { postMessage: (m) => { void w.send(m); } } };
      vi.spyOn(RonKlarenEngine, 'hasInstance').mockReturnValue(true);
      vi.spyOn(RonKlarenEngine, 'getInstance').mockReturnValue(engine);
      await writeCellToChipRam(song, p, r, ch, cell);
      await new Promise((res) => setTimeout(res, 0));
      vi.restoreAllMocks();
    };
    await edit(players[1], { ...row, instrument: old + 1 });
    await edit(players[2], { ...row, note: row.note + 2 });
    expect((players[1].proc.module as RkModule)._rk_get_cell(players[1].proc.handle as number, at) >> 8).toBe(old); // cell is 1-based, the byte 0-based

    // First block where the edited channel departs from the untouched song; the other channels never do.
    const first = [-1, -1];
    let otherDiffers = false;
    for (let b = 1; b < 48000 * 120 / frames && (first[0] < 0 || first[1] < 0); b++) {
      const [base, instr, note] = render();
      [instr, note].forEach((got, k) => {
        if (first[k] < 0 && got[ch].some((v, i) => v !== base[ch][i])) first[k] = b;
        if (first[k] < 0 && got.some((c, n) => n !== ch && c.some((v, i) => v !== base[n][i]))) otherDiffers = true;
      });
    }
    console.log(`RK_LIVE_INSTRUMENT pattern ${p} row ${r} ch ${ch} instrument ${old}->${old + 1}: instrument edit heard at block ${first[0]}, note edit heard at block ${first[1]}`);
    expect(first[0], 'the edited instrument is heard').toBeGreaterThan(0);
    expect(first[1], 'the edited row plays').toBeGreaterThan(0);
    expect(otherDiffers).toBe(false);
    // Heard on the tick the edited row plays (one 50 Hz tick is 960 frames at 48 kHz).
    expect(Math.abs(first[0] - first[1]) * frames).toBeLessThanOrEqual(960);
  });
});
