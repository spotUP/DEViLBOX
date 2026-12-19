/**
 * Owner decision 2026-12-18: the TFMX grid was one row per tick (50 rows a second: fast scroll, notes far apart).
 * Per song, one grid row is now the largest tick count every command tick of the song is a multiple of
 * (TFMXNativeData.gridTicksPerRow). A song whose ticks share no step gets its most common wait as the row, and a
 * command off the row's tick shows a delay (TFMX_DELAY_EFFTYP, gridDelays). It stays exact: row tick + delay is
 * the tick the decoder runs the command, the export of an unedited song is the input bytes, and the decoder's
 * position maps to the right row.
 */
import { describe, it, expect } from 'vitest';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { parseTFMXFile, tfmxTrackTiming } from '@/lib/import/formats/TFMXParser';
import { tfmxCommandDelay, tfmxGridPositionAt } from '@/engine/tfmx/tfmxPlayPosition';
import { exportTFMX } from '@/lib/export/TFMXExporter';
import { baselineOf, setGridBaseline } from '@/lib/song/gridBaseline';
import { TFMX_DELAY_EFFTYP } from '@/types/tfmxNative';

// [file, ticks per row the song gets, delays shown: one per command and loop pass off its row's tick]
const SONGS: [string, number, number][] = [['mdat.hbtitle', 8, 376], ['mdat.rocknroll', 2, 0], ['mdat.turrican_bonus', 2, 192]];

function load(name: string, bytes?: Uint8Array) {
  const raw = bytes ?? new Uint8Array(readFileSync(`public/data/songs/tfmx/${name}`));
  const song = parseTFMXFile(raw.buffer.slice(0) as ArrayBuffer, name);
  (song as { tfmxFileData?: ArrayBuffer }).tfmxFileData = raw.buffer.slice(0) as ArrayBuffer;
  setGridBaseline(baselineOf(song.patterns));
  return { raw, song, native: song.tfmxNative!, layout: song.uadePatternLayout! };
}
const gcd = (a: number, b: number): number => (b ? gcd(b, a % b) : a);
type Loaded = ReturnType<typeof load>;
/** The tick a command plays in one of its cells: the row's tick plus the delay it has in that row (a loop pass has its own). */
function cellTick({ native }: Loaded, p: number, ch: number, offset: number, row: number): number {
  return native.gridRowTicks[p][row] + tfmxCommandDelay(native.gridDelays![p], offset, ch, native.gridDelayRows![p], row);
}
/** `column:offset` -> [row, tick] of the first cell of every command a grid pattern shows (a loop shows a command again further down). */
function shown(loaded: Loaded, p: number): Map<string, [number, number]> {
  const { native, layout } = loaded;
  const ticks = native.gridRowTicks[p];
  const out = new Map<string, [number, number]>();
  const put = (ch: number, offset: number, row: number) => { if (!(out.get(`${ch}:${offset}`)?.[0]! <= row)) out.set(`${ch}:${offset}`, [row, cellTick(loaded, p, ch, offset, row)]); };
  const stacked = native.gridStackOffsets![p];
  for (let i = 0; i + 2 < stacked.length; i += 3) put(stacked[i + 1], stacked[i], stacked[i + 2]);
  ticks.forEach((_, row) => { for (let ch = 0; ch < layout.numChannels; ch++) { const o = layout.getCellFileOffset!(p, row, ch); if (o >= 0) put(ch, o, row); } });
  return out;
}
const delayColumns = (cell: Record<string, unknown>): number[] =>
  ['', '2', '3', '4', '5', '6', '7', '8'].filter((n) => cell[`effTyp${n}`] === TFMX_DELAY_EFFTYP).map((n) => cell[`eff${n}`] as number);

