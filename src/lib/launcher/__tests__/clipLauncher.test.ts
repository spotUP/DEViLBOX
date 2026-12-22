/**
 * Clip launcher (GF-8): the launcher clock as the song's scheduler drives it (stepLauncher once per row),
 * on a two-pattern, two-channel song whose cells name their own pattern, channel and row.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { Pattern, TrackerCell } from '@typedefs/tracker';
import { useTrackerStore } from '@stores/useTrackerStore';
import { useTransportStore } from '@stores/useTransportStore';
import { useFormatStore } from '@stores/useFormatStore';
import { useNotificationStore } from '@stores/useNotificationStore';
import { stepLauncher, useClipLauncherStore, launcherRefusalNow } from '@stores/useClipLauncherStore';
import { snapshotSong } from '@/lib/song/snapshotSong';
import { columnCell, fitScenes, idleColumn, withoutFlowEffects, FADE_ROWS, NOTE_OFF, type LauncherPatterns } from '../clipLauncher';

/** note = 1 + row, instrument = 1 + pattern * 10 + channel: a cell says where it came from. */
const cell = (p: number, ch: number, row: number): TrackerCell =>
  ({ note: 1 + row, instrument: 1 + p * 10 + ch, volume: 0, effTyp: 0, eff: 0, effTyp2: 0, eff2: 0 });
const pattern = (p: number, length: number): Pattern => ({
  id: `p${p}`, name: `P${p}`, length,
  channels: [0, 1].map((ch) => ({ name: `C${ch}`, color: null, rows: Array.from({ length }, (_, r) => cell(p, ch, r)) })),
} as unknown as Pattern);
const PATTERNS = [pattern(0, 16), pattern(1, 32)];
const launcher = useClipLauncherStore.getState;
const rows = (n: number) => Array.from({ length: n }, () => stepLauncher());

beforeEach(() => {
  useTrackerStore.setState({ patterns: PATTERNS });
  useFormatStore.setState({ libopenmptFileData: null, songFormat: null });
  // Playing already: launching must not reach the real transport start (audio context).
  useTransportStore.setState({ isPlaying: true });
  useClipLauncherStore.setState({ scenes: null, columns: [], row: 0, songSilent: false, quantise: 'bar', rollRows: 1 });
});

