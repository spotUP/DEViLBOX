/**
 * useProjectPersistence - Auto-save and load project using IndexedDB
 *
 * IndexedDB provides hundreds of MB of storage, eliminating size limits
 * that plagued the old localStorage approach.
 *
 * SCHEMA VERSIONING: When making breaking changes to instrument configs,
 * bump SCHEMA_VERSION to invalidate old cached data.
 */

import { useEffect, useCallback, useRef } from 'react';
import { beginBootRestore, endBootRestore } from '@/lib/startup/bootRestore';
import { isShareLink } from '@/lib/share/shareLink';
import { openedShareId, setOpenedShare } from '@/lib/share/openedShare';
import { shouldWriteRecovery, hasProjectContent, postLoadFlags, decideBootRestore } from '@/lib/persistence/recoveryGate';
import { useTrackerStore, useInstrumentStore, useProjectStore, useTransportStore, useThemeStore } from '@stores';
import type { AutomationCurve } from '@typedefs/automation';
import type { EffectConfig } from '@typedefs/instrument';
import { CURRENT_SCHEMA, MIN_LOADABLE_SCHEMA, migrateSavedProject } from '@/lib/persistence/migrations';
import { hasNativeEngineData, type SerializedCompanionFiles } from '@/lib/export/exporters';
import { openSavedSong } from '@/lib/song/openSong';
import { savedSongToApply, savedSongToJson } from '@/lib/song/savedSong';
import { setRestoredEditsPending } from '@/lib/song/gridBaseline';
import { restoreFromStoredBytes } from '@/lib/song/restoreFromStoredBytes';
import { snapshotSong } from '@/lib/song/snapshotSong';
import { decideSnapshot, keysToDrop, MAX_REPLACED_REVISIONS, newestFirst, songFingerprint } from '@/lib/song/songRevisions';
import { compressProject } from '@/lib/projectCompression';
import { markExplicitlySaved, clearExplicitlySaved, setExplicitlySaved, isExplicitlySaved } from '@/lib/persistence/explicitSave';
import { watchConnection, isConnectionLive } from '../lib/idbConnection';


const AUTO_SAVE_INTERVAL = 300000; // 5 minutes

// Recovery snapshots must bound continuous-edit loss to seconds. The 5-minute
// AUTO_SAVE_INTERVAL is far too coarse (the ~5s debounce never idles during
// continuous editing), so recovery uses its own short floor.
const RECOVERY_INTERVAL = 20000; // 20 seconds
const RECOVERY_DEBOUNCE = 5000; // 5 seconds after edits settle

// Explicit-save flag: lives in a leaf module so song-load code can clear it
// without importing this file (see lib/persistence/explicitSave.ts).
export { markExplicitlySaved, clearExplicitlySaved, isExplicitlySaved } from '@/lib/persistence/explicitSave';

// Module-level guard: prevents loadProjectFromStorage from running more than once
// per page session, even if the hook remounts (e.g. due to Vite HMR).
let hasLoadedFromStorage = false;

// IndexedDB constants
const IDB_NAME = 'devilbox';
const IDB_VERSION = 3;
const IDB_STORE = 'project';
const IDB_REVISIONS_STORE = 'revisions';
/** Songs saved just before another song replaced them (songRevisions.ts); kept apart from the save-time revisions so neither crowds out the other. */
const IDB_REPLACED_STORE = 'replaced';
const IDB_PROJECT_KEY = 'current';
const IDB_RECOVERY_KEY = 'recovery';
const MAX_REVISIONS = MAX_REPLACED_REVISIONS; // owner: last 20 saves

// Safari fallback for requestIdleCallback
const requestIdleCallbackPolyfill =
  typeof window !== 'undefined' && window.requestIdleCallback ||
  ((cb: IdleRequestCallback) => setTimeout(() => cb({
    didTimeout: false,
    timeRemaining: () => 50
  } as IdleDeadline), 1) as unknown as typeof window.requestIdleCallback);

const cancelIdleCallbackPolyfill =
  typeof window !== 'undefined' && window.cancelIdleCallback ||
  ((id: number) => clearTimeout(id));

const safeRequestIdleCallback = requestIdleCallbackPolyfill;
const safeCancelIdleCallback = cancelIdleCallbackPolyfill;

