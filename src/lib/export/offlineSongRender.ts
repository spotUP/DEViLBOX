/**
 * The song export, computed instead of recorded: the loaded song is rendered in the hidden offline
 * page (src/dj-render, the one a DJ deck uses for a .dbx), where the whole engine runs on one
 * OfflineAudioContext and every timer follows the audio clock. The machine takes the time it needs,
 * so a busy computer cannot put a dropout in the file.
 *
 * Plan and audit: thoughts/shared/plans/2026-12-28-offline-song-export.md.
 */
/** shortcut: the page holds the whole render in memory (about 23 MB a minute at 48 kHz), longer songs are recorded live; stream the blocks to the encoder to lift it. */
export const OFFLINE_MAX_SECONDS = 20 * 60;

export interface OfflineFacts {
  /** `playingEngineFromStores`: 'tracker' when the tracker's own scheduler voices the grid. */
  engine: string;
  /** A module player or SID player that plays the whole song beside the grid (libopenmpt, C64 SID). */
  wholeSongPlayer: boolean;
  /** Synth types the played instruments use. */
  synthTypes: readonly string[];
  padLanes: boolean;
  /** Sound that is timed by the screen's frames, not the audio clock: dub lane moves (DubBus polls per frame) and tracker scratch commands (Tone.Draw). */
  frameTimed: boolean;
  seconds: number;
}

/** Synths whose sound comes from outside the page in real time: no offline render can ask them to hurry or wait. */
const REAL_TIME_SYNTHS: ReadonlySet<string> = new Set(['Kontakt']);

/** Effect `Xnn`: a tracker scratch command (DJScratchEngine.isTrackerScratchCommand); in an XM-period song some are portamento, and go live too. */
const SCRATCH_EFFECT = 0x21;
const EFFECT_TYPE_COLUMNS = ['effTyp', 'effTyp2', 'effTyp3', 'effTyp4', 'effTyp5', 'effTyp6', 'effTyp7', 'effTyp8'] as const;

/** Why a full-mix song export cannot be computed offline yet, for the log; null when it can. The live take (guarded) records it then. */
export function offlineRefusal(f: OfflineFacts): string | null {
  if (f.engine !== 'tracker' || f.wholeSongPlayer) return `the song plays on a module player (${f.engine})`;
  const live = f.synthTypes.find((t) => REAL_TIME_SYNTHS.has(t));
  if (live) return `the synth ${live} plays in real time`;
  if (f.padLanes) return 'the song plays the X/Y pad from lanes';
  if (f.frameTimed) return 'the song has dub moves or scratch commands, which are timed by screen frames';
  if (!(f.seconds > 0) || f.seconds > OFFLINE_MAX_SECONDS) return `the song is ${Math.round(f.seconds)} s long`;
  return null;
}

/**
 * The loaded song rendered offline, or null when it has to be recorded live (the reason is logged).
 * Rejects only with the abort reason of `signal`.
 */
export async function renderSongOffline(options: {
  seconds: number;
  unmuteAll: boolean;
  /** Only this pattern, once. */
  patternIndex?: number;
  /** Only this channel: a stem. */
  soloChannel?: number;
  /** 0..100, as the live take reports it. */
  onProgress?: (percent: number) => void;
  signal?: AbortSignal;
}): Promise<AudioBuffer | null> {
  const [{ useTrackerStore }, { useFormatStore }, { useInstrumentStore }, { useAutomationStore }, { useAudioStore }, { playingEngineFromStores }, { hasPadLanes }] = await Promise.all([
    import('@/stores/useTrackerStore'), import('@/stores/useFormatStore'), import('@/stores/useInstrumentStore'), import('@/stores/useAutomationStore'),
    import('@/stores/useAudioStore'), import('@/engine/replayer/NativeEngineRouting'), import('@/lib/automation/padLanes'),
  ]);
  const format = useFormatStore.getState();
  const instruments = useInstrumentStore.getState().instruments;
  const refusal = offlineRefusal({
    engine: playingEngineFromStores(format as unknown as Parameters<typeof playingEngineFromStores>[0], instruments),
    wholeSongPlayer: !!format.libopenmptFileData || !!format.c64SidFileData,
    synthTypes: instruments.map((i) => i.synthType),
    padLanes: hasPadLanes(useAutomationStore.getState().curves),
    frameTimed: useTrackerStore.getState().patterns.some((p) => (p.dubLane?.events?.length ?? 0) > 0
      || p.channels.some((c) => c.rows.some((r) => EFFECT_TYPE_COLUMNS.some((k) => r[k] === SCRATCH_EFFECT)))),
    seconds: options.seconds,
  });
  if (refusal) {
    console.warn(`[audioExport] recorded live, not rendered offline: ${refusal}`);
    return null;
  }
  const [{ songDbxBytes }, { renderDeckSong }, Tone] = await Promise.all([
    import('./exporters'), import('@/engine/dj/DJSongRender'), import('tone'),
  ]);
  try {
    const { bytes, filename } = songDbxBytes();
    const { left, right, sampleRate } = await renderDeckSong(bytes.slice().buffer, filename, options.seconds, {
      sampleRate: Tone.getContext().sampleRate,
      signal: options.signal,
      onProgress: (progress) => options.onProgress?.(Math.min(99, progress * 100)),
      asExport: { unmuteAll: options.unmuteAll, patternIndex: options.patternIndex, soloChannel: options.soloChannel, masterEffectsBypassed: useAudioStore.getState().masterEffectsBypassed },
    });
    const buffer = new AudioBuffer({ length: left.length, numberOfChannels: 2, sampleRate });
    buffer.copyToChannel(left, 0);
    buffer.copyToChannel(right, 1);
    return buffer;
  } catch (err) {
    options.signal?.throwIfAborted();
    // The page refused the song (a synth that does not start there, a missing sample) or did not answer: the guarded live take records it.
    console.warn(`[audioExport] offline render failed, recording live: ${err instanceof Error ? err.message : String(err)}`);
    return null;
  }
}
