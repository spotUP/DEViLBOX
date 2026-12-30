/**
 * Native engine routing - lifecycle management for WASM engines.
 *
 * Uses a declarative registry: each engine is described by a descriptor in
 * WASM_ENGINES[]. The start/stop/pause/resume functions iterate the registry
 * instead of containing per-engine if/else blocks.
 *
 * To add a new WASM engine, add one entry to WASM_ENGINES[].
 * C64 SID is instance-based (not singleton) and handled separately.
 */

import { setEngineSongRouted } from '../wasm/engineKeyHold';
import { liveEngines } from '../wasm/WASMSingletonBase';
import { getDJEngineIfActive } from '../dj/DJPhase';
import { gridStartFrame } from './gridStartFrame';
import { silenceIsNotTheSongs } from './performerSilence';
import * as Tone from 'tone';
import type { TrackerSong } from '../TrackerReplayer';
import { getToneEngine } from '../ToneEngine';
import { getNativeAudioNode } from '@utils/audio-context';
import { HivelyEngine } from '../hively/HivelyEngine';
import type { UADEEngine } from '../uade/UADEEngine';
import { uadeClassicLoad } from '../uade/uadeLoadArgs';
import { MusicLineEngine } from '../musicline/MusicLineEngine';
import type { KlysEngine } from '../klystrack/KlysEngine';
import { C64SIDEngine } from '../C64SIDEngine';
import { sidSongSpeed } from '../sidSongSpeed';
import { SF2Engine } from '../sf2/SF2Engine';
import { SilenceDetector } from './SilenceDetector';
import { longestRestSeconds } from './longestRest';
import { engineStartFailureMessage } from './engineStartFailure';
import { notify } from '@stores/useNotificationStore';
import { advanceNativeSubsong } from './nativeSubsongPlayback';
import { useWasmPositionStore } from '../../stores/useWasmPositionStore';
import { JamCrackerEngine } from '../jamcracker/JamCrackerEngine';
import { getActiveDubBus } from '../dub/DubBus';
import { asIsolationCapable, getChannelRoutedEffectsManager, getPlayingIsolationEngine, setPlayingIsolationEngine, settleChannelIsolationBeforeRender, type IsolationCapableEngine } from '../tone/ChannelRoutedEffects';
import { needsPaulaOutputStage } from '@engine/paulaOutput';
import { editedModuleForPlay } from './editedModuleForPlay';
import { isRowClipPlayer } from '@engine/rowPreview/rowClipPlayer';
import { rowPreviewSupports } from '@engine/rowPreview/supportedEngines';
import { registerPitchEngine, unregisterPitchEngine } from './nativeEnginePitch';
import { isSunVoxSongPlayer } from '@/engine/sunvox/sunvoxPatchConfig';
import { sunVoxPositionToLine } from '@/lib/song/sunvoxTimeline';
import { WASM_ENGINES, shouldActivate, songFromStores, type NativeEngineDescriptor, type PatternLoopRange, type WASMSingletonStatic, type WASMSingletonEngine } from './wasmEngineRegistry';

export { WASM_ENGINES, shouldActivate, playsOnDedicatedEngine } from './wasmEngineRegistry';

/**
 * Engines linked into this module, so stop / pause / resume reach them
 * synchronously (the registry resolves every engine lazily).
 */
const STATIC_ENGINES: Readonly<Record<string, WASMSingletonStatic>> = {
  Hively: HivelyEngine as unknown as WASMSingletonStatic,
  JamCracker: JamCrackerEngine as unknown as WASMSingletonStatic,
  MusicLine: MusicLineEngine as unknown as WASMSingletonStatic,
};

export { C64SIDEngine };
export { SF2Engine };

/** Active silence detectors keyed by engine synthType */
const activeSilenceDetectors = new Map<string, SilenceDetector>();

/**
 * A native engine's song has ended (its output stayed silent): stop the
 * engine AND the transport. Stopping only the engine left the transport
 * playing — the grid frozen on the last position while the play marker kept
 * scrolling, and no sound (ghostbattle_gameover.hip7, 2026-09-28).
 */
export async function endNativeSong(instance: { stop(): void }): Promise<void> {
  try { instance.stop(); } catch { /* ignored */ }
  const { useTransportStore } = await import('@stores/useTransportStore');
  const transport = useTransportStore.getState();
  if (transport.isPlaying) transport.stop();
}

/**
 * A native engine's output stayed silent. A file with more subsongs plays
 * the next one (owner, 2026-10-05: "just skip to next subsong when it
 * ends") and the detector watches again; on the last subsong, or an engine
 * without subsongs, the song ends.
 */
export async function onNativeSongSilence(key: string, instance: { stop(): void }, detector: { resume(): void }): Promise<void> {
  if (await advanceNativeSubsong(key, instance)) {
    console.log(`[NativeEngineRouting] ${key} silence detected — next subsong`);
    detector.resume();
    return;
  }
  console.log(`[NativeEngineRouting] ${key} silence detected — stopping`);
  await endNativeSong(instance);
}


/** Synth types routed through the stereo separation chain */
const ROUTABLE_SYNTH_TYPES = new Set(
  ['UADESynth', 'SunVoxSynth', 'SunVoxModular', ...WASM_ENGINES.map(e => e.synthType)]
);

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

async function resolveEngine(desc: NativeEngineDescriptor): Promise<WASMSingletonStatic> {
  const linked = STATIC_ENGINES[desc.key] ?? desc.staticRef;
  if (linked) return linked;
  if (desc.dynamicResolver) return desc.dynamicResolver();
  const mod = await import(/* @vite-ignore */ desc.dynamicImport!);
  return mod[desc.dynamicExportName!] as WASMSingletonStatic;
}

/**
 * A new song was applied: end every song engine it does not play on. A stopped engine keeps its worklet
 * node and wasm memory, so each format opened added one until the browser refused a new module.
 */
export async function releaseSongEngines(song: Partial<TrackerSong>): Promise<void> {
  // shortcut: DJ decks play on the same engines, so nothing ends while the DJ engine lives; upgrade when a deck names its engine.
  if (getDJEngineIfActive()) return;
  const keep = new Set<unknown>();
  for (const desc of WASM_ENGINES) {
    if (!shouldActivate(desc, song as TrackerSong)) continue;
    const cls = await resolveEngine(desc);
    if (cls.hasInstance()) keep.add(cls.getInstance());
  }
  for (const engine of [...liveEngines]) {
    if (engine.outlivesSong || keep.has(engine)) continue;
    if (engine as unknown === _loadedSongEngine) releaseLoadedSongEngine();
    try { engine.dispose(); } catch (e) { console.warn('[NativeEngineRouting] engine release failed:', e); }
  }
}

function tryResolveSync(desc: NativeEngineDescriptor): WASMSingletonStatic | null {
  return STATIC_ENGINES[desc.key] ?? desc.staticRef ?? null;
}

export { silenceIsNotTheSongs, mixerSilencesAChannel } from './performerSilence';




/**
 * What will make the sound for `song`, by the same rule `startNativeEngines`
 * applies: the first registry descriptor whose file data the song carries
 * (its `key`, e.g. `Hippel`, `UADEEditable`); `UADE classic` when the song's
 * instruments stream through UADESynth with no editable file data; else
 * `tracker` (the TypeScript scheduler voices the grid). The bridge reports
 * this next to the registry label, which names the format's registry entry
 * and misled two triages into blaming the wrong engine (ledger F22).
 */
export function playingEngineFor(song: Pick<TrackerSong, 'format' | 'instruments'> & Partial<TrackerSong>): string {
  const desc = WASM_ENGINES.find((d) => shouldActivate(d, song as TrackerSong));
  if (desc) return desc.key;
  if (song.instruments?.some((inst) => inst.synthType === 'UADESynth')) return 'UADE classic';
  return 'tracker';
}

/**
 * `playingEngineFor` over what the stores hold for the LOADED song. The
 * replayer's `getSong()` lags a load: read right after `load_file` it still
 * held the previous song, and the bridge named the previous song's engine
 * (`Hippel` for a UADE-played .gray, `UADEEditable` for a Fred song,
 * 2026-10-04). The format store takes the file data at apply time.
 */
export function playingEngineFromStores(
  format: Record<string, unknown> & { songFormat?: string | null; originalModuleData?: { format?: string } | null },
  instruments: ReadonlyArray<{ synthType?: string }>,
): string {
  return playingEngineFor(songFromStores(format, instruments));
}

/** The engine that plays the loaded song as one whole mix, from the stores; null when the tracker, a SID or synths voice it. */
async function wholeSongEngine(): Promise<(() => Promise<{ ready(): Promise<void>; output: GainNode }>) | null> {
  const [{ useFormatStore }, { useInstrumentStore }] = await Promise.all([
    import('@stores/useFormatStore'), import('@stores/useInstrumentStore'),
  ]);
  const format = useFormatStore.getState();
  const key = playingEngineFromStores(format as unknown as Parameters<typeof playingEngineFromStores>[0], useInstrumentStore.getState().instruments);
  const desc = WASM_ENGINES.find((d) => d.key === key);
  if (desc) return async () => (await resolveEngine(desc)).getInstance();
  if (key !== 'tracker' || !format.libopenmptFileData) return null;
  return async () => (await import('@engine/libopenmpt/LibopenmptEngine')).LibopenmptEngine.getInstance();
}

/** Whether `rawEngineOutput` has something to give for the loaded song. */
export async function hasRawEngineOutput(): Promise<boolean> {
  return (await wholeSongEngine()) !== null;
}

/** The loaded song's engine output, before stereo separation, mixer strip and Master FX; null when no engine plays the whole song. */
export async function rawEngineOutput(): Promise<GainNode | null> {
  const get = await wholeSongEngine();
  if (!get) return null;
  await Tone.start(); // an engine's worklet answers ready only in a running context
  const engine = await get();
  await engine.ready();
  return engine.output;
}

function registerWholeMixDubSend(key: string, source: AudioNode | null | undefined): void {
  if (!source) return;
  try {
    getActiveDubBus()?.registerWholeMixTap(key, source);
  } catch (e) {
    console.warn(`[NativeEngineRouting] ${key} whole-mix dub send skipped:`, e);
  }
}

