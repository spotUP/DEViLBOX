/**
 * One subsong switch for every song that has subsongs: Furnace modules, UADE
 * editable formats, C64 SID, ActivisionPro and the whole-song engines
 * (game-music-emu, ASAP, PSG play), GoatTracker songs * (game-music-emu, ASAP, PSG play) and the command-stream formats (David Whittaker, ...:
 * lib/import/fileSubsongs, a switch reopens the file at the tune). The FT2 toolbar's previous / next
 * buttons, the format selectors and the scope view's control all switch
 * through `switchSubsong`, so a subsong change does the same thing wherever
 * it starts.
 */
import { useFormatStore, type FormatStore } from '@stores/useFormatStore';
import { useHistoryStore } from '@stores/useHistoryStore';
import { notify } from '@stores/useNotificationStore';
import { rewindPlayhead } from '@/lib/tracker/playhead';
import { TICKS_PER_QUARTER } from '@/lib/dub/musicalClock';

export type SubsongSource = 'furnace' | 'uade' | 'sid' | 'activisionPro' | 'native' | 'file' | 'order' | 'goattracker'
  | 'cheesecutter' | 'sf2' | 'tfmx' | 'maxtrax';

export interface SubsongStatus {
  source: SubsongSource;
  count: number;
  /** 0-based */
  current: number;
}

type SubsongFields = Pick<FormatStore,
  'furnaceSubsongs' | 'furnaceActiveSubsong' | 'uadeEditableSubsongs' | 'uadeEditableCurrentSubsong'
  | 'sidMetadata' | 'activisionProSubsongCount' | 'activisionProCurrentSubsong' | 'nativeSubsongs' | 'fileSubsongs'> & Partial<Pick<FormatStore, 'orderSubsongs' | 'goatTrackerSubsongs' | 'sf2Subsongs' | 'tfmxNative' | 'maxTraxData' | 'maxTraxScore'>>;

/** TFMX song slots that hold a song (start <= end; step 0x1ff marks an unused slot), in slot order. */
export function tfmxValidSubsongs(native: NonNullable<FormatStore['tfmxNative']>): number[] {
  const valid: number[] = [];
  for (let i = 0; i < 32; i++) {
    if (native.songStarts[i] <= native.songEnds[i] && native.songEnds[i] < 0x1ff) valid.push(i);
  }
  return valid;
}

/** The subsongs of the song loaded, from whichever format holds them; null when it has none. */
export function subsongStatus(f: SubsongFields): SubsongStatus | null {
  if (f.furnaceSubsongs && f.furnaceSubsongs.length > 0) {
    return { source: 'furnace', count: f.furnaceSubsongs.length, current: f.furnaceActiveSubsong };
  }
  if (f.uadeEditableSubsongs && f.uadeEditableSubsongs.count > 0) {
    return { source: 'uade', count: f.uadeEditableSubsongs.count, current: f.uadeEditableCurrentSubsong };
  }
  // CheeseCutter fills sidMetadata too, but its subtunes play through CheeseCutterEngine, not the C64 SID engine.
  if (f.sidMetadata?.format === 'CheeseCutter' && f.sidMetadata.subsongs > 1) {
    return { source: 'cheesecutter', count: f.sidMetadata.subsongs, current: f.sidMetadata.currentSubsong };
  }
  if (f.sidMetadata && f.sidMetadata.subsongs > 0) {
    return { source: 'sid', count: f.sidMetadata.subsongs, current: f.sidMetadata.currentSubsong };
  }
  if (f.activisionProSubsongCount > 0) {
    return { source: 'activisionPro', count: f.activisionProSubsongCount, current: f.activisionProCurrentSubsong };
  }
  if (f.fileSubsongs) {
    return { source: 'file', count: f.fileSubsongs.count, current: f.fileSubsongs.current };
  }
  if (f.nativeSubsongs) {
    return { source: 'native', count: f.nativeSubsongs.count, current: f.nativeSubsongs.current };
  }
  if (f.sf2Subsongs && f.sf2Subsongs.count > 1) {
    return { source: 'sf2', count: f.sf2Subsongs.count, current: f.sf2Subsongs.current };
  }
  if (f.tfmxNative) {
    const valid = tfmxValidSubsongs(f.tfmxNative);
    if (valid.length > 1) return { source: 'tfmx', count: valid.length, current: Math.max(0, valid.indexOf(f.tfmxNative.activeSubsong)) };
  }
  if (f.maxTraxData && f.maxTraxData.scores.length > 1) {
    return { source: 'maxtrax', count: f.maxTraxData.scores.length, current: f.maxTraxScore ?? 0 };
  }
  if (f.goatTrackerSubsongs && f.goatTrackerSubsongs.count > 1) {
    return { source: 'goattracker', count: f.goatTrackerSubsongs.count, current: f.goatTrackerSubsongs.current };
  }
  if (f.orderSubsongs && f.orderSubsongs.starts.length > 1) {
    return { source: 'order', count: f.orderSubsongs.starts.length, current: f.orderSubsongs.current };
  }
  return null;
}

