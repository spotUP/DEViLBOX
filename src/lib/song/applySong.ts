/**
 * applySong - THE way a whole song enters the app.
 *
 * Every full song load (module import, project load, restore, tab, sync, tour,
 * MCP) goes through here; loaders differ only in how they PARSE. The song
 * used to be applied by hand in each loader, and each copy forgot something:
 * importTrackerModule's libopenmpt fallback never set the editor mode, so a
 * MOD dragged in after an AHX opened the AHX editor (2026-09-29; audit in
 * thoughts/shared/research/2026-09-29_load-save-export-paths.md).
 *
 * Keeps the user's master FX chain (a performance setup, not part of a song);
 * resets everything per song - transport, automation, instruments, the mixer,
 * undo history (owner decisions, plan 2026-09-29-single-load-save-path).
 */
import type { InstrumentConfig } from '@/types/instrument';
import type { Pattern } from '@/types';
import { instrumentChannelUsage, instrumentNoteUsage } from './instrumentChannelUsage';
import { useTrackerStore } from '@/stores/useTrackerStore';
import { useFormatStore } from '@/stores/useFormatStore';
import { useMixerStore } from '@stores/useMixerStore';
import { useSongLoadStore } from '@/stores/useSongLoadStore';
import { useInstrumentStore } from '@/stores/useInstrumentStore';
import { useTransportStore } from '@/stores/useTransportStore';
import { TICKS_PER_QUARTER } from '@/lib/dub/musicalClock';
import { useProjectStore } from '@/stores/useProjectStore';
import { useAutomationStore } from '@/stores/useAutomationStore';
import { useClipLauncherStore } from '@/stores/useClipLauncherStore';
import { useHistoryStore } from '@/stores/useHistoryStore';
import { dropPreviousSongChain, restoreSongChain } from '@/stores/useAutoFxStore';
import { useEditorStore } from '@/stores/useEditorStore';
import { useDrumPadStore } from '@/stores/useDrumPadStore';
import { useDubStore } from '@/stores/useDubStore';
import { useEnhanceAllSamplesStore } from '@/lib/audio/enhanceAllSamples';
import { ensureBusIsFed } from '@/lib/dub/seedSendOnEnable';
import { getToneEngine } from '@/engine/ToneEngine';
import { liveEngines } from '@/engine/wasm/WASMSingletonBase';
import type { TrackerSong } from '@/engine/TrackerReplayer';
import { routesThroughLibopenmpt, warmLibopenmptPlayback } from '@/engine/libopenmpt/warmLibopenmptPlayback';
import type { PadSetup } from '@/lib/automation/padLanes';
import type { AutomationCurve } from '@typedefs/automation';
import type { EffectConfig } from '@typedefs/instrument';
import type { MixerSnapshot } from '@stores/useMixerStore';
import type { DubBusSettings } from '@/types/dub';
import { repairStoredDubBusVoicing } from '@/types/dub';
import { migrateDubLaneEvents } from './migrateDubLaneEvents';
import { upgradeFurnaceEffectNotation } from '@/lib/import/furnaceEditorCells';
import { songUsesAmigaPeriods } from '@/lib/amiga/periodNotes';
import { songTypingOctave } from './songTypingOctave';
import { liveSongFormat } from './liveSong';
import { orderSubsongsOf } from '@/lib/tracker/orderWalk';
import { fillEffectColumnsFromData } from '@/lib/import/formats/cellEffectSlots';
import { baselineOf, cellIsEdited, extraBaselineOf, markInstrumentEdited, setGridBaseline, setLoadedOrder, setRestoredEditsPending, type GridBaseline } from './gridBaseline';

type FormatState = ReturnType<typeof useFormatStore.getState>;

/** The editor-mode / native-engine fields of a song (what applyEditorMode reads). */
export type SongEngineData = Parameters<FormatState['applyEditorMode']>[0];

/** Where a song came from - for logs and the few source-specific choices. */
export type SongSource = 'import' | 'project' | 'recovery' | 'revision' | 'tab' | 'sync' | 'tour' | 'mcp';

