/**
 * useBeatSlicer - state and actions of the Beat Slicer, shared by the slicer panel and the
 * sample editor's waveform (context menu, hit class labels). One owner: SampleEditor calls it
 * once and hands the result to BeatSlicerPanel, so every button, key and menu entry calls the
 * same handler.
 */

import { useState, useCallback, useMemo, useEffect, useRef } from 'react';
import { useInstrumentStore, notify } from '../stores';
import { useTransportStore } from '../stores/useTransportStore';
import type { InstrumentConfig, SampleConfig } from '../types/instrument';
import type { BeatSlice, BeatSliceConfig, SliceHitClass } from '../types/beatSlicer';
import { DEFAULT_BEAT_SLICE_CONFIG } from '../types/beatSlicer';
import { BeatSliceAnalyzer, sliceCap, removeSlice, extractSliceAudio, analyzeBreak, carryHitClasses, setSliceHitClass } from '../lib/audio/BeatSliceAnalyzer';
import { sampleSlotRoom } from '@engine/libopenmpt/sampleSlots';
import { nudgeSliceEdge, sliceEdgeFrame, sliceAuditionRange, markerViewWindow, type SliceEdge } from '../lib/audio/sliceMarkerEdit';
import { getToneEngine } from '../engine/ToneEngine';
import { useDrumPadStore } from '../stores/useDrumPadStore';
import type { SampleData } from '../types/drumpad';
import { useStemSeparation } from '@/hooks/useStemSeparation';
import {
  DEFAULT_CHOP_OPTIONS, generateChopPattern, type ChopEvent, type ChopOptions,
} from '../lib/audio/BreakPatternGenerator';
import { writeChopPattern, exportSliceInstruments, sampleOffsetChopRefusal } from '../lib/audio/breakPatternToTracker';
import type { MenuItemType } from '@components/common/ContextMenu';
import {
  NUDGE_KEYS, NUDGE_KEY_LABELS, EDGE_ACTION_KEYS, deleteKeyAction, sliceKeyIndex, sliceKeyLabel,
} from '../components/instruments/sliceViewKeys';

export interface UseBeatSlicerOptions {
  instrument: InstrumentConfig;
  audioBuffer: AudioBuffer | null;
  /** The slice view is open: hotkeys and the stem cache restore run only then. */
  enabled: boolean;
  selectedSliceId: string | null;
  onSliceSelect: (sliceId: string | null) => void;
  /** The sample editor's sample write (SampleEditor onUpdateSample): the one path that reaches the
   *  `instrument` prop, for store instruments and for the Furnace user-sample view alike. */
  onSampleChange: (updates: Partial<SampleConfig>) => void;
  /** The sample editor's view window (normalised 0..1): Zoom to a marker. */
  onViewWindow?: (start: number, end: number) => void;
}

export const HIT_CLASS_OPTIONS: { value: SliceHitClass; label: string }[] = [
  { value: 'kick', label: 'Kick' },
  { value: 'snare', label: 'Snare' },
  { value: 'hat', label: 'Hat' },
  { value: 'ghost', label: 'Ghost' },
];

export function hitClassLabel(hitClass: SliceHitClass | undefined): string {
  return HIT_CLASS_OPTIONS.find((o) => o.value === hitClass)?.label ?? 'None';
}

