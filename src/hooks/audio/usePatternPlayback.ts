/**
 * usePatternPlayback - Real-time tick-based pattern playback
 *
 * Uses TrackerReplayer for ALL playback - same architecture as Amiga hardware:
 * - CIA timer fires every tick (2.5 / BPM seconds)
 * - Tick 0: read row data, trigger notes
 * - Ticks 1+: process continuous effects
 */

import { resumePointAfterReload, tuneIdentity } from '@/lib/tracker/playhead';
import { masterChainKey } from '@utils/masterChainKey';
import { useEffect, useMemo, useRef, startTransition } from 'react';
import { useShallow } from 'zustand/react/shallow';
import { useTrackerStore, useTransportStore, useInstrumentStore, useAudioStore, useSettingsStore , useFormatStore } from '@stores';
import { useMixerStore } from '@stores/useMixerStore';
import { useEditorStore } from '@stores/useEditorStore';
import { getToneEngine } from '@engine/ToneEngine';
import { setFormatPlaybackRow, setFormatPlaybackPlaying } from '@engine/FormatPlaybackState';
import { useWasmPositionStore } from '@stores/useWasmPositionStore';
import { getTrackerReplayer } from '@engine/TrackerReplayer';
import { clickOnBeat } from '@engine/metronomeClick';
import { songRow } from '@engine/songClock';
import { getTrackerScratchController } from '@engine/TrackerScratchController';
import type { UADEEngine } from '@engine/uade/UADEEngine';
import { liveTrackerSong, liveSongFormat } from '@/lib/song/liveSong';
import { playsAsOpaqueUADE, WASM_ENGINES, type WASMSingletonEngine } from '@engine/replayer/wasmEngineRegistry';
import { registerPitchEngine, unregisterPitchEngine } from '@engine/replayer/nativeEnginePitch';
import { OPAQUE_UADE_FRAMES_PER_ROW } from '@engine/uade/uadeLoadArgs';
import { playOpaqueUadeFrom } from '@engine/uade/opaqueUadeStart';
import { registerPlayingEngine } from '@engine/replayer/NativeEngineRouting';
import { computePlaybackFollow } from '@/lib/tracker/playbackFollow';
import { computeEffectiveSongOrder } from '@/lib/tracker/playbackOrder';
import { gtUltraOwnsTransport } from '@engine/gtultra/gtUltraTransport';
import { panesHoldTheirPatterns, setPlayingPattern } from '@stores/useSplitPatternStore';