describe.each(SONGS)('TFMX row step: %s', (name, expectedStep, expectedDelayed) => {
  it(`one row is ${expectedStep} tick(s); row tick + delay is the tick the decoder runs every command`, () => {
    const loaded = load(name);
    const { raw, song, native } = loaded;
    const step = native.gridTicksPerRow!;
    let all = 0, delayedCount = 0, checked = 0;
    song.patterns.forEach((pattern, p) => {
      const ticks = native.gridRowTicks[p];
      expect(ticks.length).toBe(pattern.length);
      ticks.forEach((tick, row) => expect(tick, `pattern ${p} row ${row}`).toBe(row * step));
      const at = shown(loaded, p);
      for (const [, [row, tick]] of at) {
        all = gcd(all, tick);
        expect(tick - ticks[row]).toBeLessThan(step);
      }
      // Every delay is shown: a row's delay columns hold the delays of its commands, in tick order.
      // gridDelayRows names the row of each delay: a loop pass further down has its own.
      const delayed = native.gridDelays![p], delayedRows = native.gridDelayRows![p];
      expect(delayedRows.length).toBe(delayed.length / 3);
      delayedCount += delayed.length / 3;
      pattern.channels.forEach((channel, ch) => channel.rows.forEach((cell, row) => {
        const want = new Set<number>();
        for (let i = 0; i + 2 < delayed.length; i += 3) {
          if (delayed[i + 2] === ch && delayedRows[i / 3] === row) want.add(delayed[i + 1]);
        }
        expect(delayColumns(cell as unknown as Record<string, unknown>), `pattern ${p} row ${row} column ${ch}`).toEqual([...want].sort((a, b) => a - b));
      }));
      // Nothing moved: the decoder's own walk of each track that starts its pattern in this step (tfmxTrackTiming,
      // Chris/Pattern.cpp) reads every shown command on the tick the grid gives it (row tick + delay).
      const trackstep = native.tracksteps.find((t) => t.stepIndex === native.gridSteps[p]);
      for (const voice of trackstep?.voices ?? []) {
        const start = native.patternPointers[voice.patternNum];
        if (voice.isHold || voice.isStop || !(start > 0 && start < raw.length)) continue;
        const timing = tfmxTrackTiming(raw, native.patternPointers, start);
        for (const [offset, tick] of timing.firstTick) {
          if (tick >= ticks.length * step) continue;
          const cells = [...Array(loaded.layout.numChannels).keys()].map((ch) => at.get(`${ch}:${offset}`)?.[1]).filter((t) => t !== undefined);
          if (!cells.length) continue;
          expect(cells, `pattern ${p} offset ${offset}`).toContain(tick);
          checked++;
        }
      }
    });
    console.log(`TFMX-ROW-STEP ${name}: step ${step}, delayed ${delayedCount}, checked ${checked}`);
    expect(checked).toBeGreaterThan(0);
    expect(step).toBe(expectedStep);
    expect(delayedCount).toBe(expectedDelayed);
    // Without delays the step is the largest one: no larger tick count divides every command tick.
    if (delayedCount === 0) expect(all || 1).toBe(step); else expect(all).toBe(1);
  });

  it('unedited export is the input bytes; one edit past row 0 changes only that command word', async () => {
    const { raw, song, layout } = load(name);
    const bytes = async () => new Uint8Array(await (await exportTFMX(song)).data.arrayBuffer());
    expect(Buffer.from(await bytes()).equals(Buffer.from(raw))).toBe(true);
    let hit: [number, number, number] | null = null;
    song.patterns.forEach((pattern, p) => pattern.channels.forEach((channel, c) => channel.rows.forEach((cell, r) => {
      if (!hit && r > 0 && (cell.note ?? 0) > 0 && (cell.note ?? 0) < 97) hit = [p, r, c];
    })));
    expect(hit).not.toBeNull();
    const [p, r, c] = hit!;
    const cell = song.patterns[p].channels[c].rows[r];
    cell.note = cell.note === 40 ? 41 : 40;
    const at = layout.getCellFileOffset!(p, r, c);
    expect(at).toBeGreaterThan(0);
    const out = await bytes();
    const changed = [...out.keys()].filter((i) => out[i] !== raw[i]);
    expect(changed.length).toBeGreaterThan(0);
    // The note's own command word: the row's first command, or one stacked in the row after it (a loop pass puts the
    // loop command first and the note it plays again after it: mdat.rocknroll pattern 0 row 1).
    const stacked = song.tfmxNative!.gridStackOffsets![p];
    const words = [at, ...stacked.flatMap((o, i) => (i % 3 === 0 && stacked[i + 1] === c && stacked[i + 2] === r ? [o] : []))];
    const word = words.filter((w) => changed.some((i) => i >= w && i < w + 4));
    expect(word.length).toBe(1);
    expect(raw[word[0]]).toBeLessThan(0xf0);
    expect(changed.every((i) => i >= word[0] && i < word[0] + 4)).toBe(true);
  });

  it('the decoder position (step, command offset, wait left) maps to the row of the tick it plays', () => {
    const loaded = load(name);
    const { song, native, layout } = loaded;
    const step = native.gridTicksPerRow!;
    const rowCount = (p: number) => song.patterns[p]?.length ?? 0;
    let checked = 0;
    song.patterns.forEach((pattern, p) => {
      const at = shown(loaded, p);
      const stacked = native.gridStackOffsets![p];
      for (let ch = 0; ch < layout.numChannels; ch++) {
        // the column's commands in tick order: [offset, row, tick]
        const column: [number, number, number][] = [];
        for (let row = 0; row < pattern.length; row++) {
          const o = layout.getCellFileOffset!(p, row, ch);
          if (o >= 0) column.push([o, row, cellTick(loaded, p, ch, o, row)]);
        }
        for (let k = 0; k + 2 < stacked.length; k += 3) if (stacked[k + 1] === ch) column.push([stacked[k], stacked[k + 2], cellTick(loaded, p, ch, stacked[k], stacked[k + 2])]);
        column.sort((a, b) => a[2] - b[2]);
        column.forEach(([offset, row, tick], i) => {
          const pos = (wait: number) => tfmxGridPositionAt(layout, native.gridSteps, native.gridRowTicks, rowCount, native.gridSteps[p], offset, wait, native.gridStackOffsets, native.gridDelays, native.gridDelayRows);
          // only the first cell holding this offset is the one the position names (a pattern two tracks play shows twice)
          const first = pos(-1)!;
          if (first.pattern !== p || first.row !== row || [...at.keys()].find((k) => k.endsWith(`:${offset}`)) !== `${ch}:${offset}`) return;
          const next = column.slice(i + 1).find((c) => c[2] > tick);
          const duration = next ? next[2] - tick : 0;
          for (let played = 0; played < duration; played++) {
            expect(pos(duration - 1 - played), `pattern ${p} column ${ch} row ${row} tick +${played}`).toEqual({ pattern: p, row: Math.floor((tick + played) / step) });
            checked++;
          }
        });
      }
    });
    expect(checked).toBeGreaterThan(0);
  });

  it('editing a delay moves its commands to that tick and no other command', () => {
    const loaded = load(name);
    const { raw, song, native, layout } = loaded;
    const step = native.gridTicksPerRow!;
    let moved = 0;
    for (let p = 0; p < song.patterns.length && !moved; p++) {
      const before = shown(loaded, p);
      song.patterns[p].channels.forEach((channel, ch) => channel.rows.forEach((cell, row) => {
        const slot = ['', '2', '3', '4', '5', '6', '7', '8'].find((n) => (cell as unknown as Record<string, unknown>)[`effTyp${n}`] === TFMX_DELAY_EFFTYP);
        if (moved || slot === undefined) return;
        const edited = { ...cell, [`eff${slot}`]: ((cell as unknown as Record<string, number>)[`eff${slot}`]) - 1 };
        const out = Uint8Array.from(raw);
        out.set(layout.encodeCell(edited, undefined as never, ch, p, row), layout.getCellFileOffset!(p, row, ch));
        for (const run of layout.extraCellRuns!(p, row, ch, edited)) out.set(run.bytes, run.offset);
        if (out.every((b, i) => b === raw[i])) return; // no wait byte can take this move
        const again = load(name, out);
        const after = shown(again, p);
        const earlier = [...before].filter(([o, [, tick]]) => after.get(o)?.[1] === tick - 1);
        const same = [...before].filter(([o, [, tick]]) => after.get(o)?.[1] === tick);
        expect(earlier.length, `pattern ${p} row ${row} column ${ch}`).toBeGreaterThan(0);
        expect(earlier.every(([, [r, tick]]) => r === row && tick - row * step > 0)).toBe(true);
        expect(earlier.length + same.length).toBe(before.size);
        moved++;
      }));
    }
    const delayedCount = native.gridDelays!.reduce((n, d) => n + d.length / 3, 0);
    if (delayedCount > 0) expect(moved).toBe(1);
  });
});

