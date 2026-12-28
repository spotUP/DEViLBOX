/**
 * songLifecycle - a song leaves before the next one is parsed.
 *
 * Every opener runs inside withSongLoad(): the outgoing song is unloaded FIRST
 * (audio stopped, engine subscriptions released, scope / meter / position
 * stores cleared, generation bumped), then the new file is read, scanned and
 * parsed in silence. Before this the old song kept playing through the whole
 * UADE scan, and a late waveform message from the old engine switched the
 * oscilloscope store back on, freezing the meters on the last frame.
 *
 * A load that fails leaves silence (owner decision D3).
 */
import { useSongLoadStore } from '@/stores/useSongLoadStore';
import { useOscilloscopeStore } from '@/stores/useOscilloscopeStore';
import { useWasmPositionStore } from '@/stores/useWasmPositionStore';
import { useTransportStore } from '@/stores/useTransportStore';
import { getToneEngine } from '@/engine/ToneEngine';
import { getChannelFilterManager } from '@/engine/ChannelFilterManager';
import { releaseEngineSubscriptions } from '@/engine/replayer/NativeEngineRouting';
import { useFormatStore } from '@/stores/useFormatStore';
import { useTrackerAnalysisStore } from '@/stores/useTrackerAnalysisStore';
import { stopAudition } from '@/lib/uprough/auditionPlayer';
import { dubLanePlayer } from '@/engine/dub/DubLanePlayer';

/** The generation of the song that is current now. */
export function currentSongGeneration(): number {
  return useSongLoadStore.getState().generation;
}

/** Stop everything that plays the outgoing song and clear what showed it. */
export async function unloadSong(): Promise<void> {
  // Synchronous part first: the stores clear and the fence goes up before any await.
  const generation = currentSongGeneration() + 1;
  useSongLoadStore.setState({ generation });
  useOscilloscopeStore.getState().unload(generation);
  useWasmPositionStore.getState().clear();
  // The song's header info belongs to the song: only some openers set it, so
  // one left over showed a SID's title and subsongs for the next song (U4.6).
  useFormatStore.getState().clearSongInfo();
  // Its genre (the tab's song info) leaves in the same tick: kept until the new bytes landed, the tab redrew three times (2026-11-29).
  useTrackerAnalysisStore.getState().clearAnalysis();

  // The dub lane player is a singleton fed only by the Dub Deck view: without this the
  // outgoing song's lane kept firing ghostReverb (mute + full send) on the new song's channel.
  dubLanePlayer.setLane(null);

  useTransportStore.getState().stop({ keepHeldPlay: true });
  // The Up Rough audition is a render of the outgoing song: it leaves with it.
  stopAudition();
  getToneEngine().releaseAll();
  try {
    const { getTrackerReplayer } = await import('@/engine/TrackerReplayer');
    const replayer = getTrackerReplayer();
    replayer.stop();
    // The outgoing song leaves the replayer too: grid edits read the replayer's
    // song to pick their engine, and the new song only reaches it at play.
    replayer.releaseSong();
  } catch { /* replayer not initialized yet */ }
  // After the replayer's stop, so no lane of the outgoing song closes a filter again.
  getChannelFilterManager().resetAll();
  try {
    const { getAdPlugPlayer } = await import('@/lib/import/AdPlugPlayer');
    getAdPlugPlayer().stop();
  } catch { /* player may not be initialized */ }
  releaseEngineSubscriptions();
}

/**
 * Run an opener: save the outgoing song as a revision, unload it, mark the load in flight, and clear
 * the mark when it ends - success or failure.
 */
export async function withSongLoad<T>(label: string, load: () => Promise<T>, opts?: { silent?: boolean; snapshotOutgoing?: boolean }): Promise<T> {
  const first = useSongLoadStore.getState().depth === 0;
  // `silent` goes up with depth, so the panel never shows for the unload of a silent load.
  useSongLoadStore.setState((s) => ({
    depth: s.depth + 1,
    label: first ? label : s.label,
    ...(first ? { phase: 'unload' as const, startedAt: performance.now(), silent: opts?.silent ?? false } : {}),
  }));
  try {
    if (first) {
      // The open song is saved as a revision before anything replaces it. This is
      // the one point every opener passes through; a failed write only warns.
      // Tab and sync switches keep their song elsewhere and opt out.
      if (opts?.snapshotOutgoing !== false) {
        const { saveOpenSongBeforeReplace } = await import('@hooks/useProjectPersistence');
        await saveOpenSongBeforeReplace();
      }
      await unloadSong();
      useSongLoadStore.setState({ phase: 'acquire' });
      useSongLoadStore.setState({ unloadedForLoad: true });
    }
    return await load();
  } finally {
    useSongLoadStore.setState((s) => {
      const depth = s.depth - 1;
      return depth === 0 ? { depth, label: '', fileName: null, unloadedForLoad: false, phase: 'idle' as const, interactive: true, cancelled: false, silent: false, sameSong: false, cancel: null } : { depth };
    });
  }
}