describe('clip launcher', () => {
  it('starts a queued clip on the next bar, not before', () => {
    useClipLauncherStore.setState({ row: 3 });
    expect(launcher().launch(0, 1)).toBe(true);
    const out = rows(14); // launcher rows 3..16
    // Rows 3..15: channel 0 still plays the song (undefined = the song's own cell).
    expect(out.slice(0, 13).every((r) => r?.cells[0] === undefined)).toBe(true);
    expect(launcher().columns[0].playing).toBe(1);
    expect(out[13]?.cells[0]).toMatchObject({ note: 1, instrument: 11 }); // row 16 = bar 2: pattern 1 row 0
  });

  it('the first launch over a running song waits for the song\'s own bar', () => {
    launcher().launch(0, 1); // clicked while the song is on row 5 of its pattern
    const out = Array.from({ length: 12 }, (_, i) => stepLauncher(5 + i)); // song rows 5..16
    expect(out.slice(0, 11).every((r) => r?.cells[0] === undefined)).toBe(true);
    expect(out[11]?.cells[0]).toMatchObject({ note: 1, instrument: 11 }); // song row 16
  });

  it('"at once" and "next beat" start on their own steps', () => {
    useClipLauncherStore.setState({ row: 5, quantise: 'now' });
    launcher().launch(0, 0);
    expect(stepLauncher()?.cells[0]).toMatchObject({ note: 1, instrument: 1 });
    useClipLauncherStore.setState({ columns: [], row: 5, quantise: 'beat' });
    launcher().launch(0, 0);
    const out = rows(4); // rows 5,6,7,8
    expect(out.map((r) => r?.cells[0]?.note)).toEqual([undefined, undefined, undefined, 1]);
  });

  it('plays two channels from different patterns at the same time, the right cell on every row', () => {
    launcher().launch(0, 0); // channel 0: pattern 0 (16 rows)
    launcher().launch(1, 1); // channel 1: pattern 1 (32 rows)
    const out = rows(40);
    out.forEach((r, row) => {
      expect(r?.cells[0]).toMatchObject({ note: 1 + (row % 16), instrument: 1 });   // pattern 0, channel 0, loops at 16
      expect(r?.cells[1]).toMatchObject({ note: 1 + (row % 32), instrument: 12 });  // pattern 1, channel 1, loops at 32
    });
    // Clips refer to the pattern: an edit of the pattern is what the clip plays next.
    const edited = [PATTERNS[0], pattern(1, 32)];
    edited[1].channels[1].rows[8] = { ...cell(1, 1, 8), note: 60 };
    useTrackerStore.setState({ patterns: edited });
    expect(stepLauncher()?.cells[1]).toMatchObject({ note: 60 }); // launcher row 40 = pattern row 8
  });

  it('a loop length in bars overrides the pattern length', () => {
    launcher().setClip(1, 1, { pattern: 1, bars: 1 });
    launcher().launch(1, 1);
    expect(rows(20).map((r) => r?.cells[1]?.note)).toEqual(Array.from({ length: 20 }, (_, r) => 1 + (r % 16)));
  });

  it('a scene starts its whole row and stops the columns it has no clip for', () => {
    launcher().setClip(1, 0, null); // scene 1 has no clip on channel 0
    launcher().launchScene(0);
    rows(1);
    expect(launcher().columns.map((c) => c.playing)).toEqual([0, 0]);
    launcher().launchScene(1);
    expect(launcher().columns.map((c) => c.queued)).toEqual(['stop', 1]);
    const out = rows(16); // rows 1..16
    expect(launcher().columns.map((c) => c.playing)).toEqual([null, 1]);
    expect(out[15]?.cells[0]).toMatchObject({ note: NOTE_OFF }); // the stopped column ends its note
    expect(out[15]?.cells[1]).toMatchObject({ note: 1, instrument: 12 });
  });

  it('stops a column on the quantise step and the song plays that channel again', () => {
    launcher().launch(0, 0);
    rows(2);
    launcher().stopColumn(0);
    expect(launcher().columns[0].queued).toBe('stop');
    rows(15); // rows 2..16
    expect(launcher().columns[0].playing).toBeNull();
    expect(stepLauncher()).toBeNull(); // nothing playing or queued: the song's cells stand
  });

  it('started from a standing transport: other channels are silent, the last stop stops the transport', () => {
    vi.useFakeTimers();
    useTransportStore.setState({ isPlaying: false });
    const play = vi.spyOn(useTransportStore.getState(), 'play').mockImplementation(async () => { useTransportStore.setState({ isPlaying: true }); });
    const stop = vi.spyOn(useTransportStore.getState(), 'stop').mockImplementation(() => { useTransportStore.setState({ isPlaying: false }); });
    launcher().launch(0, 0);
    expect(play).toHaveBeenCalledTimes(1);
    const first = stepLauncher();
    expect(first?.songSilent).toBe(true);
    expect(first?.cells[1]).toBeUndefined(); // no clip; songSilent keeps the song's cell out
    useClipLauncherStore.setState({ quantise: 'now' });
    launcher().stopAll();
    rows(2);
    vi.runAllTimers();
    expect(stop).toHaveBeenCalledTimes(1);
    play.mockRestore(); stop.mockRestore(); vi.useRealTimers();
  });

  it('normal play after a stop is the song own order: the launch is gone', () => {
    launcher().launchScene(0);
    rows(4);
    useTransportStore.setState({ isPlaying: false }); // Stop
    expect(launcher().columns).toEqual([]);
    useTransportStore.setState({ isPlaying: true });  // Play
    expect(stepLauncher()).toBeNull();
  });

  it('refuses a song played by a whole-song engine, with the reason', () => {
    useFormatStore.setState({ libopenmptFileData: new ArrayBuffer(8), songFormat: 'MOD' });
    const warned: string[] = [];
    const un = useNotificationStore.subscribe((s) => { const n = s.notifications.at(-1); if (n) warned.push(n.message); });
    expect(launcherRefusalNow()).toMatch(/MOD songs are played by a whole-song engine/);
    expect(launcher().launch(0, 0)).toBe(false);
    expect(launcher().launchScene(0)).toBe(false);
    un();
    expect(launcher().columns).toEqual([]);
    expect(warned.some((m) => /whole-song engine/.test(m))).toBe(true);
  });

  it('scenes are saved with the song and come back on reload', () => {
    expect(snapshotSong().launcherScenes).toBeUndefined(); // untouched: nothing stored, one scene per pattern
    launcher().renameScene(0, 'Intro');
    launcher().setClip(0, 1, { pattern: 1, bars: 2 });
    launcher().addScene();
    const saved = JSON.parse(JSON.stringify(snapshotSong().launcherScenes));
    useClipLauncherStore.setState({ scenes: null });
    launcher().loadScenes(saved);
    expect(launcher().scenes).toEqual([
      { name: 'Intro', clips: [{ pattern: 0 }, { pattern: 1, bars: 2 }] },
      { name: 'P1', clips: [{ pattern: 1 }, { pattern: 1 }] },
      { name: 'Scene 3', clips: [null, null] },
    ]);
    launcher().loadScenes(undefined); // a song without scenes
    expect(launcher().scenes).toBeNull();
    // A clip of a pattern the song no longer has is dropped, never guessed.
    expect(fitScenes([{ name: 'A', clips: [{ pattern: 7 }, { pattern: 0 }] }], 2, 2)).toEqual([{ name: 'A', clips: [null, { pattern: 0 }] }]);
  });
});

