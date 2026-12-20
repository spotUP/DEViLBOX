/**
 * InstrumentList - Unified scrollable list of all instruments
 * Supports both default styling and FT2 styling variants
 * Shows instrument number, name, and synth type
 */

import React, { useState, useRef, useEffect, useCallback, useMemo, memo } from 'react';
import { namesContainArt } from '@/lib/instruments/asciiArtNames';
import { useInstrumentStore } from '@stores/useInstrumentStore';
import { useUIStore } from '@stores/useUIStore';
import { useThemeStore, isDefaultLook } from '@stores/useThemeStore';
import { isPanelPoppedOut, setPanelPoppedOut } from '@stores/useDockLayoutStore';
import { useSongCapabilities } from '@hooks/useSongCapabilities';
import { useIsCoarsePointer } from '@hooks/useBreakpoint';
import { useShallow } from 'zustand/react/shallow';
import { getSynthInfo, getInstrumentSynthInfo } from '@constants/synthCategories';
import { getSynthBadge } from '@constants/channelTypeCompat';
import {
  instrumentGridTemplate, instrumentColumns, sortInstrumentsForView, instrumentTypeLabel, isSamplePlayer,
  DEFAULT_INSTRUMENT_SORT, INSTRUMENT_SORT_LABELS, type InstrumentSortColumn, type InstrumentColumnsInput,
} from './instrumentListColumns';
import { SortHeaderCell } from '@components/common/SortHeaderCell';
import type { SortState } from '@/lib/file/sortEntries';

/** Each row takes the list's column tracks, so cells align across rows. */
const ROW_SUBGRID: React.CSSProperties = { gridTemplateColumns: 'subgrid', gridColumn: '1 / -1' };

/** A KlysSynth entry backed by a slot of the loaded klystrack song (the engine owns its instrument data). */
const isKlysSongSlot = (inst: InstrumentConfig): boolean =>
  inst.synthType === 'KlysSynth' && !isStandaloneKlysInstrument(klysInstrumentIndex(inst.id));

