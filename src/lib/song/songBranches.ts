/**
 * songBranches - the branch bodies behind openSong (U4.1).
 *
 * What openSong's `route` calls once a file is acquired and classified: the
 * module import (importTrackerModule / importModuleFile, UADE, libopenmpt and
 * every native parser through parseModuleToSong), SunVox, V2M, AdPlug,
 * GoatTracker, MIDI and the .dbx project. Nothing else imports this file but
 * openSong (the guard, src/engine/__tests__/oneOpenPath.contract.test.ts,
 * names it as part of the openSong owner); every opener goes through openSong.
 */


import { songNameFromFilename } from '@lib/import/songNameFromFilename';
import { withSongLoad } from '@/lib/song/songLifecycle';
import { setSongLoadPhase, useSongLoadStore, throwIfSongLoadCancelled } from '@/stores/useSongLoadStore';
import type { InstrumentConfig } from '@/types/instrument';
import type { Pattern } from '@/types';
import type { TD3File } from '@lib/import/TD3PatternLoader';
import { useTrackerStore } from '@/stores/useTrackerStore';
import { useFormatStore, type FormatStore } from '@/stores/useFormatStore';
import type { TrackerSong } from '@/engine/TrackerReplayer';
import { useInstrumentStore, buildInstrumentConfig } from '@/stores/useInstrumentStore';
import { useTransportStore } from '@/stores/useTransportStore';
import { useUIStore } from '@/stores/useUIStore';
import { getToneEngine } from '@/engine/ToneEngine';
import { notify } from '@/stores/useNotificationStore';
import { detectFormat, detectFormatFromContent } from '@/lib/import/FormatRegistry';
import type { ModuleInfo } from '@/lib/import/ModuleLoader';
import type { ImportOptions } from '@/components/dialogs/ImportModuleDialog';
import type { SunVoxSongMeta, SunVoxPatternData } from '@/engine/sunvox/SunVoxEngine';
import { checkModlandFile, isKnownSource } from '@/lib/modland/ModlandDetector';
import { suppressFormatChecks, restoreFormatChecks } from '@/lib/formatCompatibility';
import { useModlandContributionModal } from '@/stores/useModlandContributionModal';
import { parseSIDHeader } from '@/lib/sid/SIDHeaderParser';
import { computeSongDBHash, lookupSongDB } from '@/lib/songdb';

import { clearExplicitlySaved } from '@/lib/persistence/explicitSave';
import { applySong } from '@/lib/song/applySong';
import { parseSongFile, songFileToSong } from '@/lib/uprough/songFile';
import { emptyPattern } from '@/lib/import/formats/Sc68Parser';
import { nativeGridHasNotes } from '@/lib/import/uadeScanQuality';
import type { PreparedModule, PrepareHooks } from '@/lib/import/prepareModuleImport';
import { isSongFormat, type FileLoadOptions, type FileLoadResult } from '@/lib/file/UnifiedFileLoader';
import { uadeSubsongsFallback } from '@/lib/tracker/subsongSwitch';

async function stopActivePlaybackForIncomingSong(
  engine: ReturnType<typeof getToneEngine>,
  options: { resetPosition?: boolean } = {},
): Promise<void> {
  const transport = useTransportStore.getState();
  transport.stop();
  if (options.resetPosition) {
    transport.setCurrentRow(0);
  }
  engine.releaseAll();

  try {
    const { getTrackerReplayer } = await import('@/engine/TrackerReplayer');
    getTrackerReplayer().stop();
  } catch { /* replayer not initialized yet */ }

  try {
    const { getAdPlugPlayer } = await import('@/lib/import/AdPlugPlayer');
    getAdPlugPlayer().stop();
  } catch { /* player may not be initialized */ }
}

// ─── Unified Tracker Module Import ─────────────────────────────────────────
// THE single import function for all tracker modules (MOD/XM/IT/S3M/FUR/DMF/
// Amiga/UADE/etc.). Called by ImportModuleDialog's onImport callback from both
// every view. All other import paths are dead — this is the one.

/**
 * The SID info strip / DeepSID dialog data of a C64 song, or null for every
 * other song. Decided by content, never by the .sid extension: a PSID/RSID
 * header (the file, or the PSID a SID-Wizard/SID Factory II parser built),
 * a CheeseCutter store payload, or a GoatTracker .sng name block. Amiga
 * SidMon .sid files have none of these and stay null.
 */
/**
 * The project name an imported song takes: its parser name without the trailing
 * format tag ("blob [Richard Joseph v49] (12 smp, 1 sub)" -> "blob"). The tab
 * badge already names the format; the tag made the tab show two (2026-12-10).
 */
export const importedSongTitle = (name: string): string => name.replace(/ \[[^\]]+\](?: \([^)]*\))*$/, '') || name;

export function sidMetadataOf(
  song: Pick<TrackerSong, 'c64SidFileData' | 'cheeseCutterStoreData'> & { goatTrackerSng?: Uint8Array },
  fileBuf: ArrayBuffer | null,
  subsong: number | undefined,
): FormatStore['sidMetadata'] {
  const psid = parseSIDHeader(song.c64SidFileData ?? (fileBuf ? new Uint8Array(fileBuf) : new Uint8Array(0)));
  if (psid) {
    return {
      format: psid.format, version: psid.version,
      title: psid.title, author: psid.author, copyright: psid.copyright,
      chipModel: psid.chipModel, clockSpeed: psid.clockSpeed,
      subsongs: psid.subsongs, defaultSubsong: psid.defaultSubsong,
      currentSubsong: subsong ?? psid.defaultSubsong,
      secondSID: psid.secondSID, thirdSID: psid.thirdSID,
    };
  }
  const base = { version: 0, chipModel: 'Unknown' as const, clockSpeed: 'Unknown' as const, defaultSubsong: 0, secondSID: false, thirdSID: false };
  const cc = song.cheeseCutterStoreData;
  if (cc) {
    return {
      ...base, format: 'CheeseCutter', version: cc.version,
      title: cc.title, author: cc.author, copyright: cc.release,
      chipModel: cc.sidModel === 1 ? '8580' : '6581', clockSpeed: cc.clock === 1 ? 'NTSC' : 'PAL',
      subsongs: Math.max(1, cc.subtuneCount), currentSubsong: subsong ?? 0,
    };
  }
  const gt = song.goatTrackerSng;
  // GoatTracker 2 .sng (GTS3-5): magic, then 32-byte name, author, copyright, then the subtune count.
  if (gt && gt.length > 100 && String.fromCharCode(gt[0], gt[1], gt[2]) === 'GTS') {
    const str = (o: number) => String.fromCharCode(...gt.subarray(o, o + 32)).replace(/\0.*$/s, '').trim();
    return {
      ...base, format: 'GoatTracker',
      title: str(4), author: str(36), copyright: str(68),
      subsongs: Math.max(1, gt[100]), currentSubsong: subsong ?? 0,
    };
  }
  return null;
}

export async function importTrackerModule(
  info: ModuleInfo,
  options: ImportOptions,
): Promise<void> {
  const name = info.file?.name || info.metadata.title || 'module';
  return withSongLoad(name, () => importTrackerModuleUnloaded(info, options));
}