export function useBeatSlicer({
  instrument, audioBuffer, enabled, selectedSliceId, onSliceSelect, onSampleChange, onViewWindow,
}: UseBeatSlicerOptions) {
  const createDrumKitFromSlices = useInstrumentStore((s) => s.createDrumKitFromSlices);
  // Automatic Max Slices: the song's free sample slots, the same count the slice refusal uses.
  const sliceRoom = sampleSlotRoom(useInstrumentStore((s) => s.instruments));
  const bpm = useTransportStore((state) => state.bpm);

  const [isAnalyzing, setIsAnalyzing] = useState(false);
  const [isExporting, setIsExporting] = useState(false);
  const [isExportingKit, setIsExportingKit] = useState(false);
  const [isExportingPads, setIsExportingPads] = useState(false);
  const [chopOptions, setChopOptions] = useState<ChopOptions>(DEFAULT_CHOP_OPTIONS);
  const [isGenerating, setIsGenerating] = useState(false);
  const [isPreviewing, setIsPreviewing] = useState(false);
  const previewTimersRef = useRef<ReturnType<typeof setTimeout>[]>([]);
  const [isolateDrums, setIsolateDrums] = useState(false);

  // Stem separation for drum isolation
  const stemHook = useStemSeparation();

  // Auto-restore stems from cache when the slice view opens or the buffer changes
  useEffect(() => {
    if (enabled && !stemHook.hasStems && audioBuffer && !stemHook.isBusy) {
      const restored = stemHook.restoreFromCache(audioBuffer);
      if (restored) setIsolateDrums(true);
    }
  }, [enabled, audioBuffer, stemHook.hasStems, stemHook.isBusy, stemHook.restoreFromCache, stemHook]);

  const drumsBuffer = isolateDrums && stemHook.hasStems
    ? stemHook.getStemBuffer('drums')
    : null;
  // Use drums buffer if available, otherwise original
  const effectiveBuffer = drumsBuffer || audioBuffer;

  // Get slices and config from instrument or use defaults
  const slices = useMemo(() => instrument.sample?.slices ?? [], [instrument.sample?.slices]);
  const config: BeatSliceConfig = instrument.sample?.sliceConfig || DEFAULT_BEAT_SLICE_CONFIG;

  // Analyzer instance — uses drums-only buffer if isolation is active
  const analyzer = useMemo(() => {
    if (!effectiveBuffer) return null;
    return new BeatSliceAnalyzer(effectiveBuffer);
  }, [effectiveBuffer]);

  // Knobs write fast: read the latest config from a ref, never a stale closure (docs/CONTROL_PATTERNS.md).
  // The writers stay stable: Toggle and Knob keep the first handler they get, and onSampleChange is
  // new per instrument / sample edit, so a captured one wrote to the instrument shown at mount.
  const configRef = useRef(config);
  configRef.current = config;
  const onSampleChangeRef = useRef(onSampleChange);
  onSampleChangeRef.current = onSampleChange;
  const sliceRoomRef = useRef(sliceRoom);
  sliceRoomRef.current = sliceRoom;
  const setConfig = useCallback((updates: Partial<BeatSliceConfig>) => {
    onSampleChangeRef.current({ sliceConfig: { ...configRef.current, ...updates } });
  }, []);
  /** Automatic Max Slices on: no typed cap; off: start the typed cap at the song's free slots. */
  const setAutomaticMaxSlices = useCallback((on: boolean) => {
    setConfig({ maxSlices: on ? undefined : sliceRoomRef.current?.free ?? 16 });
  }, [setConfig]);

  const setSlices = useCallback((newSlices: BeatSlice[]) => {
    onSampleChangeRef.current({ slices: newSlices });
  }, []);

  // Drum class per slice (kick / snare / hat / ghost), the same analysis the generator uses;
  // a hand-set type wins. Bars: the typed value, else the detected one.
  const breakAnalysis = useMemo(() => {
    // Closed slice view: no analysis (the panel used to unmount, so this only ran while open).
    if (!enabled || !effectiveBuffer || slices.length === 0) return null;
    try { return analyzeBreak(effectiveBuffer, slices, config.loopBars); } catch { return null; }
  }, [enabled, effectiveBuffer, slices, config.loopBars]);
  const hitClasses = useMemo<(SliceHitClass | undefined)[]>(
    () => breakAnalysis?.slices.map((s) => s.hitClass) ?? [], [breakAnalysis]);
  const breakSeconds = effectiveBuffer?.duration ?? 0;

  // The events Generate would write now: drives the lock grid and the preview.
  const previewEvents = useMemo<ChopEvent[]>(() => {
    if (!breakAnalysis) return [];
    try { return generateChopPattern(breakAnalysis.slices, breakAnalysis.bars, chopOptions); } catch { return []; }
  }, [breakAnalysis, chopOptions]);
  const lockedKeys = useMemo(
    () => new Set((chopOptions.locked ?? []).map((e) => `${e.bar}:${e.step}`)),
    [chopOptions.locked],
  );
  // Locks point at slice indices and bars; new slices or a new length make them meaningless.
  useEffect(() => {
    setChopOptions((o) => (o.locked?.length ? { ...o, locked: [] } : o));
  }, [slices, chopOptions.bars]);
  const toggleLock = useCallback((event: ChopEvent) => {
    setChopOptions((o) => {
      const locked = o.locked ?? [];
      const has = locked.some((e) => e.bar === event.bar && e.step === event.step);
      return {
        ...o,
        locked: has ? locked.filter((e) => e.bar !== event.bar || e.step !== event.step) : [...locked, event],
      };
    });
  }, []);

  const stopPreview = useCallback(() => {
    previewTimersRef.current.forEach(clearTimeout);
    previewTimersRef.current = [];
    setIsPreviewing(false);
  }, []);
  useEffect(() => stopPreview, [stopPreview]);
  // Closing the slice view stops a running chop preview.
  useEffect(() => { if (!enabled) stopPreview(); }, [enabled, stopPreview]);
  // Play the generated events through the slice preview at the break tempo; the song is not touched.
  // shortcut: setTimeout scheduling jitters by a few ms; move to AudioContext-timed starts if it audibly drags.
  const startPreview = useCallback(() => {
    if (!effectiveBuffer || !breakAnalysis || previewEvents.length === 0 || breakSeconds <= 0) return;
    stopPreview();
    const stepMs = (breakSeconds / (breakAnalysis.bars * 16)) * 1000;
    const engine = getToneEngine();
    previewTimersRef.current = previewEvents.map((e) => setTimeout(() => {
      const slice = slices[e.slice];
      if (slice) void engine.previewSlice(instrument.id, slice.startFrame, slice.endFrame, effectiveBuffer);
    }, (e.bar * 16 + e.step + e.delay) * stepMs));
    previewTimersRef.current.push(setTimeout(() => setIsPreviewing(false), chopOptions.bars * 16 * stepMs));
    setIsPreviewing(true);
  }, [effectiveBuffer, breakAnalysis, previewEvents, breakSeconds, slices, instrument.id, chopOptions.bars, stopPreview]);
  const canPreview = !isPreviewing && previewEvents.length > 0;

  /** The only writer of a slice's hand-set hit class; undefined returns it to the detected one. */
  const setHitClass = useCallback((index: number, hitClass: SliceHitClass | undefined) => {
    setSlices(setSliceHitClass(slices, index, hitClass));
  }, [slices, setSlices]);

  const maxSlices = sliceCap(config.maxSlices, sliceRoom);
  // Detect slices based on current mode and config
  const handleDetectSlices = useCallback(async () => {
    if (!analyzer || !effectiveBuffer) {
      notify.error('No audio loaded');
      return;
    }
    setIsAnalyzing(true);
    try {
      // Small delay for UI feedback
      await new Promise(resolve => setTimeout(resolve, 50));
      // Hand-set hit types stay on the markers Detect finds again (within about 0.7 ms).
      const detectedSlices = carryHitClasses(slices, analyzer.analyze({ ...config, maxSlices }, bpm), 32);
      setSlices(detectedSlices);
      notify.success(`Detected ${detectedSlices.length} slices`);
    } catch (error) {
      console.error('[BeatSlicer] Detection failed:', error);
      notify.error('Slice detection failed');
    } finally {
      setIsAnalyzing(false);
    }
  }, [analyzer, effectiveBuffer, config, bpm, slices, setSlices, maxSlices]);
  const canDetect = !isAnalyzing && config.mode !== 'manual';

  // Clear all slices
  const handleClearSlices = useCallback(() => {
    setSlices([]);
    onSliceSelect(null);
  }, [setSlices, onSliceSelect]);

  // Remove a single slice
  const handleRemoveSlice = useCallback((sliceId: string) => {
    setSlices(removeSlice(slices, sliceId));
    if (selectedSliceId === sliceId) onSliceSelect(null);
  }, [slices, setSlices, selectedSliceId, onSliceSelect]);

  // Preview a single slice (selects it too)
  const handlePreviewSlice = useCallback(async (slice: BeatSlice) => {
    if (!audioBuffer) return;
    onSliceSelect(slice.id);
    try {
      await getToneEngine().previewSlice(instrument.id, slice.startFrame, slice.endFrame, audioBuffer);
    } catch (error) {
      console.error('[BeatSlicer] Preview failed:', error);
    }
  }, [audioBuffer, instrument.id, onSliceSelect]);

  // Hand fix of the selected slice's boundary: nudge, zoom onto a marker, hear its start or tail.
  const selectedIndex = slices.findIndex((s) => s.id === selectedSliceId);
  const selectedSlice = selectedIndex >= 0 ? slices[selectedIndex] : null;
  /** The sample start and end are not slice edges that move. */
  const edgeFixed = (edge: SliceEdge): boolean =>
    selectedIndex < 0 || (edge === 'start' ? selectedIndex === 0 : selectedIndex === slices.length - 1);
  // Same write path and the same clamp as a marker drag in the waveform.
  const nudgeEdge = useCallback((edge: SliceEdge, steps: number, unit: 'ms' | 'sample') => {
    if (!audioBuffer || selectedIndex < 0) return;
    const rate = audioBuffer.sampleRate;
    const delta = unit === 'ms' ? steps * Math.round(rate / 1000) : steps;
    // Snap only on 1 ms steps: a 1-sample step is there to set the exact sample.
    // shortcut: snaps on channel 0 only, like a mono break; use a mono mix if stereo cuts click.
    const snapData = unit === 'ms' && config.snapToZeroCrossing ? audioBuffer.getChannelData(0) : undefined;
    const moved = nudgeSliceEdge(slices, selectedIndex, edge, delta, rate,
      Math.round(rate * config.minSliceMs / 1000), snapData);
    if (moved !== slices) setSlices(moved);
  }, [audioBuffer, selectedIndex, slices, config.snapToZeroCrossing, config.minSliceMs, setSlices]);
  const zoomToEdge = useCallback((edge: SliceEdge) => {
    if (!audioBuffer || !selectedSlice || !onViewWindow) return;
    onViewWindow(...markerViewWindow(sliceEdgeFrame(selectedSlice, edge), audioBuffer.length));
  }, [audioBuffer, selectedSlice, onViewWindow]);
  const playPart = useCallback((part: 'start' | 'tail') => {
    if (!audioBuffer || !selectedSlice) return;
    void handlePreviewSlice({ ...selectedSlice, ...sliceAuditionRange(selectedSlice, part, audioBuffer.sampleRate) });
  }, [audioBuffer, selectedSlice, handlePreviewSlice]);

  // Keys 1-0, Q-P, A-L play slices 1-29, Shift + the same keys 30-58, while the slice view is open (capture phase, so the tracker keyboard does not also take them).
  useEffect(() => {
    if (!enabled || slices.length === 0) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      const t = e.target as HTMLElement | null;
      if (t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.isContentEditable)) return;
      // Selected slice: nudge keys (key repeat allowed).
      const nudge = NUDGE_KEYS[e.code];
      if (nudge && selectedSliceId) {
        e.preventDefault();
        e.stopImmediatePropagation();
        nudgeEdge(nudge[0], nudge[1], e.shiftKey ? 'sample' : 'ms');
        return;
      }
      if (e.repeat) return;
      const action = selectedSliceId ? EDGE_ACTION_KEYS[e.key.toLowerCase()] : undefined;
      if (action) {
        e.preventDefault();
        e.stopImmediatePropagation();
        if (action === 'zoomStart') zoomToEdge('start');
        else if (action === 'zoomEnd') zoomToEdge('end');
        else playPart(action === 'playStart' ? 'start' : 'tail');
        return;
      }
      if (e.key === 'Delete' || e.key === 'Backspace') {
        const selectedSliceExists = !!selectedSliceId && slices.some((s) => s.id === selectedSliceId);
        if (deleteKeyAction({ sliceViewOpen: true, selectedSliceExists, hasAudioSelection: false }) === 'removeSlice' && selectedSliceId) {
          e.preventDefault();
          e.stopImmediatePropagation();
          handleRemoveSlice(selectedSliceId);
        }
        return;
      }
      const keyIndex = sliceKeyIndex(e);
      const slice = keyIndex >= 0 ? slices[keyIndex] : undefined;
      if (!slice) return;
      e.preventDefault();
      e.stopImmediatePropagation();
      void handlePreviewSlice(slice);
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [enabled, slices, handlePreviewSlice, selectedSliceId, handleRemoveSlice, nudgeEdge, zoomToEdge, playPart]);

  // Export slices as new instruments
  const handleExportSlices = useCallback(async () => {
    if (slices.length === 0) {
      notify.error('No slices to export');
      return;
    }
    setIsExporting(true);
    try {
      const newIds = await exportSliceInstruments(instrument.id, slices);
      // An empty result was refused or failed inside the store, which says why (a song out of sample slots warns).
      if (newIds.length > 0) notify.success(`Created ${newIds.length} new instruments`);
    } catch (error) {
      console.error('[BeatSlicer] Export failed:', error);
      notify.error('Export failed');
    } finally {
      setIsExporting(false);
    }
  }, [slices, instrument.id]);

  // Generate a chopped arrangement into new patterns at the end of the song
  const handleGeneratePattern = useCallback(async () => {
    if (!effectiveBuffer || slices.length === 0) {
      notify.error('Slice the break first');
      return;
    }
    setIsGenerating(true);
    try {
      const result = await writeChopPattern(instrument, effectiveBuffer, slices, chopOptions);
      if (!result) return; // refused: the store already told the user why
      const summary = `${result.patterns} patterns (${chopOptions.bars} bars, ${result.hits} hits). `
        + `Break: ${result.breakBars} bars; song tempo set to ${Math.round(result.bpm)} BPM`;
      if (result.replaced) notify.success(`Replaced the last generated ${summary}`);
      else if (result.appendedReason) notify.warning(`Added new patterns at the end of the song because ${result.appendedReason}: ${summary}`);
      else notify.success(`Added at the end of the song: ${summary}`);
    } catch (error) {
      console.error('[BeatSlicer] Generate pattern failed:', error);
      notify.error(error instanceof Error ? error.message : 'Generate pattern failed');
    } finally {
      setIsGenerating(false);
    }
  }, [effectiveBuffer, slices, instrument, chopOptions]);
  const canGenerate = !isGenerating && !!effectiveBuffer && slices.length > 0;

  // Export slices to a single DrumKit
  const handleExportToDrumKit = useCallback(async () => {
    if (slices.length === 0) {
      notify.error('No slices to export');
      return;
    }
    setIsExportingKit(true);
    try {
      const drumKitId = await createDrumKitFromSlices(instrument.id, slices);
      // On null the store already told the user why.
      if (drumKitId) notify.success(`Created DrumKit with ${slices.length} slices`);
    } catch (error) {
      console.error('[BeatSlicer] DrumKit export failed:', error);
      notify.error('DrumKit export failed');
    } finally {
      setIsExportingKit(false);
    }
  }, [slices, instrument.id, createDrumKitFromSlices]);

  // Export slices to Drum Pads
  const handleExportToDrumPads = useCallback(async () => {
    if (slices.length === 0 || !audioBuffer) {
      notify.error('No slices to export');
      return;
    }
    const maxPads = 64;
    const slicesToExport = slices.slice(0, maxPads);
    if (slices.length > maxPads) {
      notify.warning(`Only first ${maxPads} slices exported (${slices.length} total)`);
    }
    setIsExportingPads(true);
    try {
      const padStore = useDrumPadStore.getState();
      // Create a new program for the slices
      const programId = `SLICE-${Date.now().toString(36).toUpperCase()}`;
      const programName = instrument.name ? `${instrument.name} Slices` : 'Sliced Pads';
      padStore.createProgram(programId, programName);
      // Extract audio and load each slice into a pad
      for (let i = 0; i < slicesToExport.length; i++) {
        const slice = slicesToExport[i];
        const sliceBuffer = extractSliceAudio(audioBuffer, slice, { fadeInMs: 1, fadeOutMs: 5 });
        const sampleData: SampleData = {
          id: `slice-${i}-${slice.id}`,
          name: slice.label || `Slice ${i + 1}`,
          audioBuffer: sliceBuffer,
          duration: sliceBuffer.duration,
          sampleRate: sliceBuffer.sampleRate,
        };
        await padStore.loadSampleToPad(i + 1, sampleData);
      }
      notify.success(`Loaded ${slicesToExport.length} slices to Drum Pads (${programName})`);
    } catch (error) {
      console.error('[BeatSlicer] Drum Pad export failed:', error);
      notify.error('Drum Pad export failed');
    } finally {
      setIsExportingPads(false);
    }
  }, [slices, audioBuffer, instrument.name]);

  // Toggle drum isolation — triggers stem separation if not yet done
  const handleToggleDrumIsolation = useCallback(async () => {
    if (isolateDrums) {
      setIsolateDrums(false);
      return;
    }
    if (!audioBuffer || !stemHook.canSeparate(audioBuffer)) {
      notify.error('Sample too short for drum isolation (need 2s+)');
      return;
    }
    if (stemHook.hasStems) {
      setIsolateDrums(true);
      return;
    }
    await stemHook.separate(audioBuffer);
    setIsolateDrums(true);
  }, [isolateDrums, audioBuffer, stemHook]);

  return {
    bpm, slices, config, setConfig, setAutomaticMaxSlices, breakAnalysis, hitClasses, breakSeconds,
    chopOptions, setChopOptions, previewEvents, lockedKeys, toggleLock,
    isPreviewing, canPreview, startPreview, stopPreview,
    isAnalyzing, canDetect, handleDetectSlices, handleClearSlices, sliceRoom,
    setHitClass, handleRemoveSlice, handlePreviewSlice,
    selectedIndex, selectedSlice, edgeFixed, nudgeEdge, zoomToEdge, playPart,
    isGenerating, canGenerate, handleGeneratePattern,
    offsetRefusal: sampleOffsetChopRefusal(instrument.id),
    isExporting, isExportingKit, isExportingPads,
    handleExportSlices, handleExportToDrumKit, handleExportToDrumPads,
    isolateDrums, stemHook, effectiveBuffer, handleToggleDrumIsolation,
    canZoom: !!onViewWindow,
  };
}

