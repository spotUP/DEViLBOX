/**
 * What the mixer can do with the loaded song, asked of the engine Play will start it on. The route is the
 * replayer's own: libopenmpt for a song that carries its bytes, else the registry's first match (shouldActivate),
 * else a module libopenmpt gets built from the grid (TrackerReplayer.play).
 */
import { asIsolationCapable, supportsChannelIsolation } from '@engine/tone/ChannelRoutedEffects';
import { FILE_DATA_FIELDS } from '@engine/formatFileDataFields';
import { resolveRegistryEngineClasses } from '@/lib/engines/registryEngines';

export interface LoadedSongEngine {
  /** Channels can leave the mix: inserts, sends, output and pan reach the samples. */
  isolates: boolean;
  /** The channel fader reaches the samples. */
  fader: boolean;
}

/**
 * Registry engines whose setChannelGain scales the voice. In the others it is a mute (Pxtone, Organya, Cpsycle,
 * Eupmini, Fmplayer, MusicAssembler, BenDaglish, SidMon2, ArtOfNoise, Zxtune), is stored and never read (Sc68,
 * Ixalance), addresses a key preview (Hippel), or is missing.
 */
const FADER_ENGINES = new Set(['Hively', 'Klystrack', 'JamCracker', 'PreTracker', 'Sawteeth', 'PumaTracker', 'SteveTurner', 'SidMon1Replayer', 'Cinter4', 'SunTronicSong', 'V2M']);

interface EngineClass { prototype: object; hasInstance?(): boolean; getInstance?(): object }

function supportOf(Engine: EngineClass, routed: boolean, fader: boolean): LoadedSongEngine {
  const probe = Engine.hasInstance?.() && Engine.getInstance ? Engine.getInstance() : Engine.prototype;
  const capable = asIsolationCapable(probe);
  return { isolates: routed && !!capable && capable.supportsIsolationSlots?.() !== false, fader };
}

export async function loadedSongEngine(): Promise<LoadedSongEngine> {
  const [{ useFormatStore }, { useInstrumentStore }, { useSettingsStore }, { WASM_ENGINES, shouldActivate, songFromStores }] = await Promise.all([
    import('@stores/useFormatStore'), import('@stores/useInstrumentStore'), import('@stores/useSettingsStore'),
    import('@engine/replayer/wasmEngineRegistry'),
  ]);
  const format = useFormatStore.getState();
  const libopenmpt = async (): Promise<LoadedSongEngine> =>
    supportOf((await import('@engine/libopenmpt/LibopenmptEngine')).LibopenmptEngine as unknown as EngineClass, true, true);

  if (format.goatTrackerData) return { isolates: true, fader: false };
  // Only the WebSid players give out their voices (C64SIDEngine.getWorkletNode).
  if (format.c64SidFileData) return { isolates: ['websid', 'tinyrsid', 'websidplay'].includes(useSettingsStore.getState().sidEngine), fader: false };
  // Furnace's channel control is on or off, no level.
  if (format.editorMode === 'furnace') return { isolates: true, fader: false };
  if (format.libopenmptFileData) return libopenmpt();
  const song = songFromStores(format as unknown as Parameters<typeof songFromStores>[0], useInstrumentStore.getState().instruments);
  const desc = WASM_ENGINES.find((d) => shouldActivate(d, song));
  if (desc) {
    const [resolved] = await resolveRegistryEngineClasses([desc]);
    if (!resolved) return { isolates: false, fader: false };
    return supportOf(resolved.Engine as unknown as EngineClass, desc.needsDirectRouting || supportsChannelIsolation(format.editorMode), FADER_ENGINES.has(desc.key));
  }
  // The replayer plays these samples itself, through the channel strips.
  if (song.nativeSamplePlayback) return { isolates: false, fader: true };
  if (format.editorMode === 'classic' && !FILE_DATA_FIELDS.some((f) => song[f as keyof typeof song])) return libopenmpt();
  return { isolates: false, fader: false };
}