/**
 * SCHEMA VERSION - Bump this when making breaking changes to stored data format.
 * This will cause old data to be discarded on load.
 *
 * History:
 * - 2: Fixed filterSelect=255 bug (was invalid, now defaults to 1)
 * - 3: Split WAM plugins — effects moved to effect browser, synths are individual types
 * - 4: Fixed DB303 defaults to match db303 default-preset.xml (diodeCharacter=1, filterInputDrive=0.169, etc.)
 * - 5: Fixed DB303 Korg parameter mirroring + inversions (HMR could save schema 4 with stale configs)
 * - 6: Fixed DB303 defaults — was using preset XML values (passbandCompensation=0.09, diodeCharacter=1)
 *      instead of app startup defaults (0.9, 0). Old values nearly neutralized the filter.
 * - 7: Fixed DB303 volume 0.8→1.0 (reference never sets volume; lower values starve filter nonlinearities)
 *      Fixed applyConfig param order: oversamplingOrder+filterSelect now set FIRST (matching reference init).
 * - 8: DevilFish now defaults to disabled (vanilla 303). Volume knob restored.
 *      Fixed volume mismatch between default instrument (was -6dB) and presets (was 1dB).
 * - 9: Added korgEnabled, lfo.enabled toggles. pulseWidth default 1→0 (50% duty = true square).
 *      Wave blend knob replaces SAW/SQR toggle.
 * - 10: Added arrangement timeline view snapshot to saved project.
 * - 11: Fixed TB-303 DevilFish defaults to match reference default-preset.xml
 *       (accentDecay 0.1→0.006, normalDecay 0.5→0.164, accentSoftAttack 0.5→0.1,
 *        filterInputDrive 0→0.169, diodeCharacter 0→1, duffingAmount 0→0.03).
 *       Old defaults killed acid screams — accentDecay was 17x too slow.
 * - 12: Fixed passbandCompensation (0.9→0.09) and resTracking (0.7→0.257) — both were
 *       inverted params where app value ≠ XML value. WASM was getting 0.1 instead of 0.91
 *       for passbandCompensation and 0.3 instead of 0.743 for resTracking.
 *       Fixed filterSelect migration (was hardcoding invalid value 1, now 0).
 * - 14: Clean initial state — no default instruments, no song. Tracker starts empty.
 * - 15: SuperCollider default now includes pre-compiled SynthDef binary so new
 *       instruments produce sound immediately without requiring sclang compilation.
 * - 16: TB-303 defaults updated to match real 303 hardware:
 *       accentDecay 0.006→0.057 (47ms→200ms), softAttack 0→0.25 (0.3ms→3ms),
 *       normalDecay 0.164→0.404 (517ms→1230ms), slideTime 0.17→0.162 (63ms→60ms).
 *       Previous values caused harsh/clicky accent sound.
 * - 17: Added speed, trackerFormat, linearPeriods, restartPosition to saved project.
 *       XM files saved as .dbx now preserve playback parameters for accurate reload.
 * - 18: Added replacedInstruments for hybrid WASM/ToneEngine synth playback.
 *       When a sample instrument is replaced with a synth, its ID is saved so
 *       hybrid playback state persists across save/reload.
 * - 19: Tracker channels now use monophonic synth instances (MonoSynth/FMSynth/AMSynth)
 *       instead of PolySynth wrappers. Enables FT2-style frequency modulation for
 *       arpeggio, vibrato, portamento effects. Old PolySynth instances incompatible.
 * - 20: Phase 1 of Tracker Dub Studio — Pattern.dubLane added for per-pattern
 *       dub automation (DubEvent[] recorded live or written in the lane editor).
 *       Purely additive; patterns without dubLane load identically to v19.
 * - 21: Time-mode dub lanes for non-editable formats (raw SID, SC68). DubLane
 *       gains optional `kind: 'row' | 'time'` and `durationSec`; DubEvent gains
 *       optional `timeSec` and `durationSec`. Absence = row mode (back-compat).
 * - 23: `performanceJournal` — the dub performer's record of what it played and
 *       WHY (intention, target, reason, gesture state). Purely additive and
 *       forward-compatible: it never affects replay, so an older build ignoring
 *       the field loses commentary and nothing else.
 * - 22: Companion/sidecar files for two-file UADE formats (Sonix .instr/.ss,
 *       TFMX mdat+smpl, Richard Joseph, Jason Page) serialized as
 *       `nativeCompanionFiles`. Purely additive AND forward-compatible: schema-21
 *       projects load under 22 (they just have no companions), so this bump does
 *       NOT hard-discard older data — see `src/lib/persistence/migrations/`.
 * - 28: Pattern.chopRegion — beat slicer generator memory per generated pattern
 *       (options, slice snapshot, instrument map, locks, cell fingerprint).
 *       Purely additive; patterns without it load identically to v27.
 * - 29: ChopRegion.sampleOffset.segments — 9xx segment instruments for a break
 *       longer than 0xFF * 256 frames. Purely additive; records without it load
 *       identically to v28.
 */
const SCHEMA_VERSION = CURRENT_SCHEMA;

interface SavedProject {
  version: string;
  schemaVersion?: number;
  savedAt: string;
  metadata: ReturnType<typeof useProjectStore.getState>['metadata'];
  bpm: number;
  patterns: ReturnType<typeof useTrackerStore.getState>['patterns'];
  patternOrder?: number[];
  instruments: ReturnType<typeof useInstrumentStore.getState>['instruments'];
  automation?: AutomationCurve[];
  masterEffects?: EffectConfig[];
  grooveTemplateId?: string;
  arrangement?: Record<string, unknown>;
  speed?: number;
  trackerFormat?: string;
  linearPeriods?: boolean;
  restartPosition?: number;
  replacedInstruments?: number[];
  originalModuleData?: { base64: string; format: string; sourceFile?: string };
  nativeEngineData?: Record<string, string>;
  nativeEngineMeta?: Record<string, unknown>;
  nativeCompanionFiles?: SerializedCompanionFiles;
  mixer?: import('@stores/useMixerStore').MixerSnapshot;
  dubBus?: Partial<import('@/types/dub').DubBusSettings>;
  /** Public id of the share link the song came from; in this browser's storage only (storedProject), never in a file. */
  openedFromShare?: string;
  autoDub?: { enabled: boolean; persona: string; intensity: number; moveBlacklist: string[] };
  /**
   * Gate M1 — what the dub performer played and why (see
   * `src/lib/dub/performanceJournal.ts`).
   *
   * Commentary, never a replay source: the lanes and cells decide what
   * happens. A project without one loads exactly as before, and one with it
   * loads in a build that has never heard of the field.
   */
  performanceJournal?: import('@/lib/dub/performanceJournal').PerformanceJournal;
  /** The grid as loaded, hashed per cell (restore tells edits from decoder output). Additive: older saves lack it. */
  gridBaseline?: import('@/lib/song/gridBaseline').GridBaseline;
  /** Further note columns' hashes beside gridBaseline; absent in saves from before. */
  gridBaselineExtra?: import('@/lib/song/gridBaseline').GridBaseline;
  /** The instruments hold edits the module bytes do not. */
  instrumentsEdited?: boolean;
}