/** Download bytes as `<instrument name>.<ext>`. */
function downloadInstrumentFile(bytes: Uint8Array, name: string, ext: string): void {
  const blob = new Blob([bytes as Uint8Array<ArrayBuffer>], { type: 'application/octet-stream' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `${name.replace(/[^a-zA-Z0-9_\-]/g, '_') || 'instrument'}.${ext}`;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

/** Open a file picker for `accept` and hand the chosen file's bytes to `onBytes`. */
function pickInstrumentFile(accept: string, onBytes: (buffer: ArrayBuffer) => Promise<void> | void): void {
  const input = document.createElement('input');
  input.type = 'file';
  input.accept = accept;
  input.onchange = async (ev: Event) => {
    const file = (ev.target as HTMLInputElement).files?.[0];
    if (file) await onBytes(await file.arrayBuffer());
  };
  input.click();
}
import { analyzeSong, type InstrumentRole, type DrumPart, type InstrumentVerdict } from '@/bridge/analysis/songAnalyzer';
import { useInstrumentLabelStore, songLabelKey, type InstrumentLabel } from '@stores/useInstrumentLabelStore';
import { useTrackerStore } from '@stores/useTrackerStore';
import { useProjectStore } from '@stores/useProjectStore';
import { xmNoteToNoteName } from '@engine/replayer/PeriodTables';
import { Plus, Trash2, Copy, Repeat, Repeat1, Pencil, ExternalLink, Download, Upload, Save, FolderOpen } from 'lucide-react';
import { Button } from '@components/ui/Button';
import { notify } from '@stores/useNotificationStore';
import { klysInstrumentIndex } from '@/engine/klystrack/klysInstrumentFields';
import {
  isStandaloneKlysInstrument,
  duplicateKlysInstrumentSlot,
  deleteKlysInstrumentSlot,
  loadKlysInstrumentFile,
  saveKlysInstrumentFile,
} from '@components/klystrack/klysInstrumentEdit';
import * as LucideIcons from 'lucide-react';

import { InstrumentContextMenu } from './InstrumentContextMenu';
import { AddInstrumentDialog } from './AddInstrumentDialog';
import { focusPopout } from '@components/ui/PopOutWindow';
import { subscribeInstrumentAttacks } from '@/engine/instrumentPlaybackTracker';
import { getToneEngine } from '@engine/ToneEngine';
import { naturalPeriod } from '@engine/keyboardPeriod';
import * as Tone from 'tone';
import type { InstrumentConfig, SynthType } from '@typedefs/instrument';
import {
  DEFAULT_TB303,
  DEFAULT_DRUM_MACHINE,
  DEFAULT_CHIP_SYNTH,
  DEFAULT_PWM_SYNTH,
  DEFAULT_WAVETABLE,
  DEFAULT_GRANULAR,
  DEFAULT_SUPERSAW,
  DEFAULT_POLYSYNTH,
  DEFAULT_ORGAN,
  DEFAULT_STRING_MACHINE,
  DEFAULT_FORMANT_SYNTH,
  DEFAULT_FURNACE,
  DEFAULT_CHIPTUNE_MODULE,
  DEFAULT_WOBBLE_BASS,
  DEFAULT_DRUMKIT,
} from '@typedefs/instrument';
import { exportAsAhi } from '@lib/export/HivelyExporter';
import { parseAhiFile } from '@lib/import/formats/HivelyParser';
import { exportMusicLineInstrument } from '@lib/export/MusicLineExporter';
import { parseMusicLineInstrument } from '@lib/import/formats/MusicLineParser';
import { SYSTEM_PRESETS } from '@constants/systemPresets';
import { instrumentDisplayName } from '@/lib/instruments/instrumentDisplayName';
import { isEmptySound, soundlessSlotIds } from '@/lib/instruments/soundlessSlots';
import { TabStrip } from '@components/ui/TabStrip';
import { useInstrumentColorTable } from '@hooks/useInstrumentCategoryColor';
import { instrumentChipProps } from './instrumentChip';

type BankTab = 'all' | NonNullable<NonNullable<InstrumentConfig['metadata']>['bank']>;

interface InstrumentListProps {
  /** Optional: Compact mode for sidebar */
  compact?: boolean;
  /** Optional: Max height for scrolling */
  maxHeight?: string;
  /** Optional: Show add/delete buttons */
  showActions?: boolean;
  /** Optional: Callback when instrument changes */
  onInstrumentChange?: (id: number) => void;
  /** Optional: Preview instrument on click */
  showPreviewOnClick?: boolean;
  /** Optional: Show edit button in action bar */
  showEditButton?: boolean;
  /** Optional: Callback when edit button is clicked */
  onEditInstrument?: (id: number) => void;
  /** Optional: Use FT2 styling */
  variant?: 'default' | 'ft2';
  /** Optional: Callback when create new is clicked */
  onCreateNew?: () => void;
}

// PERFORMANCE: Memoize to prevent expensive re-renders on every scroll step
export const InstrumentList: React.FC<InstrumentListProps> = memo(({
  compact = false,
  maxHeight = '300px',
  showActions = true,
  onInstrumentChange,
  showPreviewOnClick = false,
  showEditButton = false,
  onEditInstrument,
  variant = 'default',
}) => {
  const { nameLength } = useSongCapabilities();
  // A finger has no double-click (iOS turns double-tap into zoom): one tap opens the editor.
  const coarsePointer = useIsCoarsePointer();
  const {
    instruments,
    currentInstrumentId,
    setCurrentInstrument,
    createInstrument,
    deleteInstrument,
    cloneInstrument,
    updateInstrument,
  } = useInstrumentStore(useShallow((state) => ({
    instruments: state.instruments,
    currentInstrumentId: state.currentInstrumentId,
    setCurrentInstrument: state.setCurrentInstrument,
    createInstrument: state.createInstrument,
    deleteInstrument: state.deleteInstrument,
    cloneInstrument: state.cloneInstrument,
    updateInstrument: state.updateInstrument,
  })));

  const instrumentColors = useInstrumentColorTable();
  const [sort, setSort] = useState<SortState<InstrumentSortColumn>>(DEFAULT_INSTRUMENT_SORT);
  const { useHexNumbers, activeSystemPreset, showNewInstrumentBrowser, setShowNewInstrumentBrowser } = useUIStore(useShallow(s => ({
    useHexNumbers: s.useHexNumbers,
    activeSystemPreset: s.activeSystemPreset,
    showNewInstrumentBrowser: s.showNewInstrumentBrowser,
    setShowNewInstrumentBrowser: s.setShowNewInstrumentBrowser,
  })));

  // The song analyzer's word on every instrument (what it IS, from how the
  // song plays it), and the owner's labels that overrule it.
  const patterns = useTrackerStore(s => s.patterns);
  const patternOrder = useTrackerStore(s => s.patternOrder);
  const songName = useProjectStore(s => s.metadata?.name);
  const songKey = songLabelKey(songName, instruments.length);
  const ownerLabels = useInstrumentLabelStore(s => s.labels[songKey]);
  const setOwnerLabel = useInstrumentLabelStore(s => s.setLabel);
  // Memoised: the analysis walks the whole song; it must not run per render.
  const analysis = useMemo(() => {
    if (!patterns.length) return null;
    const lookup = new Map(instruments.map(i => [i.id, i]));
    const labels = ownerLabels ? new Map(Object.entries(ownerLabels).map(([id, l]) => [Number(id), l])) : undefined;
    try { return analyzeSong(patterns, patternOrder, lookup, labels); } catch { return null; }
  }, [patterns, patternOrder, instruments, ownerLabels]);
  // Slots that only carry a name (or nothing) stay in the list, dimmed. A slot the song plays is called empty only when the format says so.
  const soundlessIds = useMemo(() => soundlessSlotIds(instruments), [instruments]);
  const isSoundless = (inst: InstrumentConfig) => isEmptySound(inst) || (soundlessIds.has(inst.id) && !analysis?.instruments.has(inst.id));

  // Bank tabs, only for a format whose parser names the bank of each slot.
  // A newly selected instrument brings its own tab forward; playback changes no
  // selection, so it never moves the tab. Set while rendering, not in an
  // effect: the scroll-to-selected effect below needs the row in this commit.
  const [bankTab, setBankTab] = useState<BankTab>('all');
  const [tabFollows, setTabFollows] = useState({ id: currentInstrumentId, songName });
  if (tabFollows.id !== currentInstrumentId || tabFollows.songName !== songName) {
    setTabFollows({ id: currentInstrumentId, songName });
    if (tabFollows.songName !== songName) setBankTab('all');
    else if (bankTab !== 'all') setBankTab(instruments.find((i) => i.id === currentInstrumentId)?.metadata?.bank ?? 'all');
  }
  const [rolePickerFor, setRolePickerFor] = useState<number | null>(null);
  const hearInstrument = useCallback(async (inst: InstrumentConfig, verdict: InstrumentVerdict | undefined) => {
    try {
      const engine = getToneEngine();
      await engine.ensureInstrumentReady(inst);
      const note = xmNoteToNoteName(Math.max(1, Math.round(verdict?.usage.writtenMedian || 49)));
      const now = Tone.now();
      engine.triggerNoteAttack(inst.id, note, now, 0.8, inst);
      engine.triggerNoteRelease(inst.id, note, now + 0.6, inst);
    } catch (err) { console.warn('[InstrumentList] could not audition instrument', inst.id, err); }
  }, []);

  const listRef = useRef<HTMLDivElement>(null);

  // Light up an instrument's row when it is played - by the song (row by
  // row, from the pattern) or the keyboard. Straight on the DOM with the Web
  // Animations API: a trigger must not re-render the list.
  useEffect(() => {
    const root = listRef.current;
    if (!root) return;
    const accent = getComputedStyle(root).getPropertyValue('--color-accent').trim() || 'currentColor';
    const running = new WeakMap<Element, Animation>();
    return subscribeInstrumentAttacks((id) => {
      const row = root.querySelector(`[data-instrument-id="${id}"]`);
      if (!row) return;
      running.get(row)?.cancel();
      running.set(row, row.animate(
        [{ boxShadow: `inset 3px 0 0 ${accent}` }, { boxShadow: 'inset 3px 0 0 transparent' }],
        { duration: 260, easing: 'ease-out' },
      ));
    });
  }, []);
  const selectedRef = useRef<HTMLDivElement>(null);
  const previewTimeoutRef = useRef<number | null>(null);
  const holdTimerRef = useRef<number | null>(null);
  const isPreviewingRef = useRef(false);
  const previewInfoRef = useRef<{ instId: number; note: string; inst: InstrumentConfig; type?: 'gt' | 'sf2' } | null>(null);
  const editInputRef = useRef<HTMLInputElement>(null);

  const [editingId, setEditingId] = useState<number | null>(null);
  const [editingName, setEditingName] = useState('');

  const isFT2 = variant === 'ft2';

  // Inject animation keyframes once
  useEffect(() => {
    const id = 'instrument-list-keyframes';
    if (!document.getElementById(id)) {
      const s = document.createElement('style');
      s.id = id;
      s.textContent = `
        @keyframes ft2-select-flash {
          0%   { opacity: 1; }
          100% { opacity: 0; }
        }
        @keyframes ced-scan {
          0%   { transform: translateX(-100%); }
          100% { transform: translateX(500%); }
        }
      `;
      document.head.appendChild(s);
    }
  }, []);

  // Flash animation — briefly highlights a newly selected row
  const [flashId, setFlashId] = useState<number | null>(null);
  const flashTimerRef = useRef<number | null>(null);

  // Scroll to selected + fire flash animation when selection changes
  useEffect(() => {
    if (currentInstrumentId == null) return;
    setFlashId(currentInstrumentId);
    if (flashTimerRef.current) clearTimeout(flashTimerRef.current);
    flashTimerRef.current = window.setTimeout(() => setFlashId(null), 380);
    if (selectedRef.current && listRef.current) {
      selectedRef.current.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    }
    return () => { if (flashTimerRef.current) clearTimeout(flashTimerRef.current); };
  }, [currentInstrumentId]);

  // Start previewing an instrument (called after hold delay)
  const startPreview = useCallback(async (inst: InstrumentConfig) => {
    try {
      await Tone.start();
      let attempts = 0;
      while (Tone.getContext().state !== 'running' && attempts < 10) {
        await new Promise(resolve => setTimeout(resolve, 50));
        attempts++;
      }
      if (Tone.getContext().state !== 'running') return;

      if (previewTimeoutRef.current) window.clearTimeout(previewTimeoutRef.current);

      const engine = getToneEngine();
      await engine.ensureInstrumentReady(inst);

      const isModSample = inst.metadata?.modPlayback?.usePeriodPlayback
        || (inst as any).modPlayback?.usePeriodPlayback;
      const isSampleInst = inst.type === 'sample' || inst.synthType === 'Sampler' || inst.synthType === 'Player';
      const rawPreviewNote = (isSampleInst && inst.sample?.baseNote)
        ? inst.sample.baseNote
        : isModSample
          ? (inst.sample?.baseNote || 'C4')
          : 'C4';
      const previewNote = rawPreviewNote.replace('-', '');
      const now = Tone.now();

      const toneInst = engine.getInstrument(inst.id, inst);
      const isEmptySampler = toneInst && inst.synthType === 'Sampler' && !inst.sample?.url && !inst.sample?.audioBuffer;

      // GT Ultra SID: hold-to-preview via WASM SID engine
      if (inst.synthType === 'GTUltraSynth') {
        const { useGTUltraStore } = await import('@stores/useGTUltraStore');
        const gtEngine = useGTUltraStore.getState().engine;
        if (gtEngine) {
          const gtInstIdx = Math.max(1, Math.min(63, inst.id));
          gtEngine.playTestNote(0, 0x60 + 3 * 12, gtInstIdx);
          isPreviewingRef.current = true;
          previewInfoRef.current = { instId: inst.id, note: previewNote, inst, type: 'gt' };
        }
        return;
      }

      if (inst.synthType === 'UADESynth') return;

      // SF2: hold-to-preview via SF2Engine's memory-mapped note trigger
      if (inst.synthType === 'SF2Synth') {
        const { getTrackerReplayer } = await import('@/engine/TrackerReplayer');
        const sf2Engine = getTrackerReplayer()?.getSF2Engine?.();
        if (sf2Engine?.canEdit) {
          const sf2InstIdx = Math.max(0, inst.id - 1); // 0-based for driver
          // Extract octave from previewNote (e.g. "C4" → 4)
          const octave = parseInt(previewNote.slice(-1), 10) || 4;
          const sf2Note = 0x30 + (octave - 4) * 12;
          sf2Engine.playTestNote(0, sf2Note, sf2InstIdx);
          isPreviewingRef.current = true;
          previewInfoRef.current = { instId: inst.id, note: previewNote, inst, type: 'sf2' };
        }
        return;
      }

      if (!toneInst || isEmptySampler) {
        // Fallback oscillator — self-timed (400ms)
        const wfMap: Record<string, OscillatorType> = {
          StartrekkerAMSynth: 'sine', C64SID: 'square', Sc68Synth: 'square', Sampler: 'triangle',
        };
        const wf = wfMap[inst.synthType ?? ''] ?? 'triangle';
        const osc = new Tone.Oscillator(Tone.Frequency(previewNote).toFrequency(), wf).toDestination();
        const env = new Tone.AmplitudeEnvelope({ attack: 0.01, decay: 0.2, sustain: 0.3, release: 0.1 }).toDestination();
        osc.connect(env);
        osc.start(now);
        env.triggerAttack(now);
        previewTimeoutRef.current = window.setTimeout(() => {
          env.triggerRelease(Tone.now());
          setTimeout(() => { osc.stop(); osc.dispose(); env.dispose(); }, 200);
        }, 400);
        return;
      }

      // Main path: trigger attack, hold until mouseUp releases
      engine.triggerNoteAttack(inst.id, previewNote, now, 0.8, inst, naturalPeriod(inst));
      isPreviewingRef.current = true;
      previewInfoRef.current = { instId: inst.id, note: previewNote, inst };
    } catch (error) {
      console.warn('[InstrumentList] Preview failed:', error);
    }
  }, []);

  // Stop the current preview (called on mouseUp / mouseLeave)
  const stopPreview = useCallback(() => {
    if (holdTimerRef.current) {
      window.clearTimeout(holdTimerRef.current);
      holdTimerRef.current = null;
    }
    if (!isPreviewingRef.current || !previewInfoRef.current) return;
    const info = previewInfoRef.current;
    isPreviewingRef.current = false;
    previewInfoRef.current = null;
    try {
      if (info.type === 'gt') {
        import('@stores/useGTUltraStore').then(({ useGTUltraStore }) => {
          useGTUltraStore.getState().engine?.releaseTestNote(0);
        });
      } else if (info.type === 'sf2') {
        import('@/engine/TrackerReplayer').then(({ getTrackerReplayer }) => {
          getTrackerReplayer()?.getSF2Engine?.()?.releaseTestNote(0);
        });
      } else {
        const engine = getToneEngine();
        engine.triggerNoteRelease(info.instId, info.note, Tone.now(), info.inst);
      }
    } catch { /* non-fatal */ }
  }, []);

  // Cleanup on unmount
  useEffect(() => () => {
    if (holdTimerRef.current) window.clearTimeout(holdTimerRef.current);
    if (previewTimeoutRef.current) window.clearTimeout(previewTimeoutRef.current);
  }, []);

  const handleSelect = (id: number, _inst: InstrumentConfig) => {
    setCurrentInstrument(id);
    onInstrumentChange?.(id);
  };

  // Hold-to-preview: mouseDown starts a timer, mouseUp releases
  const handlePreviewDown = useCallback((inst: InstrumentConfig) => {
    if (!showPreviewOnClick) return;
    if (holdTimerRef.current) window.clearTimeout(holdTimerRef.current);
    holdTimerRef.current = window.setTimeout(() => startPreview(inst), 200);
    document.addEventListener('pointerup', () => stopPreview(), { once: true });
    document.addEventListener('pointercancel', () => stopPreview(), { once: true });
  }, [showPreviewOnClick, startPreview, stopPreview]);

  const handlePreviewUp = useCallback(() => {
    stopPreview();
  }, [stopPreview]);

  const handleAdd = () => {
    setShowNewInstrumentBrowser(true);
  };

  const handleCreateWithSynthType = (synthType: SynthType) => {
    // Format compat warning handled by createInstrument in the store
    const synthInfo = getSynthInfo(synthType);
    const config: Partial<InstrumentConfig> = {
      synthType,
      name: synthInfo.name,
    };
    // Initialize synth-specific sub-configs
    switch (synthType) {
      case 'TB303': config.tb303 = { ...DEFAULT_TB303 }; break;
      case 'DrumMachine': config.drumMachine = { ...DEFAULT_DRUM_MACHINE }; break;
      case 'ChipSynth': config.chipSynth = { ...DEFAULT_CHIP_SYNTH }; break;
      case 'PWMSynth': config.pwmSynth = { ...DEFAULT_PWM_SYNTH }; break;
      case 'Wavetable': config.wavetable = { ...DEFAULT_WAVETABLE }; break;
      case 'GranularSynth': config.granular = { ...DEFAULT_GRANULAR }; break;
      case 'SuperSaw': config.superSaw = { ...DEFAULT_SUPERSAW }; break;
      case 'PolySynth': config.polySynth = { ...DEFAULT_POLYSYNTH }; break;
      case 'Organ': config.organ = { ...DEFAULT_ORGAN }; break;
      case 'StringMachine': config.stringMachine = { ...DEFAULT_STRING_MACHINE }; break;
      case 'FormantSynth': config.formantSynth = { ...DEFAULT_FORMANT_SYNTH }; break;
      case 'Furnace': config.furnace = { ...DEFAULT_FURNACE }; break;
      case 'ChiptuneModule': config.chiptuneModule = { ...DEFAULT_CHIPTUNE_MODULE }; break;
      case 'WobbleBass': config.wobbleBass = { ...DEFAULT_WOBBLE_BASS }; break;
      case 'DrumKit': config.drumKit = { ...DEFAULT_DRUMKIT }; break;
    }
    const newId = createInstrument(config as any);
    setShowNewInstrumentBrowser(false);
    // A new synth opens straight in its editor instead of leaving the user on the list.
    if (newId >= 0) onEditInstrument?.(newId);
  };

  const handleDelete = (e: React.MouseEvent, id: number) => {
    e.stopPropagation();
    if (instruments.length <= 1) return;
    // A klystrack song slot lives in the engine's song: the generic delete would leave the song table untouched.
    const inst = instruments.find((i) => i.id === id);
    if (inst && isKlysSongSlot(inst)) void deleteKlysInstrumentSlot(klysInstrumentIndex(id));
    else deleteInstrument(id);
  };

  const handleClone = (e: React.MouseEvent, id: number) => {
    e.stopPropagation();
    // A klystrack song slot's data lives in the engine's song: the generic clone copies only the config shell.
    const inst = instruments.find((i) => i.id === id);
    if (inst && isKlysSongSlot(inst)) void duplicateKlysInstrumentSlot(klysInstrumentIndex(id));
    else cloneInstrument(id);
  };

  const handleSaveKi = useCallback(async (e: React.MouseEvent, inst: InstrumentConfig) => {
    e.stopPropagation();
    const bytes = await saveKlysInstrumentFile(klysInstrumentIndex(inst.id));
    if (bytes) downloadInstrumentFile(bytes, inst.name, 'ki');
    else notify.error('Could not save the klystrack instrument');
  }, []);

  const handleLoadKi = useCallback((e: React.MouseEvent, id: number) => {
    e.stopPropagation();
    pickInstrumentFile('.ki', async (buffer) => {
      if (!(await loadKlysInstrumentFile(klysInstrumentIndex(id), buffer))) {
        notify.error('Could not load the klystrack instrument file');
      }
    });
  }, []);

  // Start editing instrument name
  const handleStartEdit = (e: React.MouseEvent, id: number, name: string) => {
    e.stopPropagation();
    setEditingId(id);
    setEditingName(name);
    // Focus the input after render
    setTimeout(() => editInputRef.current?.focus(), 0);
  };

  // Save edited name
  const handleSaveEdit = () => {
    if (editingId !== null && editingName.trim()) {
      updateInstrument(editingId, { name: editingName.trim() });
    }
    setEditingId(null);
    setEditingName('');
  };

  // Cancel editing
  const handleCancelEdit = () => {
    setEditingId(null);
    setEditingName('');
  };

  // Handle key press in edit input
  const handleEditKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === 'Enter') {
      handleSaveEdit();
    } else if (e.key === 'Escape') {
      handleCancelEdit();
    }
  };

  // Pop out instrument editor for a specific instrument
  const handlePopOut = (e: React.MouseEvent, id: number) => {
    e.stopPropagation();
    setCurrentInstrument(id);
    if (isPanelPoppedOut('instrument-editor')) {
      focusPopout('DEViLBOX — Instrument Editor');
    } else {
      setPanelPoppedOut('instrument-editor', true, { w: 1000, h: 800 });
    }
  };

  const handleSaveAhi = useCallback((e: React.MouseEvent, inst: InstrumentConfig) => {
    e.stopPropagation();
    if (!inst.hively) return;
    downloadInstrumentFile(exportAsAhi(inst.hively, inst.name), inst.name, 'ahi');
  }, []);

  const handleLoadAhi = useCallback((e: React.MouseEvent, id: number) => {
    e.stopPropagation();
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = '.ahi';
    input.onchange = async (ev: Event) => {
      const file = (ev.target as HTMLInputElement).files?.[0];
      if (!file) return;
      try {
        const buffer = await file.arrayBuffer();
        const { config, name } = parseAhiFile(buffer);
        updateInstrument(id, { hively: config, name });
      } catch (err) {
        console.error('[AhiLoad] Failed to parse .ahi:', err);
      }
    };
    input.click();
  }, [updateInstrument]);

  const handleSaveMli = useCallback((e: React.MouseEvent, inst: InstrumentConfig) => {
    e.stopPropagation();
    downloadInstrumentFile(exportMusicLineInstrument(inst), inst.name, 'mli');
  }, []);

  const handleLoadMli = useCallback((e: React.MouseEvent, id: number) => {
    e.stopPropagation();
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = '.mli';
    input.onchange = async (ev: Event) => {
      const file = (ev.target as HTMLInputElement).files?.[0];
      if (!file) return;
      try {
        const buffer = await file.arrayBuffer();
        const result = parseMusicLineInstrument(new Uint8Array(buffer));
        if (result) {
          updateInstrument(id, { ...result, id });
        }
      } catch (err) {
        console.error('[MliLoad] Failed to parse .mli:', err);
      }
    };
    input.click();
  }, [updateInstrument]);

    const handleDragStart = (e: React.DragEvent, id: number) => {
    e.dataTransfer.setData('application/x-devilbox-instrument', JSON.stringify({ id }));
    e.dataTransfer.effectAllowed = 'copy';
    
    // Set a custom drag image or styling if desired
    const target = e.currentTarget as HTMLElement;
    target.style.opacity = '0.5';
    
    // Reset opacity after a short delay (so it doesn't affect the drag image)
    setTimeout(() => {
      target.style.opacity = '';
    }, 0);
  };

  // Header sort is view only: slots, ids and pattern data never change.
  const sortedInstruments = sortInstrumentsForView(instruments, sort);

  // Filter by active system preset's compatible synth types (if any)
  const activePreset = activeSystemPreset
    ? SYSTEM_PRESETS.find((p) => p.id === activeSystemPreset)
    : null;
  const allowedSynthTypes = activePreset?.compatibleSynthTypes ?? null;
  const systemInstruments = allowedSynthTypes
    ? sortedInstruments.filter((i) => allowedSynthTypes.includes(i.synthType ?? ''))
    : sortedInstruments;
  const isFiltered = allowedSynthTypes !== null && systemInstruments.length < sortedInstruments.length;

  // The tabs split what the system filter leaves, so their counts match the rows.
  const hasBanks = instruments.some((i) => i.metadata?.bank);
  const inBank = (bank: BankTab) => bank === 'all' ? systemInstruments : systemInstruments.filter((i) => i.metadata?.bank === bank);
  const visibleInstruments = hasBanks ? inBank(bankTab) : systemInstruments;

  /**
   * Some songs spell a picture down the instrument list.
   *
   * Three things destroy it in the ordinary rendering: names are truncated,
   * runs of spaces collapse, and the badges sit in the middle of the drawing.
   * Fixing any of them per row would damage the ordinary case, so the list
   * switches mode instead. Reported 2026-09-21 (jennipha, daddytwang).
   *
   * Memoised because it walks every name and the list re-renders on each
   * selection, hover and classification result.
   */
  const showIcon = useThemeStore(isDefaultLook);
  const artMode = useMemo(
    () => namesContainArt(visibleInstruments.map((i) => i.name ?? '')),
    [visibleInstruments],
  );

  // Get icon component dynamically
  const getIcon = (iconName: string) => {
    const Icon = (LucideIcons as unknown as Record<string, LucideIcons.LucideIcon>)[iconName];
    return Icon || LucideIcons.Music2;
  };

  // One template for every row of this list: the columns line up.
  const actionSlots = !showActions ? 0 : Math.max(
    0,
    ...visibleInstruments.map((ins) =>
      2 + (isFT2 && (ins.synthType === 'HivelySynth' || ins.synthType === 'Sampler') ? 2 : 0) + (instruments.length > 1 ? 1 : 0)),
  );
  const hasStatus = isFT2 && visibleInstruments.some((ins) => !!ins.loadError);
  const columnsInput: InstrumentColumnsInput = {
    artMode,
    showIcon,
    longestNameLength: Math.max(0, ...visibleInstruments.map((ins) => [...instrumentDisplayName(ins)].length)),
    showBadges: isFT2 || !compact,
    hasRole: isFT2 && !!analysis,
    hasStatus,
    hasLoop: !isFT2,
    actionSlots,
  };
  const gridTemplate = instrumentGridTemplate(columnsInput);

  // Show action bar if any action buttons are enabled
  const showActionBar = isFT2;

  return (
    <div className={`flex flex-col h-full ${isFT2 ? 'bg-ft2-bg border-l border-ft2-border' : ''}`}>
      {/* Action Buttons (FT2 variant) */}
      {showActionBar && (
        <div className="px-2 py-1 bg-ft2-header border-b border-ft2-border flex-shrink-0">
          <div className="grid grid-cols-2 gap-1">
            <Button variant="default" size="sm" data-ui="button"
              onClick={handleAdd}
              icon={<Plus size={12} />}
              className="gap-1"
              title="Add new instrument"
            >
              ADD
            </Button>
            {showEditButton && (
              <Button variant="default" size="sm" data-ui="button"
                onClick={() => onEditInstrument?.(currentInstrumentId!)}
                icon={<Pencil size={12} />}
                className="gap-1"
                title="Edit current instrument"
              >
                EDIT
              </Button>
            )}
          </div>
        </div>
      )}

      {/* Active system filter banner */}
      {isFiltered && activePreset && (
        <div className="px-3 py-1.5 text-[10px] text-accent-primary bg-accent-primary/10 border-b border-accent-primary/20 flex items-center gap-1.5 shrink-0">
          <span className="font-semibold">Filter:</span>
          <span className="text-text-muted">
            Showing instruments compatible with {activePreset.name}
          </span>
        </div>
      )}

      {hasBanks && (
        <TabStrip<BankTab>
          ariaLabel="Instrument banks"
          className="m-1 shrink-0"
          dense
          active={bankTab}
          onChange={setBankTab}
          tabs={[
            { id: 'all', label: `All ${inBank('all').length}`, title: 'Every instrument slot' },
            { id: 'synth', label: `Synths ${inBank('synth').length}`, title: 'The synth bank' },
            { id: 'sample', label: `Samples ${inBank('sample').length}`, title: 'The sample bank' },
          ]}
        />
      )}

      {/* Scrollable list: the pattern editor's background in every theme (owner 2026-12-17) */}
      <div
        ref={listRef}
        data-instrument-list=""
        className={`flex-1 overflow-y-auto bg-tracker-row-even ${isFT2 ? 'scrollbar-ft2 min-h-0' : 'scrollbar-modern'}${artMode ? ' overflow-x-auto instrument-list--art' : ''}`}
        style={!isFT2 ? { maxHeight } : undefined}
      >
        <div className={`grid${artMode ? ' w-max min-w-full' : ''}`} style={{ gridTemplateColumns: gridTemplate }}>
        {/* Column headers: a row of the same grid, so they line up with the cells */}
        <div
          style={ROW_SUBGRID}
          data-instrument-list-header=""
          className={`sticky top-0 z-10 grid items-center gap-x-2 py-1 bg-tracker-row-even ${isFT2 ? 'px-2' : 'px-3 border-l-2 border-transparent'}`}
        >
          {/* "Number" spans the slot and icon tracks; without an icon track it must not, or every later header shifts one column */}
          {instrumentColumns(columnsInput).filter((col) => col !== 'icon').map((col) => col in INSTRUMENT_SORT_LABELS ? (
            <SortHeaderCell key={col} column={col as InstrumentSortColumn} label={INSTRUMENT_SORT_LABELS[col as InstrumentSortColumn]}
              sort={sort} onSort={setSort} className={col === 'slot' ? (showIcon ? 'col-span-2' : '') : col === 'name' ? '' : 'instrument-badge-header'} />
          ) : <span key={col} />)}
        </div>
        {visibleInstruments.map((instrument) => {
          // The slot number the pattern cells name - not the list position:
          // a song with empty slots keeps its gaps (micro15.mod: 13, 16, 18).
          const displayNum = instrument.id;
          const synthInfo = getInstrumentSynthInfo(instrument);
          const isSelected = instrument.id === currentInstrumentId;
          const soundless = isSoundless(instrument);
          const nameTitle = `${instrumentDisplayName(instrument)}${soundless ? ' (empty slot, no sound)' : ''}`;
          const typeLabel = isEmptySound(instrument) ? 'Empty' : instrumentTypeLabel(instrument);
          const IconComponent = getIcon(synthInfo?.icon || 'Music2');

          if (isFT2) {
            // FT2 Styling
            return (
              <InstrumentContextMenu key={instrument.id} instrumentId={instrument.id} onEdit={() => onEditInstrument?.(instrument.id)} className="contents">
              <div
                ref={isSelected ? selectedRef : undefined}
                data-instrument-id={instrument.id}
                data-empty-slot={soundless ? '' : undefined}
                onClick={() => { handleSelect(instrument.id, instrument); if (coarsePointer) onEditInstrument?.(instrument.id); }}
                onDoubleClick={() => onEditInstrument?.(instrument.id)}
                onPointerDown={() => handlePreviewDown(instrument)}
                onPointerUp={handlePreviewUp}
                onPointerCancel={handlePreviewUp}
                draggable="true"
                onDragStart={(e) => handleDragStart(e, instrument.id)}
                style={ROW_SUBGRID}
                className={`
                  instrument-list-item
                  grid items-center justify-items-end gap-x-2 px-2 py-1.5 cursor-pointer
                  transition-all duration-200 ease-out group relative ${artMode ? '' : 'overflow-hidden'}
                  ${soundless && !isSelected ? 'opacity-50' : ''}
                  ${isSelected
                    ? 'bg-ft2-cursor text-ft2-bg'
                    : 'hover:bg-ft2-header text-ft2-text'
                  }
                `}
              >
                {/* Flash overlay — fades out after selection */}
                {flashId === instrument.id && (
                  <span
                    className="absolute inset-0 pointer-events-none"
                    style={{
                      background: 'color-mix(in srgb, var(--color-text) 18%, transparent)',
                      animation: 'ft2-select-flash 380ms cubic-bezier(0.4,0,0.2,1) forwards',
                    }}
                  />
                )}

                {/* ID */}
                <span className={`font-mono text-xs font-bold ${isSelected ? 'text-ft2-bg' : 'text-ft2-highlight'}`} style={isSelected ? undefined : { color: instrumentColors[instrument.id]?.[1] }}>
                  {useHexNumbers
                    ? displayNum.toString(16).toUpperCase().padStart(2, '0')
                    : displayNum.toString(10).padStart(2, '0')
                  }
                </span>

                {showIcon && (
                  <span className="flex items-center" title={synthInfo?.name ?? instrument.synthType} data-instrument-type-icon="">
                    <IconComponent size={12} className={`shrink-0 ${isSelected ? 'text-ft2-bg' : 'text-ft2-textDim'}`} />
                  </span>
                )}

                {/* Name (double-click to edit) */}
                {editingId === instrument.id ? (
                  <input
                    ref={editInputRef}
                    type="text"
                    value={editingName}
                    maxLength={nameLength ?? undefined}
                    onChange={(e) => setEditingName(e.target.value)}
                    onBlur={handleSaveEdit}
                    onKeyDown={handleEditKeyDown}
                    onClick={(e) => e.stopPropagation()}
                    className="justify-self-start text-xs font-mono bg-ft2-bg border border-ft2-cursor px-1 py-0.5 rounded text-ft2-text focus:outline-none w-24 max-w-full"
                    autoFocus
                  />
                ) : (
                  <span
                    /* `max-w-full` is what keeps the name in its column: a
                       left-aligned grid item is as wide as its text, so
                       `min-w-0 truncate` alone never shortened it and the type
                       chip was painted over its end. The full name is in the
                       title. */
                    className={`justify-self-start text-xs font-mono cursor-text ${artMode
                      ? 'instrument-art-name whitespace-pre shrink-0'
                      : 'whitespace-nowrap min-w-0 max-w-full truncate'}`}
                    style={isSelected ? undefined : { color: instrumentColors[instrument.id]?.[0] }}
                    onDoubleClick={(e) => handleStartEdit(e, instrument.id, instrument.name)}
                    title={nameTitle}
                  >
                    {instrumentDisplayName(instrument)}
                  </span>
                )}

                {/* Synth Type Badge — `ml-auto` starts the badge group at the
                    right edge, so every row's badges line up in the same
                    column. Without it they follow the name: in art mode the
                    name is `shrink-0` with no flex basis, so each row's badges
                    began at a different x and the column read as noise.
                    Asked for 2026-09-22. */}
                <span className="min-w-0 max-w-full">
                  <span title={typeLabel} {...instrumentChipProps(isSelected ? undefined : instrumentColors[instrument.id]?.[0], isSelected ? 'bg-transparent text-ft2-bg border-ft2-bg/60' : 'bg-ft2-header text-ft2-textDim border-ft2-border')}>
                    {typeLabel}
                  </span>
                </span>

                {/* Channel Type Badge (hardware affinity) */}
                <span className="min-w-0 max-w-full">
                {(() => {
                  const badge = getSynthBadge(instrument.synthType);
                  // A sample player's channel type is PCM by definition: the
                  // synth type badge already says it.
                  if (isSamplePlayer(instrument.synthType)) return null;
                  return (
                    <span title={badge.label} {...instrumentChipProps(isSelected ? undefined : instrumentColors[instrument.id]?.[0], isSelected ? 'bg-transparent text-ft2-bg border-ft2-bg/60' : badge.className)}>
                      {badge.label}
                    </span>
                  );
                })()}
                </span>

                {/* Role chip — what the song analyzer says this instrument IS; click to hear it and label it */}
                {analysis && <span className="min-w-0">{!isEmptySound(instrument) && (() => {
                  const verdict = analysis?.instruments.get(instrument.id);
                  const label = ownerLabels?.[instrument.id];
                  // Not played anywhere in the song: nothing to judge it by
                  // but its sound - say so, and let the owner label it.
                  const unused = !verdict && !label;
                  if (unused && !analysis) return null;
                  const role = label?.role ?? verdict?.role;
                  const part = label?.drumPart ?? verdict?.drumPart;
                  const text = unused ? 'unused' : role === 'drums' && part && part !== 'mixed' ? part : role!;
                  const open = rolePickerFor === instrument.id;
                  const toggle = (e: React.MouseEvent) => { e.stopPropagation(); setRolePickerFor(open ? null : instrument.id); };
                  return (
                    <div className="instrument-badge instrument-badge--role relative shrink-0">
                      {(() => { const chip = instrumentChipProps(isSelected ? undefined : instrumentColors[instrument.id]?.[0],
                          isSelected
                            ? 'bg-ft2-bg/20 text-ft2-bg border-ft2-bg/30'
                            : label
                              ? 'bg-accent-highlight/15 text-accent-highlight border-accent-highlight/40'
                              : unused || (verdict && verdict.confidence < 0.6)
                                ? 'text-text-muted border-dark-borderLight'
                                : 'bg-accent-success/10 text-accent-success border-accent-success/30');
                      return <span
                        className={`${chip.className} shrink-0 cursor-pointer`}
                        style={chip.style}
                        title={label ? 'Labelled by you — click to change' : unused ? 'Not played in this song — click to hear and label' : `Analyzer ${Math.round((verdict?.confidence ?? 0) * 100)} % — click to hear and label`}
                        onClick={toggle}
                      >
                        {text.toUpperCase()}
                      </span>; })()}
                      {open && (
                        <InstrumentRolePicker
                          current={label ?? null}
                          verdict={verdict}
                          onHear={() => void hearInstrument(instrument, verdict)}
                          onSelect={l => { setOwnerLabel(songKey, instrument.id, l); setRolePickerFor(null); }}
                          onClose={() => setRolePickerFor(null)}
                        />
                      )}
                    </div>
                  );
                })()}</span>}

                {/* Status column — the sample/patch data could not be read, so
                    this instrument is a silent placeholder. */}
                {hasStatus ? (
                  <span className="min-w-0">
                    {instrument.loadError && (
                      <span
                        {...instrumentChipProps(undefined, 'bg-accent-error/15 text-accent-error border-accent-error/40')}
                        title={instrument.loadError}
                      >
                        Load Failed
                      </span>
                    )}
                  </span>
                ) : null}

                {/* Actions column (visible on hover, always when selected) */}
                {showActions && (
                  <div data-selected={isSelected ? '' : undefined} className={`instrument-action-buttons flex gap-0.5 justify-end ${isSelected ? 'opacity-100' : 'opacity-0 group-hover:opacity-100 [@media(hover:none)]:opacity-100'} transition-opacity`}>
                    <Button variant="ghost" size="sm"
                      onClick={(e) => handlePopOut(e, instrument.id)}
                      className={`p-0.5 rounded ${isSelected ? 'hover:bg-ft2-bg/20 text-ft2-bg' : 'hover:bg-ft2-border text-accent-highlight'}`}
                      title="Pop out instrument editor" aria-label="Pop out instrument editor"
                    >
                      <ExternalLink size={10} />
                    </Button>
                    <Button variant="ghost" size="sm"
                      onClick={(e) => handleClone(e, instrument.id)}
                      className={`p-0.5 rounded ${isSelected ? 'hover:bg-ft2-bg/20' : 'hover:bg-ft2-border'}`}
                      title="Duplicate instrument" aria-label="Duplicate instrument"
                    >
                      <Copy size={10} />
                    </Button>
                    {instrument.synthType === 'HivelySynth' && (
                      <>
                        <Button variant="ghost" size="sm"
                          onClick={(e) => handleSaveAhi(e, instrument)}
                          className={`p-0.5 rounded ${isSelected ? 'hover:bg-ft2-bg/20 text-ft2-bg' : 'hover:bg-ft2-border text-accent-warning'}`}
                          title="Save instrument as .ahi file" aria-label="Save instrument as .ahi file"
                        >
                          <Download size={10} />
                        </Button>
                        <Button variant="ghost" size="sm"
                          onClick={(e) => handleLoadAhi(e, instrument.id)}
                          className={`p-0.5 rounded ${isSelected ? 'hover:bg-ft2-bg/20 text-ft2-bg' : 'hover:bg-ft2-border text-accent-warning'}`}
                          title="Load instrument from .ahi file" aria-label="Load instrument from .ahi file"
                        >
                          <Upload size={10} />
                        </Button>
                      </>
                    )}
                    {isKlysSongSlot(instrument) && (
                      <>
                        <Button
                          variant="icon"
                          size="icon"
                          onClick={(e) => void handleSaveKi(e, instrument)}
                          className="text-accent-warning"
                          title="Save klystrack instrument file (.ki)" aria-label="Save klystrack instrument file"
                        >
                          <Save size={10} />
                        </Button>
                        <Button
                          variant="icon"
                          size="icon"
                          onClick={(e) => handleLoadKi(e, instrument.id)}
                          className="text-accent-warning"
                          title="Load klystrack instrument file (.ki)" aria-label="Load klystrack instrument file"
                        >
                          <FolderOpen size={10} />
                        </Button>
                      </>
                    )}
                    {instrument.synthType === 'Sampler' && (
                      <>
                        <Button variant="ghost" size="sm"
                          onClick={(e) => handleSaveMli(e, instrument)}
                          className={`p-0.5 rounded ${isSelected ? 'hover:bg-ft2-bg/20 text-ft2-bg' : 'hover:bg-ft2-border text-accent-warning'}`}
                          title="Save instrument as .mli file" aria-label="Save instrument as .mli file"
                        >
                          <Download size={10} />
                        </Button>
                        <Button variant="ghost" size="sm"
                          onClick={(e) => handleLoadMli(e, instrument.id)}
                          className={`p-0.5 rounded ${isSelected ? 'hover:bg-ft2-bg/20 text-ft2-bg' : 'hover:bg-ft2-border text-accent-warning'}`}
                          title="Load instrument from .mli file" aria-label="Load instrument from .mli file"
                        >
                          <Upload size={10} />
                        </Button>
                      </>
                    )}
                    {instruments.length > 1 && (
                      <Button variant="ghost" size="sm"
                        onClick={(e) => handleDelete(e, instrument.id)}
                        className={`p-0.5 rounded ${isSelected ? 'hover:bg-ft2-bg/20 text-ft2-bg' : 'hover:bg-ft2-border text-accent-error'}`}
                        title="Delete instrument" aria-label="Delete instrument"
                      >
                        <Trash2 size={10} />
                      </Button>
                    )}
                  </div>
                )}
              </div>
              </InstrumentContextMenu>
            );
          }

          // Default Styling
          return (
            <InstrumentContextMenu key={instrument.id} instrumentId={instrument.id} onEdit={() => onEditInstrument?.(instrument.id)} className="contents">
              <div
                ref={isSelected ? selectedRef : undefined}
                data-instrument-id={instrument.id}
                data-empty-slot={soundless ? '' : undefined}
                onClick={() => { handleSelect(instrument.id, instrument); if (coarsePointer) onEditInstrument?.(instrument.id); }}
                onDoubleClick={() => onEditInstrument?.(instrument.id)}
                onPointerDown={() => handlePreviewDown(instrument)}
                onPointerUp={handlePreviewUp}
                onPointerCancel={handlePreviewUp}
                draggable="true"
                onDragStart={(e) => handleDragStart(e, instrument.id)}
                style={ROW_SUBGRID}
                className={`
                  group grid items-center justify-items-end gap-x-2 px-3 py-2 cursor-pointer transition-all relative
                  ${soundless && !isSelected ? 'opacity-50' : ''}
                  ${isSelected
                    ? 'bg-accent-primary/20 border-l-2 border-accent-primary'
                    : 'hover:bg-dark-bgHover border-l-2 border-transparent'
                  }
                `}
              >
                {/* Instrument number */}
                <span
                  className={`
                    font-mono text-xs text-center
                    ${isSelected ? 'text-accent-primary' : 'text-text-muted'}
                  `}
                >
                  {String(displayNum).padStart(2, '0')}
                </span>

                {showIcon && (
                  <span className="flex items-center" title={synthInfo?.name ?? instrument.synthType} data-instrument-type-icon="">
                    <IconComponent
                      size={compact ? 12 : 14}
                      className={`shrink-0 ${isSelected ? 'text-accent-primary' : 'text-text-muted'}`}
                    />
                  </span>
                )}

                {/* Instrument name (double-click to edit) */}
                {editingId === instrument.id ? (
                  <input
                    ref={editInputRef}
                    type="text"
                    value={editingName}
                    maxLength={nameLength ?? undefined}
                    onChange={(e) => setEditingName(e.target.value)}
                    onBlur={handleSaveEdit}
                    onKeyDown={handleEditKeyDown}
                    onClick={(e) => e.stopPropagation()}
                    className="justify-self-start text-sm bg-dark-bg border border-accent-primary px-1 py-0.5 rounded text-text-primary focus:outline-none w-28 max-w-full"
                    autoFocus
                  />
                ) : (
                  <span
                    className={`
                      justify-self-start text-sm whitespace-nowrap min-w-0 max-w-full truncate cursor-text
                      ${isSelected ? 'text-text-primary' : 'text-text-secondary'}
                    `}
                    style={isSelected ? undefined : { color: instrumentColors[instrument.id]?.[0] }}
                    onDoubleClick={(e) => handleStartEdit(e, instrument.id, instrument.name)}
                    title={`${nameTitle} (double-click to rename)`}
                  >
                    {instrumentDisplayName(instrument)}
                  </span>
                )}

                {/* Synth type badge (non-compact only) */}
                {!compact && (
                  <span className="min-w-0 max-w-full">
                    <span title={typeLabel} {...instrumentChipProps(instrumentColors[instrument.id]?.[0], 'bg-dark-bgSecondary text-text-muted border-dark-border')}>
                      {typeLabel}
                    </span>
                  </span>
                )}

                {/* Channel Type Badge (non-compact only) */}
                {!compact && (
                  <span className="min-w-0 max-w-full">
                    {!isSamplePlayer(instrument.synthType) && (() => {
                      const badge = getSynthBadge(instrument.synthType);
                      return (
                        <span title={badge.label} {...instrumentChipProps(instrumentColors[instrument.id]?.[0], badge.className)}>
                          {badge.label}
                        </span>
                      );
                    })()}
                  </span>
                )}


                {/* Sample loop indicator - enhanced visibility */}
                <span className="min-w-0">{instrument.sample?.loop && (
                  <span
                    className="flex items-center gap-0.5"
                    title={instrument.sample.loopType === 'pingpong' ? 'Ping-pong loop' : 'Forward loop'}
                  >
                    {instrument.sample.loopType === 'pingpong' ? (
                      <>
                        <Repeat size={12} className="shrink-0 text-accent-secondary" />
                        <span className="text-[9px] text-accent-secondary font-bold leading-none">↔</span>
                      </>
                    ) : (
                      <>
                        <Repeat1 size={12} className="shrink-0 text-accent-success" />
                        <span className="text-[9px] text-accent-success font-bold leading-none">→</span>
                      </>
                    )}
                  </span>
                )}</span>

                {/* Actions (on hover) */}
                {showActions && (
                  <div className="flex items-center justify-end gap-1 opacity-0 group-hover:opacity-100 [@media(hover:none)]:opacity-100 transition-opacity">
                    <Button variant="ghost" size="sm"
                      onClick={(e) => handlePopOut(e, instrument.id)}
                      className="p-1 text-text-muted hover:text-accent-highlight"
                      title="Pop out instrument editor" aria-label="Pop out instrument editor"
                    >
                      <ExternalLink size={12} />
                    </Button>
                    <Button variant="ghost" size="sm"
                      onClick={(e) => handleClone(e, instrument.id)}
                      className="p-1 text-text-muted hover:text-accent-primary"
                      title="Clone instrument" aria-label="Clone instrument"
                    >
                      <Copy size={12} />
                    </Button>
                    {instruments.length > 1 && (
                      <Button variant="ghost" size="sm"
                        onClick={(e) => handleDelete(e, instrument.id)}
                        className="p-1 text-text-muted hover:text-accent-error"
                        title="Delete instrument" aria-label="Delete instrument"
                      >
                        <Trash2 size={12} />
                      </Button>
                    )}
                  </div>
                )}
              </div>
            </InstrumentContextMenu>
          );
        })}
        </div>
      </div>

      {/* Footer with count */}
      <div className={
        isFT2
          ? 'px-3 py-1.5 bg-ft2-header border-t border-ft2-border'
          : 'px-3 py-1 border-t border-dark-border bg-dark-bgSecondary'
      }>
        <span className={isFT2 ? 'text-ft2-textDim text-[10px] font-mono' : 'text-[10px] text-text-muted'}>
          {visibleInstruments.length < instruments.length
            ? `${visibleInstruments.length} of ${instruments.length} instrument${instruments.length !== 1 ? 's' : ''}`
            : `${instruments.length} instrument${instruments.length !== 1 ? 's' : ''}`}
        </span>
      </div>

      {/* Add Instrument Dialog (unified: Synth / Preset / Sample / Library) */}
      {showNewInstrumentBrowser && (
        <AddInstrumentDialog
          onClose={() => setShowNewInstrumentBrowser(false)}
          onCreateWithSynthType={(type) => handleCreateWithSynthType(type)}
        />
      )}
    </div>
  );
});

InstrumentList.displayName = 'InstrumentList';

// ── Instrument Role Picker ────────────────────────────────────────────────────

const ROLE_OPTIONS: Array<{ role: InstrumentRole; name: string }> = [
  { role: 'bass', name: 'Bass' }, { role: 'lead', name: 'Lead' }, { role: 'harmony', name: 'Harmony' }, { role: 'fx', name: 'Effects' },
];
const DRUM_OPTIONS: Array<{ part: DrumPart; name: string }> = [
  { part: 'kick', name: 'Kick' }, { part: 'snare', name: 'Snare' }, { part: 'hat', name: 'Hi-hat' }, { part: 'perc', name: 'Percussion' }, { part: 'mixed', name: 'Drum kit' },
];

interface InstrumentRolePickerProps {
  current: InstrumentLabel | null;
  verdict: InstrumentVerdict | undefined;
  onHear: () => void;
  onSelect: (label: InstrumentLabel | null) => void;
  onClose: () => void;
}

/** Hear the instrument, then say what it is. The analyzer's own evidence is listed under it. */
const InstrumentRolePicker: React.FC<InstrumentRolePickerProps> = ({ current, verdict, onHear, onSelect, onClose }) => {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const handler = (e: MouseEvent) => { if (ref.current && !ref.current.contains(e.target as Node)) onClose(); };
    document.addEventListener('pointerdown', handler);
    return () => document.removeEventListener('pointerdown', handler);
  }, [onClose]);
  const chip = (active: boolean, onClick: () => void, name: string) => (
    <Button variant="default" size="sm" data-ui="button" aria-pressed={active}
      key={name}
      onClick={onClick}
      className={`text-[9px] px-1.5 py-0.5 rounded font-mono border transition-colors ${
        active
          ? 'bg-accent-highlight/20 text-accent-highlight border-accent-highlight/50'
          : 'bg-dark-bgSecondary text-text-secondary border-dark-border hover:border-accent-primary hover:text-accent-primary'
      }`}
    >
      {name}
    </Button>
  );
  return (
    <div
      ref={ref}
      className="absolute right-0 top-full mt-1 z-[9999] bg-dark-bg border border-dark-border rounded shadow-xl p-2 min-w-[200px]"
      onClick={e => e.stopPropagation()}
    >
      <div className="flex items-center justify-between mb-1.5">
        <span className="text-[9px] text-text-muted font-mono uppercase px-1">What is it?</span>
        <Button variant="ghost" size="sm" data-ui="button" onClick={onHear} className="text-[9px] px-1.5 py-0.5 rounded font-mono border border-accent-primary/40 text-accent-primary hover:bg-accent-primary/10 transition-colors" title="Play the instrument at the pitch the song uses">
          Hear
        </Button>
      </div>
      <div className="text-[9px] text-text-muted font-mono uppercase px-1 mb-0.5">Drums</div>
      <div className="flex flex-wrap gap-1 mb-1.5">
        {DRUM_OPTIONS.map(d => chip(current?.role === 'drums' && current.drumPart === d.part, () => onSelect({ role: 'drums', drumPart: d.part }), d.name))}
      </div>
      <div className="text-[9px] text-text-muted font-mono uppercase px-1 mb-0.5">Pitched</div>
      <div className="flex flex-wrap gap-1">
        {ROLE_OPTIONS.map(r => chip(current?.role === r.role, () => onSelect({ role: r.role }), r.name))}
      </div>
      {verdict && (
        <div className="mt-1.5 text-[9px] font-mono text-text-muted px-1 max-w-[260px]">
          Analyzer: {verdict.role}{verdict.drumPart ? ` (${verdict.drumPart})` : ''} {Math.round(verdict.confidence * 100)} % — {verdict.usage.onsets} notes, {verdict.usage.pitches} pitch{verdict.usage.pitches === 1 ? '' : 'es'}, channel{verdict.usage.channels.length === 1 ? '' : 's'} {verdict.usage.channels.map(c => c + 1).join(', ')}
        </div>
      )}
      {current && (
        <Button variant="default" size="sm" data-ui="button"
          onClick={() => onSelect(null)}
          className="mt-1.5 w-full text-[9px] px-1.5 py-0.5 rounded font-mono border border-dark-borderLight text-text-muted hover:text-accent-error hover:border-accent-error/40 transition-colors"
        >
          Clear label
        </Button>
      )}
    </div>
  );
};

