/**
 * snapshotSong - THE reader of "the current song".
 *
 * Autosave / crash recovery / revisions (buildSavedProject), the .dbx download
 * (exportSong) and song tabs all read the stores through this; they used to
 * build their own snapshots, and wrote different fields - the .dbx export
 * dropped the groove when saved from the Export dialog, and a tab kept only
 * patterns, instruments, automation, metadata and BPM (2026-09-29 audit).
 * savedSongToApply reads it back; applySong applies it.
 */
import { useTrackerStore } from '@/stores/useTrackerStore';
import { useInstrumentStore } from '@/stores/useInstrumentStore';
import { useProjectStore } from '@/stores/useProjectStore';
import { useTransportStore } from '@/stores/useTransportStore';
import { useAutomationStore } from '@/stores/useAutomationStore';
import { useClipLauncherStore } from '@/stores/useClipLauncherStore';
import { useAudioStore } from '@/stores/useAudioStore';
import { useEditorStore } from '@/stores/useEditorStore';
import { useMixerStore } from '@stores/useMixerStore';
import { useDrumPadStore } from '@stores/useDrumPadStore';
import { useDubStore } from '@stores/useDubStore';
import { getTrackerReplayer } from '@engine/TrackerReplayer';
import { getPerformanceJournal } from '@/engine/dub/performanceJournalBridge';
import {
  getOriginalModuleDataForExport, getNativeEngineDataForExport, getNativeEngineMetaForExport, getNativeCompanionFilesForExport,
} from '@/lib/export/exporters';
import { useXyPadStore } from '@/stores/useXyPadStore';
import { hasPadLanes } from '@/lib/automation/padLanes';
import { CURRENT_SCHEMA } from '@/lib/persistence/migrations';
import type { InstrumentConfig } from '@/types/instrument';
import type { SavedSongFields } from './savedSong';
import { getGridBaseline, getGridBaselineExtra, getLoadedOrder, instrumentIsEdited, sampleIsEdited } from './gridBaseline';

/** An instrument as every save and every peer of a shared session gets it: without raw sample buffers and dead blob URLs. */
export function instrumentToSave(inst: InstrumentConfig): InstrumentConfig {
  // Don't save blob URLs for baked instruments — re-calculated on load
  if (inst.metadata?.preservedSynth && inst.sample?.url?.startsWith('blob:')) {
    const cleanedInst = { ...inst };
    cleanedInst.sample = { ...inst.sample, url: '' };
    return cleanedInst;
  }
  // Strip raw ArrayBuffer fields before saving — data URLs (sample.url) are
  // the serializable equivalent and survive both IDB and JSON round-trips.
  const needsClean =
    inst.sample?.audioBuffer ||
    inst.metadata?.preservedSample?.audioBuffer ||
    inst.metadata?.multiSamples?.some(ms => ms.sample?.audioBuffer);
  if (needsClean) {
    const cleanedInst = { ...inst };
    if (cleanedInst.sample?.audioBuffer) {
      cleanedInst.sample = { ...cleanedInst.sample, audioBuffer: undefined };
    }
    if (cleanedInst.metadata) {
      const cleanedMeta = { ...cleanedInst.metadata };
      if (cleanedMeta.preservedSample?.audioBuffer) {
        cleanedMeta.preservedSample = {
          ...cleanedMeta.preservedSample,
          audioBuffer: undefined as unknown as ArrayBuffer,
        };
      }
      if (cleanedMeta.multiSamples) {
        cleanedMeta.multiSamples = cleanedMeta.multiSamples.map(ms =>
          ms.sample?.audioBuffer
            ? { ...ms, sample: { ...ms.sample, audioBuffer: undefined } }
            : ms
        );
      }
      cleanedInst.metadata = cleanedMeta;
    }
    return cleanedInst;
  }
  return inst;
}

