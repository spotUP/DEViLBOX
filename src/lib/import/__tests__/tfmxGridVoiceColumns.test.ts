/**
 * TFMX grid columns are Paula voices, not trackstep tracks (owner report: "the notes in channel 4
 * for the drums are missing completely", mdat.turrican_bonus). The decoder sends every note to the
 * voice its command names (Chris/TFMXDecoder.cpp noteCmd: channelToVoiceMap[cd & 7], AND 3 for a
 * four-voice module), so Turrican's drum patterns, which sit on tracks 0-2, play on voice 3. The
 * grid must show each note in the column of the voice that sounds it.
 */
import { describe, it, expect, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

vi.mock('@/engine/ToneEngine', () => {
  const engine = {
    releaseAll: vi.fn(), disposeAllInstruments: vi.fn(), preloadInstruments: vi.fn(async () => {}),
    invalidateInstrument: vi.fn(), setBPM: vi.fn(), ensureInstrumentReady: vi.fn(),
  };
  return { getToneEngine: () => engine };
});
vi.mock('@/stores/useNotificationStore', () => ({ notify: { success: vi.fn(), error: vi.fn(), warning: vi.fn(), info: vi.fn() } }));
vi.mock('@/lib/modland/ModlandDetector', () => ({ checkModlandFile: vi.fn(async () => ({ found: true })), markKnownSource: vi.fn(), isKnownSource: () => true }));
vi.mock('@stores/useInstrumentTypeStore', () => ({
  useInstrumentTypeStore: { getState: () => ({ resetClassified: () => {}, classifyInstruments: () => {} }) },
}));
vi.mock('@/lib/songdb', () => ({ computeSongDBHash: () => '', lookupSongDB: async () => null }));

import { parseModuleToSong } from '@/lib/import/parseModuleToSong';
import { TFMX_NOTE_EFFTYP } from '@/types/tfmxNative';
import { tfmxTrackTiming } from '@/lib/import/formats/TFMXParser';

const DIR = resolve(import.meta.dirname, '../../../../public/data/songs/tfmx');

/** Ticks with a note, per voice, in one TFMX pattern up to a pattern tick, read from the raw bytes the way the decoder routes them. */
function rawNoteTicksPerVoice(mdat: Uint8Array, pointers: number[], patternOffset: number, lastTick: number, step: number): number[][] {
  const perVoice: number[][] = [[], [], [], []];
  // The decoder's own walk (tfmxTrackTiming, Chris/Pattern.cpp), loop passes included: the grid shows each pass
  // (owner 2026-12-18). A pass that repeats inside one row is shown once.
  const runs = tfmxTrackTiming(mdat, pointers, patternOffset).runs;
  const seen = new Set<string>();
  for (let i = 0; i + 1 < runs.length; i += 2) {
    const o = runs[i], tick = runs[i + 1], key = `${o}:${Math.floor(tick / step)}`;
    if (tick > lastTick || mdat[o] >= 0xF0 || seen.has(key)) continue;
    seen.add(key);
    perVoice[mdat[o + 2] & 3].push(tick);
  }
  return perVoice;
}

describe('TFMX grid: a note sits in the column of the voice it plays on (mdat.turrican_bonus)', () => {
  it('every voice of every step shows the notes the decoder plays on it', async () => {
    const mdatBytes = readFileSync(resolve(DIR, 'mdat.turrican_bonus'));
    const smplBytes = readFileSync(resolve(DIR, 'smpl.turrican_bonus'));
    const mdat = new Uint8Array(mdatBytes);
    const companions = new Map<string, ArrayBuffer>([['smpl.turrican_bonus', smplBytes.buffer.slice(smplBytes.byteOffset, smplBytes.byteOffset + smplBytes.byteLength) as ArrayBuffer]]);
    const file = new File([mdatBytes], 'mdat.turrican_bonus');
    const song = await parseModuleToSong(file, undefined, undefined, undefined, companions);

    const native = song.tfmxNative!;
    expect(native).toBeDefined();
    let voice3Notes = 0;
    native.gridSteps.forEach((step, gridPattern) => {
      const entry = native.tracksteps.find((t) => t.stepIndex === step)!;
      // The step ends on the first F0 any track reaches: notes before that tick are shown, notes after it are
      // not, and a note on that tick only when its track runs before the ending one.
      const ticks = native.gridRowTicks[gridPattern];
      const end = ticks[ticks.length - 1];
      // A row is the song's step (owner 2026-12-17): notes of one voice in one row stack, the note column holds one
      // and each other one shows as a K effect column. Nothing is dropped, so every note command counts.
      const before = [0, 0, 0, 0], upTo = [0, 0, 0, 0];
      entry.voices.forEach((v) => {
        if (v.patternNum < 0) return;
        rawNoteTicksPerVoice(mdat, native.patternPointers, native.patternPointers[v.patternNum], end - 1, native.gridTicksPerRow ?? 1).forEach((ticks, voice) => { before[voice] += ticks.length; });
        rawNoteTicksPerVoice(mdat, native.patternPointers, native.patternPointers[v.patternNum], end, native.gridTicksPerRow ?? 1).forEach((ticks, voice) => { upTo[voice] += ticks.length; });
      });
      const typs = ['effTyp', 'effTyp2', 'effTyp3', 'effTyp4', 'effTyp5', 'effTyp6', 'effTyp7', 'effTyp8'] as const;
      const shown = song.patterns[gridPattern].channels.slice(0, 4).map((c) => c.rows.reduce((n, r) => n + (r.note > 0 && r.note < 97 ? 1 : 0) + typs.filter((k) => r[k] === TFMX_NOTE_EFFTYP).length, 0));
      shown.forEach((n, voice) => {
        expect(n, `step ${step} voice ${voice}`).toBeGreaterThanOrEqual(before[voice]);
        expect(n, `step ${step} voice ${voice}`).toBeLessThanOrEqual(upTo[voice]);
      });
      voice3Notes += shown[3];
    });
    // The drums: voice 3 (the owner's "channel 4") carries notes.
    expect(voice3Notes).toBeGreaterThan(0);
    expect(song.patterns[1].channels[3].rows.some((r) => r.note > 0)).toBe(true);
  }, 60_000);
});

/**
 * Owner report 2026-12-09: "tfmx pattern scroll is very jumpy". The shared playhead followed the first
 * playing track only, so when that track looped the whole grid jumped back. Each column now scrolls on
 * its own decoder time (gridChannelRuns + tfmxChannelRowsAt): a column only moves to rows holding a
 * command in that column, and a loop rewinds that column alone.
 */
describe('TFMX per-column playhead (mdat.turrican_bonus)', () => {
  it('tfmxChannelRowsAt takes the last run at or before the tick and rewinds on a loop', async () => {
    const { tfmxChannelRowsAt } = await import('@/engine/tfmx/tfmxPlayPosition');
    const runs = [[0, 0, 4, 2, 8, 0, 12, 2], [], [2, 5]];
    expect(tfmxChannelRowsAt(runs, 0)).toEqual([0, 0, 0]); // no run: column 1 rests on row 0, column 2 waits on row 0 for its first command
    expect(tfmxChannelRowsAt(runs, 5)).toEqual([2, 0, 5]);
    expect(tfmxChannelRowsAt(runs, 9)).toEqual([0, 0, 5]); // loop pass: column 0 back on row 0, column 2 stays
  });

  it('tfmxChannelRowsAt gives fractional rows between commands, so a column scrolls instead of jumping', async () => {
    const { tfmxChannelRowsAt } = await import('@/engine/tfmx/tfmxPlayPosition');
    // Owner report 2026-12-09: "tfmx doesnt scroll the pattern channels it jumps instantly".
    // Rows 0..3 play at pattern ticks 0, 2, 4, 8; column 0 reads a command on row 0 at tick 0 and
    // (after a loop) again at tick 10; column 1 reads row 2 at tick 4.
    const rowTicks = [0, 2, 4, 8];
    const runs = [[0, 0, 10, 0], [4, 2]];
    expect(tfmxChannelRowsAt(runs, 1, rowTicks)).toEqual([0.5, 0.5]); // before its first run column 1 runs from row 0 on the step clock
    expect(tfmxChannelRowsAt(runs, 3, rowTicks)).toEqual([1.5, 1.5]);
    expect(tfmxChannelRowsAt(runs, 6, rowTicks)).toEqual([2.5, 2.5]);
    expect(tfmxChannelRowsAt(runs, 9.5, rowTicks)).toEqual([3.375, 3.375]); // last row: as long as the row before it, it runs on to the step's end
    expect(tfmxChannelRowsAt(runs, 11, rowTicks)).toEqual([0.5, 3.75]); // loop pass rewinds column 0 only
  });

  it('a column never falls back to the shared row (-1): idle columns rest, late columns run on the step clock', async () => {
    // Owner report 2026-12-09: on mdat.turrican_bonus columns 2-7 got -1 and followed voice 0's shared
    // row, so they stalled or jumped. Step 16 plays tracks 0-1 only; the module has four voices, so 4-7 never play.
    const { tfmxChannelRowsAt } = await import('@/engine/tfmx/tfmxPlayPosition');
    const rowTicks = [0, 2, 4, 8];
    const runs = [[0, 0], [4, 2], []];
    expect(tfmxChannelRowsAt(runs, 2, rowTicks)).toEqual([1, 1, 0]);
    expect(tfmxChannelRowsAt(runs, 4, rowTicks)).toEqual([2, 2, 0]); // column 1 meets its first command without a jump
    expect(tfmxChannelRowsAt(runs, 9, rowTicks)).toEqual([3.25, 3.25, 0]);
    expect(tfmxChannelRowsAt([[], [3, 1]], 1)).toEqual([0, 0]); // no row ticks: row 0 until the first run
  });

  it('UADE route: column rows come from the timing table entry playing, measured from its step start', async () => {
    const { tfmxTimingChannelRows } = await import('@/engine/tfmx/tfmxPlayPosition');
    // Step 0 lasts 10 jiffies; step 1 starts at jiffy 10, 2 jiffies per tick, rows on ticks 0, 2, 4.
    const table = [{ patternIndex: 0, cumulativeJiffies: 0 }, { patternIndex: 1, cumulativeJiffies: 10 }, { patternIndex: 1, cumulativeJiffies: 14 }, { patternIndex: 1, cumulativeJiffies: 18 }];
    const grid = { gridRowTicks: [[0], [0, 2, 4]], gridChannelRuns: [[], [[0, 0, 2, 1], [4, 2]]], gridJiffiesPerTick: [1, 2] };
    expect(tfmxTimingChannelRows(table, 2, 15, grid)).toEqual([1.25, 1.25]); // tick 2.5: column 1 runs from row 0 to its first command
    expect(tfmxTimingChannelRows(table, 3, 18, grid)).toEqual([2, 2]);
    expect(tfmxTimingChannelRows(table, 0, 5, grid)).toEqual([]); // a step with no columns
    expect(tfmxTimingChannelRows(table, 1, 10, { ...grid, gridChannelRuns: undefined })).toBeUndefined();
  });

  it('every column run lands on a command of that column, in tick order', async () => {
    const mdatBytes = readFileSync(resolve(DIR, 'mdat.turrican_bonus'));
    const smplBytes = readFileSync(resolve(DIR, 'smpl.turrican_bonus'));
    const companions = new Map<string, ArrayBuffer>([['smpl.turrican_bonus', smplBytes.buffer.slice(smplBytes.byteOffset, smplBytes.byteOffset + smplBytes.byteLength) as ArrayBuffer]]);
    const song = await parseModuleToSong(new File([mdatBytes], 'mdat.turrican_bonus'), undefined, undefined, undefined, companions);
    const native = song.tfmxNative!;
    expect(native.gridChannelRuns?.length).toBe(native.gridSteps.length);
    expect(native.gridJiffiesPerTick?.length).toBe(native.gridSteps.length);
    let rewinds = 0;
    native.gridChannelRuns!.forEach((cols, gridPattern) => {
      const offsetMap = song.uadePatternLayout!.getCellFileOffset!;
      cols.forEach((runs, ch) => {
        for (let i = 0; i + 1 < runs.length; i += 2) {
          if (i >= 2) expect(runs[i]).toBeGreaterThanOrEqual(runs[i - 2]);
          if (i >= 2 && runs[i + 1] < runs[i - 1]) rewinds++;
          // a command off its row's tick has a run row with a fraction (its delay / ticks per row)
          expect(offsetMap(gridPattern, Math.floor(runs[i + 1]), ch)).toBeGreaterThanOrEqual(0);
        }
      });
    });
    // Turrican's patterns loop (F1), so some column goes back to an earlier row on its own.
    expect(rewinds).toBeGreaterThan(0);
  }, 60_000);
});