/**
 * Tell the dub bus whether the engine now playing exposes per-channel outputs,
 * asking the same resolvers the channel taps use. Hippel plays in "classic"
 * mode through TFMXEngine, which does not; the mode alone said it did, so the
 * whole-mix fallback stayed silent and the dub bus got no input.
 */
export async function reportPlaybackIsolation(
  bus: { setEngineIsolation(canIsolate: boolean | null): void } | null = getActiveDubBus(),
  resolveEngine: () => Promise<{ isAvailable(): boolean; supportsDubSends?(): boolean } | null> = async () =>
    (await import('../tone/ChannelRoutedEffects')).getActiveIsolationEngine(),
): Promise<void> {
  try {
    const engine = await resolveEngine() as ({ isAvailable(): boolean; supportsDubSends?(): boolean } | null);
    bus?.setEngineIsolation(!!engine?.isAvailable() && engine.supportsDubSends?.() !== false);
  } catch (e) {
    console.warn('[NativeEngineRouting] isolation report skipped:', e);
  }
}

/**
 * Make a started native engine the dub/isolation engine for this song, when it can be one.
 * Its isolation report must come from this instance: the generic resolver falls back to
 * any engine left loaded by an earlier song (libopenmpt, Furnace), which said "isolates"
 * for Fred Editor - the dub bus then muted the whole-mix tap, the only way Fred's audio
 * reaches it, and every dub toggle went silent.
 */
export function registerPlayingEngine(instance: unknown): void {
  // The native engine belongs to the loaded song, as the module engine does: Stop
  // (or the silence auto-stop) dropping it disabled the panel's channel buttons
  // with "mixes all channels together" until the next play (2026-12-10).
  const engine = asIsolationCapable(instance);
  _loadedSongEngine = engine;
  setPlayingIsolationEngine(engine);
}

/**
 * The isolation engine that belongs to the LOADED song, not to the transport
 * (libopenmpt: the module stays loaded across stop and play). Stop keeps it;
 * only loading a different tune releases it (releaseLoadedSongEngine). When
 * Stop cleared it, every play started with the effects aimed at channels on
 * the whole mix until the async rebuild moved them back: a Distortion aimed
 * at four channels drove the summed mix for the first 1-3 rows (2026-10-22).
 */
let _loadedSongEngine: IsolationCapableEngine | null = null;

export function registerLoadedSongEngine(instance: unknown): void {
  const engine = asIsolationCapable(instance);
  _loadedSongEngine = engine;
  setPlayingIsolationEngine(engine);
}

/** A different tune was loaded: the old song's engine stops answering for channel isolation. */
export function releaseLoadedSongEngine(): void {
  const engine = _loadedSongEngine;
  _loadedSongEngine = null;
  if (engine && getPlayingIsolationEngine() === engine) setPlayingIsolationEngine(null);
}

/** The song stopped on this engine: it stops being the isolation engine, unless another took over already. */
export function unregisterPlayingEngine(instance: unknown): void {
  if (instance === _loadedSongEngine) return; // the loaded song keeps it across stop; a new tune releases it
  if (getPlayingIsolationEngine() === instance) setPlayingIsolationEngine(null);
}

function unregisterWholeMixDubSend(key: string): void {
  try {
    getActiveDubBus()?.unregisterWholeMixTap(key);
  } catch { /* ok */ }
  const dry = _nativeDryGains.get(key);
  if (dry) {
    try { dry.disconnect(); } catch { /* already gone */ }
    _nativeDryGains.delete(key);
  }
  const source = _nativeDrySources.get(key);
  if (source) {
    setEngineSongRouted(source, false);
    _nativeDrySources.delete(key);
  }
}

/**
 * The DRY gain of each direct-routed native engine, between the engine's
 * output and the master path. `masterDrop` ramps these. It used to ramp
 * `instance.output.gain` - but the dub bus's whole-mix tap and the silence
 * detector hang off `instance.output`, so a Drop killed the wet feed with
 * the dry and the desk went completely silent (owner, 2026-10-04). The tap
 * stays on the engine output; only what goes to the master is dropped.
 */
const _nativeDryGains = new Map<string, GainNode>();
/** The engine output each dry gain hangs off: while routed, an instrument synth's key hold on it is cut (engineKeyHold). */
const _nativeDrySources = new Map<string, GainNode>();
function attachDryGain(key: string, source: GainNode): GainNode {
  const existing = _nativeDryGains.get(key);
  if (existing) { try { existing.disconnect(); } catch { /* ok */ } }
  const previous = _nativeDrySources.get(key);
  if (previous && previous !== source) setEngineSongRouted(previous, false);
  const dry = source.context.createGain();
  source.connect(dry);
  _nativeDryGains.set(key, dry);
  _nativeDrySources.set(key, source);
  setEngineSongRouted(source, true);
  return dry;
}
export function liveNativeDryGains(): GainNode[] {
  return [..._nativeDryGains.values()];
}

// ---------------------------------------------------------------------------
// Result type
// ---------------------------------------------------------------------------

/** Result of starting native engines - caller applies to its own state */
export interface NativeEngineStartResult {
  suppressNotes: boolean;
  c64SidEngine: C64SIDEngine | null;
  sf2Engine: SF2Engine | null;
  hivelyEngine: HivelyEngine | null;
  uadeEngine: UADEEngine | null;
  musicLineEngine: MusicLineEngine | null;
  /** Klystrack reports its own position; the replayer dispatches it and skips the TS scheduler. */
  klysEngine: KlysEngine | null;
}

// ---------------------------------------------------------------------------
// Start native engines (called from TrackerReplayer.play())
// ---------------------------------------------------------------------------

/** Track which engine keys are currently running to prevent duplicate starts */
const _runningEngineKeys = new Set<string>();
/** Engines whose load is under way (key in no other set yet): an overlapping start of the same engine waits for it. */
const _startingEngines = new Map<string, Promise<void>>();

/**
 * Engines with a native time seek (an engine instance method `seekToMs`). nuade: _nw_seek, restart and silent render
 * to the frame. UADE, Hively, MusicLine and JamCracker export none (I180d report), so they are not listed.
 */
const NATIVE_TIME_SEEK_KEYS = new Set(['Nuade']);
/** A seek asked before the engine plays (a share link seeks, then plays): applied right before its play(). */
const _pendingStartMs = new Map<string, number>();

/**
 * Seek the native engine `key` to `ms`. Running: seeks now. Not yet started (the engine loads inside play()): kept and
 * applied between the load and the first play(), so position 0 is never heard. False when `key` has no native seek.
 */
export function seekNativeEngineToMs(key: string, ms: number): boolean {
  if (!NATIVE_TIME_SEEK_KEYS.has(key)) return false;
  if (_runningEngineKeys.has(key)) {
    void runningEngineInstance(key).then((i) => (i as { seekToMs?(ms: number): void } | null)?.seekToMs?.(ms));
  } else {
    _pendingStartMs.set(key, ms);
  }
  return true;
}

/** The Play Pattern loop the engines play inside (null = song mode); kept so an engine started later gets it too. */
let _patternLoop: PatternLoopRange | null = null;
let _patternLoopSong: TrackerSong | undefined;

/**
 * Play Pattern: set (or clear, null) the song-position loop on every running registry engine that loops in its
 * replayer (descriptor setPatternLoop). startNativeEngines applies it again after each load, before play().
 */
export function setNativePatternLoop(range: PatternLoopRange | null, song?: TrackerSong): void {
  _patternLoop = range;
  _patternLoopSong = song;
  for (const key of _runningEngineKeys) {
    const apply = WASM_ENGINES.find((d) => d.key === key)?.setPatternLoop;
    if (!apply) continue;
    void runningEngineInstance(key).then((i) => { if (i) apply(i as WASMSingletonEngine, _patternLoop, _patternLoopSong); });
  }
}

/** The registry engine `key` while it plays the current song, else null. */
export async function runningEngineInstance(key: string): Promise<unknown> {
  if (!_runningEngineKeys.has(key)) return null;
  const desc = WASM_ENGINES.find((d) => d.key === key);
  if (!desc) return null;
  const engine = await resolveEngine(desc);
  return engine.hasInstance() ? engine.getInstance() : null;
}

/**
 * Record a position an engine reported, if that engine is playing the current
 * song. Engines are singletons whose position callbacks outlive a song: after
 * stopNativeEngines() cleared the store, a stopped engine's late report marked
 * the store active again and the pattern editor followed that frozen position
 * through every later song (an AmigaKlang .mod showed empty pattern 0 while it
 * played). Only the running engine owns the position.
 */
export function reportEnginePosition(
  key: string,
  row: number,
  songPos?: number,
  channelRows?: number[],
  channelPositions?: number[],
  channelRowsAt?: (nowMs: number) => number[],
  songPosAt?: (nowMs: number) => number | undefined,
): void {
  if (!_runningEngineKeys.has(key)) return;
  useWasmPositionStore.getState().setPosition(row, songPos, channelRows, channelPositions, channelRowsAt, songPosAt);
  // Own rows per column on one shared pattern (TFMX); with channelPositions each column is in its own pattern, which the row meters do not read.
  _lastEngineRow = [row, songPos, channelPositions ? undefined : channelRows];
  _engineRowListener?.(..._lastEngineRow);
}

let _engineRowListener: ((row: number, songPos?: number, channelRows?: readonly number[]) => void) | null = null;
/** The last row reported since the engine started; null before the first report. */
let _lastEngineRow: [row: number, songPos?: number, channelRows?: readonly number[]] | null = null;
/**
 * Every position a running engine reports, unthrottled (TrackerReplayer fires the row's meters from it); null clears.
 * A new listener gets the row the engine stands on at once: an engine that catches up in silence after a start from the
 * middle reports it once, before play() listens.
 */
export function setEngineRowListener(cb: ((row: number, songPos?: number, channelRows?: readonly number[]) => void) | null): void {
  _engineRowListener = cb;
  if (cb && _lastEngineRow) cb(..._lastEngineRow);
}

/** The tempo a running engine reports (songs with tempo commands only the engine reads); a stopped engine's late report is dropped. */
export function reportEngineTempo(key: string, speed: number, bpm: number): void {
  if (_runningEngineKeys.has(key)) _engineTempoListener?.(speed, bpm);
}

