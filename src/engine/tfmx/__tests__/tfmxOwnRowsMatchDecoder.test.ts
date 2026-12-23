/**
 * TFMX: every column shows its own rows, and every command sits on the tick the decoder plays it.
 *
 * Owner report (2026-12-19): "all channels scroll the same speed in tfmx which means some of them cannot be
 * accurate". The grid had one row step for the whole song; a command off that step sat on a row it does not
 * sound on (mdat.hbtitle: 37 notes late, mdat.turrican_bonus: 19) with a delay number beside it.
 *
 * The real decoder (public/tfmx/TFMX.wasm) plays the songs here and reports, as the worklet does, every 1024
 * samples: per track the command it is on and the ticks it still waits there. The test counts the step's tick
 * from the decoder's tick clock alone and asks of every track: is the row that shows its command, in that
 * column's own rows, on exactly the tick the decoder started it? A command that joined a row of another tick
 * (one note column per channel, 2026-12-23) counts with the delay its cell shows (T).
 *
 * Songs that are not in the checkout are skipped (tracked: hbtitle, turrican_bonus, rocknroll).
 */
import { describe, it, expect, vi } from 'vitest';
import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';

vi.mock('@/engine/ToneEngine', () => {
  const engine = { releaseAll: vi.fn(), disposeAllInstruments: vi.fn(), preloadInstruments: vi.fn(async () => {}), invalidateInstrument: vi.fn(), setBPM: vi.fn(), ensureInstrumentReady: vi.fn() };
  return { getToneEngine: () => engine };
});
vi.mock('@/stores/useNotificationStore', () => ({ notify: { success: vi.fn(), error: vi.fn(), warning: vi.fn(), info: vi.fn() } }));
vi.mock('@/lib/modland/ModlandDetector', () => ({ checkModlandFile: vi.fn(async () => ({ found: true })), markKnownSource: vi.fn(), isKnownSource: () => true }));
vi.mock('@stores/useInstrumentTypeStore', () => ({ useInstrumentTypeStore: { getState: () => ({ resetClassified: () => {}, classifyInstruments: () => {} }) } }));
vi.mock('@/lib/songdb', () => ({ computeSongDBHash: () => '', lookupSongDB: async () => null }));

import { parseModuleToSong } from '@/lib/import/parseModuleToSong';
import { loadTfmxWalkModule } from '@/engine/__tests__/helpers/tfmxWalkHost';
import { createTfmxTrackRows, tfmxCommandDelay, tfmxStepChannelRows, tfmxTicksPassed } from '@/engine/tfmx/tfmxPlayPosition';
import { tfmxCommandTicks } from '@/lib/import/formats/TFMXParser';

const SONGS = resolve(import.meta.dirname, '../../../../public/data/songs/tfmx');
const SECONDS = 90;
const NAMES = ['hbtitle', 'turrican_bonus', 'rocknroll', 'm.u.d.s-2', 'm.u.d.s', 'apidya (level 1)', 'apidya (title)', 'rocknroll-intro', 'rocknroll-high times', 'm.u.d.s-4'];

const load = async (name: string) => {
  // mdat.rocknroll has no sample file here: the decoder walks its tracks without one.
  const mdat = readFileSync(`${SONGS}/mdat.${name}`), smpl = existsSync(`${SONGS}/smpl.${name}`) ? readFileSync(`${SONGS}/smpl.${name}`) : Buffer.alloc(0);
  const buffer = (b: Buffer) => b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength) as ArrayBuffer;
  const song = await parseModuleToSong(new File([mdat], `mdat.${name}`), undefined, undefined, undefined, new Map([[`smpl.${name}`, buffer(smpl)]]));
  return { mdat: new Uint8Array(mdat), smpl: new Uint8Array(smpl), song, native: song.tfmxNative!, layout: song.uadePatternLayout! };
};

