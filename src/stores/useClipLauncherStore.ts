/**
 * Clip launcher (GF-8): the scenes of the song, what every column plays, and the launcher's row clock.
 * Rules live in lib/launcher/clipLauncher; the song's scheduler calls stepLauncher() once per row.
 */
import { create } from 'zustand';
import type { TrackerCell } from '@typedefs/tracker';
import { useTrackerStore } from '@stores/useTrackerStore';
import { useTransportStore } from '@stores/useTransportStore';
import { useFormatStore } from '@stores/useFormatStore';
import { notify } from '@stores/useNotificationStore';
import { heldModuleBytes } from '@engine/formatFileDataFields';
import {
  columnCell, defaultScenes, fitScenes, idleColumn, launcherRefusal, noteOffCell, queueColumn, queueScene, stepColumns,
  type ColumnAction, type LauncherClip, type LauncherColumn, type LauncherPatterns, type LauncherScene, type LaunchQuantise,
} from '@/lib/launcher/clipLauncher';

interface ClipLauncherState {
  /** The song's scenes; null until edited: one scene per pattern (defaultScenes). */
  scenes: LauncherScene[] | null;
  columns: LauncherColumn[];
  quantise: LaunchQuantise;
  /** Rows between roll hits: 4 = every beat, 2 = every half beat, 1 = every quarter beat. */
  rollRows: number;
  /** Launcher rows since the transport started. */
  row: number;
  /** The launcher started the transport: channels without a clip stay silent. */
  songSilent: boolean;

  launch: (ch: number, scene: number) => boolean;
  launchScene: (scene: number) => boolean;
  stopColumn: (ch: number) => void;
  stopAll: () => void;
  /** Hold or release stutter, roll, fade or kill on a playing column (the same action again releases it). */
  toggleAction: (ch: number, action: ColumnAction) => void;
  setQuantise: (q: LaunchQuantise) => void;
  setRollRows: (rows: number) => void;
  setClip: (scene: number, ch: number, clip: LauncherClip | null) => void;
  addScene: () => void;
  removeScene: (scene: number) => void;
  renameScene: (scene: number, name: string) => void;
  /** A song was opened: its stored scenes (or none), nothing playing. */
  loadScenes: (scenes: unknown) => void;
}

const patternsNow = (): LauncherPatterns => useTrackerStore.getState().patterns as unknown as LauncherPatterns;
const channelCount = (): number => useTrackerStore.getState().patterns[0]?.channels.length ?? 0;

/** The scenes shown and played: the stored ones, else one per pattern. */
export function scenesOf(stored: LauncherScene[] | null, patterns: LauncherPatterns): LauncherScene[] {
  return stored ?? defaultScenes(patterns);
}

/** Why the loaded song cannot use the launcher, or null. */
export function launcherRefusalNow(): string | null {
  const f = useFormatStore.getState();
  return launcherRefusal({
    wholeSongEngine: heldModuleBytes(f) !== null || f.libopenmptFileData != null || f.furnaceNative != null
      || f.hivelyNative != null || f.channelTrackTables != null,
    formatName: f.songFormat,
  });
}

const columnsFor = (cols: LauncherColumn[], n: number): LauncherColumn[] =>
  Array.from({ length: n }, (_, i) => cols[i] ?? idleColumn());