let _engineTempoListener: ((speed: number, bpm: number) => void) | null = null;
/** Every tempo a running engine reports (TrackerReplayer shows it in the transport); null clears. */
export function setEngineTempoListener(cb: ((speed: number, bpm: number) => void) | null): void {
  _engineTempoListener = cb;
}

/**
 * Unsubscribers for the position callbacks registered on engine start. The
 * engines are singletons: a callback left registered stays for the life of the
 * page, so without this every song start added one more (and every report ran
 * all of them), and loading songs made playback slower and slower.
 */
const _positionUnsubscribers: Array<() => void> = [];

/** Keep an engine subscription's unsubscriber so stopNativeEngines() can remove it. */
export function trackSubscription(unsubscribe: unknown): void {
  if (typeof unsubscribe === 'function') _positionUnsubscribers.push(unsubscribe as () => void);
}

/** Remove every position callback the router registered. */
export function releaseEngineSubscriptions(): void {
  for (const unsubscribe of _positionUnsubscribers.splice(0)) {
    try { unsubscribe(); } catch { /* engine already disposed */ }
  }
}

/** Callbacks the router holds on engines right now (for tests). */
export function engineSubscriptionCount(): number {
  return _positionUnsubscribers.length;
}

/**
 * The registry engines playing the current song, split by whether they can start at a song position (descriptor startAt).
 * A position change while they play restarts them there (TrackerReplayer.seekTo); `withoutStartAt` cannot follow one.
 */
export function runningEngineStartSeams(): { running: boolean; withoutStartAt: string[] } {
  const withoutStartAt: string[] = [];
  for (const key of _runningEngineKeys) {
    if (!WASM_ENGINES.find((d) => d.key === key)?.startAt) withoutStartAt.push(key);
  }
  return { running: _runningEngineKeys.size > 0, withoutStartAt };
}

/** Clear running engine tracking (call on stop/dispose) */
export function clearRunningEngineKeys(): void {
  _runningEngineKeys.clear();
}

let _activeC64SidEngine: C64SIDEngine | null = null;
/** Get the currently active C64SIDEngine instance (null when no SID is playing). */
export function getActiveC64SidEngine(): C64SIDEngine | null { return _activeC64SidEngine; }

/**
 * What an engine is loaded with for `song`: the module bytes (a copy the engine may keep or transfer) and the engine's
 * own load arguments. A grid edited since the load plays as the module its native export writes (G19). The one place
 * both the play path (startNativeEngines) and the row preview (previewNativeRow) read it from, so a preview renders the
 * bytes playback would load.
 */
export async function engineLoadArgs(
  song: TrackerSong,
  desc: NativeEngineDescriptor,
  isDJDeck: boolean,
): Promise<{ data: ArrayBuffer; args: unknown[] }> {
  const fileData = (isDJDeck ? null : await editedModuleForPlay(song, desc))
    ?? song[desc.fileDataKey] as ArrayBuffer | Uint8Array;
  // Engines load (and transfer to their worklet) an ArrayBuffer of their own: an edited module comes back as a
  // Uint8Array (the layout writers), and a view in a postMessage transfer list is a DataCloneError (N12i).
  const data = (fileData instanceof Uint8Array ? fileData.slice().buffer : (fileData as ArrayBuffer).slice(0)) as ArrayBuffer;
  return { data, args: desc.getLoadArgs?.(song) ?? [] };
}

/** Restore the output gain in case a previous stopNativeEngines muted it. */
function openEngineOutputGain(instance: { output?: unknown }): void {
  const output = (instance as { output?: { gain?: AudioParam } }).output;
  if (output?.gain) {
    try { output.gain.cancelScheduledValues(0); output.gain.setValueAtTime(1, 0); } catch { /* best effort */ }
  }
}

/** How long a stopping engine stays muted: the worklet takes the stop message well within this. */
const STOP_FLUSH_S = 0.1;

/**
 * Mute a stopping engine's output so nothing leaks while the worklet takes the async stop, then open it again. The
 * engine singletons are shared with their instrument synths: left closed, every instrument key of that engine (a
 * standalone instrument in an empty song) rendered into gain 0 until the next song start.
 */
export function muteOutputForStop(output: GainNode | undefined): void {
  if (!output?.gain) return;
  try {
    const now = output.context.currentTime;
    output.gain.cancelScheduledValues(0);
    output.gain.setValueAtTime(0, now);
    output.gain.setValueAtTime(1, now + STOP_FLUSH_S);
  } catch { /* best effort */ }
  // The scheduled reopen alone is not enough: an output nothing pulls through the flush window (a song load releases
  // the key hold) kept gain 0 in Chrome once pulled again (JamCracker key after a fresh page load, 2026-12-08). Reopen
  // from here too, unless a later stop muted it again.
  const gen = (stopMuteGen.get(output) ?? 0) + 1;
  stopMuteGen.set(output, gen);
  setTimeout(() => {
    if (stopMuteGen.get(output) !== gen) return;
    try { output.gain.cancelScheduledValues(0); output.gain.setValueAtTime(1, output.context.currentTime); } catch { /* best effort */ }
  }, STOP_FLUSH_S * 1000);
}
/** Per output, the latest stop mute: an older mute's reopen timer must not cut a newer flush short. */
const stopMuteGen = new WeakMap<GainNode, number>();

/** Direct routing for engines without a synth in song.instruments (the master path, dub tap, isolation). */
function openEngineRouting(
  desc: NativeEngineDescriptor,
  instance: WASMSingletonEngine,
  separationInputTone: Tone.ToneAudioNode,
  isDJDeck: boolean,
  routedNativeEngines: Set<string>,
): void {
  const toneEngine = getToneEngine();
  if (desc.needsDirectRouting && !isDJDeck && !routedNativeEngines.has(desc.synthType)) {
    const nativeInput = getNativeAudioNode(separationInputTone as any);
    // Everything bound for the master goes through `dry`; the dub tap
    // and the silence detector stay on `instance.output` (see attachDryGain).
    const dry = attachDryGain(`native:${desc.synthType}`, instance.output);
    if (nativeInput) {
      // Handle cross-context routing (stale AudioContext from HMR)
      if (instance.output.context !== nativeInput.context) {
        try {
          const msDest = (instance.output.context as AudioContext).createMediaStreamDestination();
          dry.connect(msDest);
          const msSource = (nativeInput.context as AudioContext).createMediaStreamSource(msDest.stream);
          msSource.connect(nativeInput);
          console.log(`[NativeEngineRouting] ${desc.key} output → stereo separation (cross-context bridge)`);
        } catch (bridgeErr) {
          console.error(`[NativeEngineRouting] ${desc.key} cross-context bridge failed:`, bridgeErr);
          // Fallback: connect to engine's own context destination
          dry.connect(instance.output.context.destination);
        }
      } else {
        // An engine that emulates Paula hands over its DAC output raw —
        // no Amiga 500 ever did. The stage goes IN FRONT of the same
        // destination, so isolation, the dub tap and everything else
        // downstream are untouched. `engine/paulaOutput.ts` holds the
        // survey that decides membership.
        const viaPaula = needsPaulaOutputStage(desc.synthType)
          && toneEngine.routeThroughPaulaStage(dry, nativeInput);
        if (!viaPaula) dry.connect(nativeInput);
        console.log(`[NativeEngineRouting] ${desc.key} output → stereo separation${viaPaula ? ' (via Amiga output stage)' : ''}`);
      }
      routedNativeEngines.add(desc.synthType);
      registerWholeMixDubSend(`native:${desc.synthType}`, instance.output);
      registerPlayingEngine(instance);
      void reportPlaybackIsolation(undefined, async () => asIsolationCapable(instance));
    } else {
      // Fallback: connect directly to audio context destination
      const ctx = instance.output.context;
      dry.connect(ctx.destination);
      routedNativeEngines.add(desc.synthType);
      registerWholeMixDubSend(`native:${desc.synthType}`, instance.output);
      registerPlayingEngine(instance);
      void reportPlaybackIsolation(undefined, async () => asIsolationCapable(instance));
      console.log(`[NativeEngineRouting] ${desc.key} output → destination (fallback)`);
    }
  }
}

/**
 * Make an engine's output audible and routed as startNativeEngines does after a load: output gain restored, and the
 * direct route to the master (with its dub tap and isolation registration) built once per engine. The play path and the
 * row preview both open the output through this, so a previewed row goes the way playback goes.
 */
export function openEngineOutput(
  desc: NativeEngineDescriptor,
  instance: WASMSingletonEngine,
  separationInputTone: Tone.ToneAudioNode,
  isDJDeck: boolean,
  routedNativeEngines: Set<string>,
): void {
  openEngineOutputGain(instance);
  openEngineRouting(desc, instance, separationInputTone, isDJDeck, routedNativeEngines);
}

/**
 * Which path Enter takes on the loaded song: 'engine' (a whole-song engine with a row-preview adapter plays it, stopped:
 * the engine renders the row), 'playing' (such a song is playing: playback already is the grid, nothing sounds), or
 * 'unsupported' (the instrument path: a tracker-played song, or an engine without a row preview).
 */
export function rowPreviewRoute(
  format: Parameters<typeof playingEngineFromStores>[0],
  instruments: Parameters<typeof playingEngineFromStores>[1],
  transportPlaying: boolean,
): 'engine' | 'playing' | 'unsupported' {
  const key = playingEngineFromStores(format, instruments);
  if (key === 'tracker' || !rowPreviewSupports(key)) return 'unsupported';
  return transportPlaying ? 'playing' : 'engine';
}

/** What a row preview did: sounded a clip, found the row is never played, or the engine has no row preview. */
export type NativeRowPreviewOutcome = 'played' | 'missed' | 'cancelled' | 'unsupported';

/**
 * Sound grid row (`songPos`, `row`) of `song` as the song's whole-song engine renders it: the row-preview worker runs a
 * private instance of the engine's player on the bytes playback would load (engineLoadArgs), and the clip comes out of
 * the engine's own output (openEngineOutput routes it as a play does). The stopped song's engine instance is not
 * touched. Plan: thoughts/shared/plans/2026-10-14-engine-row-preview.md.
 */