export interface SongToApply {
  instruments: InstrumentConfig[];
  patterns: Pattern[];
  /** Pattern order; empty keeps the store's default single-entry order. */
  order: number[];
  bpm: number;
  speed: number;
  metadata: { name: string; author?: string; description?: string; info?: import('@/types/project').SongInfo };
  /** The original module bytes/format for re-export, or null. */
  originalModuleData: Parameters<FormatState['setOriginalModuleData']>[0] | null;
  /**
   * The WHOLE song's editor-mode and native-engine fields - never a
   * hand-picked subset, so a field is never dropped on the way to the engine.
   */
  engine: SongEngineData;
  /** What a saved project carries beyond the song itself (none for an imported module). */
  extras?: ProjectExtras;
  /**
   * Preload the song's synth instruments now (default). AdPlug passes false:
   * its OPL3 synth is created on demand at play, and creating it during the
   * drop makes an audible transient.
   */
  preload?: boolean;
  /**
   * The grid as the decoder produced it (gridBaseline.ts), when it differs from
   * `patterns` (a saved song carries edits). Omitted: `patterns` is the decoder's
   * grid. null: unknown (saved before baselines existed).
   */
  gridBaseline?: GridBaseline | null;
  /** Hashes of the further note columns beside gridBaseline; null/omitted with a gridBaseline: unknown (older save). */
  gridBaselineExtra?: GridBaseline | null;
  /** The order the stored module holds, saved with a project; missing = unknown. */
  loadedOrder?: number[];
  /** The instruments hold edits the module bytes do not (gridBaseline.ts instrumentIsEdited). */
  instrumentsEdited?: boolean;
  /** Decoded again from the stored module: the engine plays those bytes, so its first start sends the edited cells again. */
  restoredEditsPending?: boolean;
}

/** A saved project's state beyond the song (see savedSong.ts). */
export interface ProjectExtras {
  automation?: AutomationCurve[];
  /** What the song's pad lanes play; the user's own pad slots stay as they are. */
  padSetup?: PadSetup;
  /** A project restores its own master chain; an import keeps the user's. */
  masterEffects?: EffectConfig[];
  /** The chain's preset make-up gain, dB: restored with the chain it was measured for. */
  masterGainCompensationDb?: number;
  grooveTemplateId?: string;
  linearPeriods?: boolean;
  /** Instrument ids replaced with synths for hybrid playback. */
  replacedInstruments?: number[];
  mixer?: MixerSnapshot;
  dubBus?: Partial<DubBusSettings>;
  autoDub?: { enabled: boolean; persona: string; intensity: number; moveBlacklist?: string[] };
  performanceJournal?: unknown;
  /** Clip launcher scenes; absent: one scene per pattern. */
  launcherScenes?: unknown;
}

/** Restore the dub bus settings and Auto Dub state a project or a share link carries; absent fields leave the stores alone. */
export function applyDubExtras(x: Pick<ProjectExtras, 'dubBus' | 'autoDub'>): void {
  if (x.dubBus) {
    const incoming = { ...useDrumPadStore.getState().dubBus, ...(x.dubBus as Partial<DubBusSettings>) };
    useDrumPadStore.getState().setDubBus(repairStoredDubBusVoicing(incoming) as never);
  }
  if (x.autoDub) {
    const dub = useDubStore.getState();
    dub.setAutoDubPersona(x.autoDub.persona as never);
    dub.setAutoDubIntensity(x.autoDub.intensity);
    dub.setAutoDubMoveBlacklist(x.autoDub.moveBlacklist ?? []);
    dub.setAutoDubEnabled(x.autoDub.enabled);
  }
}