export type BeatSlicer = ReturnType<typeof useBeatSlicer>;

/** Hit class choice for slice `index`: Auto (the detected class) plus every class. */
export function sliceHitClassMenuItems(slicer: BeatSlicer, index: number): MenuItemType[] {
  const slice = slicer.slices[index];
  if (!slice) return [];
  return [
    {
      id: 'hit-auto', label: `Auto (${hitClassLabel(slicer.hitClasses[index])})`, radio: true,
      checked: slice.hitClass === undefined, onClick: () => slicer.setHitClass(index, undefined),
    },
    ...HIT_CLASS_OPTIONS.map((o): MenuItemType => ({
      id: `hit-${o.value}`, label: o.label, radio: true,
      checked: slice.hitClass === o.value, onClick: () => slicer.setHitClass(index, o.value),
    })),
  ];
}

/** Every slice action, for the waveform's right-click / long-press menu. Acts on the selected slice. */
export function sliceContextMenuItems(slicer: BeatSlicer, extra: { onAddMarkerHere?: () => void }): MenuItemType[] {
  const { selectedSlice, selectedIndex, edgeFixed } = slicer;
  const noSel = !selectedSlice;
  const nudge = (edge: SliceEdge, steps: number): MenuItemType => ({
    id: `nudge-${edge}-${steps}`,
    label: `${edge === 'start' ? 'Start' : 'End'} ${steps < 0 ? 'Earlier' : 'Later'} by 1 ms`,
    shortcut: NUDGE_KEY_LABELS[edge][steps < 0 ? 0 : 1],
    disabled: edgeFixed(edge),
    onClick: () => slicer.nudgeEdge(edge, steps, 'ms'),
  });
  return [
    {
      id: 'play-slice', label: selectedSlice ? `Play Slice ${selectedIndex + 1}` : 'Play Slice',
      shortcut: sliceKeyLabel(selectedIndex), disabled: noSel,
      onClick: () => { if (selectedSlice) void slicer.handlePreviewSlice(selectedSlice); },
    },
    { id: 'play-start', label: 'Play Start', shortcut: 'V', disabled: noSel, onClick: () => slicer.playPart('start') },
    { id: 'play-tail', label: 'Play Tail', shortcut: 'C', disabled: noSel, onClick: () => slicer.playPart('tail') },
    { type: 'divider' },
    { id: 'zoom-start', label: 'Zoom to Start', shortcut: 'Z', disabled: noSel || !slicer.canZoom, onClick: () => slicer.zoomToEdge('start') },
    { id: 'zoom-end', label: 'Zoom to End', shortcut: 'X', disabled: noSel || !slicer.canZoom, onClick: () => slicer.zoomToEdge('end') },
    { type: 'divider' },
    nudge('start', -1), nudge('start', 1), nudge('end', -1), nudge('end', 1),
    { type: 'divider' },
    {
      id: 'hit-class', label: 'Hit Class', disabled: noSel,
      submenu: noSel ? undefined : sliceHitClassMenuItems(slicer, selectedIndex),
    },
    { id: 'add-marker', label: 'Add Slice Marker Here', disabled: !extra.onAddMarkerHere, onClick: extra.onAddMarkerHere },
    {
      id: 'remove-slice', label: 'Remove Slice', shortcut: 'Delete', danger: true, disabled: noSel,
      onClick: () => { if (selectedSlice) slicer.handleRemoveSlice(selectedSlice.id); },
    },
    { type: 'divider' },
    { id: 'detect', label: 'Detect Slices', disabled: !slicer.canDetect, onClick: () => void slicer.handleDetectSlices() },
    { id: 'clear', label: 'Clear Slices', danger: true, disabled: slicer.slices.length === 0, onClick: slicer.handleClearSlices },
    { type: 'divider' },
    { id: 'chop-preview', label: 'Play Chop Preview', disabled: !slicer.canPreview, onClick: slicer.startPreview },
    { id: 'chop-stop', label: 'Stop Chop Preview', disabled: !slicer.isPreviewing, onClick: slicer.stopPreview },
    { id: 'generate', label: 'Generate Pattern', disabled: !slicer.canGenerate, onClick: () => void slicer.handleGeneratePattern() },
  ];
}