export async function previewNativeRow(
  song: TrackerSong,
  songPos: number,
  row: number,
  separationInputTone: Tone.ToneAudioNode,
  routedNativeEngines: Set<string>,
): Promise<NativeRowPreviewOutcome> {
  const prepared = await nativeRowRequest(song, songPos, row);
  if (!prepared) return 'unsupported';
  const { desc, instance, request } = prepared;
  const { getRowPreviewClient } = await import('@engine/rowPreview/rowPreviewClient');
  const result = await getRowPreviewClient().request(request);
  if (result.kind === 'cancelled') return 'cancelled';
  if (result.kind === 'missed') {
    const { useUIStore } = await import('@stores/useUIStore');
    useUIStore.getState().setStatusMessage('Row is not played by the song');
    return 'missed';
  }
  if (desc) openEngineOutput(desc, instance, separationInputTone, false, routedNativeEngines);
  else await openOpaqueUadeOutput(song, instance);
  instance.playRowClip(result.clip);
  return 'played';
}

/**
 * The opaque UADE player (UADESynth) has no registry descriptor: its engine reaches the master through the UADESynth
 * instrument the song carries (the synth connects the engine's output to its own). Open the engine's output gain, and make
 * sure that synth exists and has loaded the song, so a clip posted next is not dropped by the load that follows a late init.
 */
async function openOpaqueUadeOutput(song: TrackerSong, instance: WASMSingletonEngine): Promise<void> {
  openEngineOutputGain(instance);
  const inst = song.instruments.find((i) => i.synthType === 'UADESynth' && i.uade?.fileData);
  if (!inst) return;
  const synth = getToneEngine().getInstrument(inst.id, inst) as { ensureInitialized?: () => Promise<void> } | undefined;
  await synth?.ensureInitialized?.();
}

/**
 * Have the row-preview worker render grid row (`songPos`, `row`) ahead of an Enter (cursor prefetch): a following
 * previewNativeRow for the same row, bytes and mask answers from what was rendered. Sounds nothing.
 */
export async function prepareNativeRow(song: TrackerSong, songPos: number, row: number): Promise<void> {
  const prepared = await nativeRowRequest(song, songPos, row);
  if (!prepared) return;
  const { getRowPreviewClient } = await import('@engine/rowPreview/rowPreviewClient');
  await getRowPreviewClient().prepare(prepared.request);
}

/**
 * The row-preview request for a row of `song`, with the engine that will play it; null when its engine has no row preview.
 * `desc` is the registry descriptor, null for the opaque UADE player (it has none: UADESynth plays it).
 */
async function nativeRowRequest(song: TrackerSong, songPos: number, row: number) {
  const key = playingEngineFor(song);
  if (!rowPreviewSupports(key)) return null;
  const desc = WASM_ENGINES.find((d) => d.key === key) ?? null;
  let EngineClass: WASMSingletonStatic;
  let load: { data: ArrayBuffer | Uint8Array; args: unknown[] };
  if (desc) {
    EngineClass = await resolveEngine(desc);
    load = await engineLoadArgs(song, desc, false);
  } else {
    const classic = uadeClassicLoad(song);
    if (!classic) return null;
    EngineClass = (await import('@/engine/uade/UADEEngine')).UADEEngine as unknown as WASMSingletonStatic;
    load = { data: classic.data.slice(0), args: classic.args };
  }
  const instance = EngineClass.getInstance();
  await instance.ready();
  if (!isRowClipPlayer(instance)) return null;

  // The mixer's mute and solo, handed to the engine as a play hands it (an engine never played has not been told).
  const { useMixerStore, mixerAudibleMask } = await import('@stores/useMixerStore');
  const { withGroupMutes } = await import('@/lib/mixer/mixerRouting');
  const mixer = useMixerStore.getState();
  if (mixer.channels.length > 0 && typeof (instance as { setMuteMask?: unknown }).setMuteMask === 'function') {
    (instance as unknown as { setMuteMask(mask: number): void }).setMuteMask(mixerAudibleMask(withGroupMutes(mixer.channels, mixer.groups), mixer.isSoloing));
  }

  const { data, args } = load;
  return {
    desc,
    instance,
    request: {
      engineKey: key,
      data: data instanceof Uint8Array ? data : new Uint8Array(data),
      args: instance.rowLoadArgs ? instance.rowLoadArgs(song as never, args) : args,
      sampleRate: instance.output.context.sampleRate,
      target: instance.targetOf(song as never, songPos, row),
      mask: instance.rowClipMask,
    },
  };
}

/**
 * The output frame of the song at which grid row (`songPos`, `row`) starts, found with the row-preview forward search
 * (the stream previewNativeRow renders clips with; the clip's startFrame is the row's first frame). Null when the engine
 * has no row preview or the song never reaches the row.
 */
export async function rowStartFrame(song: TrackerSong, songPos: number, row: number): Promise<number | null> {
  return (await rowSpan(song, songPos, row))?.startFrame ?? null;
}

/** The output frames grid row (`songPos`, `row`) plays: its first frame and length (rowStartFrame's search). */
async function rowSpan(song: TrackerSong, songPos: number, row: number): Promise<{ startFrame: number; frames: number } | null> {
  const prepared = await nativeRowRequest(song, songPos, row);
  if (!prepared) return null;
  const { getRowPreviewClient } = await import('@engine/rowPreview/rowPreviewClient');
  const result = await getRowPreviewClient().request(prepared.request);
  return result.kind === 'clip' ? { startFrame: result.clip.startFrame, frames: result.clip.frames } : null;
}

/**
 * A Play Pattern range as output frames of the song: [first frame of position `start`, first frame of `end + 1`), or
 * the end of the last row of `end` when the song does not go on past it. Null when the song never reaches the range.
 */
export async function patternLoopFrames(
  song: TrackerSong, range: PatternLoopRange, start?: Promise<number | null>, // the start search when already running
): Promise<{ startFrame: number; endFrame: number } | null> {
  const startFrame = await (start ?? rowStartFrame(song, range.start, 0));
  if (startFrame === null) return null;
  let endFrame = range.end + 1 < song.songPositions.length ? await rowStartFrame(song, range.end + 1, 0) : null;
  if (endFrame === null || endFrame <= startFrame) {
    const rows = song.patterns[song.songPositions[range.end]]?.length ?? 1;
    const last = await rowSpan(song, range.end, rows - 1);
    endFrame = last ? last.startFrame + last.frames : null;
  }
  return endFrame !== null && endFrame > startFrame ? { startFrame, endFrame } : null;
}

/** Where the transport starts: the replayer's song position (order index) and pattern row. */
export interface NativeStartPosition { songPos: number; row: number }