describe.each(NAMES)('TFMX columns show their own pattern rows: mdat.%s', (name) => {
  const present = existsSync(`${SONGS}/mdat.${name}`);

  // The decoder refuses a song without its sample file: such a song has the layout test below only.
  it.skipIf(!present || !existsSync(`${SONGS}/smpl.${name}`))('every command is on the row of the tick the decoder plays it, in its own column', async () => {
    const { mdat, smpl, song, native, layout } = await load(name);
    expect(native.gridHiddenStacks ?? 0, 'no command is hidden').toBe(0);
    const host = await loadTfmxWalkModule();
    const session = host.open(mdat, native.activeSubsong ?? 0, smpl);
    const trackRows = createTfmxTrackRows();

    // Every cell of a command, per pattern: offset -> [column, row] (loop passes: several rows).
    const cellsOf = new Map<number, Map<number, [number, number][]>>();
    const cells = (pattern: number) => {
      let map = cellsOf.get(pattern);
      if (map) return map;
      map = new Map();
      const add = (offset: number, ch: number, row: number) => { if (offset >= 0) (map!.get(offset) ?? map!.set(offset, []).get(offset)!).push([ch, row]); };
      for (let ch = 0; ch < layout.numChannels; ch++) for (let row = 0; row < song.patterns[pattern].length; row++) add(layout.getCellFileOffset!(pattern, row, ch) ?? -1, ch, row);
      const stack = native.gridStackOffsets?.[pattern] ?? [];
      for (let i = 0; i < stack.length; i += 3) add(stack[i], stack[i + 1], stack[i + 2]);
      cellsOf.set(pattern, map);
      return map;
    };

    let lastPhase = -1, step = -1, stepTick = 0;
    let checked = 0, steps = 0, stopped = -1;
    // Per track: the command it was on at the report before, and the command it brought along from the step
    // before (still waiting on it: that command's row is in the step before, not in this one).
    const before: number[] = [], held: number[] = [];
    const wrong: string[] = [];
    for (let samples = 1024; samples <= SECONDS * 44100; samples += 1024) {
      session.render(1024);
      const tracks = session.tracks();
      expect(tracks, 'the decoder reports its track positions').not.toBeNull();
      const clock = session.tickClock()!;
      const passed = tfmxTicksPassed(1024, clock[1], Math.max(0, lastPhase), clock[0]);
      lastPhase = clock[0];
      const pattern = native.gridSteps.indexOf(tracks![0]);
      if (pattern < 0) { step = -1; continue; }
      const changed = tracks![0] !== step;
      for (let t = 0; 2 + 2 * t < tracks!.length; t++) {
        const offset = tracks![1 + 2 * t];
        if (changed) held[t] = offset === before[t] ? offset : -1;
        else if (offset !== held[t]) held[t] = -1;
        before[t] = offset;
      }
      if (changed && stopped >= 0) wrong.push(`${samples}: step ${stopped} ran past its last tick, then step ${tracks![0]} came`);
      const own = native.gridChannelRowTicks?.[pattern];
      // Per track on a command that waits: the step ticks its command's rows say the decoder is on.
      const says: { t: number; at: [number, number, number][] }[] = [];
      for (let t = 0; 2 + 2 * t < tracks!.length; t++) {
        const offset = tracks![1 + 2 * t], wait = tracks![2 + 2 * t];
        if (offset < 0 || offset === held[t]) continue;
        const duration = tfmxCommandTicks(mdat, offset);
        if (duration <= 0 || wait < 0 || wait >= duration) continue;
        const places = cells(pattern).get(offset);
        if (!places) { wrong.push(`${samples}: step ${tracks![0]} track ${t} command ${offset} is on no row`); continue; }
        says.push({ t, at: places.map(([ch, row]) => [ch, row, (own?.[ch] ?? native.gridRowTicks[pattern])[row] + tfmxCommandDelay(native.gridDelays?.[pattern], offset, ch, native.gridDelayRows?.[pattern], row) + duration - 1 - wait]) });
      }
      const live = trackRows(native, pattern, tracks!, clock[0], passed)(0);
      if (tracks![0] !== step) {
        // A new step: the decoder began it at most `passed` ticks ago. The tick most tracks' rows agree on.
        step = tracks![0];
        steps++;
        const votes = new Map<number, number>();
        for (const s of says) for (const tick of new Set(s.at.map((a) => a[2]))) votes.set(tick, (votes.get(tick) ?? 0) + 1);
        const best = [...votes].sort((a, b) => b[1] - a[1] || a[0] - b[0])[0];
        if (!best) { step = -1; continue; }
        stepTick = best[0];
        if (stepTick < 0 || stepTick > passed) wrong.push(`${samples}: step ${step} starts ${stepTick} ticks in, ${passed} ticks passed`);
      } else stepTick += passed;
      // The song stops on its last step: the decoder then stays on the commands it had. Any step after it is a fault (above).
      const end = native.gridStepTicks![pattern];
      if (stepTick > end) { stopped = step; continue; }
      const shown = tfmxStepChannelRows(native, pattern, stepTick) ?? [];
      for (const s of says) {
        checked++;
        const hit = s.at.find((a) => a[2] === stepTick);
        // On the last tick of the song's last step the decoder runs a looping track on. A step after it is a fault (above).
        if (!hit && stepTick >= end) { stopped = step; continue; }
        if (!hit) { wrong.push(`${samples}: step ${step} tick ${stepTick} track ${s.t}: its rows say tick ${s.at.map((a) => a[2]).join('/')}`); continue; }
        const [ch, row] = hit;
        const ticks = own?.[ch] ?? [];
        // The column's playhead is on the command's row or an empty row after it, never before it or a tick late.
        // A command with a delay below 0 plays before its row.
        const at = Math.floor(shown[ch]);
        // A command on the tick the step ends is a row of no length: the playhead never stands on it.
        if (ticks[row] < end && ((at < row && ticks[row] <= stepTick) || (ticks[at] ?? -1) > stepTick)) wrong.push(`${samples}: step ${step} tick ${stepTick} column ${ch}: playhead on row ${at}, command on row ${row}`);
        const liveRow = Math.min(ticks.length - 1, Math.floor(live[ch]));
        if (Math.abs((ticks[liveRow] ?? NaN) - ticks[Math.min(ticks.length - 1, at)]) > Math.max(1, passed) + (ticks[at + 1] ?? ticks[at]) - ticks[at]) wrong.push(`${samples}: step ${step} tick ${stepTick} column ${ch}: live playhead on row ${liveRow}, decoder on row ${at}`);
      }
    }
    expect(steps, 'steps played').toBeGreaterThan(0);
    expect(checked, 'track positions checked').toBeGreaterThan(500);
    expect(wrong.length, `${wrong.length} of ${checked} track positions off:\n${wrong.slice(0, 12).join('\n')}`).toBe(0);
  }, 240_000);

  it.skipIf(!present)('every column runs through its own rows without a stop or a jump and ends with the step', async () => {
    const { native, song } = await load(name);
    const wrong: string[] = [];
    let differ = 0;
    native.gridChannelRowTicks!.forEach((columns, pattern) => {
      const end = native.gridStepTicks![pattern];
      if (new Set(columns.map((ticks) => ticks.join())).size > 1) differ++;
      columns.forEach((ticks, ch) => {
        expect(song.patterns[pattern].channels[ch].ownRows, 'the channel carries its own row count').toBe(ticks.length);
        for (let row = 1; row < ticks.length; row++) if (ticks[row] < ticks[row - 1]) wrong.push(`pattern ${pattern} column ${ch}: row ${row} is before row ${row - 1}`);
        let before = 0;
        for (let tick = 0.25; tick <= end; tick += 0.25) {
          const now = tfmxStepChannelRows(native, pattern, tick)![ch];
          // Rows of no length (commands on one tick past a cell's columns, or on the tick the step ends) pass at once.
          const noLength = ticks.filter((at, row) => at > tick - 0.25 && at <= tick && (ticks[row + 1] ?? end) === at).length;
          if (now >= ticks.length) wrong.push(`pattern ${pattern} column ${ch} tick ${tick}: past its last row before the step ends`);
          if (now <= before && tick < end && ticks.length > 0) wrong.push(`pattern ${pattern} column ${ch} tick ${tick}: stands still on row ${now}`);
          if (Math.floor(now) - Math.floor(before) > 1 + noLength) wrong.push(`pattern ${pattern} column ${ch} tick ${tick}: jumps from row ${before} to ${now}`);
          before = now;
        }
        // At the step's end the column is in its last row that has a length: all columns reach their end together.
        let last = ticks.length - 1;
        while (last >= 0 && ticks[last] >= end) last--;
        if (end > 0 && Math.floor(before) < last) wrong.push(`pattern ${pattern} column ${ch}: ends on row ${before} of ${ticks.length}`);
      });
    });
    expect(wrong.length, wrong.slice(0, 12).join('\n')).toBe(0);
    // A row off the ruler is one column's own. Without any (apidya (level 1)) all columns may have the same rows.
    const offRuler = native.gridChannelRowTicks!.flat(2).some((tick) => tick % native.gridTicksPerRow! !== 0);
    if (offRuler) expect(differ, 'patterns whose columns have different rows').toBeGreaterThan(0);
  }, 120_000);
});