/**
 * The UADE subsong model for a song the UADE pre-scan found several subsongs in but whose parser
 * attached none (a native parser that only draws the grid, UADE plays it): the count then lives
 * only in UADEMetadata.subsongCount, and without this the load has no subsong box. Null when the
 * song already has a subsong model of any source, or is not UADE-played.
 */
export function uadeSubsongsFallback(
  song: { uadeEditableSubsongs?: unknown; uadeEditableFileName?: string; fileSubsongs?: unknown; nuadeSubsongs?: unknown; initialSpeed?: number },
  meta: { subsongCount?: number } | undefined,
  /** The tune the grid was built for. */
  subsong = 0,
): { count: number; speeds: number[]; start: number; rebuild: true } | null {
  const count = meta?.subsongCount ?? 0;
  if (count <= 1 || song.uadeEditableSubsongs || song.fileSubsongs || song.nuadeSubsongs || !song.uadeEditableFileName) return null;
  // rebuild: the grid belongs to one tune (the parser drew it from the scan), so a switch reopens the file at the new tune.
  return { count, speeds: Array(count).fill(song.initialSpeed || 6), start: subsong, rebuild: true };
}

/** The subsong `delta` away from the one playing, or null past either end. */
export function stepTarget(status: SubsongStatus | null, delta: number): number | null {
  if (!status) return null;
  const target = status.current + delta;
  return target >= 0 && target < status.count ? target : null;
}