export async function startNativeEngines(
  song: TrackerSong,
  separationInputTone: Tone.ToneAudioNode,
  isDJDeck: boolean,
  muted: boolean,
  routedNativeEngines: Set<string>,
  startPosition?: NativeStartPosition,
  /** False once a newer play or a stop replaced this start: it then loads and plays nothing more. */
  isCurrent: () => boolean = () => true,
): Promise<NativeEngineStartResult> {
  // Wait for any pending async engine stops from the previous song to complete.
  // Prevents race conditions during rapid song switching where the old engine's
  // stop messages collide with the new engine's initialization.
  await _pendingStopPromise;

  const toneEngine = getToneEngine();
  let suppressNotes = false;
  let c64SidEngine: C64SIDEngine | null = null;
  let sf2Engine: SF2Engine | null = null;
  let hivelyEngine: HivelyEngine | null = null;
  let uadeEngine: UADEEngine | null = null;
  let musicLineEngine: MusicLineEngine | null = null;
  let klysEngine: KlysEngine | null = null;

  // Clean up any leftover silence detectors from a previous session
  for (const [, detector] of activeSilenceDetectors) {
    detector.dispose();
  }
  activeSilenceDetectors.clear();

  // --- Singleton WASM engines (registry-driven) ---
  const startedEngineKeys = new Set<string>();
  for (const desc of WASM_ENGINES) {
    if (!shouldActivate(desc, song)) continue;

    while (_startingEngines.has(desc.key)) await _startingEngines.get(desc.key);
    if (!isCurrent()) return { suppressNotes, c64SidEngine, sf2Engine, hivelyEngine, uadeEngine, musicLineEngine, klysEngine };

    // Skip engines already running — prevents double-start when startNativeEngines
    // is called twice in quick succession (e.g. FT2Toolbar play + usePatternPlayback
    // effect both triggering it). The second loadSong would reinitialize the WASM
    // backend, killing audio from the first start.
    if (_runningEngineKeys.has(desc.key)) {
      startedEngineKeys.add(desc.key);
      // Still report suppression: the engine is playing this song, so the TS
      // scheduler must NOT also voice the pattern notes. Missing this let a
      // re-played/re-loaded Cinter4 (whose decompiled patterns carry real notes)
      // double the WASM output through synth voices.
      if (desc.suppressNotes) suppressNotes = true;
      continue;
    }

    // One engine per song: the first descriptor (table order) whose data the
    // song carries plays it - prevents dual audio (e.g. Hively + UADE).
    if (startedEngineKeys.size > 0) continue;

    if (desc.suppressNotes) suppressNotes = true;

    let startEnded = (): void => {};
    _startingEngines.set(desc.key, new Promise<void>((resolve) => { startEnded = resolve; }));
    try {
      const EngineClass = await resolveEngine(desc);

      const instance = EngineClass.getInstance();
      await instance.ready();

      // First play of a song: its engine becomes known here, and the effects aimed at channels move to its slots. That
      // rebuilds the master chain, so it is done before the engine renders, not under the first notes.
      if (desc.needsDirectRouting && !isDJDeck && !muted && isCurrent()) {
        const known = getPlayingIsolationEngine();
        registerPlayingEngine(instance);
        if (getPlayingIsolationEngine() !== known) {
          await settleChannelIsolationBeforeRender().catch((err) => console.warn('[NativeEngineRouting] channel effects not ready before play:', err));
        }
      }

      // Load file data into the engine
      const { data: dataCopy, args: extraArgs } = await engineLoadArgs(song, desc, isDJDeck);
      if (!isCurrent()) break;

      if (desc.loadMethod === 'loadTune') {
        await instance.loadTune!(dataCopy, ...extraArgs);
      } else {
        await instance.loadSong!(dataCopy);
      }
      // Many players start on load: the Stop that made this start stale came before the song was there.
      if (!isCurrent()) { instance.stop(); break; }

      // Run engine-specific post-load setup
      desc.onStarted?.(instance, song);
      // UADE replays inside its own onStarted, before the chip RAM is read back into the grid.
      if (desc.key !== 'UADEEditable') {
        const { replayRestoredEdits } = await import('./liveCellEdits');
        await replayRestoredEdits(song);
      }
      if (!isCurrent()) { instance.stop(); break; }

      // Pre-create synth instrument so audio graph is connected before play()
      const firstInst = song.instruments.find(i => i.synthType === desc.synthType);
      if (firstInst) {
        toneEngine.getInstrument(firstInst.id, firstInst);
      }

      startedEngineKeys.add(desc.key);
      _runningEngineKeys.add(desc.key);
      _lastEngineRow = null;

      desc.setPatternLoop?.(instance, _patternLoop, song);   // a fresh load starts without the Play Pattern loop

      if (!muted) {
        // The mixer sends its mutes, solos and faders to engines that exist: an engine this start made has none of them,
        // and the replayer sends them again only after play(). A DJ deck has its own.
        if (!isDJDeck) {
          const { useMixerStore } = await import('@stores/useMixerStore');
          if (!isCurrent()) { _runningEngineKeys.delete(desc.key); instance.stop(); break; }
          useMixerStore.getState().reapplyAllMutes();
        }
        openEngineOutputGain(instance);
        // A start away from the top of the song (Play / Play Pattern at the cursor): the engine plays the song from its
        // start unless told, so move it to the position's frame first. Position 0 row 0 stays the plain play path.
        if (desc.startAt && startPosition && (startPosition.songPos > 0 || startPosition.row > 0)) {
          const sampleRate = instance.output.context.sampleRate;
          const frame = desc.startTargetOf?.(song, startPosition.songPos, startPosition.row, sampleRate)
            ?? (desc.startFrames === 'grid'
              ? gridStartFrame(song, startPosition.songPos, startPosition.row, sampleRate)
              : await rowStartFrame(song, startPosition.songPos, startPosition.row));
          if (frame !== null && frame > 0) await desc.startAt(instance, frame);
          if (!isCurrent()) { _runningEngineKeys.delete(desc.key); instance.stop(); break; }
        }
        const startMs = _pendingStartMs.get(desc.key);
        _pendingStartMs.delete(desc.key);
        if (startMs !== undefined) (instance as unknown as { seekToMs?(ms: number): void }).seekToMs?.(startMs);
        instance.play();
        console.log(`[NativeEngineRouting] ${desc.key} loaded & playing`);
        // The tracker pitch slider (and Key Lock), as it stands now: a song
        // started with the slider moved starts at the slider's speed.
        if (!isDJDeck) registerPitchEngine(desc, instance);

        // Capture HivelyEngine for position sync in TrackerReplayer.
        // AHX/HVL are Amiga chip formats — NOT C64 SID — so they use the
        // standard WebAudio dub bus path, not SID dub mode.
        if (desc.key === 'Hively') {
          hivelyEngine = instance as unknown as HivelyEngine;
          // Also push positions to useWasmPositionStore so DubRouter can read
          // the live row for AutoDub fires. Without this every fire stamped
          // on row 0 (the transport-store fallback) and overwrote the
          // previous one — Zxx cells appeared to "never get written".
          trackSubscription(hivelyEngine.onPositionUpdate((update) => {
            reportEnginePosition(desc.key, update.row, update.position);
          }));
        }

        // Capture UADEEngine for position sync in TrackerReplayer
        if (desc.key === 'UADEEditable') {
          uadeEngine = instance as unknown as UADEEngine;
        }

        // Capture KlysEngine for position sync in TrackerReplayer. Its live
        // row reaches the position store through the generic subscription
        // below (one subscription: a second, reading other field names, wrote
        // an undefined row over every report).
        if (desc.key === 'Klystrack') {
          klysEngine = instance as unknown as KlysEngine;
        }

        // Capture MusicLineEngine for position sync in TrackerReplayer
        if (desc.key === 'MusicLine') {
          musicLineEngine = instance as unknown as MusicLineEngine;
        }

        // TFMX module position sync: the decoder reports the trackstep it plays and the
        // file offset of the command its first playing voice is on; the grid row is the
        // cell at that offset. Layout and step list are read live: a matrix edit re-projects them.
        if (desc.key === 'TFMXModule') {
          const tfmx = instance as unknown as import('@/engine/tfmx/TFMXEngine').TFMXEngine;
          const { tfmxGridPositionAt, tfmxStepChannelRows, createTfmxTrackRows, createTfmxRowTimeline, tfmxTicksPassed } = await import('@/engine/tfmx/tfmxPlayPosition');
          const { displayRingTime, outputLatencySec } = await import('@/engine/audioLatency');
          const { getDevilboxAudioContext } = await import('@/utils/audio-context');
          // The step start (first report of a new step) only clocks the time model, used when the decoder reports no track positions.
          let stepStart = { step: -1, ms: 0 };
          const trackRows = createTfmxTrackRows();
          // The columns on the audio clock: each frame reads the rows of its own audio time (the house display clock).
          // Reports are stamped with the HEARD time (render time + output latency, as every display ring writer and the note
          // flashes are), and the frame reads rows and pattern from the same report: stamped with the render time, the grid
          // ran one output latency ahead of the sound and of its own note flashes (owner 2026-12-19: audio/visual desync).
          const timeline = createTfmxRowTimeline();
          const audioContext = getDevilboxAudioContext();
          let lastTick: { at: number; phase: number } | null = null;
          const rowsAtFrame = (nowMs: number): number[] => timeline.rowsAt(displayRingTime(audioContext, nowMs));
          const patternAtFrame = (nowMs: number): number | undefined => timeline.patternAt(displayRingTime(audioContext, nowMs));
          const { useFormatStore } = await import('@stores/useFormatStore');
          const { useTrackerStore } = await import('@stores/useTrackerStore');
          trackSubscription(tfmx.onPositionUpdate((u) => {
            if (u.step === undefined || u.step < 0 || u.patternOffset === undefined || u.patternOffset < 0) return;
            const { uadePatternLayout: layout, tfmxNative } = useFormatStore.getState();
            if (!layout || !tfmxNative) return;
            const patterns = useTrackerStore.getState().patterns;
            const at = tfmxGridPositionAt(layout, tfmxNative, (p) => patterns[p]?.length ?? 0, u.step, u.patternOffset, u.wait ?? -1, u.elapsedMs);
            if (!at) return;
            const ms = u.elapsedMs ?? 0;
            if (u.step !== stepStart.step) stepStart = { step: u.step, ms };
            const jiffiesPerTick = tfmxNative.gridJiffiesPerTick?.[at.pattern];
            // Columns follow the decoder's own track positions; the parser's time model only without them (a decoder build before tfmx_module_track_positions).
            const tickNow = u.audioTime !== undefined && u.tickPhase !== undefined && u.tickSec ? { at: u.audioTime, phase: u.tickPhase } : null;
            // The first report of a song (within two report intervals of its start) counts the ticks begun since the song started, from the decoder's own elapsed time.
            const ticksPassed = !tickNow ? 0 : lastTick ? tfmxTicksPassed(tickNow.at - lastTick.at, u.tickSec!, lastTick.phase, tickNow.phase) : ms <= 50 ? tfmxTicksPassed(ms / 1000, u.tickSec!, 0, tickNow.phase) : 0;
            lastTick = tickNow;
            const rowsAt = u.tracks ? trackRows(tfmxNative, at.pattern, u.tracks, u.tickPhase ?? 0, ticksPassed) : undefined;
            // Every column scrolls through its own rows, all on the step's one tick (tfmxStepChannelRows).
            const channelRows = rowsAt
              ? rowsAt(0)
              : jiffiesPerTick ? tfmxStepChannelRows(tfmxNative, at.pattern, (ms - stepStart.ms) / 20 / jiffiesPerTick) : undefined;
            // Without the tick clock (a decoder build before tfmx_module_tick_clock) the display runs the reports on its own clock.
            const onAudioClock = rowsAt !== undefined && tickNow !== null;
            if (onAudioClock) timeline.push(u.audioTime! + outputLatencySec(audioContext), u.tickPhase ?? 0, u.tickSec!, rowsAt, at.pattern);
            reportEnginePosition(desc.key, at.row, at.pattern, channelRows, undefined, onAudioClock ? rowsAtFrame : undefined, onAudioClock ? patternAtFrame : undefined);
          }));
        }

        // Hippel position sync: the decoder reports voice 0's track step and
        // the file offset it reads next; the parser's cell spans turn that
        // offset into a grid row. Steps are the grid's patterns, in order.
        if (desc.key === 'Hippel' && song.hippelFileData) {
          const { mapHippelCells } = await import('@/engine/hippel/rebuildHippelModule');
          const { hippelRowAt } = await import('@/engine/hippel/hippelCellSpans');
          const tfmx = instance as unknown as import('@/engine/tfmx/TFMXEngine').TFMXEngine;
          const subsong = song.fileSubsongs?.current ?? 0;
          let spans = mapHippelCells(song.hippelFileData, song.instruments.length, subsong);
          // The offsets are the playing module's: a grid edit can reload a CoSo song laid out again from the grid.
          let spansFor: ArrayBuffer | null = tfmx.currentModule;
          if (spans) {
            trackSubscription(tfmx.onPositionUpdate((u) => {
              if (u.step === undefined || u.step < 0 || u.patternOffset === undefined || u.patternOffset < 0) return;
              const playing = tfmx.currentModule;
              if (playing && playing !== spansFor) {
                spansFor = playing;
                spans = mapHippelCells(playing, song.instruments.length, subsong) ?? spans;
              }
              if (spans) reportEnginePosition(desc.key, hippelRowAt(spans, u.step, u.patternOffset, 0, u.wait ?? -1), u.step);
            }));
            console.log(`[NativeEngineRouting] Hippel position sync wired (${spans.length} steps)`);
          }
        }

        // Hippel ST position sync: the native player reports the step voice 0 plays and the row
        // in it. Steps are the grid's patterns; the song position is the step's place in the order
        // of the subsong the grid shows (the format store holds it, a subsong switch changes it).
        if (desc.key === 'HippelSt') {
          const { useFormatStore } = await import('@stores/useFormatStore');
          trackSubscription((instance as unknown as import('@/engine/hippelst/HippelStEngine').HippelStEngine).onPositionUpdate((u) => {
            const f = useFormatStore.getState();
            const order = f.uadeEditableSubsongs?.orders?.[f.uadeEditableCurrentSubsong] ?? song.songPositions;
            const at = order.indexOf(u.step);
            if (at >= 0) reportEnginePosition(desc.key, u.row, at);
          }));
          console.log('[NativeEngineRouting] HippelSt position sync wired');
        }

        // Generic position sync for WASM engines with onPositionUpdate.
        // IMPORTANT: Do NOT call store.play() or set isPlaying here — that triggers
        // usePatternPlayback reload effect → startNativeEngines() → infinite respawn loop.
        // The TrackerReplayer.play() already sets isPlaying via the normal flow.
        // We only update currentRow so the pattern editor scrolls.
        if ('onPositionUpdate' in instance && typeof (instance as any).onPositionUpdate === 'function' && desc.key !== 'Hively' && desc.key !== 'UADEEditable' && desc.key !== 'TFMXModule' && desc.key !== 'Hippel' && desc.key !== 'HippelSt') {
          // Wire position updates to the lightweight WASM position store.
          // This bypasses useTransportStore entirely to avoid triggering
          // the usePatternPlayback effect chain (which causes recursive engine spawns).
          // MusicLine: use onPosition for per-channel row/position data
          if (desc.key === 'MusicLine' && 'onPosition' in instance) {
            trackSubscription((instance as any).onPosition((update: { position: number; row: number; channelRows?: number[]; channelPositions?: number[] }) => {
              reportEnginePosition(desc.key, update.row, update.position, update.channelRows, update.channelPositions);
            }));
          } else {
            trackSubscription((instance as any).onPositionUpdate((update: { songPos?: number; row: number }) => {
              reportEnginePosition(desc.key, update.row, update.songPos);
            }));
          }
          // Also connect meters on first play
          try { getToneEngine().connectMeters(); } catch { /* ok */ }
          console.log(`[NativeEngineRouting] ${desc.key} position sync wired`);
        }
        const tempoSource = instance as unknown as { onTempoUpdate?: (cb: (t: { speed: number; bpm: number }) => void) => () => void };
        if (tempoSource.onTempoUpdate) {
          trackSubscription(tempoSource.onTempoUpdate((t) => reportEngineTempo(desc.key, t.speed, t.bpm)));
        }

        openEngineRouting(desc, instance, separationInputTone, isDJDeck, routedNativeEngines);
        // Start silence detection for looping formats
        if (desc.needsDirectRouting) {
          const detector = new SilenceDetector(instance.output.context, longestRestSeconds(song));
          detector.start(instance.output, instance.output, () => {
            void onNativeSongSilence(desc.key, instance, detector);
          }, silenceIsNotTheSongs, (instance as { getWorkletNode?(): AudioWorkletNode | null }).getWorkletNode?.());
          activeSilenceDetectors.set(desc.synthType, detector);
          // The TFMX decoder and the GSF player say when a song is over and render no more: end it now, not after the silence time
          // (which a muted channel holds off for ever, so the transport stayed playing).
          if (desc.key === 'TFMXModule' || desc.key === 'Hippel' || desc.key === 'Gsf') {
            trackSubscription((instance as unknown as import('@/engine/tfmx/TFMXEngine').TFMXEngine).onSongEnd(() => {
              void onNativeSongSilence(desc.key, instance, detector);
            }));
          }
        }
      } else {
        console.log(`[NativeEngineRouting] ${desc.key} loaded but skipping play (muted)`);
      }
    } catch (err) {
      console.error(`[NativeEngineRouting] Failed to start ${desc.key}:`, err);
      const failure = engineStartFailureMessage(desc.key, err);
      if (failure) notify.error(failure, 15000);
    } finally {
      _startingEngines.delete(desc.key);
      startEnded();
    }
  }
  if (!isCurrent()) return { suppressNotes, c64SidEngine, sf2Engine, hivelyEngine, uadeEngine, musicLineEngine, klysEngine };

  // --- C64 SID (instance-based, not singleton - special case) ---
  if (song.c64SidFileData && song.format === 'SID') {
    suppressNotes = true;
    // Check if SF2 store has loaded data (set by applyEditorMode → useSF2Store.loadSF2Data)
    const { useSF2Store } = await import('@stores/useSF2Store');
    const sf2State = useSF2Store.getState();
    const hasSF2Data = sf2State.rawFileData !== null && sf2State.descriptor !== null;
    console.log('[NativeEngineRouting] C64 SID path activated — hasSF2Data:', hasSF2Data, 'dataLen:', song.c64SidFileData.length);
    try {
      const audioContext = Tone.getContext().rawContext as AudioContext;
      const synthBusNode = getNativeAudioNode(toneEngine.synthBus as any);
      const { useInstrumentStore } = await import('@stores/useInstrumentStore');
      const sidSpeed = sidSongSpeed(useInstrumentStore.getState().instruments);

      // SF2 files: use SF2Engine for live editing support
      if (hasSF2Data && sf2State.descriptor && sf2State.driverCommon && sf2State.musicData) {
        const { sf2PlaybackImage } = await import('../sf2/sf2TrackerProjection');
        const engine = new SF2Engine(sf2PlaybackImage(song.c64SidFileData));
        engine.setDriverInfo({
          descriptor: sf2State.descriptor,
          driverCommon: sf2State.driverCommon,
          musicData: sf2State.musicData,
          tableDefs: sf2State.tableDefs,
          loadAddress: sf2State.loadAddress,
        });
        await engine.init(audioContext, synthBusNode ?? undefined);
        sf2Engine = engine;
        c64SidEngine = engine.engine;
        c64SidEngine.setSongSpeed(sidSpeed);

        const { useTransportStore } = await import('@stores/useTransportStore');
        const globalPitch = useTransportStore.getState().globalPitch ?? 0;
        if (globalPitch !== 0) {
          c64SidEngine.setPlaybackRate(Math.pow(2, globalPitch / 12));
        }

        if (!muted) {
          await engine.play();
          console.log('[NativeEngineRouting] SF2Engine loaded & playing (live editing enabled:', engine.canEdit, ')');
        } else {
          console.log('[NativeEngineRouting] SF2Engine loaded but skipping play (muted)');
        }
      } else {
        // Regular SID file (PSID/RSID)
        c64SidEngine = new C64SIDEngine(song.c64SidFileData);
        c64SidEngine.setSongSpeed(sidSpeed);
        // Memory patches, live SID-Wizard edits and effects on single voices need WebSID when USBSID-Player is chosen.
        const { voiceEffectsWanted } = await import('../sidVoiceEffects');
        if (song.c64MemPatches || song.sidWizardFileData || voiceEffectsWanted()) c64SidEngine.needWebSid();
        await c64SidEngine.init(audioContext, synthBusNode ?? undefined);

        const { useTransportStore } = await import('@stores/useTransportStore');
        const globalPitch = useTransportStore.getState().globalPitch ?? 0;
        if (globalPitch !== 0) {
          c64SidEngine.setPlaybackRate(Math.pow(2, globalPitch / 12));
        }

        _activeC64SidEngine = c64SidEngine;

        // Apply global headphones mode if enabled in settings
        try {
          const { useSettingsStore } = await import('@stores/useSettingsStore');
          if (useSettingsStore.getState().headphonesMode) c64SidEngine.setHeadphones(true);
        } catch { /* ok */ }

        if (!muted) {
          await c64SidEngine.play();
          console.log('[NativeEngineRouting] C64SIDEngine loaded & playing');
        } else {
          console.log('[NativeEngineRouting] C64SIDEngine loaded but skipping play (muted)');
        }

        // Apply post-init RAM patches (CheeseCutter: restore $C000-$CFFF
        // that the PSID driver overwrote with its init shim)
        if (song.c64MemPatches) {
          for (const patch of song.c64MemPatches) {
            c64SidEngine.writeRAMBlock(patch.addr, patch.data);
          }
          console.log(`[NativeEngineRouting] Applied ${song.c64MemPatches.length} post-init RAM patch(es)`);
        }
      }

      // Connect SID output to the dub bus as a WET SEND. The send starts
      // at gain=0 (silent) — only echo throws and channel dub-send sliders
      // ramp it up. SID's dry signal stays connected to master via gainNode.
      if (c64SidEngine) {
        // Each SID voice is an isolation output (websid voice router).
        registerPlayingEngine(c64SidEngine);
        const sidIsolation = c64SidEngine;
        void reportPlaybackIsolation(undefined, async () => asIsolationCapable(sidIsolation));
      }
      if (c64SidEngine) {
        try {
          const { getDrumPadEngine } = await import('@hooks/drumpad/useMIDIPadRouting');
          const dpEngine = getDrumPadEngine();
          if (dpEngine) {
            const dubInput = dpEngine.getDubBusInput();
            c64SidEngine.connectDubSend(dubInput, 0.35); // always-on send so spring/echo drip
            console.log('[NativeEngineRouting] SID dub bus send connected (baseline=0.35)');
            // Enable SID mode on the dub bus so dub synths use real SID chip
            const dubBus = dpEngine.getDubBus?.();
            if (dubBus) {
              void dubBus.enableSIDMode();
              // Register the dub send gain so full-mix echo throws work
              const sendGain = c64SidEngine.getDubSendGain();
              if (sendGain) {
                dubBus.registerSidDubSend(sendGain, 0.35); // baseline matches connectDubSend above
              }
              // Register per-voice taps if available (jsSID with external AudioContext)
              const voiceOutputs = c64SidEngine.getVoiceOutputs();
              if (voiceOutputs) {
                dubBus.registerSidVoiceTaps(voiceOutputs);
                // Seed each voice chain from the deck (shape, reverb, sweep).
                const routed = getChannelRoutedEffectsManager();
                for (let v = 0; v < voiceOutputs.length; v++) {
                  const fx = dubBus.getSidPerChannelFx(v);
                  if (fx) routed?.seedPerChannelFx(v, fx);
                }
                console.log('[NativeEngineRouting] Per-voice SID dub taps registered');
              }
              // Make-up boost: when the dub bus is live the SID's dry output
              // tends to sit way below the wet dub effects. Let DubBus
              // ramp the SID master up while dub is enabled and restore it
              // when disabled. Captures the engine so it survives later
              // bus enable/disable toggles.
              const sidEngineRef = c64SidEngine;
              dubBus.registerSidBoostHandler((boost) => {
                try { sidEngineRef.setDubBoost(boost); } catch { /* ok */ }
              });
            }
          }
        } catch (e) {
          console.warn('[NativeEngineRouting] SID dub bus send skipped:', e);
        }
      }
    } catch (err) {
      console.error('[NativeEngineRouting] Failed to start C64SIDEngine:', err);
    }
  }

  // --- CheeseCutter — 6502 CPU + reSID WASM engine (flat RAM, no PSID) ---
  if (song.cheeseCutterFileData) {
    suppressNotes = true;
    try {
      const { CheeseCutterEngine } = await import('../cheesecut/CheeseCutterEngine');
      const cc = CheeseCutterEngine.getInstance();
      await cc.init();
      await cc.ready();

      const synthBusNode = getNativeAudioNode(toneEngine.synthBus as any);
      if (synthBusNode) cc.connectTo(synthBusNode);
      else if (cc.output) cc.output.connect(Tone.getContext().rawContext as AudioContext as unknown as AudioNode);
      registerWholeMixDubSend('native:CheeseCutterSynth', cc.output);

      // Read multiplier from store data
      const { useCheeseCutterStore } = await import('@stores/useCheeseCutterStore');
      const ccState = useCheeseCutterStore.getState();
      const mult = ccState.speedMultiplier || 1;

      const { ccPlaybackImage } = await import('../cheesecut/ccTrackerProjection');
      const image = ccPlaybackImage(song.cheeseCutterFileData);
      // Original F1/F3 start offsets (player.d initPlayOffset): pointer bytes before init, sequence row after.
      const start = ccState.takePlayStart();
      const offset = start
        ? (await import('../cheesecut/ccPlayOffset')).ccPlayOffsetWrites(new Uint8Array(image), ccState.version, start.trk, start.seq)
        : null;
      if (offset) {
        const mem = new Uint8Array(image);
        for (const w of offset.beforeInit) mem[w.addr] = w.value;
      }
      await cc.loadAndPlay(image, ccState.currentSubtune, mult);
      if (offset && offset.afterInit.length) {
        cc.writeBytes(offset.afterInit.map((w) => w.addr), offset.afterInit.map((w) => w.value));
      }

      // SID Hardware Output: CheeseCutterEngine follows it itself (followSIDHardware).

      console.log('[NativeEngineRouting] CheeseCutterEngine loaded & playing, multiplier:', mult);
    } catch (err) {
      console.error('[NativeEngineRouting] Failed to start CheeseCutterEngine:', err);
    }
  }

  // --- Symphonie Pro — parse file data and load directly into WASM engine ---
  if (song.symphonieFileData) {
    suppressNotes = true;
    try {
      const { SymphonieEngine } = await import('../symphonie/SymphonieEngine');
      const { parseSymphonieForPlayback } = await import('@/lib/import/formats/SymphonieProParser');
      const { getDevilboxAudioContext } = await import('@/utils/audio-context');

      const symphEngine = SymphonieEngine.getInstance();
      const ctx = getDevilboxAudioContext();

      // Parse the raw file data into playback format
      console.log('[NativeEngineRouting] Symphonie: parsing file data...');
      const playbackData = await parseSymphonieForPlayback(
        song.symphonieFileData,
        song.name || 'unknown.symmod'
      );
      console.log('[NativeEngineRouting] Symphonie: parsed OK —',
        playbackData.instruments.length, 'instruments,',
        playbackData.patterns.length, 'patterns,',
        playbackData.orderList.length, 'orders,',
        playbackData.numChannels, 'channels');

      // Load song into WASM engine (creates worklet + sends data)
      await symphEngine.loadSong(ctx, playbackData);
      const node = symphEngine.getNode();
      console.log('[NativeEngineRouting] Symphonie: loadSong complete, node=', !!node);

      // Connect worklet node to audio output
      if (node) {
        if (!isDJDeck) {
          const nativeInput = getNativeAudioNode(separationInputTone as any);
          if (nativeInput) {
            node.connect(nativeInput);
            routedNativeEngines.add('SymphonieSynth');
            registerWholeMixDubSend('native:SymphonieSynth', node);
            console.log('[NativeEngineRouting] Symphonie output → stereo separation');
          } else {
            node.connect(ctx.destination);
            routedNativeEngines.add('SymphonieSynth');
            registerWholeMixDubSend('native:SymphonieSynth', node);
            console.log('[NativeEngineRouting] Symphonie output → destination (fallback)');
          }
        } else {
          node.connect(ctx.destination);
          routedNativeEngines.add('SymphonieSynth');
        }
      }

      if (!muted) {
        // An engine this start made has not heard the mixer's mutes and solos yet. A DJ deck has its own.
        if (!isDJDeck) (await import('@stores/useMixerStore')).useMixerStore.getState().reapplyAllMutes();
        symphEngine.play();
        console.log('[NativeEngineRouting] SymphonieEngine playing');
      }
    } catch (err) {
      console.error('[NativeEngineRouting] Failed to start SymphonieEngine:', err);
    }
  }

  // --- SunVox song mode ---
  // SunVoxSynth (old black-box player): start sequencer, suppress notes
  // SunVoxModular (new modular editor): start sequencer for audio, but let replayer drive notes
  if (!muted) {
    // Old SunVoxSynth: keep original behavior (suppress notes, internal sequencer)
    const svSynthInsts = song.instruments.filter(
      i => i.synthType === 'SunVoxSynth' && isSunVoxSongPlayer(i.sunvox),
    );
    if (svSynthInsts.length > 0) {
      suppressNotes = true;
      for (const inst of svSynthInsts) {
        try {
          const svSynth = toneEngine.getInstrument(inst.id, inst);
          if (svSynth && 'triggerAttack' in svSynth) {
            (svSynth as import('@/types/synth').DevilboxSynth).triggerAttack?.(60);
          }
        } catch { /* ignored */ }
      }
    }

    // SunVoxModular: start the internal sequencer and suppress tracker note events.
    // The SunVox WASM sequencer drives all module playback internally — tracker note
    // events would conflict (noteOff from tracker silences notes started by sequencer).
    const svModularInsts = song.instruments.filter(
      i => i.synthType === 'SunVoxModular' && i.sunvox?.isSong === true,
    );
    if (svModularInsts.length > 0) {
      suppressNotes = true;
      // Only connect the FIRST instrument to the audio graph — all SunVoxModular
      // song-mode instances share the same WASM output GainNode. Connecting all N
      // would sum the same signal N times, causing clipping.
      toneEngine.getInstrument(svModularInsts[0].id, svModularInsts[0]);
      // Start sequencer on first instance (all share the same WASM handle)
      // Wait up to 10s for the shared song handle to load before starting playback.
      try {
        const firstSynth = toneEngine.getInstrument(svModularInsts[0].id, svModularInsts[0]);
        if (firstSynth && 'startSequencer' in firstSynth) {
          const synth = firstSynth as import('@/engine/sunvox-modular/SunVoxModularSynth').SunVoxModularSynth;
          await Promise.race([
            synth.startSequencer(sunVoxPositionToLine(startPosition?.songPos ?? 0, startPosition?.row ?? 0, song)),
            new Promise<void>(resolve => setTimeout(resolve, 10000)),
          ]);
          console.log('[NativeEngineRouting] SunVox modular sequencer started');
        }
      } catch { /* ignored */ }
    }
  }

  // --- Route native engine outputs through the stereo separation chain ---
  // In DJ mode, DeckEngine.loadSong() handles routing.
  if (!isDJDeck) {
    for (const inst of song.instruments) {
      if (ROUTABLE_SYNTH_TYPES.has(inst.synthType) && !routedNativeEngines.has(inst.synthType)) {
        const nativeInput = getNativeAudioNode(separationInputTone as any);
        if (nativeInput) {
          toneEngine.rerouteNativeEngine(inst.synthType, nativeInput);
          routedNativeEngines.add(inst.synthType);
          if (inst.synthType === 'SunVoxSynth' || inst.synthType === 'SunVoxModular') {
            registerWholeMixDubSend(`native:${inst.synthType}`, toneEngine.getNativeEngineOutput(inst.synthType));
          }
        }
      }
    }
  }

  return { suppressNotes, c64SidEngine, sf2Engine, hivelyEngine, uadeEngine, musicLineEngine, klysEngine };
}