async function importTrackerModuleUnloaded(
  info: ModuleInfo,
  options: ImportOptions,
): Promise<void> {
  suppressFormatChecks(); // never show format dialogs during import
  try {
  clearExplicitlySaved();

  // Determine if libopenmpt should be used based on format, not dialog options.
  // nativeOnly formats (XRNS, Furnace, chip-dump, etc.) can't use libopenmpt.
  const filename = info.file?.name || info.metadata.title || '';
  // By content when the bytes are here: a Digital Tracker .dtm is not the AdPlug format of that extension.
  const fmt = info.arrayBuffer ? detectFormatFromContent(filename, new Uint8Array(info.arrayBuffer)) : detectFormat(filename);
  const useLibopenmpt = options.useLibopenmpt && !fmt?.nativeOnly;
  console.log('[UnifiedFileLoader] importTrackerModule:', filename, 'nativeOnly:', fmt?.nativeOnly, 'useLibopenmpt:', useLibopenmpt);

  // Fire-and-forget SongDB metadata lookup (non-blocking)
  const buf = info.arrayBuffer ?? (info.file ? await info.file.arrayBuffer() : null);
  if (buf) {
    lookupSongDB(computeSongDBHash(buf)).then(result => {
      useFormatStore.getState().setSongDBInfo(result ? {
        authors: result.authors, publishers: result.publishers,
        album: result.album, year: result.year, format: result.format,
        duration_ms: result.subsongs[0]?.duration_ms ?? 0,
      } : null);
    });
  } else {
    useFormatStore.getState().setSongDBInfo(null);
  }

  // ONE parse per format: parseModuleToSong, the parser the DJ decks, the
  // corpus and every other opener use; then applySong, the one apply. This
  // function kept five parse branches of its own (DefleMask, OpenMPT, the
  // native MOD/XM/FUR/XRNS converters, libopenmpt metadata, and this one),
  // so a .mod dropped on the tracker and the same .mod loaded on a DJ deck
  // came out as different songs (2026-09-29).
  const file = info.file ?? (info.arrayBuffer ? new File([info.arrayBuffer], filename || 'module') : null);
  if (!file) {
    notify.error('File reference lost — cannot import');
    return;
  }
  const { parseModuleToSong } = await import('@lib/import/parseModuleToSong');
  throwIfSongLoadCancelled();
  setSongLoadPhase('parse');
  const song = await parseModuleToSong(file, options.subsong, options.uadeMetadata, options.midiOptions, options.companionFiles);
  // The PSID the song plays, not the file opened: a SID-Wizard .swm becomes a PSID in the parser,
  // and its SID badge / info dialog (Chip Model Override) must see that header.
  useFormatStore.getState().setSidMetadata(sidMetadataOf(song, buf, options.subsong));
  // The song keeps the companions it was opened with (a parser that does not store them, KDM): a reparse of the edited module needs them.
  if (options.companionFiles?.size && !song.uadeCompanionFiles) song.uadeCompanionFiles = options.companionFiles;
  if (!song.patterns.length) {
    notify.error(`Module "${song.name || filename}" contains no patterns to import.`);
    return;
  }
  // The tune count is the song's, whichever parser drew the grid: the subsong box switches it live (no pick at load).
  const uadeSubs = uadeSubsongsFallback(song, options.uadeMetadata, options.subsong);
  if (uadeSubs) (song as { uadeEditableSubsongs?: unknown }).uadeEditableSubsongs = uadeSubs;
  const c4Data = (song as { cinter4FileData?: ArrayBuffer }).cinter4FileData;
  if (c4Data && new DataView(c4Data).getInt16(0, false) < 0) {
    let rawData: ArrayBuffer | undefined;
    if (options.companionFiles) {
      for (const [name, data] of options.companionFiles) {
        if (/\.raw$/i.test(name)) { rawData = data; break; }
      }
    }
    if (!rawData) {
      const rawFile = await promptForCompanionFile('.raw', filename);
      if (rawFile) rawData = await rawFile.arrayBuffer();
    }
    if (rawData) (song as { cinter4RawData?: ArrayBuffer }).cinter4RawData = rawData;
  }
  throwIfSongLoadCancelled();
  setSongLoadPhase('apply');
  const knownFormat = (['MOD', 'XM', 'IT', 'S3M'] as const).find((f) => f === song.format) ?? 'UNKNOWN';
  await applySong({
    instruments: song.instruments, patterns: song.patterns, order: song.songPositions,
    bpm: song.initialBPM, speed: song.initialSpeed,
    metadata: { name: importedSongTitle(song.name), author: song.author, description: `Imported from ${file.name}` },
    // The parser's copy of the original bytes when it keeps one (MOD, XM).
    originalModuleData: song.originalModuleData ?? { base64: '', format: knownFormat },
    // Asked not to play through libopenmpt: the parse still carries the bytes.
    engine: useLibopenmpt ? song : { ...song, libopenmptFileData: undefined },
  }, 'import');
  // A subsong switch reopens the file but is not an import: the SUBSONG box shows the tune.
  if (options.origin !== 'subsong') {
    notify.success(`Imported "${song.name}" — ${song.patterns.length} patterns, ${song.instruments.length} instruments`);
  }
  // The "unknown module" contribution prompt is a question; a headless load
  // (MCP, jukebox, tour, embed) never raises one.
  if (useSongLoadStore.getState().interactive) checkModlandFileWithPatternHash(file, null);
  } finally {
    restoreFormatChecks();
  }
}

/**
 * Import a module file without the confirmation dialog - read and imported
 * exactly as the dialog does it (prepareModuleImport, then
 * importTrackerModule), for the file browser, MCP load_file and the tour.
 * Each of those read and applied the song its own way before (2026-09-29
 * audit), so the same file loaded differently depending on how it arrived.
 */
export async function importModuleFile(
  file: File,
  options: Partial<ImportOptions> & { prepared?: PreparedModule } = {},
): Promise<void> {
  // The outgoing song leaves before the scan in prepareModuleImport, not after it.
  return withSongLoad(file.name, () => importModuleFileUnloaded(file, options));
}

/**
 * Read a module file into what the import needs (UADE pre-scan, header
 * metadata or libopenmpt's). The one caller of prepareModuleImport: openSong's
 * prepareSong (the import dialog's preview and the interactive open) and
 * importModuleFile both read through it.
 */
export async function prepareModuleFile(file: File, companions: File[] = [], hooks: PrepareHooks = {}): Promise<PreparedModule> {
  const { prepareModuleImport } = await import('@/lib/import/prepareModuleImport');
  return prepareModuleImport(file, companions, hooks);
}

async function importModuleFileUnloaded(file: File, options: Partial<ImportOptions> & { prepared?: PreparedModule }): Promise<void> {
  const { prepared: given, ...importOptions } = options;
  setSongLoadPhase('scan');
  let prepared = given;
  if (!prepared) {
    const companions = options.companionFiles
      ? Array.from(options.companionFiles, ([name, data]) => new File([data], name))
      : [];
    prepared = await prepareModuleFile(file, companions);
  }
  throwIfSongLoadCancelled();
  // The dialog imports with libopenmpt on; importTrackerModule still keeps
  // native-only formats off it.
  await importTrackerModule(prepared.info, { useLibopenmpt: true, uadeMetadata: prepared.uadeMetadata, ...importOptions });
}

/**
 * Check Modland with optional pattern hash (from parseModuleToSong)
 * This is called AFTER module parsing so we have the pattern hash available
 */