/** Restore a project's state beyond the song, after the song is in place. */
async function applyProjectExtras(x: ProjectExtras, source: SongSource): Promise<void> {
  if (x.linearPeriods != null) useEditorStore.getState().setLinearPeriods(x.linearPeriods);
  if (x.masterEffects) restoreSongChain(x.masterEffects, x.masterGainCompensationDb, source === 'recovery');
  useTransportStore.getState().setGrooveTemplate(x.grooveTemplateId || 'straight');
  if (x.mixer) useMixerStore.getState().loadMixerState(x.mixer);
  // setDubBus merges over defaults, so an older file missing newer fields loads.
  //
  // A project saved while the bus's return was closed comes back as a bus that
  // cannot be heard — the same wreckage the localStorage boot path sees, and it
  // would overwrite the repair made there. The return is the wet bus's only
  // route to the speakers, so a closed one in a file is damage, not a mix:
  // repair the tail on the way in. Judged on the state the file WOULD produce,
  // not on the fields the file happens to carry.
  applyDubExtras(x);
  // The performer's notes - commentary only, never a replay source.
  try {
    const [{ loadPerformanceJournal }, { parseJournal }] = await Promise.all([
      import('@/engine/dub/performanceJournalBridge'),
      import('@/lib/dub/performanceJournal'),
    ]);
    loadPerformanceJournal(parseJournal(x.performanceJournal as never));
  } catch (err) {
    console.warn('[applySong] performance journal could not be restored:', err);
  }
  void useInstrumentStore.getState().autoBakeInstruments();
  if (x.replacedInstruments?.length) {
    const ids = x.replacedInstruments;
    setTimeout(() => {
      void import('@/engine/TrackerReplayer').then(({ getTrackerReplayer }) => {
        try { getTrackerReplayer().restoreReplacedInstruments(ids); }
        catch (e) { console.warn('[applySong] Failed to restore replaced instruments:', e); }
      });
    }, 500);
  }
}

/** Hand a GoatTracker song to the GTUltra store: loaded now if its engine is up, else when the engine started here comes up. */
async function fillGTUltraStore(bytes: Uint8Array, name: string): Promise<void> {
  const { useGTUltraStore } = await import('@/stores/useGTUltraStore');
  const gt = useGTUltraStore.getState();
  if (gt.engine) {
    gt.engine.loadSong(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer);
    // loadSong triggers onSongLoaded -> refreshSongInfo, which refreshes orders / patterns / instruments / tables.
  } else {
    gt.setPendingSongData(new Uint8Array(bytes));
  }
  gt.setSongName(name);
  // The engine lives as long as the song, not as long as GTUltraView: Grid, Piano Roll and
  // Matrix unmount the view and must keep the song playing. The tracker store mirrors the song.
  const { startGTUltraEngine } = await import('@/engine/gtultra/startGTUltraEngine');
  const { installGTTrackerProjection } = await import('@/engine/gtultra/gtTrackerProjection');
  installGTTrackerProjection();
  void startGTUltraEngine();
}

/** A song that is not GoatTracker ends the GoatTracker song's engine, unless its instruments play through it. */
async function releaseGTUltraEngine(song: SongToApply): Promise<void> {
  if (song.instruments.some((i) => i.synthType === 'GTUltraSynth')) return;
  const { useGTUltraStore } = await import('@/stores/useGTUltraStore');
  if (!useGTUltraStore.getState().engine) return;
  (await import('@/engine/gtultra/startGTUltraEngine')).stopGTUltraEngine();
}

