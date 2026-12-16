/**
 * useKlysSongData - fills klysNative with the song's real patterns, sequences and instruments.
 *
 * The klystrack parser reads only the header; the WASM engine reads the rest. This loads the song into
 * KlysEngine for its data (the engine posts 'songData', which klysSongData.ts writes into the store - the one
 * writer). It does not play and does not route audio: playback is started and routed by the transport
 * (startNativeEngines), like every other format (the view used to connect the engine straight to the speakers,
 * bypassing the master chain and doubling the routed signal while playing).
 *
 * A song already loaded for this file data, or one the Klystrack engine is playing, is not loaded again
 * (remounting the view mid-song would restart the engine). Another format playing is no reason to skip: the
 * engine then kept the previous song, edits went into it and Play serialised it (KLYS-NEWSONG-SILENT-PATTERN).
 */
import { useEffect } from 'react';
import { useFormatStore } from '@stores/useFormatStore';

const loadedFor = new WeakSet<ArrayBuffer>();

/**
 * Load `file` into KlysEngine for its song data, once per file. Also called when a klystrack song is applied
 * (klysTrackerProjection), so Grid, Piano Roll and Matrix get the real song without KlysView mounting.
 */
export async function loadKlysSongData(file: ArrayBuffer): Promise<void> {
  if (loadedFor.has(file)) return;
  loadedFor.add(file); // claimed before the awaits: the view and the song apply may both ask
  try {
    const { runningEngineInstance } = await import('@/engine/replayer/NativeEngineRouting');
    if (await runningEngineInstance('Klystrack')) { loadedFor.delete(file); return; }
    const { KlysEngine } = await import('@/engine/klystrack/KlysEngine');
    const engine = KlysEngine.getInstance();
    await engine.ready();
    await engine.loadSong(file.slice(0));
  } catch (err) {
    loadedFor.delete(file);
    console.error('[useKlysSongData] the engine could not load the song:', err);
  }
}

export function useKlysSongData(): void {
  const klysFileData = useFormatStore((s) => s.klysFileData);

  useEffect(() => {
    if (klysFileData) void loadKlysSongData(klysFileData);
  }, [klysFileData]);
}
