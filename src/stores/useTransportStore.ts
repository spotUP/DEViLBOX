/**
 * Transport Store - BPM, Playback State & Transport Controls
 */

import { keepAcrossHmr } from '@/lib/dev/keepAcrossHmr';
import { fireRowHooks } from '@/lib/dev/rowTickHooks';
import { getEditorStoreRef, getCursorStoreRef } from './storeAccess';
import { playheadOwnsCursor } from './useSplitPatternStore';
import { create } from 'zustand';
import { immer } from 'zustand/middleware/immer';
import * as Tone from 'tone';
import type { TransportState, GrooveTemplate } from '@typedefs/audio';
import { GROOVE_TEMPLATES } from '@typedefs/audio';
import { getInstrumentStoreRef } from './storeAccess';
import type { useInstrumentStore as InstrumentStoreType } from './useInstrumentStore';

/** Late-bound instrument store (breaks the static store -> engine import chain). */
const instrumentState = () => getInstrumentStoreRef().getState() as ReturnType<typeof InstrumentStoreType.getState>;
import { checkFormatViolation, getActiveFormatLimits, isViolationConfirmed } from '@/lib/formatCompatibility';
import { TICKS_PER_QUARTER } from '@/lib/dub/musicalClock';
import { clampToLimits, valueAllowed } from '@/lib/formats/songCapabilities';
import { unlockIOSAudio } from '@utils/ios-audio-unlock';
import { useUIStore } from './useUIStore';
import { gtUltraOwnsTransport, gtUltraPlay, gtUltraStop, gtUltraTogglePlay } from '@engine/gtultra/gtUltraTransport';
import { getFormatStoreRefOrNull } from './storeAccess';
import { holdMasterAwake, wakeMaster } from '@engine/audio/masterIdle';
import { onMainOutputLost, startMainOutput } from '@engine/audio/mainOutputDevice';
import { dropHeldPlay, holdPlay } from '@/lib/startup/bootRestore';

/** The format store's editor mode, late-bound (the format store imports this store). */
function editorModeNow(): string | undefined {
  return (getFormatStoreRefOrNull()?.getState() as { editorMode?: string } | undefined)?.editorMode;
}

interface TransportStore extends TransportState {
  // State
  isPlaying: boolean;
  isPaused: boolean;
  isLooping: boolean;
  currentRow: number;
  // Loop tracking for smooth scrolling (continuous row counter that doesn't reset on loop)
  continuousRow: number;
  // Metronome state
  metronomeEnabled: boolean;
  metronomeVolume: number; // 0-100
  // Tracker timing (for visual sync)
  speed: number; // Ticks per row (1-31, default 6)
  /** Ticks a beat of the playing song really takes, measured by engine/songClock.ts: under 24 when the song alternates its speed. */
  beatTicks: number;
  // Loop point for chip export (row where music loops back to)
  loopStartRow: number; // 0 = no loop, >0 = loop back to this row
  // Groove template for timing variations
  grooveTemplateId: string;
  // Groove cycle length (for manual swing and custom grooves)
  grooveSteps: number;
  // Micro-timing jitter (0-100%)
  jitter: number;
  // Use MPC swing scale (50-75%) instead of 0-200%
  useMpcScale: boolean;

  // Arrangement timeline position
  currentGlobalRow: number;

  // Per-channel playback rows (for formats with independent channel speeds, e.g. MusicLine)
  currentRowPerChannel: number[];

  // Global pitch shift (DJ pitch slider / W effect)
  globalPitch: number; // Semitones (-16 to +16)
  /** Key Lock for the tracker pitch slider: on = the slider changes tempo only, pitch stays at the song's key. */
  trackerKeyLock: boolean;

  // Count-in feature
  countInEnabled: boolean;
  toggleCountIn: () => void;