export const useClipLauncherStore = create<ClipLauncherState>()((set, get) => {
  /** Queue through `change`; start the transport when it stands still. False (reason shown) when the song cannot. */
  const queue = (change: (cols: LauncherColumn[], scenes: LauncherScene[]) => LauncherColumn[]): boolean => {
    const reason = launcherRefusalNow();
    if (reason) { notify.warning(reason); return false; }
    const scenes = scenesOf(get().scenes, patternsNow());
    const transport = useTransportStore.getState();
    const starting = !transport.isPlaying;
    set((s) => ({
      columns: change(columnsFor(s.columns, channelCount()), scenes),
      ...(starting ? { songSilent: true, row: 0 } : {}),
    }));
    if (starting) void transport.play();
    return true;
  };
  const edit = (change: (scenes: LauncherScene[]) => LauncherScene[]) =>
    set((s) => ({ scenes: change(scenesOf(s.scenes, patternsNow()).map((sc) => ({ ...sc, clips: [...sc.clips] }))) }));

  return {
    scenes: null,
    columns: [],
    quantise: 'bar',
    rollRows: 1,
    row: 0,
    songSilent: false,

    launch: (ch, scene) => queue((cols, scenes) => cols.map((c, i) => (i === ch ? queueColumn(c, scene, !!scenes[scene]?.clips[ch]) : c))),
    launchScene: (scene) => queue((cols, scenes) => queueScene(cols, scenes, scene)),
    stopColumn: (ch) => set((s) => ({ columns: s.columns.map((c, i) => (i === ch ? queueColumn(c, 'stop', false) : c)) })),
    stopAll: () => set((s) => ({ columns: s.columns.map((c) => queueColumn(c, 'stop', false)) })),
    toggleAction: (ch, action) => set((s) => ({
      columns: s.columns.map((c, i) => (i !== ch || c.playing === null ? c
        : c.action === action ? { ...c, action: null } : { ...c, action, actionSince: s.row })),
    })),
    setQuantise: (quantise) => set({ quantise }),
    setRollRows: (rollRows) => set({ rollRows }),
    setClip: (scene, ch, clip) => edit((scenes) => {
      if (scenes[scene]) { while (scenes[scene].clips.length <= ch) scenes[scene].clips.push(null); scenes[scene].clips[ch] = clip; }
      return scenes;
    }),
    addScene: () => edit((scenes) => [...scenes, { name: `Scene ${scenes.length + 1}`, clips: Array.from({ length: channelCount() }, () => null) }]),
    // Scene numbers above the removed one shift, so nothing may be playing by number: all columns stop.
    removeScene: (scene) => { set({ columns: [] }); edit((scenes) => scenes.filter((_, i) => i !== scene)); },
    renameScene: (scene, name) => edit((scenes) => scenes.map((s, i) => (i === scene ? { ...s, name } : s))),
    loadScenes: (scenes) => {
      const patterns = useTrackerStore.getState().patterns;
      set({ scenes: fitScenes(scenes, patterns.length, patterns[0]?.channels.length ?? 0), columns: [], row: 0, songSilent: false });
    },
  };
});

// Stop or pause ends the launch: the next normal play is the song's own order.
useTransportStore.subscribe((s, prev) => {
  if (prev.isPlaying && !s.isPlaying) useClipLauncherStore.setState({ columns: [], row: 0, songSilent: false });
});

export interface LauncherRow {
  /** Per channel: undefined = the song's own cell, null = silent, else the clip's cell. */
  cells: (TrackerCell | null | undefined)[];
  songSilent: boolean;
}

/**
 * One row of the launcher clock, called by the song's scheduler on every row it voices. Null when the launcher
 * has nothing playing or queued (the song plays as written). When the launcher started the transport and its
 * last column stopped, the transport stops too. `songRow` is the song's row in its pattern: until the first clip
 * plays over a running song, the launcher counts from it, so a start waits for the song's own bar.
 */
export function stepLauncher(songRow?: number, patterns: LauncherPatterns = patternsNow()): LauncherRow | null {
  const s = useClipLauncherStore.getState();
  if (!s.columns.some((c) => c.playing !== null || c.queued !== null)) {
    if (s.songSilent) {
      useClipLauncherStore.setState({ songSilent: false });
      // Not from inside the scheduler's own tick.
      setTimeout(() => useTransportStore.getState().stop(), 0);
      return { cells: [], songSilent: true };
    }
    return null;
  }
  const scenes = scenesOf(s.scenes, patterns);
  const followsSong = !s.songSilent && s.columns.every((c) => c.playing === null);
  const row = followsSong ? songRow ?? s.row : s.row;
  const columns = stepColumns(s.columns, scenes, row, s.quantise, patterns);
  const cells = columns.map((c, ch) => {
    const cell = columnCell(c, ch, scenes, row, patterns, s.rollRows);
    // A column that just stopped ends its held note on this row.
    return cell === undefined && s.columns[ch].playing !== null ? noteOffCell() : cell;
  });
  useClipLauncherStore.setState({ columns, row: row + 1 });
  return { cells, songSilent: s.songSilent };
}