/** The current song, serialisable (sample buffers stripped, native data base64). */
export function snapshotSong(): SavedSongFields {
  const trackerState = useTrackerStore.getState();
  const instrumentState = useInstrumentStore.getState();
  const projectState = useProjectStore.getState();
  const transportState = useTransportStore.getState();
  const automationState = useAutomationStore.getState();
  const audioState = useAudioStore.getState();
  const editorState = useEditorStore.getState();

  // Derive trackerFormat from first pattern's importMetadata
  const firstPattern = trackerState.patterns[0];
  const trackerFormat = firstPattern?.importMetadata?.sourceFormat as string | undefined;

  return {
    schemaVersion: CURRENT_SCHEMA,
    metadata: projectState.metadata,
    bpm: transportState.bpm,
    patterns: trackerState.patterns,
    patternOrder: trackerState.patternOrder,
    instruments: instrumentState.instruments.map(instrumentToSave),
    automation: automationState.curves,
    // The effect pad belongs to the user, not the song, unless the song plays it.
    ...(hasPadLanes(automationState.curves) ? {
      padSetup: automationState.padSetup ?? { slots: useXyPadStore.getState().slots, space: useXyPadStore.getState().space },
    } : {}),
    masterEffects: audioState.masterEffects,
    // The chain's make-up gain belongs to the chain: without it a restored preset plays 3-5 dB quieter than it was calibrated.
    ...(audioState.presetGainCompensationDb !== 0 ? { masterGainCompensationDb: audioState.presetGainCompensationDb } : {}),
    ...(transportState.grooveTemplateId !== 'straight' ? { grooveTemplateId: transportState.grooveTemplateId } : {}),
    ...(transportState.speed !== 6 ? { speed: transportState.speed } : {}),
    ...(trackerFormat ? { trackerFormat } : {}),
    ...(editorState.linearPeriods ? { linearPeriods: editorState.linearPeriods } : {}),
    ...(() => {
      const omd = getOriginalModuleDataForExport();
      return omd ? { originalModuleData: omd } : {};
    })(),
    ...(() => {
      const ned = getNativeEngineDataForExport();
      return ned ? { nativeEngineData: ned } : {};
    })(),
    ...(() => {
      const nem = getNativeEngineMetaForExport();
      return nem ? { nativeEngineMeta: nem } : {};
    })(),
    ...(() => {
      const ncf = getNativeCompanionFilesForExport();
      return ncf ? { nativeCompanionFiles: ncf } : {};
    })(),
    // The grid as the decoder produced it: restore tells edits from decoder output with it.
    ...(() => {
      const gb = getGridBaseline();
      const gbx = getGridBaselineExtra();
      return gb ? { gridBaseline: gb, ...(gbx ? { gridBaselineExtra: gbx } : {}) } : {};
    })(),
    // The order the module holds: after a reopen the export tells an edited order from it (nativeExportRouter).
    ...(getLoadedOrder() ? { loadedOrder: [...getLoadedOrder()!] } : {}),
    // Edits the stored module bytes do not hold: Play after a restore must write them into the module again.
    ...(instrumentIsEdited() || sampleIsEdited() ? { instrumentsEdited: true } : {}),
    // Save replaced instrument IDs for hybrid playback persistence
    ...(() => {
      try {
        const replayer = getTrackerReplayer();
        if (replayer.hasReplacedInstruments) {
          return { replacedInstruments: replayer.replacedInstrumentIds };
        }
      } catch { /* replayer not initialized */ }
      return {};
    })(),
    // Mixer state — channel volumes, pans, mutes, solos, dub sends, send buses
    mixer: {
      channels: useMixerStore.getState().channels,
      sendBuses: useMixerStore.getState().sendBuses,
      groups: useMixerStore.getState().groups,
      delayCompensation: useMixerStore.getState().delayCompensation,
    },
    // Dub bus tuning (character preset + coloring params) and Auto Dub state
    ...dubSnapshot(),
    // Only save a journal that has something in it — an empty one is noise in
    // every project file that never ran the performer.
    ...(useClipLauncherStore.getState().scenes ? { launcherScenes: useClipLauncherStore.getState().scenes ?? undefined } : {}),
    performanceJournal: (() => {
      try {
        const journal = getPerformanceJournal();
        return journal.entries.length > 0 ? journal : undefined;
      } catch {
        return undefined;
      }
    })(),
  };
}

/** The dub bus settings and Auto Dub state as a project (and a share link) carries them. */
export function dubSnapshot(): Required<Pick<SavedSongFields, 'dubBus' | 'autoDub'>> {
  const s = useDubStore.getState();
  return {
    dubBus: useDrumPadStore.getState().dubBus,
    autoDub: {
      enabled: s.autoDubEnabled,
      persona: s.autoDubPersona,
      intensity: s.autoDubIntensity,
      moveBlacklist: s.autoDubMoveBlacklist ?? [],
    },
  };
}