async function checkModlandFileWithPatternHash(file: File, patternHash: string | null): Promise<void> {
  try {
    const result = await checkModlandFile(file, null); // We don't have libopenmpt meta at this point
    
    // If not found, show contribution modal
    if (!result.found && result.hash && isSongFormat(file.name.toLowerCase()) && !isKnownSource(file.name)) {
      const { showModal } = useModlandContributionModal.getState();
      showModal(file.name, result.hash);
      console.log('🆕 Unknown module detected (hash: ' + result.hash + ', pattern hash: ' + (patternHash || 'unavailable') + ') - showing contribution modal');
    } else if (result.found && patternHash) {
      // Found in Modland — query for remixes/variations using pattern hash
      try {
        const { findPatternMatches } = await import('@/lib/modlandApi');
        const matches = await findPatternMatches(parseInt(patternHash, 16) || 0);
        if (matches && matches.length > 1) {
          notify.info(`Found ${matches.length - 1} remix${matches.length > 2 ? 'es' : ''} with matching patterns`);
        }
      } catch {
        // Pattern match endpoint may not be deployed yet — silently ignore
      }
    }
  } catch (error) {
    console.debug('[Modland] Hash check failed:', error);
  }
}

/**
 * Load a song file (replaces entire project).
 */
/** TD-3 file to tracker patterns: one per non-empty record, each tagged with its source slot (td3Slot). */
export async function td3FileToPatterns(td3File: TD3File, instrumentId: number): Promise<Pattern[]> {
  const { td3StepsToTrackerCells } = await import('@/midi/sysex/TD3PatternTranslator');
  const { TD3_FILE_BASE_OCTAVE } = await import('@lib/import/TD3PatternLoader');
  // Filter out empty TD3 patterns (all rests / no notes) — the TD-3 often
  // stores unused initialization patterns at the start of the file.
  const nonEmptyTD3Patterns = td3File.patterns.filter(
    p => p.steps.some(s => s.note !== null)
  );

  return nonEmptyTD3Patterns.map((td3Pattern, idx) => {
    const cells = td3StepsToTrackerCells(td3Pattern.steps, TD3_FILE_BASE_OCTAVE);
    const patternLength = td3Pattern.length || 16;
    return {
      id: `td3-${Date.now()}-${idx}`,
      name: td3Pattern.name || `TD-3 Pattern ${idx + 1}`,
      length: patternLength,
      td3Slot: td3Pattern.index,
      channels: [{
        id: `ch-${instrumentId}-${idx}`,
        name: 'TB-303',
        muted: false,
        solo: false,
        collapsed: false,
        volume: 100,
        pan: 0,
        instrumentId: instrumentId,
        color: '#ec4899',
        rows: cells.slice(0, patternLength).map(cell => ({
          ...cell,
          // A cell names its instrument by id (the replayer's instrumentMap key), never by list position.
          instrument: cell.note ? instrumentId : 0
        }))
      }]
    };
  });
}