describe('column actions', () => {
  const patterns = PATTERNS as unknown as LauncherPatterns;
  const scenes = [{ name: 'S', clips: [{ pattern: 0 }, { pattern: 0 }] }];
  const col = (action: 'stutter' | 'roll' | 'fade' | 'kill', actionSince: number) => ({ ...idleColumn(), playing: 0, action, actionSince });
  const notes = (c: ReturnType<typeof col>, from: number, n: number, roll = 1) =>
    Array.from({ length: n }, (_, i) => columnCell(c, 0, scenes, from + i, patterns, roll)?.note ?? null);

  it('stutter repeats the beat it started in', () => {
    expect(notes(col('stutter', 6), 6, 6)).toEqual([5, 6, 7, 8, 5, 6]); // rows 4..7 of the clip
  });
  it('roll repeats the last note at the chosen step', () => {
    expect(notes(col('roll', 6), 6, 5, 2)).toEqual([7, null, 7, null, 7]);
  });
  it('kill sends one note-off, then silence', () => {
    expect(notes(col('kill', 6), 6, 3)).toEqual([NOTE_OFF, null, null]);
  });
  it('fade lowers note volumes to nothing, then the column stops', () => {
    const c = col('fade', 0);
    expect(columnCell(c, 0, scenes, 0, patterns)?.volume).toBe(0x10 + 64);
    expect(columnCell(c, 0, scenes, FADE_ROWS / 2, patterns)?.volume).toBe(0x10 + 32);
    useClipLauncherStore.setState({ columns: [c], row: FADE_ROWS });
    stepLauncher();
    expect(useClipLauncherStore.getState().columns[0].playing).toBeNull();
  });
  it('a clip cell carries no command that moves the song', () => {
    const c = withoutFlowEffects({ ...cell(0, 0, 0), effTyp: 0xB, eff: 2, effTyp2: 0xE, eff2: 0x62, effTyp3: 0x4, eff3: 0x81 });
    expect([c.effTyp, c.eff, c.effTyp2, c.eff2, c.effTyp3, c.eff3]).toEqual([0, 0, 0, 0, 0x4, 0x81]);
  });
});