// ============================================================================
// INDEXEDDB LAYER
// ============================================================================

let cachedDB: IDBDatabase | null = null;

function getDB(): Promise<IDBDatabase> {
  if (cachedDB) {
    if (isConnectionLive(cachedDB)) return Promise.resolve(cachedDB);
    cachedDB = null;
  }
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(IDB_NAME, IDB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(IDB_STORE)) {
        db.createObjectStore(IDB_STORE);
      }
      if (!db.objectStoreNames.contains(IDB_REVISIONS_STORE)) {
        const store = db.createObjectStore(IDB_REVISIONS_STORE, { autoIncrement: true });
        store.createIndex('savedAt', 'savedAt');
      }
      if (!db.objectStoreNames.contains(IDB_REPLACED_STORE)) {
        db.createObjectStore(IDB_REPLACED_STORE, { autoIncrement: true });
      }
    };
    req.onsuccess = () => {
      const conn = req.result;
      cachedDB = conn;
      watchConnection(conn, () => { if (cachedDB === conn) cachedDB = null; });
      resolve(conn);
    };
    req.onerror = () => reject(req.error);
  });
}

function idbPut(project: SavedProject): Promise<void> {
  return getDB().then(db => new Promise((resolve, reject) => {
    const tx = db.transaction(IDB_STORE, 'readwrite');
    tx.objectStore(IDB_STORE).put(project, IDB_PROJECT_KEY);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  }));
}

function idbGet(): Promise<SavedProject | undefined> {
  return getDB().then(db => new Promise((resolve, reject) => {
    const tx = db.transaction(IDB_STORE, 'readonly');
    const req = tx.objectStore(IDB_STORE).get(IDB_PROJECT_KEY);
    req.onsuccess = () => resolve(req.result as SavedProject | undefined);
    req.onerror = () => reject(req.error);
  }));
}

function idbDelete(): Promise<void> {
  return getDB().then(db => new Promise((resolve, reject) => {
    const tx = db.transaction(IDB_STORE, 'readwrite');
    tx.objectStore(IDB_STORE).delete(IDB_PROJECT_KEY);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  }));
}

function idbHas(): Promise<boolean> {
  return getDB().then(db => new Promise((resolve, reject) => {
    const tx = db.transaction(IDB_STORE, 'readonly');
    const req = tx.objectStore(IDB_STORE).count(IDB_PROJECT_KEY);
    req.onsuccess = () => resolve(req.result > 0);
    req.onerror = () => reject(req.error);
  }));
}

function idbPutRecovery(project: SavedProject): Promise<void> {
  return getDB().then(db => new Promise((resolve, reject) => {
    const tx = db.transaction(IDB_STORE, 'readwrite');
    tx.objectStore(IDB_STORE).put(project, IDB_RECOVERY_KEY);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  }));
}

function idbGetRecovery(): Promise<SavedProject | undefined> {
  return getDB().then(db => new Promise((resolve, reject) => {
    const tx = db.transaction(IDB_STORE, 'readonly');
    const req = tx.objectStore(IDB_STORE).get(IDB_RECOVERY_KEY);
    req.onsuccess = () => resolve(req.result as SavedProject | undefined);
    req.onerror = () => reject(req.error);
  }));
}

function idbDeleteRecovery(): Promise<void> {
  return getDB().then(db => new Promise((resolve, reject) => {
    const tx = db.transaction(IDB_STORE, 'readwrite');
    tx.objectStore(IDB_STORE).delete(IDB_RECOVERY_KEY);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  }));
}

// ============================================================================
// REVISION STORAGE
// ============================================================================

export interface LocalRevision {
  key: number;
  /** 'save': taken when the song was saved. 'replaced': taken just before another song replaced it. */
  kind: 'save' | 'replaced';
  savedAt: string;
  name: string;
  patternCount: number;
  instrumentCount: number;
}

function idbPutRevision(project: SavedProject): Promise<void> {
  return getDB().then(db => new Promise((resolve, reject) => {
    const tx = db.transaction(IDB_REVISIONS_STORE, 'readwrite');
    tx.objectStore(IDB_REVISIONS_STORE).add(project);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  }));
}