export async function loadSongFile(file: File, options: FileLoadOptions, preReadBuffer?: ArrayBuffer): Promise<FileLoadResult> {
  // Loading an external song — prevent auto-save from overwriting user's saved project
  clearExplicitlySaved();

  const { loadPatterns, setPatternOrder, setCurrentPattern } = useTrackerStore.getState();
  const { addInstrument } = useInstrumentStore.getState();
  const engine = getToneEngine();

  const filename = file.name.toLowerCase();

  // === GoatTracker .sng (or a GoatTracker-2-compiled .sid) — detect BEFORE state reset ===
  // GT songs bypass the classic tracker pipeline entirely.  We must detect them
  // before the full state reset below, otherwise instruments are cleared and
  // React flushes a black pattern editor during the async gap.
  if (filename.endsWith('.sng') || filename.endsWith('.sid')) {
    const { goatTrackerSongBytes } = await import('../import/formats/GoatTrackerSid');
    // Use pre-read buffer if available (avoids double file.arrayBuffer() call)
    const gtBuf = preReadBuffer ?? await file.arrayBuffer();
    const gtSong = goatTrackerSongBytes(filename, new Uint8Array(gtBuf));
    if (gtSong) {
      console.log('[UnifiedFileLoader] GoatTracker song detected — routing to GTUltra engine');
      // The song is applied like every other: applySong resets the per-song
      // stores and fills the GTUltra store from the applied song's
      // goatTrackerData (U4.2). The outgoing song is already unloaded by
      // withSongLoad.
      // The GTUltra editor draws the song; the tracker store holds a blank
      // pattern so nothing of the outgoing song lingers.
      const blank = emptyPattern(3, 64);
      const placeholderPattern = { ...blank, channels: blank.channels.map((c, i) => ({ ...c, name: `Voice ${i + 1}` })) };
      await applySong({
        instruments: [], patterns: [placeholderPattern], order: [0], bpm: 125, speed: 6,
        metadata: { name: file.name.replace(/\.(sng|sid)$/i, '') },
        originalModuleData: null,
        engine: { goatTrackerData: gtSong },
      }, 'import');
      // The SID info strip: a compiled .sid keeps its PSID header, a .sng its own name block.
      useFormatStore.getState().setSidMetadata(sidMetadataOf({ goatTrackerSng: gtSong }, gtBuf, 0));

      return {
        success: true,
        message: `Loaded GoatTracker song: ${file.name}`,
      };
    }
  }

  // Pre-read binary formats before the reset so there is no `await` between
  // resetInstruments() and the subsequent loadPatterns/createInstrument calls.
  // Without this, React flushes after the reset and renders an empty (black) scene.
  let preReadBuf: ArrayBuffer | null = null;
  let preSunVoxModules: Array<{ name: string; id: number; synthData: ArrayBuffer }> | null = null;
  let preSunVoxPatterns: SunVoxPatternData[] | null = null;
  let preSunVoxMeta: SunVoxSongMeta | null = null;
  let preSunVoxGraph: import('@/engine/sunvox/SunVoxEngine').SunVoxModuleGraphEntry[] | null = null;

  if (filename.endsWith('.sunvox')) {
    preReadBuf = await file.arrayBuffer();

    // Stop transport and reset position BEFORE loading — prevents:
    // 1. usePatternPlayback effect from auto-restarting when patterns change mid-playback
    // 2. Replayer position from first song (e.g. pattern 150) exceeding second song's
    //    pattern count (e.g. 103), causing immediate "song end" on first play
    await stopActivePlaybackForIncomingSong(engine, { resetPosition: true });

    // Wait for any in-flight shared song load to finish — the worklet processes
    // messages sequentially, so a pending loadSong blocks new createHandle calls.
    // Then reset shared WASM handle from any previous .sunvox song.
    try {
      const { awaitPendingSharedSongLoad, resetSharedSunVoxHandle } = await import('@/engine/sunvox-modular/SunVoxModularSynth');
      await awaitPendingSharedSongLoad();
      resetSharedSunVoxHandle();
    } catch { /* not loaded yet */ }

    // Try to extract individual modules before the reset so we can create
    // one SunVoxSynth instrument per module (synth mode) instead of loading
    // the whole project as a single song-mode instrument.
    // Wrapped in Promise.race with a 6-second timeout: if the worklet is slow
    // to init or any step hangs, we fall through to song mode rather than
    // blocking the entire load indefinitely.
    try {
      const { SunVoxEngine } = await import('@/engine/sunvox/SunVoxEngine');
      const { getDevilboxAudioContext } = await import('@/utils/audio-context');
      const svEngine = SunVoxEngine.getInstance();

      // Phase 1: wait for WASM to initialise — separate timeout so a slow first-load
      // doesn't eat into the extraction budget.
      console.log('[SunVox] waiting for engine ready…');
      await Promise.race([
        svEngine.ready(),
        new Promise<never>((_, reject) =>
          setTimeout(() => reject(new Error('SunVox WASM init timed out')), 20000)
        ),
      ]);
      console.log('[SunVox] engine ready');

      // Phase 2: extraction — timed separately from init.
      // The extraction handle is DONATED to the shared song handle instead of
      // being destroyed, avoiding the create/destroy/create cycle which corrupts
      // WASM internal state for some songs.
      const doExtract = async () => {
        const sampleRate = getDevilboxAudioContext().sampleRate;
        const extractHandle = await svEngine.createHandle(sampleRate);
        console.log('[SunVox] extract handle', extractHandle, '— loading song…');
        let extractOk = false;
        try {
          // loadSong internally slices the buffer before transfer — preReadBuf stays intact.
          preSunVoxMeta = await svEngine.loadSong(extractHandle, preReadBuf!);
          console.log('[SunVox] song loaded — fetching module list and patterns…');
          const [modules, patterns] = await Promise.all([
            svEngine.getModules(extractHandle),
            svEngine.getPatterns(extractHandle),
          ]);
          preSunVoxPatterns = patterns;
          // getModuleGraph extracts full module types, inputs, outputs, controls
          try {
            preSunVoxGraph = await Promise.race([
              svEngine.getModuleGraph(extractHandle),
              new Promise<never>((_, reject) => setTimeout(() => reject(new Error('getModuleGraph timed out')), 10000)),
            ]);
            console.log('[SunVox] module graph:', preSunVoxGraph?.length, 'entries',
              preSunVoxGraph?.slice(0, 3).map(m => `${m.id}:${m.typeName}:${m.name}`));
          } catch (graphErr) {
            console.warn('[SunVox] Module graph extraction failed:', graphErr);
            preSunVoxGraph = null;
          }
          // Module id=0 is always the "Output" bus — skip it.
          // We only need id/name for channel labelling (no patch extraction needed
          // since audio is driven by the song-mode SunVoxSynth, not per-module synths).
          const synthModules = modules.filter((m) => m.id > 0);
          console.log('[SunVox] modules:', synthModules.map((m) => `${m.id}:${m.name}`));
          console.log('[SunVox] patterns:', patterns.length);
          if (synthModules.length > 0) {
            preSunVoxModules = synthModules.map((mod) => ({
              name: mod.name,
              id: mod.id,
              synthData: new ArrayBuffer(0), // unused — audio from song-mode synth
            }));
          }
          extractOk = true;
        } finally {
          if (extractOk) {
            // Donate the handle — _loadSongShared will reuse it instead of
            // creating a new one (avoids WASM state corruption on handle reuse).
            const { donatePreloadedHandle } = await import('@/engine/sunvox-modular/SunVoxModularSynth');
            donatePreloadedHandle(extractHandle);
            console.log('[SunVox] donated handle', extractHandle, 'for shared playback');
          } else {
            svEngine.destroyHandle(extractHandle);
          }
        }
      };

      await Promise.race([
        doExtract(),
        new Promise<never>((_, reject) =>
          setTimeout(() => reject(new Error('module extraction timed out')), 10000)
        ),
      ]);
    } catch (err) {
      console.warn('[UnifiedFileLoader] SunVox module extraction failed, falling back to song mode:', err);
      preSunVoxModules = null;
    }
  }

  // Whole songs (.dbx, MIDI, SunVox, TD-3 replace) reset inside applySong; the
  // TD-3 append below is an edit and writes the stores itself.

  // === .dbx - DEViLBOX project ===
  if (filename.endsWith('.dbx')) {
    const { decompressProject } = await import('@/lib/projectCompression');
    const buffer = await file.arrayBuffer();
    const text = decompressProject(buffer);
    const songData = JSON.parse(text);

    // One parser for every saved shape, one apply (this branch restored its
    // own subset and dropped the mixer and the hybrid instruments).
    const { savedSongToApply } = await import('@/lib/song/savedSong');
    const song = savedSongToApply(songData);
    // A .dbx file is a DEViLBOX project (no source-format instrument lock), also one saved before the flag existed.
    await applySong({ ...song, engine: { ...song.engine, projectDocument: true } }, 'project');

    return {
      success: true,
      message: `Loaded: ${songData.metadata?.name || file.name}`
    };
  }

  // === .mid/.midi - MIDI file ===
  if (filename.endsWith('.mid') || filename.endsWith('.midi')) {
    const { importMIDIFile } = await import('@lib/import/MIDIImporter');
    const result = await importMIDIFile(file, {
      quantize: options.midiOptions?.quantize ?? 1,
      velocityToVolume: options.midiOptions?.velocityToVolume ?? true,
      defaultPatternLength: options.midiOptions?.defaultPatternLength ?? 64,
      soundFont: options.midiOptions?.soundFont,
    });

    if (result.patterns.length === 0) {
      return { success: false, error: 'No patterns found in MIDI file' };
    }

    const songPositions = result.patterns.map((_: unknown, i: number) => i);
    await applySong({
      instruments: result.instruments, patterns: result.patterns, order: songPositions,
      bpm: result.bpm, speed: result.speed,
      metadata: { name: result.metadata.name, description: `Imported from ${file.name} (${result.metadata.tracks} tracks)` },
      originalModuleData: {
        base64: '',
        format: 'XM' as 'MOD' | 'XM' | 'IT' | 'S3M' | 'UNKNOWN',
        initialBPM: result.bpm,
        initialSpeed: result.speed,
        songLength: songPositions.length,
      } as never,
      engine: { midiFileData: await file.arrayBuffer() },
    }, 'import');

    return {
      success: true,
      message: `Imported: ${result.metadata.name} — ${result.instruments.length} instrument(s), BPM: ${result.bpm}`
    };
  }

  // === .sqs/.seq - TD-3 pattern files ===
  if (filename.endsWith('.sqs') || filename.endsWith('.seq')) {
    // Replace mode is a song load: it is applied by applySong like every other
    // (the outgoing song is already unloaded by withSongLoad). Append mode
    // (replacePatterns false, or instruments preserved) is an edit of the
    // loaded song and writes the stores directly.
    const replaceSong = Boolean(options.replacePatterns) && !options.preserveInstruments;
    const { parseTD3File } = await import('@lib/import/TD3PatternLoader');
    const { createDefaultTB303Instrument } = await import('@lib/instrumentFactory');

    const td3Buf = await file.arrayBuffer();
    const td3File = await parseTD3File(td3Buf.slice(0));
    if (td3File.patterns.length === 0) {
      return { success: false, error: 'No patterns found in TD-3 file' };
    }

    // X.dbi given together with X.seq (a multi-file drop) is the pattern's 303 sound. The browser cannot read
    // neighbour files on disk: only files the person handed over together count.
    const sidecarName = file.name.replace(/\.(sqs|seq)$/i, '.dbi').toLowerCase();
    const sidecarBuf = [...(options.companionFiles ?? [])].find(([name]) => (name.split('/').pop() ?? '').toLowerCase() === sidecarName)?.[1];
    const { importInstrument } = await import('@/lib/export/exporters');
    const sidecar = sidecarBuf ? (await importInstrument(new File([sidecarBuf], sidecarName)))?.instrument : undefined;

    // Find or create TB-303 instrument
    let tb303Instrument: InstrumentConfig;
    if (sidecar && replaceSong) {
      tb303Instrument = { ...sidecar, id: 1 };
    } else if (sidecar) {
      // id 0 asks addInstrument for a free slot (the id saved in the .dbi would replace the instrument there).
      const id = addInstrument({ ...sidecar, id: 0 });
      if (id === undefined) return { success: false, error: `No free instrument slot for ${sidecar.name}` };
      tb303Instrument = { ...sidecar, id };
    } else if (options.preserveInstruments) {
      const existing = useInstrumentStore.getState().instruments.find(i => i.synthType === 'TB303');
      if (existing) {
        tb303Instrument = existing;
      } else {
        tb303Instrument = createDefaultTB303Instrument();
        if (addInstrument(tb303Instrument) === undefined) return { success: false, error: 'No free instrument slot for the TB-303' };
      }
    } else if (replaceSong) {
      // A replaced song holds only the TB-303, as instrument 1. The store still holds the
      // outgoing song here, so the factory's next free id would be 2+ and match no cell.
      tb303Instrument = { ...createDefaultTB303Instrument(), id: 1 };
    } else {
      tb303Instrument = createDefaultTB303Instrument();
      if (addInstrument(tb303Instrument) === undefined) return { success: false, error: 'No free instrument slot for the TB-303' };
    }

    const importedPatterns = await td3FileToPatterns(td3File, tb303Instrument.id);
    if (importedPatterns.length === 0) {
      return { success: false, error: 'All TD-3 patterns are empty (no notes)' };
    }

    const importedMessage = `Imported ${importedPatterns.length} TD-3 pattern(s)${
      td3File.patterns.length > importedPatterns.length
        ? ` (${td3File.patterns.length - importedPatterns.length} empty skipped)`
        : ''
    }`;

    if (replaceSong) {
      const firstTempo = td3File.patterns[0]?.tempo;
      await applySong({
        instruments: [tb303Instrument], patterns: importedPatterns, order: importedPatterns.map((_, i) => i),
        bpm: firstTempo && firstTempo > 0 ? firstTempo : 125, speed: 6,
        metadata: {
          name: file.name.replace(/\.(sqs|seq)$/i, '') || 'TD-3 Patterns',
          author: 'TD-3 Import',
          description: `Imported from ${td3File.name} v${td3File.version}`,
        },
        originalModuleData: null,
        engine: { td3FileData: td3Buf },
      }, 'import');
      return { success: true, message: importedMessage };
    }

    // A song without a note is the blank song a session starts with: appending
    // after it played its empty pattern before the TD-3 one. The imported
    // patterns take its place; a song with notes keeps its own order and gains
    // the imported patterns at the end of it.
    const tracker = useTrackerStore.getState();
    const existingPatterns = options.replacePatterns || !nativeGridHasNotes(tracker) ? [] : tracker.patterns;
    const existingOrder = existingPatterns.length > 0 ? tracker.patternOrder : [];
    loadPatterns([...existingPatterns, ...importedPatterns]);
    setCurrentPattern(existingPatterns.length);
    setPatternOrder([...existingOrder, ...importedPatterns.map((_, i) => existingPatterns.length + i)]);

    return { success: true, message: importedMessage };
  }

  // === .sunvox - SunVox project (replace project) ===
  if (filename.endsWith('.sunvox')) {
    // preReadBuf was populated before the reset — no await here, preventing
    // React from flushing an empty scene between reset and data load.
    const name = file.name.replace(/\.sunvox$/i, '');
    const PATTERN_LEN = 256;
    const emptyRow = { note: 0, instrument: 0, volume: 0, effTyp: 0, eff: 0, effTyp2: 0, eff2: 0 };
    // TypeScript can't track mutations of let-bindings inside async closures,
    // so it infers preSunVoxModules as null here. The cast restores the real type.
    type SvoxModule = { name: string; id: number; synthData: ArrayBuffer };
    const extractedModules = preSunVoxModules as SvoxModule[] | null;

    if (extractedModules && extractedModules.length > 0) {
      const { sunvoxSubGraphForGenerator, findGeneratorModules } = await import('@/engine/sunvox-modular/graphToConfig');
      const graph = preSunVoxGraph ?? [];

      // Identify generator modules → one instrument each
      const generators = findGeneratorModules(graph);
      // Build SunVox module ID → instrument index (1-based) mapping
      const svModToInstrIdx = new Map<number, number>();

      // The song's instruments, built here and applied with the rest of the
      // song by applySong.
      const svInstruments: InstrumentConfig[] = [];
      if (generators.length > 0) {
        for (let g = 0; g < generators.length; g++) {
          const gen = generators[g];
          const subGraph = sunvoxSubGraphForGenerator(graph, gen.id);
          svInstruments.push(buildInstrumentConfig(svInstruments.length + 1, {
            name: gen.name || `SV Module ${gen.id}`,
            synthType: 'SunVoxModular' as const,
            sunvoxModular: subGraph,
            sunvox: {
              patchData: preReadBuf!,
              patchName: name,
              isSong: true,
              noteTargetModuleId: gen.id,
              controlValues: {} as Record<string, number>,
            },
          }));
          svModToInstrIdx.set(gen.id, svInstruments[svInstruments.length - 1].id);
        }
      } else {
        // No generators found — create one song-mode instrument
        svInstruments.push(buildInstrumentConfig(1, {
          name,
          synthType: 'SunVoxModular' as const,
          sunvoxModular: { modules: [], connections: [], polyphony: 1, viewMode: 'canvas' as const, backend: 'sunvox' as const },
          sunvox: { patchData: preReadBuf!, patchName: name, isSong: true, controlValues: {} as Record<string, number> },
        }));
      }

      // Build moduleId → name map for channel labelling
      const moduleNameMap = new Map<number, string>(extractedModules.map(m => [m.id, m.name]));

      const meta = preSunVoxMeta as SunVoxSongMeta | null;
      const bpm = meta?.bpm && meta.bpm > 0 ? meta.bpm : 125;

      // --- Build DEViLBOX patterns from real SunVox pattern data ---
      // SunVox uses a 2D timeline: patterns at (x, y) where x=time position,
      // y=track offset. Patterns at the same x play simultaneously (different voices).
      const svPatterns = preSunVoxPatterns as SunVoxPatternData[] | null;
      if (svPatterns) {
        const xGroups = new Map<number, number>();
        for (const p of svPatterns) { xGroups.set(p.x, (xGroups.get(p.x) ?? 0) + 1); }
        console.log('[SunVox] pattern layout:', svPatterns.length, 'patterns,',
          xGroups.size, 'unique x positions, tracks per pattern:',
          svPatterns.slice(0, 10).map(p => `pat${p.patIndex} "${p.patName}" x=${p.x} y=${p.y} ${p.tracks}t/${p.lines}l clone=${p.cloneOf}`));
      }
      const channelColors = [
        '#facc15', '#34d399', '#60a5fa', '#f472b6', '#a78bfa',
        '#fb923c', '#38bdf8', '#4ade80', '#e879f9', '#fbbf24',
      ];

      let patternsToLoad;
      if (svPatterns && svPatterns.length > 0) {
        // ── Timeline-aware pattern merging ──
        // SunVox uses a 2D timeline: patterns at the same X position play simultaneously.
        // Group by X, merge tracks from all patterns in the group into one multi-channel
        // tracker pattern. This lets the user mute/solo individual parts.

        // Helper: convert a SunVox event to a tracker row
        const eventToRow = (ev: { note: number; vel: number; module: number; ctl: number; ctlVal: number } | undefined, fallbackInstrId: number) => {
          if (!ev || (ev.note === 0 && ev.vel === 0 && ev.module < 0 && ev.ctl === 0)) return { ...emptyRow };
          const volume = ev.vel === 0 ? 0 : Math.max(1, Math.round(ev.vel * 64 / 129));
          const evInstrId = ev.module >= 1 ? (svModToInstrIdx.get(ev.module) ?? fallbackInstrId) : fallbackInstrId;
          const note = ev.note === 128 ? 97 : (ev.note >= 129 ? 0 : ev.note);
          const ee = ev.ctl & 0xFF;
          const cc = (ev.ctl >> 8) & 0xFF;
          return { note, instrument: evInstrId, volume, effTyp: ee, eff: ee > 0 ? ev.ctlVal : 0, effTyp2: cc, eff2: cc > 0 ? ev.ctlVal : 0 };
        };

        // Helper: build channels from a single SunVox pattern
        const buildChannels = (svPat: typeof svPatterns[0], colorOffset: number) => {
          return Array.from({ length: svPat.tracks }, (_, t) => {
            const modCounts = new Map<number, number>();
            for (let l = 0; l < svPat.lines; l++) {
              const ev = svPat.notes[t]?.[l];
              if (ev && ev.module >= 1) modCounts.set(ev.module, (modCounts.get(ev.module) ?? 0) + 1);
            }
            let dominantMod = -1, maxCnt = 0;
            for (const [id, cnt] of modCounts) { if (cnt > maxCnt) { maxCnt = cnt; dominantMod = id; } }
            const chName = dominantMod >= 0 ? (moduleNameMap.get(dominantMod) ?? (svPat.patName || `Track ${t + 1}`)) : (svPat.patName || `Track ${t + 1}`);
            const instrId = dominantMod >= 0 ? (svModToInstrIdx.get(dominantMod) ?? 1) : 1;
            return { chName, instrId, svPat, trackIdx: t, colorIdx: colorOffset + t };
          });
        };

        // Group patterns by X position (simultaneous patterns share an X)
        const xMap = new Map<number, typeof svPatterns>();
        for (const p of svPatterns) {
          const group = xMap.get(p.x) ?? [];
          group.push(p);
          xMap.set(p.x, group);
        }
        // Sort by X position (timeline order)
        const sortedXPositions = [...xMap.keys()].sort((a, b) => a - b);

        let globalChIdx = 0;
        patternsToLoad = sortedXPositions.map((xPos, groupIdx) => {
          const group = xMap.get(xPos)!;
          // Sort within group by Y position (vertical track order)
          group.sort((a, b) => a.y - b.y);

          // Find the longest pattern in this group (pad shorter ones with empty rows)
          const maxLines = Math.max(...group.map(p => p.lines));

          // Build channels from all patterns in this group
          const channels: any[] = [];
          const names: string[] = [];
          for (const svPat of group) {
            const chInfos = buildChannels(svPat, globalChIdx);
            for (const info of chInfos) {
              const rows = Array.from({ length: maxLines }, (_, l) =>
                l < info.svPat.lines ? eventToRow(info.svPat.notes[info.trackIdx]?.[l], info.instrId) : { ...emptyRow }
              );
              channels.push({
                id: `ch-svox-${Date.now()}-${groupIdx}-${channels.length}`,
                name: info.chName, muted: false, solo: false, collapsed: false,
                volume: 100, pan: 0, instrumentId: info.instrId,
                color: channelColors[info.colorIdx % channelColors.length], rows,
              });
            }
            names.push(svPat.patName || '');
            globalChIdx += svPat.tracks;
          }

          // Name: join pattern names in the group, or use first non-empty
          const patName = names.filter(Boolean).join(' + ') || `Position ${groupIdx + 1}`;
          return { id: `svpat-${Date.now()}-${groupIdx}`, name: patName, length: maxLines, channels };
        });
        console.log('[SunVox] loaded', patternsToLoad.length, 'merged patterns from', svPatterns.length, 'SunVox patterns',
          `(${sortedXPositions.length} timeline positions)`,
          patternsToLoad.slice(0, 5).map(p => `"${p.name}":${p.channels.length}ch/${p.length}l`));
      } else {
        // Fallback: single pattern with one channel per generator
        const now = Date.now();
        const channels = generators.map((gen, idx) => {
          const instrId = svModToInstrIdx.get(gen.id) ?? 1;
          const rows = Array.from({ length: PATTERN_LEN }, (_, i) =>
            i === 0 ? { note: 49, instrument: instrId, volume: 64, effTyp: 0, eff: 0, effTyp2: 0, eff2: 0 } : { ...emptyRow }
          );
          return { id: `ch-svox-${now}-${idx}`, name: gen.name, muted: false, solo: false, collapsed: false, volume: 100, pan: 0, instrumentId: instrId, color: channelColors[idx % channelColors.length], rows };
        });
        patternsToLoad = [{ id: `svox-${Date.now()}`, name, length: PATTERN_LEN, channels }];
      }

      await applySong({
        instruments: svInstruments, patterns: patternsToLoad as Pattern[], order: patternsToLoad.map((_, i) => i),
        bpm, speed: 6,
        metadata: { name, description: `Imported from ${file.name} (${generators.length} instruments, ${extractedModules.length} modules)` },
        originalModuleData: null,
        engine: { sunvoxFileData: preReadBuf!.slice(0) },
      }, 'import');
      if (svInstruments.length > 0) useInstrumentStore.getState().setCurrentInstrument(svInstruments[0].id);

      // Auto-switch to SunVox channel view
      useUIStore.getState().setActiveView('tracker');
      useUIStore.getState().setTrackerViewMode('sunvox');

      return { success: true, message: `Loaded SunVox: ${name} — ${generators.length} instruments, ${patternsToLoad.length} pattern(s)` };
    }

    // Fallback: song mode — load the whole project as a single instrument.
    const songInstrument = buildInstrumentConfig(1, {
      name,
      synthType: 'SunVoxModular' as const,
      sunvoxModular: { modules: [], connections: [], polyphony: 1, viewMode: 'canvas' as const, backend: 'sunvox' as const },
      sunvox: {
        patchData: preReadBuf!,
        patchName: name,
        isSong: true,
        controlValues: {} as Record<string, number>,
      },
    });
    const rows = Array.from({ length: PATTERN_LEN }, (_, i) =>
      i === 0
        ? { note: 49, instrument: songInstrument.id, volume: 64, effTyp: 0, eff: 0, effTyp2: 0, eff2: 0 }
        : { ...emptyRow }
    );
    const pattern = {
      id: `svox-${Date.now()}`,
      name,
      length: PATTERN_LEN,
      channels: [{
        id: `ch-svox-${Date.now()}`,
        name: 'SunVox',
        muted: false,
        solo: false,
        collapsed: false,
        volume: 100,
        pan: 0,
        instrumentId: songInstrument.id,
        color: '#facc15',
        rows,
      }],
    };
    await applySong({
      instruments: [songInstrument], patterns: [pattern] as Pattern[],
      // Enough pattern order positions to cover ~10 minutes of playback.
      order: [0, 0, 0, 0, 0],
      bpm: 125, speed: 6,
      metadata: { name, description: `Imported from ${file.name}` },
      originalModuleData: null,
      engine: { sunvoxFileData: preReadBuf!.slice(0) },
    }, 'import');
    useInstrumentStore.getState().setCurrentInstrument(songInstrument.id);

    // Auto-switch to SunVox channel view
    useUIStore.getState().setActiveView('tracker');
    useUIStore.getState().setTrackerViewMode('sunvox');

    return { success: true, message: `Loaded SunVox project: ${name}` };
  }

  // (GoatTracker .sng is handled above, before the state reset, to avoid
  //  clearing instruments/patterns during the async gap.)

  // Content fallback: extensionless Amiga song rips (SunTronic V1.3 "Delirium"
  // songs like `newest_play`, `paradroid.final`) reveal nothing by name, so every
  // name-based gate above rejects them. Detect by header and import DIRECTLY via
  // the canonical apply path — importTrackerModule routes an unknown-name file
  // through parseModuleToSong, which sends V1.3 to the native engine — bypassing
  // the name-gated import dialog entirely (matching the dedicated GoatTracker /
  // SunVox direct-load branches above).
  try {
    const detectBuf = preReadBuffer ?? await file.arrayBuffer();
    const { isSupportedByHeader } = await import('../import/FormatRegistry');
    if (isSupportedByHeader(new Uint8Array(detectBuf), file.name)) {
      // The name says nothing, so name-based preparation cannot read it:
      // straight to the importer's native-parser path with what we know.
      const info: ModuleInfo = {
        metadata: { title: file.name, type: 'Amiga', channels: 4, patterns: 0, orders: 0, instruments: 0, samples: 0, duration: 0 },
        arrayBuffer: detectBuf,
        file,
      };
      await importTrackerModule(info, {
        useLibopenmpt: false,
        subsong: options.subsong,
        companionFiles: options.companionFiles,
        origin: options.origin,
      });
      return { success: true, message: `Loaded ${file.name}` };
    }
  } catch (err) {
    console.warn('[UnifiedFileLoader] header-detected import failed:', err);
    return { success: false, error: `Failed to load ${file.name}: ${err instanceof Error ? err.message : String(err)}` };
  }

  return { success: false, error: `Unsupported song format: ${file.name}` };
}