  // Actions
  setBPM: (bpm: number) => void;
  setGlobalPitch: (pitch: number) => void;
  setTrackerKeyLock: (enabled: boolean) => void;
  setTimeSignature: (numerator: number, denominator: number) => void;
  setSwing: (swing: number) => void;
  setJitter: (jitter: number) => void;
  setUseMpcScale: (use: boolean) => void;
  setPosition: (position: string) => void;
  /** `countIn: false`: a start the user did not press (export, restart, subsong switch) never counts in. */
  play: (options?: { countIn?: boolean }) => Promise<void>;
  pause: () => void;
  /** `keepHeldPlay`: the unload of a song load, not a person's Stop; a Play pressed during the boot restore stays held. */
  stop: (options?: { keepHeldPlay?: boolean }) => void;
  togglePlayPause: () => Promise<void>;
  setIsLooping: (looping: boolean) => void;
  setCurrentRow: (row: number, patternLength?: number) => void;
  setCurrentRowThrottled: (row: number, patternLength?: number, immediate?: boolean) => void; // NEW: Throttled version for playback
  setMetronomeEnabled: (enabled: boolean) => void;
  setMetronomeVolume: (volume: number) => void;
  toggleMetronome: () => void;
  setSpeed: (speed: number) => void;
  setLoopStartRow: (row: number) => void;
  setGrooveTemplate: (templateId: string) => void;
  setGrooveSteps: (steps: number) => void;
  getGrooveTemplate: () => GrooveTemplate;
  setCurrentGlobalRow: (row: number) => void;
  setCurrentRowPerChannel: (rows: number[]) => void;
  cancelPendingRowUpdate: () => void; // Clear pending throttle timer on seek

  // Timecode
  getTimecodeString: () => string;

  // Punch in/out
  punchInRow: number | null;
  punchOutRow: number | null;
  setPunchIn: (row: number | null) => void;
  setPunchOut: (row: number | null) => void;
  isPunchEnabled: boolean;
  setPunchEnabled: (enabled: boolean) => void;

  // Count-in (already in state interface above)
  setCountInEnabled: (enabled: boolean) => void;

  reset: () => void;
}

// Throttle state (outside Zustand store to avoid triggering re-renders)
let lastUpdateTime = 0;
let pendingRow: number | null = null;
let pendingPatternLength: number | undefined = undefined;
let throttleTimer: number | null = null;
const THROTTLE_INTERVAL = 250; // Throttle React re-renders during playback (RAF reads position directly)

// Generation counter — incremented by stop() to invalidate in-flight play() calls.
// play() is async (awaits unlockIOSAudio + Tone.start). If the user stops during
// those awaits, the stale play() must NOT set isPlaying=true after stop.
let _playGeneration = 0;

// Cancel pending throttle update (called on seek to prevent old row values reverting)
export function cancelPendingRowUpdate(): void {
  if (throttleTimer !== null) {
    window.clearTimeout(throttleTimer);
    throttleTimer = null;
  }
  pendingRow = null;
  pendingPatternLength = undefined;
}

/**
 * Load the modules that register per-row hooks, once.
 *
 * They register themselves on import, but nothing imports them until the Dub
 * Deck mounts — and lane events and effect commands have to work whether or
 * not that view has ever been opened. A dynamic import is the ESM equivalent
 * of what the old `require()` was reaching for, and unlike `require` it exists.
 */
let _rowHooksLoading = false;
function ensureRowHooksLoaded(): void {
  if (_rowHooksLoading) return;
  _rowHooksLoading = true;
  void import('@engine/dub/DubLanePlayer')
    .then(() => import('@engine/dub/DubEffectScanner'))
    .catch((err) => console.error('[transport] per-row dub hooks failed to load:', err));
  // Which instruments each row triggers, for the editor playhead and the
  // instrument lists. Independent of the dub hooks' order.
  void import('@engine/songInstrumentTriggers')
    .catch((err) => console.error('[transport] instrument trigger hook failed to load:', err));
}

/** One warning, not one per row, when the cursor store is not up yet. */
let _followWarned = false;

// ToneEngine pulls the synths and format engines back into the store import
// cycle, so the meter switch loads it on demand (calls keep their order: the
// module is cached after the first load).
function setMeters(fn: 'connectMeters' | 'disconnectMeters'): void {
  void import('@engine/ToneEngine').then((m) => m.getToneEngine()[fn]()).catch(() => { /* engine not ready */ });
}

/** True while the count-in clicks run and the song has not started yet. */
let _countingIn = false;

/**
 * Count-in: with it on and record mode armed, one bar of clicks before the song starts.
 * False = stopped, or started again, while it ran.
 */
async function countIn(gen: number, bpm: number, beats: number, volume: number): Promise<boolean> {
  const { getToneEngine } = await import('@engine/ToneEngine');
  if (gen !== _playGeneration) return false;
  _countingIn = true;
  const seconds = getToneEngine().startCountIn(beats, bpm, volume);
  await new Promise((resolve) => setTimeout(resolve, seconds * 1000));
  if (gen !== _playGeneration) return false;
  _countingIn = false;
  return true;
}