function idbListRevisions(): Promise<LocalRevision[]> {
  return getDB().then(db => new Promise((resolve, reject) => {
    const tx = db.transaction(IDB_REVISIONS_STORE, 'readonly');
    const store = tx.objectStore(IDB_REVISIONS_STORE);
    const req = store.openCursor(null, 'prev');
    const results: LocalRevision[] = [];
    req.onsuccess = () => {
      const cursor = req.result;
      if (cursor) {
        const val = cursor.value as SavedProject;
        results.push({
          key: cursor.key as number,
          kind: 'save',
          savedAt: val.savedAt,
          name: val.metadata?.name || 'Untitled',
          patternCount: val.patterns?.length || 0,
          instrumentCount: val.instruments?.length || 0,
        });
        cursor.continue();
      } else {
        resolve(results);
      }
    };
    req.onerror = () => reject(req.error);
  }));
}

function idbGetRevision(key: number): Promise<SavedProject | undefined> {
  return getDB().then(db => new Promise((resolve, reject) => {
    const tx = db.transaction(IDB_REVISIONS_STORE, 'readonly');
    const req = tx.objectStore(IDB_REVISIONS_STORE).get(key);
    req.onsuccess = () => resolve(req.result as SavedProject | undefined);
    req.onerror = () => reject(req.error);
  }));
}

function idbDeleteRevision(key: number): Promise<void> {
  return getDB().then(db => new Promise((resolve, reject) => {
    const tx = db.transaction(IDB_REVISIONS_STORE, 'readwrite');
    tx.objectStore(IDB_REVISIONS_STORE).delete(key);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  }));
}

function idbPruneRevisions(max: number): Promise<void> {
  return getDB().then(db => new Promise((resolve, reject) => {
    const tx = db.transaction(IDB_REVISIONS_STORE, 'readwrite');
    const store = tx.objectStore(IDB_REVISIONS_STORE);
    const keysReq = store.getAllKeys();
    keysReq.onsuccess = () => {
      // keysToDrop is the tested rule; autoIncrement keys ascend, so the oldest come first.
      for (const k of keysToDrop(keysReq.result as number[], max)) store.delete(k);
    };
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  }));
}

type ReplacedRecord = SavedProject & { fingerprint: string };

function idbListReplaced(): Promise<LocalRevision[]> {
  return getDB().then(db => new Promise((resolve, reject) => {
    const req = db.transaction(IDB_REPLACED_STORE, 'readonly').objectStore(IDB_REPLACED_STORE).openCursor(null, 'prev');
    const results: LocalRevision[] = [];
    req.onsuccess = () => {
      const cursor = req.result;
      if (!cursor) { resolve(results); return; }
      const val = cursor.value as SavedProject;
      results.push({
        key: cursor.key as number,
        kind: 'replaced',
        savedAt: val.savedAt,
        name: val.metadata?.name || 'Untitled',
        patternCount: val.patterns?.length || 0,
        instrumentCount: val.instruments?.length || 0,
      });
      cursor.continue();
    };
    req.onerror = () => reject(req.error);
  }));
}

/** Append `record`, then drop the oldest beyond MAX_REPLACED_REVISIONS, in one transaction. */
function idbAddReplaced(record: ReplacedRecord): Promise<void> {
  return getDB().then(db => new Promise((resolve, reject) => {
    const tx = db.transaction(IDB_REPLACED_STORE, 'readwrite');
    const store = tx.objectStore(IDB_REPLACED_STORE);
    store.add(record);
    const keysReq = store.getAllKeys();
    keysReq.onsuccess = () => {
      for (const k of keysToDrop(keysReq.result as number[])) store.delete(k);
    };
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
    tx.onabort = () => reject(tx.error);
  }));
}

function idbNewestReplacedFingerprint(): Promise<string | undefined> {
  return getDB().then(db => new Promise((resolve, reject) => {
    const req = db.transaction(IDB_REPLACED_STORE, 'readonly').objectStore(IDB_REPLACED_STORE).openCursor(null, 'prev');
    req.onsuccess = () => resolve((req.result?.value as ReplacedRecord | undefined)?.fingerprint);
    req.onerror = () => reject(req.error);
  }));
}

function idbGetReplaced(key: number): Promise<SavedProject | undefined> {
  return getDB().then(db => new Promise((resolve, reject) => {
    const req = db.transaction(IDB_REPLACED_STORE, 'readonly').objectStore(IDB_REPLACED_STORE).get(key);
    req.onsuccess = () => resolve(req.result as SavedProject | undefined);
    req.onerror = () => reject(req.error);
  }));
}

function idbDeleteReplaced(key: number): Promise<void> {
  return getDB().then(db => new Promise((resolve, reject) => {
    const tx = db.transaction(IDB_REPLACED_STORE, 'readwrite');
    tx.objectStore(IDB_REPLACED_STORE).delete(key);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  }));
}

// ============================================================================
// PROJECT SERIALIZATION
// ============================================================================

function buildSavedProject(): SavedProject {
  return {
    version: '1.0.0',
    schemaVersion: SCHEMA_VERSION,
    savedAt: new Date().toISOString(),
    ...snapshotSong(),
  } as SavedProject;
}