/**
 * Load a .uprough-song.json file: patterns, order and instruments (a malformed
 * file throws SongFileError by name; openSong reports it). The outgoing song is
 * already unloaded by openSong's withSongLoad.
 */
export async function loadUpRoughSong(file: File): Promise<FileLoadResult> {
  const song = songFileToSong(parseSongFile(await file.text()));
  await applySong({
    instruments: song.instruments, patterns: song.patterns, order: song.meta.order,
    bpm: song.tempo.bpm, speed: song.tempo.speed,
    metadata: { name: song.tempo.name },
    originalModuleData: null,
    engine: {},
  }, 'import');
  // After applySong: loadPatterns clears upRoughMeta.
  useTrackerStore.setState({ upRoughMeta: song.meta });
  return { success: true, message: `Loaded ${file.name}` };
}

/**
 * Load a V2M (Farbrausch V2 Synthesizer Music) file.
 * V2M can be loaded as editable patterns or played directly.
 */
export async function loadV2MFile(file: File, mode: 'edit' | 'play' = 'edit'): Promise<FileLoadResult> {
  try {
    const arrayBuffer = await file.arrayBuffer();
    
    if (mode === 'play') {
      // Playback-only mode using pre-rendered player
      const { getV2MPlayer } = await import('@/lib/import/V2MPlayer');
      const player = getV2MPlayer();
      await player.play(arrayBuffer);
      
      notify.success(`Playing V2M: ${file.name}`);
      return {
        success: true,
        message: `Playing V2M: ${file.name}`
      };
    }
    
    // Import as editable song
    const { importV2M, getV2MSummary } = await import('@/lib/import/V2MToPattern');
    
    // Get summary first for logging
    const summary = getV2MSummary(arrayBuffer);
    console.log('[V2M Import]', summary);
    
    // Import to DEViLBOX format
    const result = importV2M(arrayBuffer, {
      rowsPerPattern: 64,
      bpm: 120,
      speed: 6,
      createInstruments: true,
    });
    
    // It used to add its instruments on top of the previous song's and reset
    // nothing; a V2M is a whole song like any other.
    await applySong({
      instruments: result.instruments, patterns: result.patterns,
      order: result.patterns.map((_p, i) => i),
      bpm: result.bpm, speed: 6,
      metadata: { name: file.name.replace(/\.v2m$/i, '') },
      originalModuleData: null,
      // Raw V2M data for WASM streaming playback.
      engine: { v2mFileData: arrayBuffer.slice(0) } as never,
    }, 'import');

    notify.success(`Imported V2M: ${result.patterns.length} patterns, ${result.instruments.length} instruments`);
    
    return {
      success: true,
      message: `Imported ${file.name}: ${result.patterns.length} patterns, ${result.instruments.length} instruments`,
    };
  } catch (error) {
    const errorMessage = error instanceof Error ? error.message : String(error);
    notify.error(`Failed to load V2M: ${errorMessage}`);
    return { success: false, error: `Failed to load V2M: ${errorMessage}` };
  }
}

