/**
 * A CustomMade tune switched to live stays on that tune: at song end UADE starts the same subsong again, never the next.
 *
 * The load is the worklet's short-scan load (UADE.worklet.js _load): full reset, load, looping on, then the subsong. The full reset builds a new UADE state, and that state must carry
 * one-subsong like the first one (entry.c uade_config): without it the core steps to the next subsong at each tune end. UADE's Paula log gives the period of every sample retrigger per
 * voice; the second pass must repeat the tune's own first pass, which one unlooped pass measures.
 */
import { describe, it, expect } from 'vitest';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { openUade, PaulaSession, PAULA_REG } from './gridOracle';
import { decodeCustomMadeGrid } from '@/lib/import/formats/CustomMadeParser';

const ROOT = join(__dirname, '../../..');
const CACHED = join(ROOT, 'server/data/modland-cache/files/pub__modules__CustomMade__Ron Klaren__battle squadron ingame.cm');
const PATH = existsSync(CACHED) ? CACHED : join(ROOT, 'public/data/songs/custommade/battle squadron hiscore.cm');
const MAX_CHUNKS = 12000; // 2 minutes of 441-frame chunks

describe('CustomMade tune switched live loops on itself', () => {
  const bytes = new Uint8Array(readFileSync(PATH));
  const tunes = decodeCustomMadeGrid(bytes)?.subsongs ?? 1;
  for (const sub of [0, 1, 2].filter((s) => s < tunes)) it(`tune ${sub + 1} of ${tunes}`, { timeout: 900000 }, async (ctx) => {
    const mod = await openUade();
    let ended = false;
    /** Retrigger periods per voice, until `stop` says enough or the song ends. */
    const play = (loop: boolean, stop: (notes: number[][]) => boolean): number[][] => {
      const session = new PaulaSession(mod, bytes, 'song.cm', { logBeforeLoad: false, subsong: sub + 1, loop });
      const notes: number[][] = [[], [], [], []];
      const per = [0, 0, 0, 0];
      for (let c = 0; c < MAX_CHUNKS && !stop(notes); c++) {
        const writes = session.step();
        if (!writes) { ended = true; break; }
        for (const w of writes) {
          if (w.reg === PAULA_REG.PER) per[w.voice] = w.value;
          else if (w.reg === PAULA_REG.LCL && per[w.voice] > 0) notes[w.voice].push(per[w.voice]);
        }
      }
      session.close();
      return notes;
    };
    const pass = play(false, () => false);
    // A tune that signals no end loops inside its player: UADE has nothing to advance from.
    if (!ended) return ctx.skip();
    expect(pass.some((n) => n.length > 0)).toBe(true);
    expect(mod._uade_wasm_full_reset()).toBe(0);
    // A restart adds a few stop writes, so the second pass is found by content, not by position.
    const looped = play(true, (notes) => notes.every((n, v) => n.length >= pass[v].length * 2 + 16));
    for (let v = 0; v < 4; v++) expect(looped[v].slice(pass[v].length).join(','), `voice ${v} second pass`).toContain(pass[v].join(','));
  });
});