/** The project as this browser stores it: what a file holds, plus the share link it came from. */
function storedProject(): SavedProject {
  return { ...buildSavedProject(), openedFromShare: openedShareId() };
}

// ============================================================================
// PUBLIC API
// ============================================================================

/**
 * Save current project to IndexedDB.
 * @param options.explicit - If true, marks this as a user-initiated save (Ctrl+S / button).
 *   Auto-saves call without this flag and are skipped if the project hasn't been explicitly saved.
 */
export async function saveProjectToStorage(options?: { explicit?: boolean }): Promise<boolean> {
  const isExplicit = options?.explicit ?? false;

  if (isExplicit) {
    markExplicitlySaved();
  }

  // Skip auto-save for projects the user never explicitly saved
  if (!isExplicitlySaved()) {
    return false;
  }

  try {
    const savedProject = storedProject();
    await idbPut(savedProject);
    // Save a revision copy (non-blocking — don't let revision failures block saves)
    idbPutRevision(savedProject)
      .then(() => idbPruneRevisions(MAX_REVISIONS))
      .catch(err => console.warn('[Persistence] Failed to save revision:', err));
    useProjectStore.getState().markAsSaved();
    // The save holds everything the crash-recovery record did: drop the record.
    idbDeleteRecovery().catch(() => {});
    return true;
  } catch (error) {
    console.error('[Persistence] Failed to save project:', error);
    import('@stores/useNotificationStore').then(({ notify }) => {
      notify.error('Failed to save project.');
    });
    return false;
  }
}

export { migrateDubLaneEvents } from '@/lib/song/migrateDubLaneEvents';

/**
 * Validate, migrate, and hydrate all stores from a SavedProject. Shared by the
 * normal boot load (from the explicit-save slot) and crash-recovery restore
 * (from the recovery slot). Returns false if the snapshot is structurally
 * invalid or too old to load.
 *
 * `opts.fromRecovery` restores a recovery snapshot: the project must stay in the
 * never-saved window (explicitlySaved=false, dirty=true) so the recovery
 * scheduler keeps writing and a second crash after Restore is still covered.
 * The default path (explicit-save slot) marks the project saved and arms
 * explicit auto-save. `opts.silent` (the boot restore) opens it without the
 * loading panel.
 */
export async function applySavedProject(project: SavedProject, opts?: { fromRecovery?: boolean; silent?: boolean; atBoot?: boolean }): Promise<boolean> {
  if (!prepareSavedProject(project, 'discard')) return false;
  // The stored module bytes are decoded again by today's decoder; the user's
  // edited cells, instruments, mixer and the rest of the project come from the
  // save (restoreFromStoredBytes.ts says when it keeps the saved song instead).
  // The re-decode runs inside the open, after the outgoing song is unloaded.
  let redecoded = false;
  await openSavedSong({
    name: project.metadata?.name || 'saved project',
    source: opts?.fromRecovery ? 'recovery' : 'project',
    silent: opts?.silent,
    atBoot: opts?.atBoot,
    song: async () => {
      const restored = await restoreFromStoredBytes(savedSongToApply(project), project.gridBaseline, undefined, project.gridBaselineExtra);
      console.log(`[restore] ${restored.redecoded ? 're-decoded from the stored module bytes' : `kept as saved (${restored.reason})`}`);
      redecoded = restored.redecoded;
      return { ...restored.song, gridBaseline: restored.baseline, gridBaselineExtra: restored.baselineExtra, instrumentsEdited: project.instrumentsEdited };
    },
  });
  setOpenedShare(project.openedFromShare);
  // The engine plays the stored (original) bytes: its first start sends the edited cells again.
  if (redecoded) setRestoredEditsPending(true);

  // Recovery restore must stay never-saved + dirty so the scheduler re-arms;
  // the default (explicit-slot) load marks saved. Decision is the pure
  // postLoadFlags() so it is unit-testable without the audio engine.
  const projectStore = useProjectStore.getState();
  if (!opts?.fromRecovery) projectStore.markAsSaved();
  const flags = postLoadFlags({ fromRecovery: opts?.fromRecovery });
  setExplicitlySaved(flags.explicitlySaved);
  if (flags.dirty) projectStore.markAsModified();
  return true;
}

/**
 * Check a saved project's structure and schema, and migrate an older schema
 * in place. `onOutdated`: 'discard' deletes the stored project (the boot
 * slot), 'reject' just refuses it (a file), 'accept' loads it as is (the
 * user's own revision).
 */
function prepareSavedProject(project: SavedProject, onOutdated: 'discard' | 'reject' | 'accept'): boolean {
  if (!project?.version || !project?.patterns || !project?.instruments) {
    console.warn('[Persistence] Invalid saved project structure');
    return false;
  }
  // Only genuinely-incompatible schemas (below MIN_LOADABLE_SCHEMA) are
  // refused; newer-but-older ones are forward-migrated, so additive bumps
  // (e.g. 21->22 companion files) keep loading old projects.
  if (onOutdated !== 'accept' && (!project.schemaVersion || project.schemaVersion < MIN_LOADABLE_SCHEMA)) {
    console.warn(
      `[Persistence] Discarding outdated data (schema ${project.schemaVersion || 1} < ${MIN_LOADABLE_SCHEMA}). ` +
      'This happens after app updates that fix data bugs.'
    );
    if (onOutdated === 'discard') idbDelete().catch(() => {});
    return false;
  }
  if (project.schemaVersion && project.schemaVersion < SCHEMA_VERSION) {
    migrateSavedProject(project, project.schemaVersion);
  }
  return true;
}