function cancelCountIn(): void {
  if (!_countingIn) return;
  _countingIn = false;
  void import('@engine/ToneEngine').then((m) => m.getToneEngine().cancelCountIn());
}

const recordArmed = (): boolean => (getEditorStoreRef().getState() as { recordMode?: boolean }).recordMode === true;

export const useTransportStore = create<TransportStore>()(
  immer((set, _get) => ({
    // Initial state (125 BPM = ProTracker/Amiga default)
    bpm: 125,
    timeSignature: [4, 4],
    swing: 0, // 0 = no groove (for straight); 100 = 1x template intensity
    position: '0:0:0',
    isPlaying: false,
    isPaused: false,
    isLooping: true,
    currentRow: 0,
    continuousRow: 0,
    metronomeEnabled: false,
    metronomeVolume: 75, // Default to 75%
    speed: 6, // Default speed (ticks per row) - ProTracker default
    beatTicks: TICKS_PER_QUARTER,
    loopStartRow: 0, // 0 = no loop point set
    grooveTemplateId: 'straight', // Default to straight timing (no groove)
    grooveSteps: 2, // Default to 2 steps (standard 16th swing)
    jitter: 0,
    useMpcScale: false,
    currentGlobalRow: 0,
    currentRowPerChannel: [],
    punchInRow: null,
    punchOutRow: null,
    isPunchEnabled: false,
    countInEnabled: false,
    globalPitch: 0, // Default to no pitch shift
    trackerKeyLock: false, // Off: the slider is a varispeed, as before

    // Actions
    setBPM: (bpm) => {
      // Plan 2026-12-06 answer 13: format limits are enforced at input, never warn-and-allow.
      const limits = getActiveFormatLimits();
      const check = valueAllowed(limits, 'bpm', bpm);
      const clamped = clampToLimits(limits, 'bpm', bpm);
      set((state) => {
        // Clamp BPM between MIN and MAX
        state.bpm = Math.max(20, Math.min(999, clamped));
        // Add status message
        try {
          const shown = Number(state.bpm.toFixed(2));
          useUIStore.getState().setStatusMessage(
            check.ok ? `BPM ${shown}` : `BPM ${shown} (${check.reason})`, false, check.ok ? 1500 : 3000);
        } catch {
          // Ignore errors if store is being cleaned up
        }
      });
    },

    setGlobalPitch: (pitch) =>
      set((state) => {
        state.globalPitch = Math.max(-16, Math.min(16, pitch));
      }),

    setTrackerKeyLock: (enabled) =>
      set((state) => {
        state.trackerKeyLock = enabled;
      }),

    setTimeSignature: (numerator, denominator) =>
      set((state) => {
        state.timeSignature = [numerator, denominator];
      }),

    setSwing: (swing) =>
      set((state) => {
        // Clamp based on scale mode
        if (state.useMpcScale) {
          state.swing = Math.max(50, Math.min(75, swing));
        } else {
          state.swing = Math.max(0, Math.min(200, swing));
        }
        
      }),

    setJitter: (jitter) =>
      set((state) => {
        state.jitter = Math.max(0, Math.min(100, jitter));
      }),

    setUseMpcScale: (use) =>
      set((state) => {
        const prevUse = state.useMpcScale;
        if (prevUse === use) return;
        
        state.useMpcScale = use;
        // Convert current swing value to roughly match feel on new scale
        if (use) {
          // 0-200 -> 50-75 (100 -> 62.5)
          state.swing = 50 + (state.swing / 200) * 25;
        } else {
          // 50-75 -> 0-200
          state.swing = ((state.swing - 50) / 25) * 200;
        }
      }),

    setPosition: (position) =>
      set((state) => {
        state.position = position;
      }),

    play: async (options) => {
      // Pressed during the boot restore: starts with the restored song. The audio unlock needs this press.
      if (options?.countIn !== false && holdPlay(() => void _get().play(options), false)) {
        void unlockIOSAudio();
        void Tone.start();
        return;
      }
      const gen = ++_playGeneration;
      cancelCountIn();
      wakeMaster();
      // GoatTracker: its own engine plays; the TS scheduler has nothing to voice.
      if (gtUltraOwnsTransport(editorModeNow())) {
        if (await gtUltraPlay()) { set((state) => { state.isPlaying = true; state.isPaused = false; }); return; }
        if (gen !== _playGeneration) return; // the output did not start
      }

      // Auto-bake any instruments that need it before starting playback
      instrumentState().autoBakeInstruments();

      // CRITICAL for iOS: Start audio context synchronously during user gesture
      // Dynamic import creates async delay that breaks iOS gesture chain
      // See: https://github.com/Tonejs/Tone.js/issues/164
      await unlockIOSAudio(); // Play silent MP3 + pump AudioContext for iOS
      if (!await startMainOutput()) return;

      // If stop() was called while we were awaiting, abort — don't override
      // isPlaying=false with isPlaying=true. This race happens when play() is
      // called fire-and-forget (e.g. from forcePosition) and the user stops
      // before the awaits resolve.
      if (gen !== _playGeneration) return;

      const { countInEnabled, isPlaying, bpm, timeSignature, metronomeVolume } = _get();
      if (countInEnabled && options?.countIn !== false && !isPlaying && recordArmed()
          && !await countIn(gen, bpm, timeSignature[0], metronomeVolume)) return;

      set((state) => {
        state.isPlaying = true;
        state.isPaused = false;
        // Initialize continuousRow from current position for smooth scrolling
        state.continuousRow = state.currentRow;
      });
      // Connect level meters (idle CPU savings — disconnected when not playing)
      setMeters('connectMeters');
    },

    pause: () => {
      dropHeldPlay();
      set((state) => {
        state.isPlaying = false;
        state.isPaused = true;
      });
      setMeters('disconnectMeters');
    },

    stop: (options) => {
      if (!options?.keepHeldPlay) dropHeldPlay();
      // Invalidate any in-flight async play() — it must not set isPlaying=true
      // after stop. play() checks _playGeneration before setting isPlaying.
      ++_playGeneration;
      cancelCountIn();
      if (gtUltraOwnsTransport(editorModeNow())) gtUltraStop();
      // Cancel any pending throttled row update — without this, a queued
      // setCurrentRowThrottled timer (up to 250ms) can fire after stop and
      // overwrite the stop-position that TrackerReplayer.stop() just saved.
      cancelPendingRowUpdate();
      set((state) => {
        // Keep currentRow at last playback position (don't reset to 0)
        // so the pattern editor stays where playback stopped.
        state.isPlaying = false;
        state.isPaused = false;
      });
      setMeters('disconnectMeters');
    },

    togglePlayPause: async () => {
      if (holdPlay(() => void _get().togglePlayPause(), true)) {
        void unlockIOSAudio();
        void Tone.start();
        return;
      }
      const isPlaying = _get().isPlaying;
      if (gtUltraOwnsTransport(editorModeNow())) {
        if (!await gtUltraTogglePlay()) return;
        set((state) => { state.isPlaying = !isPlaying; state.isPaused = false; });
        return;
      }
      // The button during a count-in calls the recording off.
      if (_countingIn) { _get().stop(); return; }
      if (!isPlaying) {
        const gen = ++_playGeneration;
        // Auto-bake before starting
        instrumentState().autoBakeInstruments();
        
        // CRITICAL for iOS: Start audio context synchronously during user gesture
        // iOS requires Tone.start() to be called on the same callstack as the user interaction
        // Calling it in an effect after the gesture ends will fail silently
        // Dynamic import creates async delay that breaks iOS gesture chain
        // See: https://github.com/Tonejs/Tone.js/issues/164
        await unlockIOSAudio(); // Play silent MP3 + pump AudioContext for iOS
        if (!await startMainOutput()) return;
        const { countInEnabled, bpm, timeSignature, metronomeVolume } = _get();
        if (countInEnabled && recordArmed() && !await countIn(gen, bpm, timeSignature[0], metronomeVolume)) return;
      }

      set((state) => {
        if (state.isPlaying) {
          state.isPlaying = false;
          state.isPaused = true;
        } else {
          state.isPlaying = true;
          state.isPaused = false;
          // Initialize continuousRow for smooth scrolling when starting playback
          state.continuousRow = state.currentRow;
        }
      });
    },

    setIsLooping: (looping) =>
      set((state) => {
        state.isLooping = looping;
      }),

    setCurrentRow: (row, patternLength) =>
      set((state) => {
        const prevRow = state.currentRow;
        state.currentRow = row;

        // Per-row hooks: the dub lane player and the dub effect-command
        // scanner, in that order, so their interleaving stays deterministic.
        //
        // These used to be `require()` calls with a comment calling that "the
        // file's pattern for avoiding circular imports at startup". `require`
        // does not exist in an ESM browser bundle, so each threw on the first
        // row into the catch beside it: lane events never fired and `Z00`
        // typed into a cell did nothing, for as long as the code has been
        // there. The cycle they were avoiding is real, so they are late-bound
        // through a leaf registry instead — see `lib/dev/rowTickHooks.ts`.
        if (state.isPlaying) {
          ensureRowHooksLoaded();
          fireRowHooks(row);
        }

        // Follow playback: sync cursor to playback row.
        //
        // Same fault, and this is the one that shows: the edit cursor never
        // followed the play head, reported 2026-09-21 as "the pattern scroll
        // is frozen". `storeAccess` is the registry these three stores already
        // use to reach each other without re-forming their import cycle.
        if (state.isPlaying) {
          try {
            const editor = getEditorStoreRef().getState() as { followPlayback?: boolean };
            if (editor.followPlayback && playheadOwnsCursor()) {
              const cursorStore = getCursorStoreRef();
              const { cursor } = cursorStore.getState() as { cursor: { rowIndex: number } };
              if (cursor.rowIndex !== row) {
                cursorStore.setState({ cursor: { ...cursor, rowIndex: row } });
              }
            }
          } catch (err) {
            // Before registration this is expected exactly once, at boot. A
            // catch that never speaks is what hid the original fault.
            if (!_followWarned) {
              _followWarned = true;
              console.warn('[transport] follow-playback could not reach the cursor store:', err);
            }
          }
        }

        // Track continuous row for smooth scrolling
        if (row > prevRow) {
          // Normal forward movement
          state.continuousRow += row - prevRow;
        } else if (row === prevRow) {
          // Same row, no change needed
        } else if (row < prevRow) {
          // Row went backward - check if it's a loop
          // Use >= to handle edge cases with short patterns (e.g., 2-row pattern)
          const isLoop = patternLength
            ? prevRow - row >= patternLength / 2
            : row === 0 && prevRow > 2; // Fallback heuristic if patternLength not provided

          if (isLoop) {
            // Loop occurred - increment continuous counter past the end
            const effectiveLength = patternLength || (prevRow + 1);
            state.continuousRow += (effectiveLength - prevRow) + row;
          }
          // If not a loop, keep continuousRow stable to prevent jarring visual jumps
          // The play()/stop() actions handle resetting continuousRow when appropriate
        }
      }),

    // Throttled version of setCurrentRow for playback - limits to 50Hz for Amiga PAL feel
    setCurrentRowThrottled: (row, patternLength, immediate) => {
      const now = performance.now();

      // Store the latest pending values
      pendingRow = row;
      pendingPatternLength = patternLength;

      // If immediate or enough time has passed, update immediately
      if (immediate || now - lastUpdateTime >= THROTTLE_INTERVAL) {
        lastUpdateTime = now;
        _get().setCurrentRow(row, patternLength);
        pendingRow = null;
        pendingPatternLength = undefined;

        // Clear any pending timer
        if (throttleTimer !== null) {
          window.clearTimeout(throttleTimer);
          throttleTimer = null;
        }
      } else if (throttleTimer === null) {
        // Schedule an update for the next throttle interval
        throttleTimer = window.setTimeout(() => {
          if (pendingRow !== null) {
            lastUpdateTime = performance.now();
            _get().setCurrentRow(pendingRow, pendingPatternLength);
            pendingRow = null;
            pendingPatternLength = undefined;
          }
          throttleTimer = null;
        }, THROTTLE_INTERVAL - (now - lastUpdateTime));
      }
      // If timer is already scheduled, just update the pending values (already done above)
    },

    setMetronomeEnabled: (enabled) =>
      set((state) => {
        state.metronomeEnabled = enabled;
      }),

    setMetronomeVolume: (volume) =>
      set((state) => {
        state.metronomeVolume = Math.max(0, Math.min(100, volume));
      }),

    toggleMetronome: () =>
      set((state) => {
        state.metronomeEnabled = !state.metronomeEnabled;
      }),

    toggleCountIn: () =>
      set((state) => {
        state.countInEnabled = !state.countInEnabled;
      }),

    setSpeed: (speed) =>
      set((state) => {
        // Clamp speed to valid tracker range (1-31), then to the song format's range (answer 13)
        state.speed = clampToLimits(getActiveFormatLimits(), 'speed', Math.max(1, Math.min(31, speed)));
      }),

    setLoopStartRow: (row) =>
      set((state) => {
        // 0 = no loop, otherwise must be valid row number
        state.loopStartRow = Math.max(0, row);
      }),

    setGrooveTemplate: (templateId) => {
      if (templateId !== 'straight') {
        const limits = getActiveFormatLimits();
        if (limits && !limits.supportsGroove && !isViolationConfirmed('groove')) {
          void checkFormatViolation('groove',
            `Groove templates are not supported in ${limits.name} format.`,
          ).then((ok) => { if (ok) useTransportStore.getState().setGrooveTemplate(templateId); });
          return;
        }
      }
      set((state) => {
        // Verify template exists
        const template = GROOVE_TEMPLATES.find(t => t.id === templateId);
        if (template) {
          state.grooveTemplateId = templateId;
          // Reset swing to zero when selecting straight (no groove)
          if (templateId === 'straight') {
            state.swing = 0;
          }
        }
      });
    },

    setGrooveSteps: (steps) =>
      set((state) => {
        state.grooveSteps = Math.max(1, Math.min(64, steps));
      }),

    getGrooveTemplate: () => {
      const state = _get();
      return GROOVE_TEMPLATES.find(t => t.id === state.grooveTemplateId) || GROOVE_TEMPLATES[0];
    },

    setCurrentGlobalRow: (row) =>
      set((state) => {
        state.currentGlobalRow = row;
      }),

    setCurrentRowPerChannel: (rows) =>
      set((state) => {
        state.currentRowPerChannel = rows;
      }),

    // Cancel pending throttle timer (call on seek to prevent old row values reverting)
    cancelPendingRowUpdate: () => {
      cancelPendingRowUpdate();
    },

    // Reset to initial state (for new project/tab)
    // Timecode
    getTimecodeString: () => {
      const state = _get();
      const beatsPerRow = 1 / (state.speed || 6); // rows per tick → beats
      const secondsPerRow = (60 / state.bpm) * beatsPerRow;
      const totalSeconds = state.currentGlobalRow * secondsPerRow;
      const hours = Math.floor(totalSeconds / 3600);
      const minutes = Math.floor((totalSeconds % 3600) / 60);
      const seconds = Math.floor(totalSeconds % 60);
      const ms = Math.floor((totalSeconds % 1) * 1000);
      return `${String(hours).padStart(2, '0')}:${String(minutes).padStart(2, '0')}:${String(seconds).padStart(2, '0')}.${String(ms).padStart(3, '0')}`;
    },

    // Punch in/out
    setPunchIn: (row) => set((state) => { state.punchInRow = row; }),
    setPunchOut: (row) => set((state) => { state.punchOutRow = row; }),
    setPunchEnabled: (enabled) => set((state) => { state.isPunchEnabled = enabled; }),

    // Count-in
    setCountInEnabled: (enabled) => set((state) => { state.countInEnabled = enabled; }),

    reset: () =>
      set((state) => {
        state.bpm = 125;
        state.timeSignature = [4, 4];
        state.swing = 0;
        state.position = '0:0:0';
        state.isPlaying = false;
        state.isPaused = false;
        state.isLooping = true;
        state.currentRow = 0;
        state.continuousRow = 0;
        state.speed = 6;
        state.beatTicks = TICKS_PER_QUARTER;
        state.loopStartRow = 0;
        state.grooveTemplateId = 'straight';
        state.grooveSteps = 2;
        state.jitter = 0;
        state.useMpcScale = false;
        state.currentGlobalRow = 0;
        state.currentRowPerChannel = [];
        state.punchInRow = null;
        state.punchOutRow = null;
        state.isPunchEnabled = false;
        state.countInEnabled = false;
      }),
  }))
);

/**
 * Dev only: carry this store's data over a hot reload.
 *
 * Without it, editing anything the store imports transitively rebuilds the
 * store at its defaults and the loaded song disappears mid-session. See
 * `lib/dev/keepAcrossHmr.ts`.
 */
keepAcrossHmr(import.meta.hot, useTransportStore, 'transport');

// A playing transport keeps the master in the graph, through silent rows too
// (engine/audio/masterIdle.ts); play() plugs it in before its first await.
useTransportStore.subscribe((s) => holdMasterAwake('transport', s.isPlaying));

// No sound output: the transport goes back to stopped, whoever pressed Play.
onMainOutputLost(() => useTransportStore.getState().stop());
