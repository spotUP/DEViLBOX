/**
 * TFMX follow: every grid column runs smoothly on the audio clock.
 *
 * Owner report (2026-12-17, turrican 2 level 0-intro): "they jitter a lot". The part of the running
 * pattern tick was guessed from the arrival time of the position reports and a 20 ms jiffy (the song
 * ticks every 81 ms, the guess said 100), and the display ran the reports on the frame clock. Measured
 * over 60 s at 20 ms frames: 30 to 124 back-steps and 8 to 45 stopped frames per column.
 *
 * The real decoder (public/tfmx/TFMX.wasm) plays here, reporting as the worklet does (every 1024
 * samples, with the decoder's tick clock); display frames read createTfmxRowTimeline at their own audio
 * time. A column may jump back only where its track loops or the pattern changes.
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
import { createTfmxTrackRows, createTfmxRowTimeline, tfmxTicksPassed } from '@/engine/tfmx/tfmxPlayPosition';

const ROOT = resolve(import.meta.dirname, '../../../..');
const CACHE = `${ROOT}/server/data/modland-cache/files/pub__modules__TFMX__Chris Huelsbeck__`;
const SONGS: [string, string, string][] = [
  ['turrican_bonus', `${ROOT}/public/data/songs/tfmx/mdat.turrican_bonus`, `${ROOT}/public/data/songs/tfmx/smpl.turrican_bonus`],
  ['hbtitle', `${ROOT}/public/data/songs/tfmx/mdat.hbtitle`, `${ROOT}/public/data/songs/tfmx/smpl.hbtitle`],
  // The owner's song, from the local modland cache (not in the repository).
  ['turrican 2 level 0-intro', `${CACHE}mdat.turrican 2 level 0-intro`, `${CACHE}smpl.turrican 2 level 0-intro`],
];
const SECONDS = 60;
const RATE = 44100;

describe.each(SONGS)('TFMX columns run smoothly: %s', (name, mdatPath, smplPath) => {
  it.skipIf(!existsSync(mdatPath))('no column steps back, stops or lurches between display frames', async () => {
    const mdat = readFileSync(mdatPath), smpl = readFileSync(smplPath);
    const buffer = (b: Buffer) => b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength) as ArrayBuffer;
    const song = await parseModuleToSong(new File([mdat], 'mdat.x'), undefined, undefined, undefined, new Map([['smpl.x', buffer(smpl)]]));
    const native = song.tfmxNative!, layout = song.uadePatternLayout!;
    // One row is the same number of ticks in every pattern, so every column scrolls at the same rate whatever its commands wait.
    native.gridRowTicks.forEach((ticks, p) => ticks.forEach((tick, row) => { if (tick !== row * native.gridTicksPerRow!) throw new Error(`pattern ${p} row ${row} is tick ${tick}`); }));
    // The grid position is the trackstep line: the matrix row, the FT2 Pos and the sequence editor show one number.
    native.gridSteps.forEach((step, p) => { if (native.tracksteps[p].stepIndex !== step) throw new Error(`grid position ${p} is step ${step}`); });
    let differs: string | undefined;
    const host = await loadTfmxWalkModule();
    const session = host.open(new Uint8Array(mdat), native.activeSubsong ?? 0, new Uint8Array(smpl));
    const trackRows = createTfmxTrackRows();
    let lastPhase = -1;
    const lastOffsets: number[] = [], lastWaits: number[] = [];
    const columnOf = (pattern: number, offset: number): number => {
      const stack = native.gridStackOffsets?.[pattern] ?? [];
      for (let i = 0; i < stack.length; i += 3) if (stack[i] === offset) return stack[i + 1];
      for (let ch = 0; ch < layout.numChannels; ch++) for (let row = 0; row < song.patterns[pattern].length; row++) if (layout.getCellFileOffset!(pattern, row, ch) === offset) return ch;
      return -1;
    };
    const reports: { looped: number[]; at: number; phase: number; tickSec: number; pattern: number; rows: ReturnType<typeof trackRows> }[] = [];
    for (let samples = 1024; samples <= SECONDS * RATE; samples += 1024) {
      session.render(1024);
      const tracks = session.tracks()!;
      const clock = session.tickClock();
      expect(clock, 'the decoder reports its tick clock').not.toBeNull();
      const pattern = native.gridSteps.indexOf(tracks[0]);
      // The first report counts the ticks begun since the song started.
      const passed = tfmxTicksPassed(1024, clock![1], Math.max(0, lastPhase), clock![0]);
      lastPhase = clock![0];
      if (pattern < 0) continue;
      // The decoder's own trackstep line against the grid position, and against the count of lines that are no
      // command line (what the FT2 Pos and the sequence editor showed before).
      const line = tracks[0] - native.firstStep;
      if (pattern !== line) throw new Error(`decoder on trackstep line ${line}, grid position ${pattern}`);
      // Columns a track went back in (loop, goto): the decoder's own command offset got lower, it read the same
      // command again (its wait went up).
      const looped: number[] = [];
      for (let t = 0; 2 + 2 * t < tracks.length; t++) {
        const offset = tracks[1 + 2 * t], wait = tracks[2 + 2 * t];
        if (offset >= 0 && lastOffsets[t] !== undefined && (offset < lastOffsets[t] || (offset === lastOffsets[t] && wait > lastWaits[t]))) looped.push(columnOf(pattern, offset));
        lastOffsets[t] = offset; lastWaits[t] = wait;
      }
      const counted = native.tracksteps.slice(0, line).filter((s) => !s.isEFFE).length;
      if (counted !== line) differs ??= `line ${line} was position ${counted} at ${(samples / RATE).toFixed(1)} s`;
      reports.push({ looped, phase: clock![0], at: samples / RATE, tickSec: clock![1] / RATE, pattern, rows: trackRows(layout, native, pattern, song.patterns[pattern].length, tracks, clock![0], passed) });
    }

    console.log(`${name}: trackstep lines ${native.tracksteps.map((s) => (s.isEFFE ? 'E' : 'S')).join('')}; first position that differed before: ${differs ?? 'none in 60 s'}`);
    for (const frameSec of [0.02, 1 / 60]) {
      let firstBack = '';
      const timeline = createTfmxRowTimeline();
      const n = layout.numChannels;
      const back = new Array<number>(n).fill(0), stopped = new Array<number>(n).fill(0), lurch = new Array<number>(n).fill(0), frames = new Array<number>(n).fill(0);
      let next = 0, pattern = -1, previous: number[] | null = null, step: number[] = [];
      const still: number[] = [], moving: boolean[] = [];
      for (let t = reports[0].at; t < SECONDS; t += frameSec) {
        // Reports arrive about as they are rendered: one render block ahead of the frame.
        let shown = pattern;
        for (; next < reports.length && reports[next].at <= t + 1024 / RATE; next++) timeline.push(reports[next].at, reports[next].phase, reports[next].tickSec, reports[next].rows);
        for (let i = next - 1; i >= 0; i--) if (reports[i].at <= t) { shown = reports[i].pattern; break; }
        const rows = timeline.rowsAt(t);
        if (previous && shown === pattern) rows.forEach((row, ch) => {
          const d = row - previous![ch];
          // The track looped. A row is the song's step (owner 2026-12-17), so a loop can be shorter than a row and a
          // half (hbtitle hi-hat: 8 ticks = one row); then the decoder's own track position says it went back.
          // Or the step changed: a frame reads the next report once its tick has begun (createTfmxRowTimeline), so it can show
          // the new step's rows one report before `shown` changes (hbtitle 54.72 s, step 15 to 16: column 0 from 0.895 to 0.020).
          if (d < -1.5 || (d < -0.001 && reports.some((r) => Math.abs(r.at - t) <= 0.06 && (r.looped.includes(ch) || r.pattern !== shown)))) { step[ch] = NaN; return; }
          frames[ch]++;
          if (d < -0.001) { back[ch]++; firstBack ||= `column ${ch} at ${t.toFixed(3)} s pattern ${shown}: ${previous![ch].toFixed(3)} to ${row.toFixed(3)}`; }
          // A stutter: the column stops and moves again within three frames (a column its track has left rests longer).
          if (d === 0) still[ch] = (still[ch] ?? 0) + 1;
          else { if (d > 0.01 && still[ch] > 0 && still[ch] <= 3 && moving[ch]) stopped[ch]++; still[ch] = 0; moving[ch] = d > 0.01; }
          if (!Number.isNaN(step[ch]) && step[ch] !== undefined) lurch[ch] += Math.abs(d - step[ch]);
          step[ch] = d;
        });
        else step = [];
        previous = rows; pattern = shown;
      }
      const meanLurch = lurch.map((sum, ch) => +(sum / Math.max(1, frames[ch])).toFixed(3));
      console.log(`${name} @${(frameSec * 1000).toFixed(1)} ms: back ${back} stopped ${stopped} lurch ${meanLurch}`);
      expect(Math.max(...back), `back-steps per column ${back} (${firstBack})`).toBeLessThanOrEqual(BACK);
      expect(Math.max(...stopped), `stopped frames per column ${stopped}`).toBeLessThanOrEqual(STOPPED);
      expect(Math.max(...meanLurch), `mean row-speed change per frame ${meanLurch}`).toBeLessThanOrEqual(LURCH);
    }
  }, 120000);
});
// Before the decoder's tick clock (60 s, 20 ms frames): 30 to 145 back-steps per column. Row speed still changes where rows differ in length.
// hbtitle has 20 ms ticks, shorter than one 23.2 ms report: 1 stutter in 60 s at 60 fps is left there (485 before).
// One row per tick (2026-12-17): mean row-speed change per frame fell from up to 0.6 (rows of different length) to
// at most 0.29 (hbtitle column 3, two tracks in one voice column; every other column is under 0.12).
// hbtitle column 3 at 60 fps had one back-step of 0.17 row in 60 s (7.994 to 7.828): its snare track ran one row late
// after a step change whose first tick no report saw, and the column fell back to it where the hi-hat track looped.
const BACK = 0, STOPPED = 2, LURCH = 0.3;