/**
 * Load project from IndexedDB.
 * Pass ?reset in the URL to skip restore and clear stored data (emergency recovery).
 */
/**
 * Emergency escape hatch: `?reset` in the URL clears all stored data.
 *
 * Boot no longer loads the saved project (it offers it), so this can no longer
 * live only inside `loadProjectFromStorage` — nothing would call it. Returns
 * true when a reset happened and the caller should stop.
 */
export async function handleResetParam(): Promise<boolean> {
  if (typeof window === 'undefined' || !window.location.search.includes('reset')) return false;
  console.warn('[Persistence] ?reset detected — clearing stored project data');
  await idbDelete().catch(() => {});
  await idbDeleteRecovery().catch(() => {}); // also clear recovery on reset
  // Remove the ?reset param so subsequent reloads work normally
  const url = new URL(window.location.href);
  url.searchParams.delete('reset');
  window.history.replaceState({}, '', url.toString());
  return true;
}

export async function loadProjectFromStorage(): Promise<boolean> {
  try {
    if (await handleResetParam()) return false;

    const project = await idbGet();
    if (!project) return false;
    return await applySavedProject(project);
  } catch (error) {
    console.error('[Persistence] Failed to load project:', error);
    return false;
  }
}

// Test-only shims — keep IDB helpers internal to app code while letting the
// suite exercise the recovery slot round-trip. Not used by the app.
export const putRecoverySnapshotForTest = idbPutRecovery;
export const getRecoverySnapshotForTest = idbGetRecovery;
export const deleteRecoverySnapshotForTest = idbDeleteRecovery;
/** Is there a song worth a recovery snapshot in the stores right now? */
export function liveProjectHasContent(): boolean {
  return hasProjectContent({
    instrumentCount: useInstrumentStore.getState().instruments.length,
    patternCount: useTrackerStore.getState().patterns.length,
    hasNativeSong: hasNativeEngineData(),
  });
}

export function makeEmptyTestSnapshot(): SavedProject {
  return buildSavedProject();
}
/** Close and evict the module-level IDB connection. Call this in test teardown
 *  after `indexedDB.deleteDatabase('devilbox')` so the next test opens a fresh
 *  connection rather than reusing a stale cached one. */
export function closeCachedDBForTest(): void {
  if (cachedDB) {
    try { cachedDB.close(); } catch { /* ignore */ }
    cachedDB = null;
  }
}

/**
 * Check if there's a saved project
 */
export async function hasSavedProject(): Promise<boolean> {
  try {
    return await idbHas();
  } catch {
    return false;
  }
}

/**
 * Clear saved project
 */
export async function clearSavedProject(): Promise<void> {
  try { await idbDelete(); } catch { /* ignore */ }
}

/**
 * Serialize the current project to a compressed binary Blob (DVBZ format).
 * Falls back cleanly — old versions can't read it, but new code reads both.
 */
export function serializeProjectToBlob(): Blob {
  const savedProject = buildSavedProject();
  const json = savedSongToJson(savedProject);
  const compressed = compressProject(json);
  return new Blob([compressed], { type: 'application/octet-stream' });
}

/**
 * Deserialize and load a project from a parsed JSON object.
 * Accepts the same SavedProject structure written by serializeProjectToBlob().
 * Returns true on success, false on failure/incompatible schema.
 */
export async function loadProjectFromObject(data: unknown): Promise<boolean> {
  // Loading from external file — not the user's saved project
  clearExplicitlySaved();
  try {
    const project = data as SavedProject;
    if (!prepareSavedProject(project, 'reject')) return false;
    await openSavedSong({ name: project.metadata?.name || 'project', source: 'project', song: () => savedSongToApply(project) });
    useProjectStore.getState().markAsSaved();
    return true;
  } catch (err) {
    console.error('[Persistence] Failed to load project from object:', err);
    return false;
  }
}

// ============================================================================
// LOCAL REVISIONS PUBLIC API
// ============================================================================

/**
 * Save the open song as a revision BEFORE another song replaces it. Called by
 * withSongLoad (songLifecycle.ts) ahead of the unload, so every opener is
 * covered. Never throws and never blocks the replace on a failed write: the
 * failure is reported with a warning.
 */
export async function saveOpenSongBeforeReplace(): Promise<void> {
  try {
    const fields = snapshotSong();
    const fingerprint = songFingerprint(fields);
    const decision = decideSnapshot(fields, fingerprint, await idbNewestReplacedFingerprint());
    if (decision !== 'save') return;
    await idbAddReplaced({
      version: '1.0.0',
      schemaVersion: SCHEMA_VERSION,
      savedAt: new Date().toISOString(),
      ...fields,
      openedFromShare: openedShareId(),
      fingerprint,
    } as ReplacedRecord);
  } catch (err) {
    console.warn('[Persistence] Failed to save the replaced song as a revision:', err);
    try {
      const { notify } = await import('@stores/useNotificationStore');
      notify.warning('The song being replaced could not be saved as a revision.');
    } catch { /* notifications unavailable */ }
  }
}