export const usePatternPlayback = () => {
  const { patterns, currentPatternIndex, setCurrentPattern, patternOrder, currentPositionIndex, setCurrentPosition, } = useTrackerStore(useShallow((s) => ({
    patterns: s.patterns,
    currentPatternIndex: s.currentPatternIndex,
    setCurrentPattern: s.setCurrentPattern,
    patternOrder: s.patternOrder,
    currentPositionIndex: s.currentPositionIndex,
    setCurrentPosition: s.setCurrentPosition,
    })));
  const { channelTrackTables, musiclineFileData, jamCrackerFileData, furnaceNative, tfmxTimingTable } = useFormatStore(useShallow((s) => ({
    channelTrackTables: s.channelTrackTables,
    musiclineFileData: s.musiclineFileData,
    jamCrackerFileData: s.jamCrackerFileData,
    furnaceNative: s.furnaceNative,
    tfmxTimingTable: s.tfmxTimingTable,
  })));
  const linearPeriods = useEditorStore((s) => s.linearPeriods);
  const { isPlaying, isLooping, bpm, beatTicks, setCurrentRowThrottled } = useTransportStore(useShallow((s) => ({
    isPlaying: s.isPlaying,
    isLooping: s.isLooping,
    bpm: s.bpm,
    beatTicks: s.beatTicks,
    // setCurrentRow removed — accessed via getState() where needed
    setCurrentRowThrottled: s.setCurrentRowThrottled,
  })));
  const { instruments, instrumentLoadVersion } = useInstrumentStore(useShallow((s) => ({ instruments: s.instruments, instrumentLoadVersion: s.instrumentLoadVersion })));
  const { masterEffects, presetGainCompensationDb, masterEffectsBypassed } = useAudioStore(useShallow((s) => ({ masterEffects: s.masterEffects, presetGainCompensationDb: s.presetGainCompensationDb, masterEffectsBypassed: s.masterEffectsBypassed })));
  // Pattern depends on currentPatternIndex and currentPositionIndex.
  // We use refs for these to prevent the main playback loop from restarting 
  // every time the UI position updates.
  const currentPositionIndexRef = useRef(currentPositionIndex);
  useEffect(() => {
    currentPositionIndexRef.current = currentPositionIndex;
  }, [currentPositionIndex]);

  const currentPatternIndexRef = useRef(currentPatternIndex);
  useEffect(() => {
    currentPatternIndexRef.current = currentPatternIndex;
  }, [currentPatternIndex]);

  const actualPatternIndex = patternOrder[currentPositionIndex] ?? currentPatternIndex;
  const pattern = patterns[actualPatternIndex];
  const engineRef = useRef(getToneEngine());
  const replayerRef = useRef(getTrackerReplayer());
  // Keep refs up to date via effect (not during render)
  useEffect(() => {
    engineRef.current = getToneEngine();
    replayerRef.current = getTrackerReplayer();
  });

  // Refs for pattern data — always current, used inside effects that shouldn't
  // re-trigger on every cell edit (transpose, fill, humanize, etc.)
  const patternRef = useRef(pattern);
  const patternsRef = useRef(patterns);
  const patternOrderRef = useRef(patternOrder);
  const tfmxTimingTableRef = useRef(tfmxTimingTable);
  useEffect(() => {
    patternRef.current = pattern;
    patternsRef.current = patterns;
    patternOrderRef.current = patternOrder;
    tfmxTimingTableRef.current = tfmxTimingTable;
  });

  // Ref for instruments — prevents the main playback effect from restarting
  // on every instrument knob change (which would cause full song reloads)
  const instrumentsRef = useRef(instruments);
  useEffect(() => {
    instrumentsRef.current = instruments;
  }, [instruments]);

  // Structural fingerprint — changes only when the pattern structure changes
  // (add/remove channels, change length, different module format), NOT on cell
  // content edits. This prevents the heavy stop/loadSong/play cycle on every edit.
  // Stable key for pattern order — only changes when the order content changes,
  // not on every unrelated Immer mutation that produces a new array reference.
  const patternOrderKey = useMemo(() => patternOrder.join(','), [patternOrder]);

  const patternStructureKey = useMemo(() => {
    if (!pattern) return '';
    return `${patterns.length}:${pattern.length}:${pattern.importMetadata?.sourceFormat ?? ''}:${patternOrderKey}:v${instrumentLoadVersion}`;
  }, [patterns.length, pattern?.length, pattern?.importMetadata?.sourceFormat, patternOrderKey, instrumentLoadVersion]);

  // Track if we've started playback
  const hasStartedRef = useRef(false);
  /** Tune identity (lib/tracker/playhead) the replayer last loaded: a reload onto another tune starts at its start. */
  const loadedTuneRef = useRef<string | null>(null);
  /** Track whether MusicLine song was loaded into the replayer — persists across stop/play.
   *  Reset when musiclineFileData changes (new song loaded). */
  const mlLoadedRef = useRef(false);
  const prevMlFileDataRef = useRef(musiclineFileData);
  if (musiclineFileData !== prevMlFileDataRef.current) {
    prevMlFileDataRef.current = musiclineFileData;
    mlLoadedRef.current = false;
  }
  // UADE live channel data subscription cleanup
  const uadeChannelUnsubRef = useRef<(() => void) | null>(null);
  // UADE live row counter (increments on note triggers during playback)
  const uadeLiveRowRef = useRef(0);

  // Counter to distinguish replayer-driven position changes from user-driven ones.
  // Was boolean; changed to counter to handle high-BPM songs where multiple patterns
  // advance within one 250ms scheduler batch (each onRowChange increments; effect resets
  // to 0). With a boolean, the second effect run would see false → needsReload = true
  // → replayer stops and restarts → audible gap.
  const replayerAdvancedRef = useRef(0);

  // Sync BPM changes to engine (for visualization, metronome, etc.)
  useEffect(() => {
    engineRef.current.setBPM(bpm);
    replayerRef.current.applyLiveTransportBPM(bpm);
  }, [bpm]);

  // The song's beat got another length at the same BPM: the effects with Sync on follow it.
  useEffect(() => {
    void engineRef.current.updateBpmSyncedEffects(useTransportStore.getState().bpm);
  }, [beatTicks]);

  // Sync master effects — only rebuild when the list structure changes
  // (add/remove/enable/disable/reorder), NOT on parameter or wet changes.
  // Parameter updates are handled by updateMasterEffectParams in the store.
  // Note: selectedChannels and channelRole are included so that toggling channel routing
  // triggers a rebuild (channel-targeted effects are routed via WASM isolation).
  // The preset make-up gain is built into the chain (MasterEffectsChain), so a
  // change of it alone, with the same effects, must rebuild too.
  const masterEffectsKey = useMemo(
    () => `${masterEffectsBypassed ? 'bypassed' : 'on'}#${masterChainKey(masterEffects, presetGainCompensationDb)}`,
    [masterEffects, presetGainCompensationDb, masterEffectsBypassed]
  );
  useEffect(() => {
    engineRef.current.rebuildMasterEffects(masterEffects);
  }, [masterEffectsKey]);

  // Sync channel settings when pattern changes
  useEffect(() => {
    if (pattern) {
      const engine = engineRef.current;
      pattern.channels.forEach((channel, idx) => {
        const volumeDb = channel.volume > 0 ? -60 + (channel.volume / 100) * 60 : -Infinity;
        engine.setChannelVolume(idx, volumeDb);
        engine.setChannelPan(idx, channel.pan);
      });
      engine.updateMuteStates(pattern.channels.map(ch => ({ muted: ch.muted, solo: ch.solo })));
      // The pattern knows nothing of a muted or soloed mixer group.
      if (useMixerStore.getState().groups.length > 0) useMixerStore.getState().reapplyAllMutes();
    }
  }, [pattern]);

  // Hot-swap pattern data into running replayer on any content change.
  // The scheduler reads this.song.patterns on every tick, so updating the
  // reference is enough — no stop/reload/play cycle needed. This makes
  // transpose, cell edits, fills, and humanize take effect immediately.
  useEffect(() => {
    const replayer = replayerRef.current;
    if (replayer.isPlaying()) {
      replayer.updatePatterns(patterns);
    }
  }, [patterns]);

  // Hot-swap instrument list into the replayer when instruments change.
  // Without this, instruments added/modified after loadSong are invisible to
  // the replayer's instrumentMap, causing notes on those instruments to be silent.
  // Works both during playback AND while stopped (so the next play() is current).
  useEffect(() => {
    const replayer = replayerRef.current;
    replayer.updateInstruments(instruments);
  }, [instruments]);

  // When in loop mode, track which pattern is being looped so that position
  // changes (clicking position buttons) trigger a reload with the new pattern.
  // In song mode this is -1 so it doesn't interfere with patternStructureKey.
  const loopTargetKey = isLooping ? actualPatternIndex : -1;

  // Handle playback start/stop and structural changes (channel count, format, etc.)
  // NOTE: uses patternStructureKey instead of pattern/patterns to avoid full reloads
  // on cell content edits. Content changes are handled by the hot-swap effect above.
  useEffect(() => {
    // GoatTracker Ultra plays in its own engine (useTransportStore routes play/stop
    // to gtUltraPlay/gtUltraStop). Starting TrackerReplayer here would run an empty
    // libopenmpt XM that streams 4 silent scope channels over GT's 3 and blanks the VUs.
    if (gtUltraOwnsTransport(useFormatStore.getState().editorMode)) return;
    const replayer = replayerRef.current;
    const pattern = patternRef.current;
    const patterns = patternsRef.current;

    // IF we are playing and the song structure changed, we need to RELOAD the song in the replayer
    // otherwise it won't know about the new patterns (like B/D animation helpers)
    if (isPlaying && pattern) {
      // Determine if we need to reload.
      // Use the replayerAdvancedRef flag to detect natural position advances.
      // The old approach (comparing replayer.getCurrentPosition() with store position)
      // failed because the replayer's 100ms lookahead scheduling meant it was often
      // 1+ positions ahead of the store when React re-rendered, causing false reloads.
      const wasReplayerAdvanced = replayerAdvancedRef.current > 0;
      replayerAdvancedRef.current = 0;

      // Phase 5.3: when a WASM engine drives playback, the TS scheduler is
      // skipped entirely, so replayerAdvancedRef never increments. Treat all
      // re-renders during WASM-backed playback as natural (no reload needed).
      const isNaturalAdvancement = hasStartedRef.current &&
                                   replayer.isPlaying() &&
                                   (wasReplayerAdvanced || replayer.isSuppressNotes);

      // A live Play Song <-> Play Pattern switch must rebuild the loop set even
      // mid-playback (where isNaturalAdvancement would otherwise suppress reload).
      const forceReload = replayer.forceReloadOnce;
      replayer.forceReloadOnce = false;

      const needsReload = hasStartedRef.current && (forceReload || !isNaturalAdvancement);

      // Per-channel formats (MusicLine etc.) have no importMetadata.sourceFormat on their
      // single-voice PART patterns. Fall back to 'MOD' (Amiga period math) not 'XM'.
      const format = liveSongFormat(pattern.importMetadata?.sourceFormat as string | undefined);

      // ── UADE: opaque song player — bypass TrackerReplayer entirely ──────
      // Only when UADE plays it: a 'UADE' grid on a song with an engine of
      // its own (UADE's scan drew the grid) goes through the replayer, which
      // starts that engine.
      if (format === 'UADE' && playsAsOpaqueUADE(format, useFormatStore.getState() as unknown as Record<string, unknown>, instrumentsRef.current)) {
        if (!hasStartedRef.current) {
          hasStartedRef.current = true;
          uadeLiveRowRef.current = 0;
          if ((window as any).PLAYBACK_DEBUG) console.log('[Playback] Starting UADE playback (opaque song player)');
          // Find the UADESynth instrument instance and trigger playback directly.
          // Must await engine readiness — setInstrument() is fire-and-forget during preload.
          const engine = getToneEngine();
          const uadeInst = instrumentsRef.current.find(i => i.synthType === 'UADESynth');
          if (uadeInst) {
            const key = engine.getInstrumentKey(uadeInst.id, -1);
            let synth = engine.instruments.get(key);
            // If the synth isn't in the map yet (preload race), create it now
            if (!synth) {
              if ((window as any).PLAYBACK_DEBUG) console.log('[Playback] UADESynth not cached, creating via getInstrument');
              synth = engine.getInstrument(uadeInst.id, uadeInst) ?? undefined;
            }
            if (synth && 'getEngine' in synth) {
              const uadeEngine = (synth as { getEngine: () => UADEEngine }).getEngine();
              // The position Play started at, read now (the follow below moves the store once the song runs).
              const startPos = currentPositionIndexRef.current;
              const startRow = useTransportStore.getState().currentRow;
              uadeEngine.ready().then(() => {
                if ((window as any).PLAYBACK_DEBUG) console.log('[Playback] UADE engine ready, starting playback');
                // Play / Play Pattern at the cursor: the song starts at the transport's position, not the top.
                playOpaqueUadeFrom(uadeEngine, liveTrackerSong(), { songPos: startPos, row: startRow }, uadeEngine.output.context.sampleRate);
                // Channel-targeted master effects resolve the playing engine; the classic resolver knows no UADE.
                registerPlayingEngine(uadeEngine);
                // The opaque route skips startNativeEngines: UADE joins the slider and tracker scratch fan-out here. It
                // plays through UADESynth on the synth bus, whose resampler must then stay at 1 (not direct-routed).
                const uadeDesc = WASM_ENGINES.find((d) => d.key === 'UADEEditable');
                if (uadeDesc) registerPitchEngine({ ...uadeDesc, needsDirectRouting: false }, uadeEngine as unknown as WASMSingletonEngine);

                // Subscribe to channel data for playback position tracking.
                // Pattern data is pre-populated at import time via scan — we just
                // need to advance the row/pattern cursor as the song plays.
                // Use totalFrames to compute position matching the scan's fixed row rate.
                uadeChannelUnsubRef.current?.();
                const framesPerRow = OPAQUE_UADE_FRAMES_PER_ROW; // ~5292 at standard Amiga rate (the row preview names a row by the same number)
                uadeChannelUnsubRef.current = uadeEngine.onChannelData((_channels, totalFrames) => {
                  // TFMX: use timing table for position sync instead of fixed framesPerRow
                  const tt = tfmxTimingTableRef.current;
                  if (tt && tt.length > 0) {
                    // Convert totalFrames to jiffies (PAL Amiga VBlank = 50 Hz = 882 samples at 44100)
                    const jiffies = Math.floor(totalFrames / 882);

                    // Binary search the timing table for current position
                    let lo = 0, hi = tt.length - 1;
                    while (lo < hi) {
                      const mid = (lo + hi + 1) >> 1;
                      if (tt[mid].cumulativeJiffies <= jiffies) lo = mid;
                      else hi = mid - 1;
                    }

                    const entry = tt[lo];
                    const patternIdx = entry.patternIndex;
                    const rowInPattern = entry.row;

                    const store = useTrackerStore.getState();
                    setPlayingPattern(store.patternOrder[patternIdx] ?? patternIdx);
                    if (patternIdx !== store.currentPositionIndex && patternIdx < store.patternOrder.length) {
                      startTransition(() => {
                        if (panesHoldTheirPatterns(patternIdx)) return;
                        setCurrentPosition(patternIdx, true);
                        setCurrentPattern(store.patternOrder[patternIdx] ?? patternIdx, true);
                      });
                    }
                    setCurrentRowThrottled(rowInPattern, store.patterns[store.patternOrder[patternIdx] ?? patternIdx]?.length ?? 64, true);
                    // Drive FormatPlaybackState so PatternEditorCanvas RAF loop scrolls in format mode
                    setFormatPlaybackRow(rowInPattern);
                    setFormatPlaybackPlaying(true);
                    return; // Skip standard framesPerRow calculation
                  }

                  const globalRow = Math.floor(totalFrames / framesPerRow);
                  const store = useTrackerStore.getState();
                  const pLen = store.patterns[0]?.length ?? 64;
                  const patternIdx = Math.floor(globalRow / pLen);
                  const rowInPattern = globalRow % pLen;

                  setPlayingPattern(store.patternOrder[patternIdx] ?? patternIdx);
                  // Update pattern position if needed
                  if (patternIdx !== store.currentPositionIndex && patternIdx < store.patternOrder.length) {
                    startTransition(() => {
                      if (panesHoldTheirPatterns(patternIdx)) return;
                      setCurrentPosition(patternIdx, true);
                      setCurrentPattern(store.patternOrder[patternIdx] ?? patternIdx, true);
                    });
                  }

                  setCurrentRowThrottled(rowInPattern, pLen, true);
                });
              }).catch(err => {
                console.error('[Playback] UADE engine ready failed:', err);
              });
            } else {
              console.warn('[Playback] UADESynth not found or missing getEngine (key=' + key + ', synth=' + synth + ')');
            }
          } else {
            console.warn('[Playback] No UADESynth instrument config found in store');
          }
        }
        return;
      }

      // ── JamCracker: opaque WASM player — bypass TrackerReplayer reload loop ─
      // JamCracker uses its own WASM engine for playback. The replayer's internal
      // scheduler runs but suppressNotes=true, so replayer.isPlaying() returns
      // false → needsReload=true on EVERY effect re-fire → infinite loadSong/play
      // cycle that restarts the engine from position 0. Fix: start once via
      // loadSong+play, then ALWAYS return early. Position is tracked via
      // useWasmPositionStore, wired in startNativeEngines.
      if (format === 'JamCracker' && jamCrackerFileData) {
        if (!hasStartedRef.current) {
          hasStartedRef.current = true;
          loadedTuneRef.current = tuneIdentity(useFormatStore.getState());
          // Build the song config and start the engine via the normal path
          // (loadSong → replayer.play → startNativeEngines → JamCracker loadTune+play)
          const modData = pattern.importMetadata?.modData;
          replayer.loadSong(liveTrackerSong({
            name: pattern.importMetadata?.sourceFile ?? pattern.name ?? 'Untitled',
            format,
            patterns,
            songPositions: patternOrderRef.current,
            songLength: modData?.songLength ?? patternOrderRef.current.length,
            restartPosition: modData?.restartPosition ?? 0,
            numChannels: pattern.channels.length,
            initialSpeed: useTransportStore.getState().speed,
            initialBPM: useTransportStore.getState().bpm,
            linearPeriods,
            instruments: instrumentsRef.current,
          }));
          getTrackerScratchController().notifyPlaybackStarted();
          replayer.play().catch((err) => {
            console.error('Failed to start JamCracker playback:', err);
          });
        }
        return;
      }

      // ── MusicLine: opaque WASM player — bypass reload loop ──────────────
      // Same pattern as JamCracker: MusicLineEngine handles playback via WASM.
      // The replayer advances positions internally, changing the pattern key,
      // which would trigger needsReload=true and restart the engine.
      // Only bypass when isPlaying — when stopped, fall through to the stop handler
      // so hasStartedRef resets and the next play works.
      if (isPlaying && musiclineFileData && channelTrackTables && channelTrackTables.length > 0) {
        if (!hasStartedRef.current) {
          hasStartedRef.current = true;
          // Only loadSong on very first play — it calls stop() internally which
          // kills any running engine. On replay, just call play() which triggers
          // startNativeEngines (that handles loadSong at the engine level).
          if (!mlLoadedRef.current) {
            mlLoadedRef.current = true;
            loadedTuneRef.current = tuneIdentity(useFormatStore.getState());
            const modData = pattern.importMetadata?.modData;
            replayer.loadSong(liveTrackerSong({
              name: pattern.importMetadata?.sourceFile ?? pattern.name ?? 'Untitled',
              format,
              patterns,
              songPositions: patternOrderRef.current,
              songLength: modData?.songLength ?? patternOrderRef.current.length,
              restartPosition: modData?.restartPosition ?? 0,
              numChannels: pattern.channels.length,
              initialSpeed: useTransportStore.getState().speed,
              initialBPM: useTransportStore.getState().bpm,
              linearPeriods,
              instruments: instrumentsRef.current,
            }));
          }
          getTrackerScratchController().notifyPlaybackStarted();
          replayer.play().catch((err) => {
            console.error('Failed to start MusicLine playback:', err);
          });
        }
        return;
      }

      // Skip reload if forcePosition was just called — the replayer already seeked.
      // But only skip if we've already loaded a song (hasStartedRef.current).
      // If the replayer hasn't started yet, we MUST proceed to loadSong even if
      // forcePosition was called (e.g. play button calls forcePosition before the
      // effect fires for a newly loaded song).
      if (replayer.skipNextReload) {
        replayer.skipNextReload = false;
        if (hasStartedRef.current) {
          return;
        }
      }

      if (!hasStartedRef.current || needsReload) {
        hasStartedRef.current = true;

        if (needsReload) {
          if ((window as any).PLAYBACK_DEBUG) console.log(`[Playback] Reloading: replayerPos=${replayer.getCurrentPosition()}, storePos=${currentPositionIndexRef.current}`);
        }
        const modData = pattern.importMetadata?.modData;

        if ((window as any).PLAYBACK_DEBUG) console.log(`[Playback] ${needsReload ? 'Reloading' : 'Starting'} real-time playback (${format})`);

        let effectivePatterns = patterns;
        // For per-channel formats (MusicLine etc.), each PART pattern has only 1 channel,
        // but the song has N channels (one per track table). Use the track table count.
        let effectiveNumChannels = (channelTrackTables && channelTrackTables.length > 0)
          ? channelTrackTables.length
          : pattern.channels.length;

        // --- Pattern Order Mode ---
        // The order handed to the replayer is ALWAYS the song's real order: the
        // coordinator resolves the displayed pattern through it, and every
        // engine-driven format reports positions into the real order regardless
        // of what we load. Play Pattern is a loop RANGE over that order, applied
        // below once the song is loaded.
        const effectiveOrder = computeEffectiveSongOrder(
          isLooping,
          patternOrderRef.current,
          currentPositionIndexRef.current,
        );
        const effectiveSongPositions = effectiveOrder.songPositions;
        const effectiveSongLength = effectiveOrder.songLength;

        // Save current replayer state if reloading
        const currentSongPos = replayer.getCurrentPosition();
        const currentRow = replayer.getCurrentRow();

        // NOTE: WASM synth readiness is awaited inside replayer.play() via
        // engine.ensureWASMSynthsReady(). No need for a duplicate fire-and-forget call here.

        // Load song into TrackerReplayer
        const prevTune = loadedTuneRef.current;
        loadedTuneRef.current = tuneIdentity(useFormatStore.getState());
        const furnaceData = pattern.importMetadata?.furnaceData;
        replayer.loadSong(liveTrackerSong({
          // Playback's choices over the current song (liveTrackerSong - the
          // same song the exporters take; this listed ~80 store fields inline).
          name: pattern.importMetadata?.sourceFile ?? pattern.name ?? 'Untitled',
          format,
          patterns: effectivePatterns,
          instruments: instrumentsRef.current,
          songPositions: effectiveSongPositions,
          songLength: effectiveSongLength,
          restartPosition: modData?.restartPosition ?? 0,
          numChannels: effectiveNumChannels,
          initialSpeed: useTransportStore.getState().speed,
          initialBPM: useTransportStore.getState().bpm,
          linearPeriods,
          tfmxTimingTable: tfmxTimingTableRef.current ?? undefined,
        }));

        // Apply Furnace compat flags, chip flags, and tuning to the dispatch engine
        const hasCompatFlags = furnaceData?.compatFlags && Object.keys(furnaceData.compatFlags).length > 0;
        // The format store holds the chip flags the editor changes (SNES echo panel); the
        // song copy is only the state at load.
        const chipFlags = useFormatStore.getState().furnaceNative?.chipFlags ?? furnaceData?.chipFlags;
        const hasChipFlags = chipFlags && chipFlags.some(f => f && f.length > 0);
        const hasTuning = furnaceData?.tuning !== undefined;
        if (hasCompatFlags || hasChipFlags || hasTuning) {
          import('@engine/furnace-dispatch/FurnaceDispatchEngine').then(({ FurnaceDispatchEngine }) => {
            const engine = FurnaceDispatchEngine.getInstance();

            engine.applySongDispatchSettings({ ...furnaceData, compatFlags: furnaceNative?.compatFlags ?? furnaceData?.compatFlags, chipFlags, tuning: furnaceNative?.tuning ?? furnaceData?.tuning }, furnaceNative?.chipIds);
          });
        }

        // Apply stored stereo separation (overrides format default from loadSong):
        // mode + both values, as DeckEngine does — mode/ModPlug never reached the tracker replayer.
        {
          const sep = useSettingsStore.getState();
          replayer.setStereoSeparation(sep.stereoSeparation);
          replayer.setModplugSeparation(sep.modplugSeparation);
          replayer.setStereoSeparationMode(sep.stereoSeparationMode);
        }

        // The Cinter4 WASM player is linear (no tracker-driven position) — forward the
        // target position to it as a 50 Hz tick so Play Pattern / mid-song start actually
        // move the audio. tick = (patternIndex * 64 + row) * speed (decompiled Cinter is
        // speed-recovered 64-row patterns). No-op for other formats.
        const seekCinter4 = (patIdx: number, row: number): void => {
          if ((format as string) !== 'Cinter4') return;
          const spd = useTransportStore.getState().speed || 6;
          void import('@/engine/cinter4/Cinter4Engine').then(({ Cinter4Engine }) => {
            if (Cinter4Engine.hasInstance()) Cinter4Engine.getInstance().seekTo((patIdx * 64 + row) * spd);
          });
        };

        // Play Pattern is a loop over one song position of the real order, not
        // a truncated order. Applied on every (re)start so the range follows
        // the position the user is on.
        if (effectiveOrder.loopRange) {
          replayer.setPatternLoop(effectiveOrder.loopRange.start, effectiveOrder.loopRange.end);
        } else {
          replayer.clearPatternLoop();
        }

        if (needsReload) {
          if (isLooping) {
            // Loop-mode position change: restart at the top of the looped
            // position — which is a real index into the song order now.
            replayer.seekTo(effectiveOrder.loopRange?.start ?? 0, 0);
            seekCinter4(actualPatternIndex, 0);
          } else {
            // Restore position after structural reload in song mode.
            // If the position is out of bounds (e.g. pattern order shrunk), seekTo handles clamping.
            // (a subsong switch resumes at the start of its tune: lib/tracker/playhead)
            const resume = resumePointAfterReload(prevTune, tuneIdentity(useFormatStore.getState()), currentSongPos, currentRow);
            replayer.seekTo(resume.songPos, resume.row);
            seekCinter4(effectiveSongPositions[resume.songPos] ?? resume.songPos, resume.row);
          }
        } else if (isLooping) {
          // Pattern-loop initial start: begin at the top of the looped song
          // position rather than at the cursor row.
          replayer.seekTo(effectiveOrder.loopRange?.start ?? 0, 0);
          seekCinter4(actualPatternIndex, 0);
        } else {
          // Initial start (song mode): seek to the current cursor position so playback
          // begins where the user is looking, not from the top of the song.
          const startPos = currentPositionIndexRef.current;
          const startRow = useTransportStore.getState().currentRow;
          if (startPos > 0 || startRow > 0) {
            replayer.seekTo(startPos, startRow);
            seekCinter4(effectiveSongPositions[startPos] ?? startPos, startRow);
          }
        }

        // Set callbacks for UI updates
        let lastPatternNum = -1;
        let lastPosition = -1;

        replayer.onRowAudio = (row, time) => { clickOnBeat(row, time); songRow(row, time); };
        replayer.onRowChange = (row, patternNum, position) => {
          // Always update currentRow so external consumers (MK2 displays, etc.)
          // can follow playback via the transport store.
          const currentPatterns = patternsRef.current;
          setPlayingPattern(patternNum);
          setCurrentRowThrottled(row, currentPatterns[patternNum]?.length ?? 64, true);

          // An engine-driven song plays inside its own engine, so the
          // replayer's `getStateAtTime()` keeps handing back the last state its
          // scheduler left — stale, not null — and the pattern editor, which
          // trusts it, draws a play head that never moves.
          //
          // `useWasmPositionStore` is the channel the editor checks FIRST for
          // exactly this reason ("bypasses replayer which returns stale
          // state"), and this callback already has the right row: measured
          // 2026-09-24 on SunTronic, `onRowChange` delivered rows 1..40 in
          // order while the grid sat still, and the editor's null-state
          // fallback never ran because the state was stale rather than absent.
          //
          // This used to be `if (sonixFileData)`. Sonix was not special — it
          // was the last format anyone had chased down, so it is the only one
          // that got the fix. Every format whose notes are suppressed has the
          // same problem, which is why "almost no formats display correctly in
          // the pattern editor" (2026-09-24).
          //
          // `isSuppressNotes` is the condition, measured rather than guessed:
          // on SunTronic the probe read `suppressNotes=true engineDispatch=false`,
          // so the narrower "engine owns the dispatch" flag would have missed
          // it — and missed it silently, which is how this survived so long.
          //
          // Engines that report their own position (Hippel, TFMX, Hively,
          // MusicLine, ...) own it: this scheduler row is ignored for them,
          // since it runs at the song's nominal tempo and the two alternated.
          if (replayer.isSuppressNotes) {
            useWasmPositionStore.getState().setSchedulerPosition(row, position);
          }

          // During playback, the standard pattern editor RAF loop reads position
          // directly from getStateAtTime() — no React store updates needed for
          // row scrolling. Only update React stores on pattern/position jumps.
          if (patternNum !== lastPatternNum || position !== lastPosition) {
            lastPatternNum = patternNum;
            lastPosition = position;
            replayerAdvancedRef.current++;
            setTimeout(() => {
              // In pattern-loop (Play Pattern) the replayer's song is a 1-entry
              // list, so `position` is always 0 — feeding it to setCurrentPosition
              // rewrites currentPatternIndex = patternOrder[0], yanking the editor
              // to song pos 000 and restarting the loop on pattern 0. Follow the
              // pattern only when looping; follow both in full-song playback.
              const follow = computePlaybackFollow(isLooping, patternNum, position);
              if (useEditorStore.getState().lockCursorToOrder) return;
              startTransition(() => {
                if (panesHoldTheirPatterns(follow.position)) return;
                setCurrentPattern(follow.pattern, true);
                if (follow.position !== null) setCurrentPosition(follow.position, true);
              });
              const globalRow = position * 64 + row;
              useTransportStore.getState().setCurrentGlobalRow(globalRow);
            }, 0);
          }
        };

        replayer.onChannelRowChange = (channelRows) => {
          useTransportStore.getState().setCurrentRowPerChannel(channelRows);
        };

        replayer.onSongEnd = () => {
          if ((window as any).PLAYBACK_DEBUG) console.log('[Playback] Song ended');
        };

        // Start or resume real-time playback
        // Always call play() - initial start OR after reload
        getTrackerScratchController().notifyPlaybackStarted();
        replayer.play().then(() => {
          // Re-sync mute/solo after play — loadSong() resets channelMuteMask to 0xFFFF.
          // Without this, channels muted before stop would play again after restart.
          import('@stores/useMixerStore').then(({ useMixerStore }) => {
            useMixerStore.getState().reapplyAllMutes();
          }).catch(() => {});
        }).catch((err) => {
          console.error('Failed to start playback:', err);
        });
      }
    } else if (!isPlaying && hasStartedRef.current) {
      // Skip stop if forcePosition is active — it just seeked, don't interrupt
      if (replayerRef.current.skipNextReload) {
        replayerRef.current.skipNextReload = false;
        return;
      }

      // JamCracker: reset hasStartedRef so the next play triggers a fresh
      // loadSong+play. The async play() race that previously caused unwanted
      // restarts is now handled by the generation counter in useTransportStore.
      if (jamCrackerFileData) {
        hasStartedRef.current = false;
        setFormatPlaybackPlaying(false);
        return;
      }

      // MusicLine: same pattern as JamCracker — reset immediately and return.
      // Without this, the generic stop path's replayer.stop() + async cleanup
      // can cause the effect to re-fire with isPlaying=true, restarting the engine.
      if (musiclineFileData && channelTrackTables && channelTrackTables.length > 0) {
        hasStartedRef.current = false;
        return;
      }

      // Stop playback — keep current position (don't reset row/position)
      if ((window as any).PLAYBACK_DEBUG) console.log('[Playback] Stopping playback');
      hasStartedRef.current = false;

      // UADE: stop the song player and clean up channel subscription
      uadeChannelUnsubRef.current?.();
      uadeChannelUnsubRef.current = null;
      unregisterPitchEngine('UADEEditable');
      setFormatPlaybackPlaying(false);
      const uadeInst = instrumentsRef.current.find(i => i.synthType === 'UADESynth');
      if (uadeInst) {
        const engine = getToneEngine();
        const key = engine.getInstrumentKey(uadeInst.id, -1);
        const synth = engine.instruments.get(key);
        if (synth && 'triggerRelease' in synth) {
          (synth as { triggerRelease: () => void }).triggerRelease();
        }
      }

      replayer.stop();
      replayer.onRowChange = null;
      replayer.onSongEnd = null;
    }

    return () => {
      // Don't stop during forcePosition seek
      if (replayerRef.current.skipNextReload) return;
      // Don't stop JamCracker from cleanup — user's stop handler manages lifecycle
      if (jamCrackerFileData) return;
      if (!isPlaying && hasStartedRef.current) {
        replayerRef.current.stop();
        replayerRef.current.onRowChange = null;
        replayerRef.current.onSongEnd = null;
      }
    };
  // eslint-disable-next-line react-hooks/exhaustive-deps -- store actions are stable refs;
  // patternOrder tracked via patternOrderKey in patternStructureKey + ref
  }, [isPlaying, isLooping, loopTargetKey, patternStructureKey]);

  return {
    isPlaying,
  };
};