/** Replace the current song with `song`. */
export async function applySong(song: SongToApply, source: SongSource): Promise<void> {
  const engine = getToneEngine();
  // Only an opener (openSong / openSavedSong, inside withSongLoad) applies a
  // song, and it has already unloaded the outgoing one.

  // Per-song state. The dub sends are fader positions for one song, written
  // back from the audio graph - a new song inherited the last one's moves
  // (2026-09-22, jennipha.ahx opening the Dub Deck at 45 / 25 / 43 / 25 %).
  // The rest of the mixer goes neutral with them; a song's own mixer data loads over it below.
  // Another tune of the open file is the same song: its mixer stays.
  if (!useSongLoadStore.getState().sameSong) {
    useMixerStore.getState().resetDubSends();
    useMixerStore.getState().resetDubRoles();
    useMixerStore.getState().resetChannelStrips();
    useMixerStore.getState().resetInsertEffects();
  }
  useAutomationStore.getState().reset();
  useTransportStore.getState().reset();
  useInstrumentStore.getState().reset();
  useEnhanceAllSamplesStore.getState().resetForNewSong();
  engine.disposeAllInstruments();
  if (liveEngines.size > 0) {
    const { releaseSongEngines } = await import('@/engine/replayer/NativeEngineRouting');
    await releaseSongEngines(song.engine as Partial<TrackerSong>);
  }

  // A project's automation, and its old dubLane.events[] converted to curves
  // (one-time) - BEFORE the patterns enter the store, which freezes them.
  if (song.extras?.automation?.length) useAutomationStore.getState().loadCurves(song.extras.automation);
  if (song.extras?.padSetup) useAutomationStore.getState().setPadSetup(song.extras.padSetup);
  if (song.extras) {
    for (const p of song.patterns) migrateDubLaneEvents(p as Parameters<typeof migrateDubLaneEvents>[0]);
  }

  // A Furnace song saved before its cells held Furnace effect codes: re-read them from the native rows.
  if (song.engine.furnaceNative) upgradeFurnaceEffectNotation(song.patterns, song.order, song.engine.furnaceNative);
  // A channel without an imported effect column count shows the columns its rows use (1 when its format stores one command).
  fillEffectColumnsFromData(song.patterns);

  // The outgoing song's module leaves the edit bridge before this song's patterns reach the store: held, it took
  // their structure sync and was reshaped to the new song (row 1191). An import whose parse adopted this song keeps it.
  (await import('@engine/libopenmpt/OpenMPTEditBridge')).releaseUnlessOwns(song.engine.libopenmptFileData);
  const tracker = useTrackerStore.getState();
  useInstrumentStore.getState().loadInstruments(song.instruments, { skipPreload: true, sourceSong: song.metadata.name });
  // loadInstruments writes the store in a queued microtask; patterns go in
  // after it, so nothing that reacts to new patterns (the playback effect)
  // sees the previous song's - or no - instruments.
  await new Promise<void>((resolve) => queueMicrotask(resolve));
  // An order entry must name a pattern of this song. A saved session can hold one that does not
  // (a subsong switch once wrote the tune index as a pattern index); playing it freezes the
  // transport, so such entries are dropped here, where every load path enters.
  const order = song.order.filter((p) => Number.isInteger(p) && p >= 0 && p < song.patterns.length);
  if (order.length < song.order.length) {
    console.warn(`[applySong] dropped ${song.order.length - order.length} order entries that name no pattern (${song.patterns.length} patterns)`);
  }
  // Order-list subsongs (OpenMPT GetLength): set before the patterns land, so an analysis the
  // new patterns start never reads the previous song's subsong start.
  // The layout goes with them: the readers of the new patterns take the effect numbers from it (flowRules.ts).
  const layout = (song.engine as Partial<TrackerSong>).uadePatternLayout ?? null;
  useFormatStore.setState({ uadePatternLayout: layout, orderSubsongs: orderSubsongsOf(song.patterns, order, 0, layout) });
  // Patterns and order in one store update: a split update let the OpenMPT structure sync write
  // the previous song's order into the freshly adopted module and mark an unedited song edited.
  tracker.loadPatterns(song.patterns, order);
  // After the patterns: stored scenes are fitted to the song's patterns and channels.
  useClipLauncherStore.getState().loadScenes(song.extras?.launcherScenes);
  if (song.gridBaseline === undefined) {
    setGridBaseline(baselineOf(song.patterns), extraBaselineOf(song.patterns));
    if (order.length > 0) setLoadedOrder(order);
  } else {
    setGridBaseline(song.gridBaseline, song.gridBaselineExtra ?? null);
    if (song.loadedOrder) setLoadedOrder(song.loadedOrder);
    if (song.restoredEditsPending) setRestoredEditsPending(true);
  }
  // The stored module is the loaded one: Play writes the restored instrument edits into it.
  if (song.instrumentsEdited) markInstrumentEdited();
  tracker.setCurrentPattern(0);

  const format = useFormatStore.getState();
  format.setOriginalModuleData(song.originalModuleData);
  format.applyEditorMode({ ...song.engine, sourceFormat: song.patterns[0]?.importMetadata?.sourceFormat as string | undefined });
  // The keyboard opens where the song's own samples play, and pitches them by the song's rule from the first key:
  // the replayer sets the same flag only on Play, so a key before Play took the previous song's rule.
  const songFormat = liveSongFormat();
  const { uadePatternLayout, uadeVariableLayout, sourceFileName } = useFormatStore.getState();
  // GoatTracker shares .sng with an Amiga player and carries no format of its own: its name must not decide.
  const openedAs = song.engine.goatTrackerData ? null : sourceFileName;
  useEditorStore.getState().setCurrentOctave(
    songTypingOctave(songFormat, song.patterns, song.instruments, uadePatternLayout ?? uadeVariableLayout, openedAs));
  engine.amigaPeriodSong = songUsesAmigaPeriods(songFormat);
  engine.linearPeriodSong = song.engine.linearPeriods ?? songFormat === 'XM';
  // GoatTracker's engine holds its own song: the GTUltra store is filled from
  // the applied song's bytes (a file open, a restore, a tab and a sync all
  // arrive here), never written beside it by an opener.
  if (song.engine.goatTrackerData) await fillGTUltraStore(song.engine.goatTrackerData, song.metadata.name);
  else await releaseGTUltraEngine(song);
  // Klystrack: the tracker store mirrors klysNative, so Grid, Piano Roll and Matrix show the real song.
  if (song.engine.klysNative) (await import('@/engine/klystrack/klysTrackerProjection')).installKlysTrackerProjection();
  // ProTrekkr: the 303 units' steps show as grid channels after the song's tracks.
  if (useFormatStore.getState().protrekkrFileData) (await import('@/engine/protrekkr/protrekkr303Projection')).installPtk303Projection();

  const transport = useTransportStore.getState();
  useTransportStore.setState({ beatTicks: TICKS_PER_QUARTER }); // measured anew in this song
  transport.setBPM(song.bpm);
  useFormatStore.setState({ libopenmptStartBpm: useTransportStore.getState().bpm }); // as the transport clamped it
  transport.setSpeed(song.speed);
  useProjectStore.getState().setMetadata({
    name: song.metadata.name,
    author: song.metadata.author ?? '',
    description: song.metadata.description ?? '',
    // Replaced, never merged: an imported module or an older .dbx clears the previous song's details.
    info: song.metadata.info,
  });

  if (!song.extras?.masterEffects) dropPreviousSongChain();
  if (song.extras) await applyProjectExtras(song.extras, source);

  // Undoing into the previous song is not meaningful.
  useHistoryStore.getState().clearHistory();

  // The libopenmpt path's one-time costs (soundlib WASM, worklet, chunks, the
  // first module build) at open, not inside the first play() where they
  // delayed row 1 by ~500 ms and stuttered its first notes.
  if (routesThroughLibopenmpt(song.engine)) void warmLibopenmptPlayback(song.engine);
  await adoptStoredLibopenmptModule(song, source);
  // Furnace previews an instrument on the song's chip with the song's flags and mix: keyboard notes
  // (setSongChannel) need that chip from open on, not only after the first Play.
  const furnaceNative = song.engine.furnaceNative;
  if (furnaceNative) {
    void import('@engine/furnace-dispatch/FurnaceDispatchEngine')
      .then(({ FurnaceDispatchEngine }) => FurnaceDispatchEngine.getInstance().prepareSongChips(furnaceNative, true))
      .catch((err) => console.warn('[applySong] Furnace song chips not prepared:', err));
  }

  if (song.preload !== false && song.instruments.some((i) => i.synthType && i.synthType !== 'Synth')) {
    await engine.preloadInstruments(song.instruments, instrumentChannelUsage(song.patterns), instrumentNoteUsage(song.patterns));
  }
  // The song's starting sends, decided once, after the song's own mixer has
  // loaded (a send the file set is kept). Closing every send above starves a
  // bus that is still on, and the deck gates every `needsSend` move on an
  // audible send, so: Auto Dub running across the load (a reload restores the
  // song after it started) gets its role levels on every closed channel;
  // otherwise an enabled bus gets one channel so its moves are not dead.
  let autoDubRunning = false;
  try {
    autoDubRunning = (await import('@/engine/dub/AutoDub')).isAutoDubRunning();
  } catch { /* Auto Dub not loaded */ }
  if (autoDubRunning) (await import('@/lib/dub/seedAutoDubSends')).seedAutoDubSends();
  else ensureBusIsFed(useDrumPadStore.getState().dubBus.enabled);

  console.log(`[applySong] ${source}: "${song.metadata.name}" - ${song.patterns.length} patterns, ${song.instruments.length} instruments, editor ${useFormatStore.getState().editorMode}`);
}