/**
 * List all local revisions (save-time and before-replace), newest-first
 */
export async function listLocalRevisions(): Promise<LocalRevision[]> {
  try {
    const [saved, replaced] = await Promise.all([idbListRevisions(), idbListReplaced()]);
    return newestFirst([...saved, ...replaced]);
  } catch (err) {
    console.error('[Persistence] Failed to list revisions:', err);
    return [];
  }
}

/**
 * Load a local revision into all stores (same as loadProjectFromStorage). The
 * song open now is saved as a revision first, like any replace.
 */
export async function loadLocalRevision(key: number, kind: LocalRevision['kind'] = 'save'): Promise<boolean> {
  try {
    const project = await (kind === 'replaced' ? idbGetReplaced(key) : idbGetRevision(key));
    if (!project || !prepareSavedProject(project, 'accept')) return false;
    await openSavedSong({ name: project.metadata?.name || 'revision', source: 'revision', song: () => savedSongToApply(project) });
    setOpenedShare(project.openedFromShare);
    useProjectStore.getState().markAsSaved();
    // Restoring user's own revision — auto-save is safe
    markExplicitlySaved();
    return true;
  } catch (err) {
    console.error('[Persistence] Failed to load revision:', err);
    return false;
  }
}

/**
 * Delete a single local revision by key
 */
export async function deleteLocalRevision(key: number, kind: LocalRevision['kind'] = 'save'): Promise<void> {
  try {
    await (kind === 'replaced' ? idbDeleteReplaced(key) : idbDeleteRevision(key));
  } catch (err) {
    console.error('[Persistence] Failed to delete revision:', err);
  }
}

/**
 * Hook for auto-save functionality
 */