// ── AdPlug WASM streaming ─────────────────────────────────────────────────────

/**
 * All extensions handled by the AdPlug WASM engine.
 * This covers 50+ OPL/AdLib music formats. The TS AdPlugParser handles a subset
 * (RAD, HSC, DRO, IMF, CMF) with pattern editing — the WASM engine plays the rest
 * as streaming audio via OPL emulation.
 */


/**
 * Prompt the user to select a companion file via a file input dialog.
 * Returns null if the user cancels.
 */
function promptForCompanionFile(ext: string, mainFileName: string): Promise<File | null> {
  return new Promise((resolve) => {
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = ext;
    input.style.display = 'none';
    document.body.appendChild(input);

    // Show a toast to guide the user
    notify.info(`${mainFileName} needs a companion ${ext} file — please select it`);

    let resolved = false;
    input.addEventListener('change', () => {
      resolved = true;
      const file = input.files?.[0] ?? null;
      document.body.removeChild(input);
      resolve(file);
    });

    // Handle cancel — the input fires no 'change' event on cancel,
    // but focus returns to the window
    const handleFocus = () => {
      setTimeout(() => {
        if (!resolved) {
          resolved = true;
          document.body.removeChild(input);
          resolve(null);
        }
        window.removeEventListener('focus', handleFocus);
      }, 500);
    };
    window.addEventListener('focus', handleFocus);

    input.click();
  });
}