// ---------------------------------------------------------------------------
// Promise that resolves when all async engine stops from the last stopNativeEngines() complete.
// startNativeEngines() awaits this to prevent race conditions during rapid song switching.
let _pendingStopPromise: Promise<void> = Promise.resolve();

// Stop native engines (called from TrackerReplayer.stop())
// ---------------------------------------------------------------------------

export function stopNativeEngines(
  song: TrackerSong | null,
  routedNativeEngines: Set<string>,
  c64SidEngine: C64SIDEngine | null,
): C64SIDEngine | null {
  // The next song's engine reports its own isolation capability.
  try { getActiveDubBus()?.setEngineIsolation(null); } catch { /* ok */ }
  // A native engine's registration goes with its transport; the loaded song's
  // module engine stays registered across stop (registerLoadedSongEngine).
  if (getPlayingIsolationEngine() !== _loadedSongEngine) setPlayingIsolationEngine(null);
  // Save running keys before clearing (needed for async engine stop below)
  const wasRunning = new Set(_runningEngineKeys);
  _lastEngineRow = null;
  // Clear the running engine guard so next play() can start fresh
  _runningEngineKeys.clear();
  // The tracker pitch slider stops driving them (and the synth-bus resampler takes the pitch back).
  for (const key of wasRunning) unregisterPitchEngine(key);


  // The stopped engines' position callbacks go with them.
  releaseEngineSubscriptions();
  // Clear WASM position tracking (synchronous — async import caused race with startNativeEngines)
  useWasmPositionStore.getState().clear();

  // Stop silence detectors
  for (const [, detector] of activeSilenceDetectors) {
    detector.dispose();
  }
  activeSilenceDetectors.clear();

  // Stop routed native engines via ToneEngine
  if (routedNativeEngines.size > 0) {
    const toneEngine = getToneEngine();
    for (const st of routedNativeEngines) {
      try { toneEngine.stopNativeEngine(st); } catch { /* ignored */ }
      unregisterWholeMixDubSend(`native:${st}`);
      // A direct-routed engine's dub tap and dry gain were just torn down, and
      // only the routing block in `startNativeEngines` builds them again - but
      // that block is skipped for a key still in the set. Play after Stop (no
      // song reload in between: the MusicLine replay path, or any caller that
      // only calls play()) therefore left the engine out of the dub bus for
      // good, so every return-processor toggle (Wide, Wobble, Ring ...) had
      // nothing to act on while the master-side knobs still worked.
      if (WASM_ENGINES.some((d) => d.synthType === st && d.needsDirectRouting)) routedNativeEngines.delete(st);
    }
  }

  // Collect async stop promises so startNativeEngines can await them
  const asyncStops: Promise<void>[] = [];

  // Stop ALL WASM engines that were running — not just ones matching the current song.
  // The current song may have already been replaced by a new load, so shouldActivate()
  // would miss the previous engine. Use wasRunning to stop everything that was started.
  for (const desc of WASM_ENGINES) {
    // Try synchronous stop first (fast path)
    const ref = tryResolveSync(desc);
    if (ref) {
        try {
          if (ref.hasInstance()) {
            const inst = ref.getInstance();
            inst.stop();
            unregisterWholeMixDubSend(`native:${desc.synthType}`);
            muteOutputForStop((inst as unknown as { output?: GainNode }).output);
        }
      } catch { /* ignored */ }
    }
    // If not synchronously resolvable but was started this session, stop via
    // cached dynamic resolver. This handles TFMXModule and other dynamicResolver engines.
    if (!ref && desc.dynamicResolver && wasRunning.has(desc.key)) {
      asyncStops.push(desc.dynamicResolver().then(cls => {
        try {
          if (cls.hasInstance()) cls.getInstance().stop();
          unregisterWholeMixDubSend(`native:${desc.synthType}`);
        } catch { /* ignored */ }
      }).catch(() => {}));
    }
  }

  // Force-stop UADEEngine regardless of song state — generic UADE files
  // (unrecognized extensions) activate UADEEngine but aren't tracked in WASM_ENGINES.
  asyncStops.push(import('../uade/UADEEngine').then(({ UADEEngine: UE }) => {
    if (UE.hasInstance()) {
      const inst = UE.getInstance();
      inst.stop();
      unregisterPlayingEngine(inst);
      muteOutputForStop(inst.output);
    }
  }).catch(() => {}));

  // Force-stop LibopenmptEngine — not in WASM_ENGINES but manages its own worklet
  asyncStops.push(import('../libopenmpt/LibopenmptEngine').then(({ LibopenmptEngine: LE }) => {
    if (LE.hasInstance()) {
      LE.getInstance().stop();
    }
  }).catch(() => {}));

  // Stop SymphonieEngine if active
  if (song?.symphonieFileData) {
    asyncStops.push(import('../symphonie/SymphonieEngine').then(({ SymphonieEngine }) => {
      if (SymphonieEngine.hasInstance()) {
        const engine = SymphonieEngine.getInstance();
        engine.stop();
        unregisterWholeMixDubSend('native:SymphonieSynth');
        const node = engine.getNode();
        if (node) { try { node.disconnect(); } catch { /* ignored */ } }
      }
    }).catch(() => {}));
  }

  // Stop SunVox song-mode instances
  if (song) {
    const toneEngine = getToneEngine();
    const sunvoxSongInsts = song.instruments.filter(
      i => (i.synthType === 'SunVoxSynth' && isSunVoxSongPlayer(i.sunvox)) || (i.synthType === 'SunVoxModular' && i.sunvox?.isSong === true),
    );
    for (const inst of sunvoxSongInsts) {
      try {
        const svSynth = toneEngine.getInstrument(inst.id, inst);
        if (svSynth && 'stopSequencer' in svSynth) {
          (svSynth as import('@/engine/sunvox-modular/SunVoxModularSynth').SunVoxModularSynth).stopSequencer();
        } else if (svSynth && 'triggerRelease' in svSynth) {
          (svSynth as import('@/types/synth').DevilboxSynth).triggerRelease?.();
        }
      } catch { /* ignored */ }
    }
    // NOTE: Do NOT call resetSharedSunVoxHandle() here — stopNativeEngines() runs
    // on every stop/play cycle, not just when loading a new song. Destroying the
    // handle here makes the song unplayable on resume. The worklet's loadSong
    // handler already stops playback and clears stale state before loading new data.
  }

  // Stop CheeseCutterEngine if active (singleton — always check, song may already be null)
  asyncStops.push(import('../cheesecut/CheeseCutterEngine').then(({ CheeseCutterEngine }) => {
    if (CheeseCutterEngine.hasInstance()) {
      const engine = CheeseCutterEngine.getInstance();
      engine.stop();
      unregisterWholeMixDubSend('native:CheeseCutterSynth');
      const node = engine.output;
      if (node) { try { node.disconnect(); } catch { /* ignored */ } }
    }
  }).catch(() => {}));

  // Store pending stop promise so startNativeEngines() can await it
  _pendingStopPromise = Promise.allSettled(asyncStops).then(() => {});

  // Stop C64SIDEngine (instance-based)
  if (c64SidEngine) {
    stopC64SidEngine(c64SidEngine);
    return null;
  }

  return c64SidEngine;
}