export function useProjectPersistence() {
  const { isDirty, markAsModified } = useProjectStore();
  const saveTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const initialLoadRef = useRef(true);
  // Boot restores the last session silently (owner decision, 2026-10-18: never
  // ask; the user clears the project if they do not want it).
  //
  // History: boot used to load the explicit slot unconditionally, so a stale
  // song came back on every boot (2026-09-22); it then offered a Restore /
  // Discard prompt instead. The prompt is gone: the offer was one more blocking
  // dialog at start. Which slot wins is still decideBootRestore's call (the
  // newer of the saved project and the crash snapshot).
  //
  // A song load requested meanwhile waits on the bootRestore gate (openSong), so
  // the restore can never overwrite it.
  //
  // Only once per page session — the module-level guard survives HMR remounts.
  useEffect(() => {
    if (hasLoadedFromStorage) return;
    hasLoadedFromStorage = true;
    // A share link brings its own song; the previous session is not restored over it.
    // The theme store kept the last song's format keys so its theme shows before first paint;
    // a boot that brings no song back drops them.
    const clearFormatTheme = () => useThemeStore.getState().setActiveFormat(null);
    if (isShareLink(window.location.href)) { clearFormatTheme(); return; }
    beginBootRestore();
    let restored = false;
    void (async () => {
      if (await handleResetParam()) return;

      const everExplicitlySaved = await hasSavedProject();
      const saved = everExplicitlySaved ? await idbGet().catch(() => null) : null;
      const savedHasContent =
        !!saved && hasProjectContent({
          instrumentCount: saved.instruments?.length ?? 0,
          patternCount: saved.patterns?.length ?? 0,
          hasNativeSong: !!saved.nativeEngineData,
        });

      const rec = await idbGetRecovery().catch(() => null);
      const hasRecoveryRecord =
        !!rec && hasProjectContent({
          instrumentCount: rec.instruments?.length ?? 0,
          patternCount: rec.patterns?.length ?? 0,
          hasNativeSong: !!rec.nativeEngineData,
        });

      const decision = decideBootRestore({
        everExplicitlySaved,
        savedHasContent,
        hasRecoveryRecord,
        savedAt: saved?.metadata?.modifiedAt ?? null,
        recoveryAt: rec?.metadata?.modifiedAt ?? null,
      });
      if (decision.kind === 'saved') {
        // The explicit slot is authoritative: a crash snapshot beside it is
        // stale by definition.
        await idbDeleteRecovery().catch(() => {});
        await applySavedProject(saved!, { silent: true, atBoot: true });
        restored = true;
      } else if (decision.kind === 'recovery') {
        await applySavedProject(rec!, { fromRecovery: true, silent: true, atBoot: true });
        restored = true;
      }
    })()
      .catch((error: unknown) => { console.error('[Persistence] Boot restore failed:', error); })
      .finally(() => {
        if (!restored) clearFormatTheme();
        endBootRestore();
      });
  }, []);

  // Subscribe to tracker store changes to mark as dirty
  useEffect(() => {
    const unsubscribe = useTrackerStore.subscribe((state, prevState) => {
      if (initialLoadRef.current) {
        initialLoadRef.current = false;
        return;
      }
      if (state.patterns !== prevState.patterns) {
        markAsModified();
      }
    });
    return unsubscribe;
  }, [markAsModified]);

  // Subscribe to instrument store changes
  useEffect(() => {
    const unsubscribe = useInstrumentStore.subscribe((state, prevState) => {
      if (state.instruments !== prevState.instruments) {
        markAsModified();
      }
    });
    return unsubscribe;
  }, [markAsModified]);

  // Subscribe to transport store changes (BPM, groove template)
  useEffect(() => {
    const unsubscribe = useTransportStore.subscribe((state, prevState) => {
      if (state.bpm !== prevState.bpm || state.grooveTemplateId !== prevState.grooveTemplateId) {
        markAsModified();
      }
    });
    return unsubscribe;
  }, [markAsModified]);

  // Auto-save with requestIdleCallback
  const idleCallbackRef = useRef<ReturnType<typeof safeRequestIdleCallback> | null>(null);

  const scheduleAutoSave = useCallback(() => {
    if (saveTimeoutRef.current) {
      clearTimeout(saveTimeoutRef.current);
    }
    if (idleCallbackRef.current) {
      safeCancelIdleCallback(idleCallbackRef.current as number);
    }

    saveTimeoutRef.current = setTimeout(() => {
      if (!isDirty || !isExplicitlySaved()) return;

      idleCallbackRef.current = safeRequestIdleCallback(
        (deadline) => {
          if (deadline.timeRemaining() > 50) {
            void saveProjectToStorage();
          } else {
            saveTimeoutRef.current = setTimeout(() => {
              if (isDirty && isExplicitlySaved()) {
                void saveProjectToStorage();
              }
            }, 5000);
          }
        },
        { timeout: 60000 }
      );
    }, AUTO_SAVE_INTERVAL);
  }, [isDirty]);

  useEffect(() => {
    if (isDirty) {
      scheduleAutoSave();
    }
    return () => {
      if (saveTimeoutRef.current) {
        clearTimeout(saveTimeoutRef.current);
      }
      if (idleCallbackRef.current) {
        safeCancelIdleCallback(idleCallbackRef.current as number);
      }
    };
  }, [isDirty, scheduleAutoSave]);

  // Warn before unload if there are unsaved changes — production only.
  // In dev, the dialog blocks hot reloads / MCP page reloads and wedges the
  // browser tab, so we skip the confirm. The recovery snapshot below holds
  // unsaved changes up to at most RECOVERY_INTERVAL ago.
  useEffect(() => {
    if (import.meta.env.DEV) return;
    const handleBeforeUnload = (e: BeforeUnloadEvent) => {
      // hard_reload is an explicit agent request: a leave-site prompt would stall it.
      if (isDirty && !(window as { __devilboxHardReload?: boolean }).__devilboxHardReload) {
        if (isExplicitlySaved()) void saveProjectToStorage();
        e.preventDefault();
        e.returnValue = '';
      }
    };
    window.addEventListener('beforeunload', handleBeforeUnload);
    return () => window.removeEventListener('beforeunload', handleBeforeUnload);
  }, [isDirty]);

  // ── Crash-recovery snapshot scheduler ─────────────────────────────────────
  const recoveryDebounceRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const recoveryIntervalRef = useRef<ReturnType<typeof setInterval> | null>(null);

  const writeRecoveryNow = useCallback(() => {
    const isDirty = useProjectStore.getState().isDirty;
    const hasContent = liveProjectHasContent();
    if (!shouldWriteRecovery({ isDirty, hasContent })) return;
    try {
      idbPutRecovery(storedProject()).catch((err) => {
        // IDB write rejected (quota / abort) — best-effort net, swallow.
        console.warn('[Persistence] recovery snapshot write failed:', err);
      });
    } catch (err) {
      // buildSavedProject threw synchronously — never crash the editor.
      console.warn('[Persistence] recovery snapshot skipped:', err);
    }
  }, []);

  // Debounced recovery write — coalesces edit bursts, never writes mid-drag.
  useEffect(() => {
    if (!isDirty) return;
    if (recoveryDebounceRef.current) clearTimeout(recoveryDebounceRef.current);
    recoveryDebounceRef.current = setTimeout(writeRecoveryNow, RECOVERY_DEBOUNCE);
    return () => {
      if (recoveryDebounceRef.current) clearTimeout(recoveryDebounceRef.current);
    };
  }, [isDirty, writeRecoveryNow]);

  // Interval floor — guarantees a write during continuous editing when the
  // debounce never idles.
  useEffect(() => {
    recoveryIntervalRef.current = setInterval(writeRecoveryNow, RECOVERY_INTERVAL);
    return () => {
      if (recoveryIntervalRef.current) clearInterval(recoveryIntervalRef.current);
    };
  }, [writeRecoveryNow]);

  // Best-effort flush on backgrounding (does NOT fire on a hard crash, but
  // catches tab hide / mobile). Cheap: gated by writeRecoveryNow's own checks.
  useEffect(() => {
    const onHidden = () => { if (document.visibilityState === 'hidden') writeRecoveryNow(); };
    document.addEventListener('visibilitychange', onHidden);
    return () => document.removeEventListener('visibilitychange', onHidden);
  }, [writeRecoveryNow]);

  const save = useCallback(() => saveProjectToStorage({ explicit: true }), []);
  const load = useCallback(() => loadProjectFromStorage(), []);

  return { save, load, clear: clearSavedProject, isDirty };
}