/** An extracted AdPlug song, applied as the current song. */
async function applyAdPlugSong(song: import('@/engine/TrackerReplayer').TrackerSong, fileName: string): Promise<void> {
  if (song.patterns.length > 0 && song.format) {
    song.patterns[0].importMetadata = {
      ...song.patterns[0].importMetadata,
      sourceFormat: song.format,
    } as typeof song.patterns[0]['importMetadata'];
  }
  await applySong({
    instruments: song.instruments, patterns: song.patterns, order: song.songPositions,
    bpm: song.initialBPM, speed: song.initialSpeed,
    metadata: { name: importedSongTitle(song.name), description: `Imported from ${fileName}` },
    originalModuleData: null,
    engine: {
      adplugFileData: song.adplugFileData,
      adplugFileName: song.adplugFileName,
      adplugTicksPerRow: (song as { adplugTicksPerRow?: number }).adplugTicksPerRow,
      // The tunes of the file (Westwood ADL, ...): the tracker's live subsong switch reopens at one.
      ...({ fileSubsongs: song.fileSubsongs } as object),
    },
    // OPL3Synth is created on demand at play; creating it during the drop
    // makes an audible transient.
    preload: false,
  }, 'import');
}

export async function loadAdPlugFile(file: File, companionFiles?: Map<string, ArrayBuffer>, subsong?: number): Promise<FileLoadResult> {
  try {
    const arrayBuffer = await file.arrayBuffer();

    // Build companion list for formats that need them.
    // If no companions were passed explicitly, check the UI store
    // (populated by folder/multi-file drops via GlobalDragDropHandler).
    const companions: Array<{ name: string; data: ArrayBuffer }> = [];
    const fnLower = file.name.toLowerCase();

    if (!companionFiles) {
      try {
        const { useUIStore } = await import('@stores/useUIStore');
        const pending = useUIStore.getState().pendingCompanionFiles;
        if (pending.length > 0) {
          companionFiles = new Map();
          for (const cf of pending) {
            companionFiles.set(cf.name, await cf.arrayBuffer());
          }
          useUIStore.getState().setPendingCompanionFiles([]);
        }
      } catch { /* store unavailable */ }
    }

    // SCI needs <prefix>patch.003
    if (fnLower.endsWith('.sci') && companionFiles) {
      for (const [name, data] of companionFiles) {
        if (name.toLowerCase().endsWith('patch.003') || name.toLowerCase().endsWith('.003')) {
          companions.push({ name, data });
        }
      }
    }

    // SNG (AdLib Tracker) needs .ins companion
    if (fnLower.endsWith('.sng') && companionFiles) {
      for (const [name, data] of companionFiles) {
        if (name.toLowerCase().endsWith('.ins')) {
          companions.push({ name, data });
        }
      }
    }

    // Try WASM extraction first — for CmodPlayer-based formats this gives us
    // editable patterns + OPL3 instruments playable through OPL3Synth
    try {
      // Stop ALL audio immediately — streaming player, transport, and synth voices.
      // This must happen BEFORE extraction starts so the old song doesn't keep
      // playing while the async extraction runs.
      try {
        const { getAdPlugPlayer } = await import('@/lib/import/AdPlugPlayer');
        getAdPlugPlayer().stop();
      } catch { /* player may not be initialized */ }

      const { useTransportStore } = await import('@stores/useTransportStore');
      const { getToneEngine } = await import('@/engine/ToneEngine');
      useTransportStore.getState().stop();
      getToneEngine().releaseAll();

      const { extractAdPlugPatterns } = await import('@/lib/import/formats/AdPlugWasmExtractor');
      const extractCompanions = companions.length > 0 ? companions : undefined;
      const song = await extractAdPlugPatterns(arrayBuffer, file.name, extractCompanions, subsong);
      if (song) {
        await applyAdPlugSong(song, file.name);
        // A subsong switch is not an import: the SUBSONG box shows the tune, no toast.
        if (subsong === undefined) notify.success(`Imported "${song.name}" — ${song.patterns.length} patterns, ${song.instruments.length} instruments`);
        return { success: true, message: `Imported editable: ${song.name}` };
      }
    } catch (err) {
      console.warn('[AdPlug] WASM extraction failed, falling back to streaming:', err);
    }

    // The WASM extractor returns null for a song with no notes (a New Song
    // template), which would open it in the read-only streaming player with
    // no instruments. Formats the TS parser reads (RAD, HSC, DRO, IMF, CMF)
    // open editable through it instead, as parseModuleToSong already does.
    if (detectFormatFromContent(file.name, new Uint8Array(arrayBuffer))?.nativeParser?.parseFn === 'parseAdPlugFile') {
      try {
        const { parseAdPlugFile } = await import('@/lib/import/formats/AdPlugParser');
        const song = parseAdPlugFile(arrayBuffer, file.name);
        if (song) {
          await applyAdPlugSong(song, file.name);
          return { success: true, message: `Imported editable: ${song.name}` };
        }
      } catch (err) {
        console.warn('[AdPlug] TS parse failed, falling back to streaming:', err);
      }
    }

    // Extraction failed or format not supported — fall back to streaming player.
    // Streaming audio is opaque (read-only patterns, if any).
    const { getAdPlugPlayer } = await import('@/lib/import/AdPlugPlayer');
    const player = getAdPlugPlayer();

    // Reuse companions built above for streaming player too
    const streamCompanions: Array<{ name: string; data: Uint8Array }> = companions.map(c => ({
      name: c.name,
      data: new Uint8Array(c.data),
    }));

    // Streaming player: auto-play since there's no pattern extraction
    let ok = await player.load(arrayBuffer, file.name, streamCompanions, true);

    if (!ok) {
      // For companion-dependent formats, prompt user to select the companion file
      const needsCompanion = fnLower.endsWith('.sng') || fnLower.endsWith('.sci');
      if (needsCompanion && companions.length === 0) {
        const companionExt = fnLower.endsWith('.sng') ? '.ins' : '.003';
        const companionFile = await promptForCompanionFile(companionExt, file.name);
        if (companionFile) {
          const companionData = await companionFile.arrayBuffer();
          companions.push({ name: companionFile.name, data: companionData });

          // Retry WASM extraction with companion
          try {
            const { extractAdPlugPatterns } = await import('@/lib/import/formats/AdPlugWasmExtractor');
            const song = await extractAdPlugPatterns(arrayBuffer, file.name, companions, subsong);
            if (song) {
              await applyAdPlugSong(song, file.name);
              notify.success(`Imported "${song.name}" — ${song.patterns.length} patterns, ${song.instruments.length} instruments`);
              return { success: true, message: `Imported editable: ${song.name}` };
            }
          } catch { /* extraction failed, try streaming */ }

          // Extraction failed with companion — retry streaming
          const retryCompanions = companions.map(c => ({
            name: c.name,
            data: new Uint8Array(c.data),
          }));
          ok = await player.load(arrayBuffer, file.name, retryCompanions, true);
        }
      }
      if (!ok) {
        const { adplugLoadError } = await import('@/lib/import/adplugLoadError');
        return { success: false, error: adplugLoadError(file.name, arrayBuffer) };
      }
    }

    const meta = player.meta;
    const title = meta?.title || songNameFromFilename(file.name);
    const type = meta?.formatType || 'OPL';
    notify.success(`Playing ${type}: ${title}`);

    return { success: true, message: `Playing ${type}: ${title}` };
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    return { success: false, error: `Failed to load AdPlug file: ${msg}` };
  }
}