/** Stop and dispose one C64 SID engine. SID engines are made per start, not singletons:
 *  only their holder can stop them, so a holder that drops one must call this. */
export function stopC64SidEngine(c64SidEngine: C64SIDEngine): void {
  unregisterPlayingEngine(c64SidEngine);
  try {
    c64SidEngine.stop();
    c64SidEngine.dispose();
    // Disable SID mode on the dub bus when SID engine stops
    try {
      import('@hooks/drumpad/useMIDIPadRouting').then(({ getDrumPadEngine }) => {
        const dpEngine = getDrumPadEngine();
        dpEngine?.getDubBus?.()?.disableSIDMode();
      }).catch(() => {});
    } catch { /* ok */ }
  } catch (err) {
    console.warn('[NativeEngineRouting] Error stopping C64SIDEngine:', err);
  }
  if (_activeC64SidEngine === c64SidEngine) _activeC64SidEngine = null;
}

// ---------------------------------------------------------------------------
// Pause native engines (called from TrackerReplayer.pause())
// ---------------------------------------------------------------------------

/**
 * `forScratch`: the caller resumes right after (tracker scratch). An engine that cannot be resumed is then left
 * alone: stopping it tears the song down and resumeNativeEngines never brings it back (classic UADE went silent
 * after a backward scratch, 2026-12-09). The scratch holds those by rate, and UADE by its own pause.
 */
