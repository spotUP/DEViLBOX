/**
 * Owner 2026-12-19: "i think their is audio/visual desync" (mdat.hbtitle).
 *
 * The oracle is the replayer itself: the decoder counts every macro DMA-on per voice
 * (tfmx_module_channel_note_starts). Each note start is compared with the playhead row the grid shows at that
 * sample (createTfmxTrackRows on the decoder's position, as the browser route does), over 90 s with loop passes
 * and trackstep changes. Measured: the playhead reaches a note's row about 43 ms (two 50 Hz jiffies plus the
 * 5.8 ms report step) before the voice starts, which is the replayer's own delay between the pattern command
 * and the macro's DMA-on; no note start falls in a pattern the grid does not show, none in a column without a
 * note cell. A few macro retriggers sit further off (hbtitle 7 of 981 past 60 ms, turrican_bonus 15 of 811).
 *
 * Only these two TFMX songs have their samples in the repo.
 */
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { parseModuleToSong } from '@/lib/import/parseModuleToSong';
import { loadTfmxWalkModule } from '@/engine/__tests__/helpers/tfmxWalkHost';
import { createTfmxTrackRows, tfmxTicksPassed, tfmxGridPositionAt } from '@/engine/tfmx/tfmxPlayPosition';

const DIR = 'public/data/songs/tfmx';
const SECONDS = 90, RATE = 44100, REPORT = 256;
const bytesOf = (rel: string): ArrayBuffer => { const b = readFileSync(rel); return b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength) as ArrayBuffer; };
const exists = (rel: string) => { try { readFileSync(rel); return true; } catch { return false; } };

describe.each(['hbtitle', 'turrican_bonus'])('TFMX: the playhead is on a note\'s row when the replayer starts it (mdat.%s)', (name) => {
  it('every note start over 90 s has its note cell at the playhead, within the macro start delay', async () => {
    const mdat = new Uint8Array(bytesOf(`${DIR}/mdat.${name}`));
    const smpl = exists(`${DIR}/smpl.${name}`) ? bytesOf(`${DIR}/smpl.${name}`) : undefined;
    const song = await parseModuleToSong(new File([mdat], 'mdat.x'), undefined, undefined, undefined, smpl ? new Map([['smpl.x', smpl]]) : undefined);
    const native = song.tfmxNative!, layout = song.uadePatternLayout!;
    const session = (await loadTfmxWalkModule()).open(mdat, native.activeSubsong ?? 0, smpl ? new Uint8Array(smpl) : undefined);
    const trackRows = createTfmxTrackRows();
    let lastPhase = -1, seen: number[] = [], lastPattern = -1, steps = 0, nulls = 0, mismatch = 0;
    const errs: number[] = []; const lines: string[] = []; let unmatched = 0, starts = 0;
    for (let samples = REPORT; samples <= SECONDS * RATE; samples += REPORT) {
      session.render(REPORT);
      const tracks = session.tracks(), clock = session.tickClock(), pos = session.position();
      const ns = session.noteStarts();
      if (!tracks || !clock || !pos) { seen = ns; continue; }
      const passed = tfmxTicksPassed(REPORT, clock[1], Math.max(0, lastPhase), clock[0]);
      lastPhase = clock[0];
      const at = tfmxGridPositionAt(layout, native.gridSteps, native.gridRowTicks, (p) => song.patterns[p]?.length ?? 0, pos[0], pos[1], pos[2], native.gridStackOffsets, native.gridDelays, native.gridDelayRows);
      if (!at) { nulls++; seen = ns; continue; }
      if (at.pattern !== native.gridSteps.indexOf(tracks[0])) mismatch++;
      const pattern = at.pattern;
      if (pattern !== lastPattern) { steps++; lastPattern = pattern; }
      const rowCount = song.patterns[pattern].length;
      const row = trackRows(layout, native, pattern, rowCount, tracks, clock[0], passed)(0, true)[0];
      const ticks = native.gridRowTicks[pattern];
      const r0 = Math.min(rowCount - 1, Math.max(0, Math.floor(row)));
      const perRow = (ticks[r0 + 1] ?? ticks[r0] + (native.gridTicksPerRow ?? 1)) - ticks[r0];
      const nowTick = ticks[r0] + (row - r0) * perRow;
      for (let c = 0; c < ns.length && c < layout.numChannels; c++) {
        const n = ns[c] - (seen[c] ?? 0);
        if (n <= 0) continue;
        starts++;
        let best = Infinity, bestRow = -1;
        for (let q = 0; q < rowCount; q++) {
          const note = song.patterns[pattern].channels[c].rows[q].note ?? 0;
          if (note > 0 && note < 97 && Math.abs(ticks[q] - nowTick) < Math.abs(best)) { best = ticks[q] - nowTick; bestRow = q; }
        }
        if (bestRow < 0) { unmatched++; lines.push(`${(samples / RATE).toFixed(2)} p${pattern} ch${c} row ${row.toFixed(2)}: no note cell in column`); continue; }
        const ms = best * clock[1] / RATE * 1000;
        errs.push(ms);
        if (Math.abs(ms) > 60) lines.push(`${(samples / RATE).toFixed(2)} p${pattern} ch${c} playhead row ${row.toFixed(2)} tick ${nowTick.toFixed(1)}: nearest note row ${bestRow} tick ${ticks[bestRow]} err ${ms.toFixed(0)} ms`);
      }
      seen = ns;
    }
    const abs = errs.map(Math.abs).sort((a, b) => a - b);
    const q = (f: number) => abs[Math.min(abs.length - 1, Math.floor(abs.length * f))]?.toFixed(1);
    const over = abs.filter((ms) => ms > 60).length;
    expect(starts, 'note starts').toBeGreaterThan(500);
    expect(steps, 'trackstep changes').toBeGreaterThan(10);
    expect([nulls, mismatch, unmatched], lines.slice(0, 5).join('\n')).toEqual([0, 0, 0]);
    expect(Number(q(0.5)), 'median distance, ms').toBeLessThan(50);
    expect(Number(q(0.9)), 'p90 distance, ms').toBeLessThan(50);
    expect(over / starts, lines.slice(0, 5).join('\n')).toBeLessThan(0.02);
  }, 300000);
});