/**
 * Only the importers (parseWithOpenMPT, adoptOpenMPTModule after the native MOD/XM parsers) activated the OpenMPT edit
 * bridge. A song that reached the store any other way (session restore, project, revision, tab, sync) kept
 * libopenmptFileData with the bridge off: TrackerReplayer.loadSong reset it, cell edits never reached the module and
 * every play loaded the original bytes (2026-12-05, notes deleted from a MOD kept playing). Adopt the stored bytes here,
 * where every load path enters, and write the patterns the save holds edits in (all of them without a baseline).
 */
async function adoptStoredLibopenmptModule(song: SongToApply, source: SongSource): Promise<void> {
  const data = song.engine.libopenmptFileData;
  if (!data || source === 'import') return;
  const { adoptOpenMPTModule } = await import('@/lib/import/wasm/OpenMPTConverter');
  await rereadXmBodies(data);
  const patterns = useTrackerStore.getState().patterns;
  if (!(await adoptOpenMPTModule({ format: liveSongFormat(), libopenmptFileData: data, patterns }))) return;
  const bridge = await import('@engine/libopenmpt/OpenMPTEditBridge');
  const baseline = song.gridBaseline ?? null;
  const extra = song.gridBaselineExtra ?? null;
  await Promise.all(patterns.map((p, pi) => {
    let flat = 0;
    const edited = !baseline?.[pi] || p.channels.some((ch) => ch.rows.some((cell) => {
      const i = flat++;
      return cellIsEdited(cell, baseline[pi][i], extra?.[pi]?.[i], !!extra);
    }));
    return edited ? bridge.syncFullPattern(pi, p.channels) : undefined;
  }));
  await bridge.syncEnhancedSamples(song.instruments);
  await bridge.adoptInstrumentEdits(useInstrumentStore.getState().instruments, data);
}

/**
 * Songs saved before 2026-12-26 hold envelopes, vibrato and fadeout the XM reader took from wrong file
 * offsets. Their module bytes hold the right ones, so those instruments are read again, once.
 */
async function rereadXmBodies(data: ArrayBuffer): Promise<void> {
  const stale = (inst: InstrumentConfig): boolean => inst.metadata?.importedFrom === 'XM' && !inst.metadata.xmBodyRead;
  if (!useInstrumentStore.getState().instruments.some(stale)) return;
  const { readXmInstrumentBodies } = await import('@/lib/import/formats/xmInstrumentBody');
  const bodies = readXmInstrumentBodies(data);
  useInstrumentStore.setState((state) => {
    for (const inst of state.instruments) {
      const body = bodies.get(inst.id);
      if (!body || !stale(inst)) continue;
      const meta = inst.metadata!;
      meta.originalEnvelope = body.volumeEnvelope;
      meta.panningEnvelope = body.panningEnvelope;
      meta.autoVibrato = body.autoVibrato;
      meta.fadeout = body.fadeout;
      meta.sampleMap = body.sampleMap;
      if (meta.modPlayback) meta.modPlayback.fadeout = body.fadeout;
      meta.xmBodyRead = true;
    }
  });
}