export function pauseNativeEngines(routedNativeEngines: Set<string>, forScratch = false): void {
  if (routedNativeEngines.size === 0) return;
  const toneEngine = getToneEngine();

  for (const st of routedNativeEngines) {
    const desc = WASM_ENGINES.find(e => e.synthType === st);
    if (forScratch && !(desc?.supportsPause && desc.supportsResume)) continue;
    if (!desc) {
      // Not a registered WASM engine (e.g., UADESynth) - use generic stop
      try { toneEngine.stopNativeEngine(st); } catch { /* ignored */ }
      continue;
    }

    if (desc.supportsPause) {
      const ref = tryResolveSync(desc);
      if (ref) {
        try { if (ref.hasInstance()) ref.getInstance().pause(); } catch { /* ignored */ }
      } else {
        resolveEngine(desc).then(cls => {
          if (cls.hasInstance()) cls.getInstance().pause();
        }).catch(() => {});
      }
    } else {
      try { toneEngine.stopNativeEngine(st); } catch { /* ignored */ }
    }
  }
}

// ---------------------------------------------------------------------------
// Resume native engines (called from TrackerReplayer.resume())
// ---------------------------------------------------------------------------

export function resumeNativeEngines(
  routedNativeEngines: Set<string>,
  muted: boolean,
): void {
  if (muted) return;

  for (const desc of WASM_ENGINES) {
    if (!desc.supportsResume) continue;
    if (!routedNativeEngines.has(desc.synthType)) continue;

    const ref = tryResolveSync(desc);
    if (ref) {
      try {
        if (ref.hasInstance()) {
          const inst = ref.getInstance();
          // Restore gain muted by stopNativeEngines
          const output = (inst as unknown as { output?: { gain?: AudioParam } }).output;
          if (output?.gain) {
            try { output.gain.cancelScheduledValues(0); output.gain.setValueAtTime(1, 0); } catch { /* best effort */ }
          }
          inst.play();
        }
      } catch { /* ignored */ }
    } else {
      resolveEngine(desc).then(cls => {
        if (cls.hasInstance()) {
          const inst = cls.getInstance();
          const output = (inst as unknown as { output?: { gain?: AudioParam } }).output;
          if (output?.gain) {
            try { output.gain.cancelScheduledValues(0); output.gain.setValueAtTime(1, 0); } catch { /* best effort */ }
          }
          inst.play();
        }
      }).catch(() => {});
    }
  }
}

// ---------------------------------------------------------------------------
// Restore native engine routing (called from loadSong/dispose)
// ---------------------------------------------------------------------------

export function restoreNativeRouting(routedNativeEngines: Set<string>): void {
  if (routedNativeEngines.size > 0) {
    const toneEngine = getToneEngine();
    for (const key of routedNativeEngines) {
      toneEngine.restoreNativeEngineRouting(key);
    }
    routedNativeEngines.clear();
  }
}

// ---------------------------------------------------------------------------
// Pre-initialize MusicLine WASM (called from loadSong)
// ---------------------------------------------------------------------------

export function preInitMusicLine(musiclineFileData: Uint8Array): void {
  void (async () => {
    try {
      const mlEngine = MusicLineEngine.getInstance();
      await mlEngine.ready();
      await mlEngine.loadSong(musiclineFileData.slice(0));
    } catch (err) {
      console.warn('[NativeEngineRouting] ML WASM pre-init failed:', err);
    }
  })();
}