// Owner 2026-12-18: never 1 tick a row. The step pick used to keep 1 tick a row when every candidate step had a
// row fuller than the effect columns; it now takes the most common wait all the same.
describe('TFMX row step: every song at hand', () => {
  const dirs = ['public/data/songs/tfmx', 'server/data/modland-cache/files'];
  const files = dirs.flatMap((dir) => (existsSync(dir) ? readdirSync(dir) : []).filter((f) => /mdat\./i.test(f) && (dir.endsWith('tfmx') || f.includes('TFMX'))).map((f) => `${dir}/${f}`));
  it('no song with a wait above 1 tick gets 1 tick a row', () => {
    const steps: string[] = [];
    for (const file of files) {
      const raw = new Uint8Array(readFileSync(file));
      let song;
      try { song = parseTFMXFile(raw.buffer.slice(0) as ArrayBuffer, 'mdat.x'); } catch { continue; }
      const native = song.tfmxNative!;
      const step = native.gridTicksPerRow!;
      steps.push(`${file.split(/[/_]/).pop()}=${step}`);
      // A wait above 1 tick shows as two commands of one track more than 1 tick apart: with 1 tick a row, no pattern may be longer than its commands need.
      if (step === 1) expect(Math.max(...song.patterns.map((p) => p.length)), `${file} has 1 tick a row`).toBeLessThanOrEqual(1);
    }
    console.log(`TFMX row steps: ${steps.join(' ')}`);
    expect(steps.length).toBeGreaterThan(2);
  });
});