/** Switch the song loaded to subsong `index` (0-based). */
export async function switchSubsong(index: number): Promise<void> {
  const fmt = useFormatStore.getState();
  const status = subsongStatus(fmt);
  if (!status || index < 0 || index >= status.count || index === status.current) return;
  // The new tune plays from its start, whichever source holds it.
  rewindPlayhead();
  (await import('@stores/useTransportStore')).useTransportStore.setState({ beatTicks: TICKS_PER_QUARTER }); // its beat is measured anew
  switch (status.source) {
    case 'furnace': {
      const sub = fmt.furnaceSubsongs![index];
      const [{ useTrackerStore }, { useTransportStore }, { getTrackerReplayer }] = await Promise.all([
        import('@stores/useTrackerStore'), import('@stores/useTransportStore'), import('@engine/TrackerReplayer'),
      ]);
      const tracker = useTrackerStore.getState();
      const transport = useTransportStore.getState();
      tracker.loadPatterns(sub.patterns);
      tracker.setPatternOrder(sub.songPositions);
      useHistoryStore.getState().clearHistory(); // its steps are the other tune's
      transport.setBPM(sub.initialBPM);
      transport.setSpeed(sub.initialSpeed);
      // Furnace speed alternation: speed2 is subsong-specific.
      getTrackerReplayer().setSpeed2(sub.speed2 !== undefined && sub.speed2 !== sub.initialSpeed ? sub.speed2 : null);
      fmt.setFurnaceActiveSubsong(index);
      return;
    }
    case 'uade': {
      const subs = fmt.uadeEditableSubsongs!;
      const [{ useTrackerStore }, { useTransportStore }] = await Promise.all([
        import('@stores/useTrackerStore'), import('@stores/useTransportStore'),
      ]);
      if ((subs as { rebuild?: boolean }).rebuild) {
        const { reopenAtUadeSubsong } = await import('@/lib/song/reopenSubsong');
        await reopenAtUadeSubsong(index);
        return;
      }
      useFormatStore.setState({ uadeEditableCurrentSubsong: index });
      const tracker = useTrackerStore.getState();
      // A parser decoded each subsong's order over shared patterns (DSC):
      // the grid takes that order, and the song restarts through the one
      // play path so the replayer's order, the playhead clock and UADE's
      // pinned subsong (loadTune) all change together.
      if (subs.orders) {
        const order = subs.orders[index] ?? [];
        if (order.length === 0) { notify.warning(`Subsong ${index + 1} plays nothing`); return; }
        const transport = useTransportStore.getState();
        const wasPlaying = transport.isPlaying;
        if (wasPlaying) transport.stop();
        tracker.setPatternOrder(order);
        useHistoryStore.getState().clearHistory(); // its order steps are the other tune's
        tracker.setCurrentPattern(order[0]);
        transport.setSpeed(subs.speeds[index] ?? 6);
        if (wasPlaying) await transport.play({ countIn: false });
        return;
      }
      // No per-tune orders and no rebuild: the grid is not tune-specific, so the order stays as it is (index is a tune, not a pattern).
      useTransportStore.getState().setSpeed(subs.speeds[index] ?? 6);
      // Switch the UADE subsong in place (no full reload: avoids a double init).
      try {
        const { UADEEngine } = await import('@engine/uade/UADEEngine');
        if (UADEEngine.hasInstance()) {
          const engine = UADEEngine.getInstance();
          engine.setSubsong(index);
          engine.play();
        }
      } catch { /* not loaded yet: the next play picks it up */ }
      return;
    }
    case 'sid': {
      const meta = fmt.sidMetadata!;
      try {
        const { getTrackerReplayer } = await import('@engine/TrackerReplayer');
        const engine = getTrackerReplayer().getC64SIDEngine();
        if (engine) {
          engine.setSubsong(index);
          fmt.setSidMetadata({ ...meta, currentSubsong: index });
        }
      } catch {
        notify.error('Failed to switch SID subsong');
      }
      return;
    }
    case 'activisionPro': {
      fmt.setActivisionProCurrentSubsong(index);
      try {
        const { ActivisionProEngine } = await import('@engine/activisionpro/ActivisionProEngine');
        if (ActivisionProEngine.hasInstance()) {
          const engine = ActivisionProEngine.getInstance();
          engine.setSubsong(index);
          engine.play();
        }
      } catch { /* engine not loaded yet */ }
      return;
    }
    case 'file': {
      const { reopenAtFileSubsong } = await import('@/lib/song/reopenSubsong');
      await reopenAtFileSubsong(index);
      return;
    }
    case 'order': {
      // One song, several start positions: the subsong plays from its start position; the replayer's
      // song end wraps back to it (TrackerReplayer), Bxx targets keep it inside its own section.
      const subs = fmt.orderSubsongs!;
      const { useTransportStore } = await import('@stores/useTransportStore');
      const transport = useTransportStore.getState();
      const wasPlaying = transport.isPlaying;
      if (wasPlaying) transport.stop();
      useFormatStore.setState({ orderSubsongs: { ...subs, current: index } });
      rewindPlayhead(subs.starts[index]);
      if (wasPlaying) await transport.play({ countIn: false });
      return;
    }
    case 'goattracker': {
      // GoatTracker song N: the engine plays, reads and writes orders of the song it holds, so the order
      // view and the play both follow it. Live, from the top of the new song.
      const subs = fmt.goatTrackerSubsongs!;
      const [{ useGTUltraStore }, { useTransportStore }] = await Promise.all([
        import('@stores/useGTUltraStore'), import('@stores/useTransportStore'),
      ]);
      const gt = useGTUltraStore.getState();
      if (!gt.engine) return;
      const transport = useTransportStore.getState();
      const wasPlaying = transport.isPlaying;
      if (wasPlaying) transport.stop();
      gt.engine.song = index;
      useFormatStore.setState({ goatTrackerSubsongs: { ...subs, current: index } });
      gt.updatePlaybackPos({ position: 0, row: 0 });
      gt.refreshAllOrders();
      if (wasPlaying) await transport.play({ countIn: false });
      return;
    }
    case 'cheesecutter': {
      // The engine plays the subtune the CheeseCutter store holds (NativeEngineRouting); a live switch restarts there.
      const [{ useCheeseCutterStore }, { useTransportStore }] = await Promise.all([
        import('@stores/useCheeseCutterStore'), import('@stores/useTransportStore'),
      ]);
      const transport = useTransportStore.getState();
      const wasPlaying = transport.isPlaying;
      if (wasPlaying) transport.stop();
      useCheeseCutterStore.getState().setCurrentSubtune(index);
      fmt.setSidMetadata({ ...fmt.sidMetadata!, currentSubsong: index });
      if (wasPlaying) await transport.play({ countIn: false });
      return;
    }
    case 'sf2': {
      // SID Factory II song N: its order lists become the edited ones (same as the original's song key);
      // useFormatStore mirrors the SF2 store's song into sf2Subsongs.
      const { useSF2Store } = await import('@stores/useSF2Store');
      useSF2Store.getState().selectSong(index);
      return;
    }
    case 'tfmx': {
      // Re-parse the module at the song slot: the grid, its times and the trackstep matrix show that song, and the
      // engine is loaded with that slot (wasmEngineRegistry), so a playing song starts again as the new one.
      const slot = tfmxValidSubsongs(fmt.tfmxNative!)[index];
      const loaded = fmt.tfmxFileData ?? fmt.uadeEditableFileData;
      const fileName = fmt.uadeEditableFileName;
      if (slot === undefined || !loaded || !fileName) return;
      const [{ parseTFMXFile }, { useTrackerStore }, { useTransportStore }, { writeEditedTFMXCells }, gridBaseline] = await Promise.all([
        import('@lib/import/formats/TFMXParser'), import('@stores/useTrackerStore'), import('@stores/useTransportStore'),
        import('@/lib/export/TFMXExporter'), import('@/lib/song/gridBaseline'),
      ]);
      const tracker = useTrackerStore.getState();
      const transport = useTransportStore.getState();
      // Cell edits live only in the grid that is about to be replaced: write them into the module first.
      const warnings: string[] = [];
      const fileData = fmt.uadePatternLayout
        ? writeEditedTFMXCells(new Uint8Array(loaded), fmt.uadePatternLayout, tracker.patterns, warnings).slice().buffer as ArrayBuffer
        : loaded;
      if (warnings.length > 0) notify.warning(warnings.length === 1 ? warnings[0] : `${warnings[0]} (and ${warnings.length - 1} more)`);
      const song = parseTFMXFile(fileData, fileName, slot);
      if (!song.tfmxNative) return;
      const wasPlaying = transport.isPlaying;
      if (wasPlaying) transport.stop();
      const samplesEdited = gridBaseline.sampleIsEdited();
      gridBaseline.setGridBaseline(gridBaseline.baselineOf(song.patterns), gridBaseline.extraBaselineOf(song.patterns));
      if (samplesEdited) gridBaseline.markSampleEdited();
      useFormatStore.setState({
        ...(fmt.tfmxFileData ? { tfmxFileData: fileData } : {}),
        uadePatternLayout: song.uadePatternLayout ?? null,
        tfmxTimingTable: song.tfmxTimingTable ?? null,
      });
      fmt.setTFMXNative(song.tfmxNative);
      fmt.setTFMXSelectedPattern(0);
      tracker.loadPatterns(song.patterns);
      tracker.setPatternOrder(song.songPositions);
      useHistoryStore.getState().clearHistory(); // its steps are the other tune's
      tracker.setCurrentPosition(0, true);
      transport.setSpeed(song.initialSpeed);
      transport.setBPM(song.initialBPM);
      if (wasPlaying) await transport.play({ countIn: false });
      return;
    }
    case 'maxtrax': {
      // The score the MaxTrax view shows and edits.
      useFormatStore.setState({ maxTraxScore: index });
      return;
    }
    case 'native': {
      const { selectNativeSubsong } = await import('@engine/replayer/nativeSubsongPlayback');
      await selectNativeSubsong(index);
      return;
    }
  }
}

/** Previous (-1) or next (+1) subsong; nothing past either end. */
export async function stepSubsong(delta: -1 | 1): Promise<void> {
  const target = stepTarget(subsongStatus(useFormatStore.getState()), delta);
  if (target !== null) await switchSubsong(target);
}
