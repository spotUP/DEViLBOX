/**
 * BeatSlicerPanel - Beat/transient slicing UI for sample editor
 *
 * Features:
 * - Automatic transient detection with adjustable sensitivity
 * - Grid-based slicing at beat divisions
 * - Manual slice marker placement
 * - Slice preview and selection
 * - Export slices to new instruments
 */

import React, { useState, useCallback, useMemo, useEffect, useRef } from 'react';
import {
  Zap, Grid3X3, MousePointer2, Play, Trash2,
  Download, ChevronDown, ChevronUp, X, Wand2, Square,
} from 'lucide-react';
import { CustomSelect } from '@components/common/CustomSelect';
import { useInstrumentStore, notify } from '../../stores';
import { Toggle } from '@components/controls/Toggle';
import { useTransportStore } from '../../stores/useTransportStore';
import type { InstrumentConfig, SampleConfig } from '../../types/instrument';
import type { BeatSlice, BeatSliceConfig, SliceHitClass, SliceMode } from '../../types/beatSlicer';
import { DEFAULT_BEAT_SLICE_CONFIG } from '../../types/beatSlicer';
import { BeatSliceAnalyzer, removeSlice, extractSliceAudio, analyzeBreak, carryHitClasses, setSliceHitClass, parseLoopBars, loopBarsForTempo } from '../../lib/audio/BeatSliceAnalyzer';
import { getToneEngine } from '../../engine/ToneEngine';
import { useDrumPadStore } from '../../stores/useDrumPadStore';
import type { SampleData } from '../../types/drumpad';
import { useStemSeparation } from '@/hooks/useStemSeparation';
import { Button } from '@components/ui/Button';
import { Knob } from '@components/controls/Knob';
import {
  DEFAULT_CHOP_OPTIONS, chopCharacterOf, withChopCharacter, generateChopPattern,
  type ChopCharacter, type ChopEvent, type ChopOptions, type ChopStyle,
} from '../../lib/audio/BreakPatternGenerator';
import { HIT_CLASS_COLORS } from '../../utils/audio/drawSampleWaveform';
import { writeChopPattern } from '../../lib/audio/breakPatternToTracker';

/** A typed value, written on Enter or blur; Escape or a bad entry restores the shown value. */
const TypedField: React.FC<{ label: string; value: string; title: string; onCommit: (text: string) => boolean }> = ({ label, value, title, onCommit }) => {
  const [draft, setDraft] = useState<string | null>(null);
  const commit = () => { if (draft !== null && !onCommit(draft)) notify.warning(`${label}: not a number`); setDraft(null); };
  return (
    <label className="flex items-center gap-1 text-[10px] font-mono text-text-muted" title={title}>
      {label}
      <input
        type="text" inputMode="decimal" value={draft ?? value}
        onChange={(e) => setDraft(e.target.value)}
        onBlur={commit}
        onKeyDown={(e) => {
          if (e.key === 'Enter') (e.target as HTMLInputElement).blur();
          if (e.key === 'Escape') { setDraft(null); (e.target as HTMLInputElement).blur(); }
          e.stopPropagation();
        }}
        className="w-14 px-1 bg-dark-bgTertiary border border-dark-borderLight rounded text-text-primary font-mono text-xs focus:outline-none focus:ring-1 focus:ring-accent-primary"
      />
    </label>
  );
};

/** Audition keys, slice 1 first. */
const SLICE_KEYS = '1234567890qwertyuiopasdfghjkl';

interface BeatSlicerPanelProps {
  instrument: InstrumentConfig;
  audioBuffer: AudioBuffer | null;
  onSlicesChange?: (slices: BeatSlice[]) => void;
  onSliceSelect?: (sliceId: string | null) => void;
  /** Hit type per slice (hand-set or guessed), for the waveform marker colours. */
  onHitClassesChange?: (hitClasses: (SliceHitClass | undefined)[]) => void;
  selectedSliceId?: string | null;
  /** The sample editor's sample write (SampleEditor onUpdateSample): the one path that reaches the
   *  `instrument` prop, for store instruments and for the Furnace user-sample view alike. */
  onSampleChange: (updates: Partial<SampleConfig>) => void;
  onClose?: () => void;
}

export const BeatSlicerPanel: React.FC<BeatSlicerPanelProps> = ({
  instrument,
  audioBuffer,
  onSlicesChange,
  onSliceSelect,
  onHitClassesChange,
  selectedSliceId,
  onSampleChange,
  onClose,
}) => {
  const createSlicedInstruments = useInstrumentStore((s) => s.createSlicedInstruments);
  const createDrumKitFromSlices = useInstrumentStore((s) => s.createDrumKitFromSlices);
  const bpm = useTransportStore((state) => state.bpm);

  // Local state
  const [isAnalyzing, setIsAnalyzing] = useState(false);
  const [isExpanded, setIsExpanded] = useState(true);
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

  // Auto-restore stems from cache on mount/buffer change
  useEffect(() => {
    if (!stemHook.hasStems && audioBuffer && !stemHook.isBusy) {
      const restored = stemHook.restoreFromCache(audioBuffer);
      if (restored) setIsolateDrums(true);
    }
  }, [audioBuffer, stemHook.hasStems, stemHook.isBusy, stemHook.restoreFromCache, stemHook]);

  const drumsBuffer = isolateDrums && stemHook.hasStems
    ? stemHook.getStemBuffer('drums')
    : null;
  // Use drums buffer if available, otherwise original
  const effectiveBuffer = drumsBuffer || audioBuffer;

  // Get slices and config from instrument or use defaults
  const slices = instrument.sample?.slices || [];
  const config: BeatSliceConfig = instrument.sample?.sliceConfig || DEFAULT_BEAT_SLICE_CONFIG;

  // Analyzer instance — uses drums-only buffer if isolation is active
  const analyzer = useMemo(() => {
    if (!effectiveBuffer) return null;
    return new BeatSliceAnalyzer(effectiveBuffer);
  }, [effectiveBuffer]);

  // Knobs write fast: read the latest config from a ref, never a stale closure (docs/CONTROL_PATTERNS.md).
  const configRef = useRef(config);
  configRef.current = config;
  const setConfig = useCallback((updates: Partial<BeatSliceConfig>) => {
    onSampleChange({ sliceConfig: { ...configRef.current, ...updates } });
  }, [onSampleChange]);

  const setSlices = useCallback((newSlices: BeatSlice[]) => {
    onSampleChange({ slices: newSlices });
    onSlicesChange?.(newSlices);
  }, [onSampleChange, onSlicesChange]);

  // Drum class per slice (kick / snare / hat / ghost), the same analysis the generator uses;
  // a hand-set type wins. Bars: the typed value, else the detected one.
  const breakAnalysis = useMemo(() => {
    if (!effectiveBuffer || slices.length === 0) return null;
    try { return analyzeBreak(effectiveBuffer, slices, config.loopBars); } catch { return null; }
  }, [effectiveBuffer, slices, config.loopBars]);
  const hitClasses = useMemo(() => breakAnalysis?.slices.map((s) => s.hitClass) ?? [], [breakAnalysis]);
  useEffect(() => { onHitClassesChange?.(hitClasses); }, [hitClasses, onHitClassesChange]);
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

  const setHitClass = useCallback((index: number, hitClass: SliceHitClass | undefined) => {
    setSlices(setSliceHitClass(slices, index, hitClass));
  }, [slices, setSlices]);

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
      const detectedSlices = carryHitClasses(slices, analyzer.analyze(config, bpm), 32);
      setSlices(detectedSlices);

      notify.success(`Detected ${detectedSlices.length} slices`);
    } catch (error) {
      console.error('[BeatSlicerPanel] Detection failed:', error);
      notify.error('Slice detection failed');
    } finally {
      setIsAnalyzing(false);
    }
  }, [analyzer, effectiveBuffer, config, bpm, slices, setSlices]);

  // Clear all slices
  const handleClearSlices = useCallback(() => {
    setSlices([]);
    onSliceSelect?.(null);
  }, [setSlices, onSliceSelect]);

  // Remove a single slice
  const handleRemoveSlice = useCallback((sliceId: string) => {
    const newSlices = removeSlice(slices, sliceId);
    setSlices(newSlices);
    if (selectedSliceId === sliceId) {
      onSliceSelect?.(null);
    }
  }, [slices, setSlices, selectedSliceId, onSliceSelect]);

  // Preview a single slice
  const handlePreviewSlice = useCallback(async (slice: BeatSlice) => {
    if (!audioBuffer) return;
    onSliceSelect?.(slice.id);
    try {
      const engine = getToneEngine();
      await engine.previewSlice(instrument.id, slice.startFrame, slice.endFrame, audioBuffer);
    } catch (error) {
      console.error('[BeatSlicerPanel] Preview failed:', error);
    }
  }, [audioBuffer, instrument.id, onSliceSelect]);

  // Keys 1-0, Q-P, A-L play slices 1-29 while the panel is open (capture phase, so the tracker keyboard does not also take them).
  useEffect(() => {
    if (slices.length === 0) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.repeat || e.ctrlKey || e.metaKey || e.altKey) return;
      const t = e.target as HTMLElement | null;
      if (t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.isContentEditable)) return;
      if ((e.key === 'Delete' || e.key === 'Backspace') && selectedSliceId && slices.some((s) => s.id === selectedSliceId)) {
        e.preventDefault();
        e.stopImmediatePropagation();
        handleRemoveSlice(selectedSliceId);
        return;
      }
      const slice = slices[SLICE_KEYS.indexOf(e.key.toLowerCase())];
      if (!slice) return;
      e.preventDefault();
      e.stopImmediatePropagation();
      void handlePreviewSlice(slice);
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [slices, handlePreviewSlice, selectedSliceId, handleRemoveSlice]);

  // Export slices as new instruments
  const handleExportSlices = useCallback(async () => {
    if (slices.length === 0) {
      notify.error('No slices to export');
      return;
    }

    setIsExporting(true);

    try {
      const newIds = await createSlicedInstruments(instrument.id, slices);

      if (newIds.length > 0) {
        notify.success(`Created ${newIds.length} new instruments`);
      } else {
        notify.error('Failed to create instruments');
      }
    } catch (error) {
      console.error('[BeatSlicerPanel] Export failed:', error);
      notify.error('Export failed');
    } finally {
      setIsExporting(false);
    }
  }, [slices, instrument.id, createSlicedInstruments]);

  // Generate a chopped arrangement into new patterns at the end of the song
  const handleGeneratePattern = useCallback(async () => {
    if (!effectiveBuffer || slices.length === 0) {
      notify.error('Slice the break first');
      return;
    }
    setIsGenerating(true);
    try {
      const result = await writeChopPattern(instrument, effectiveBuffer, slices, chopOptions);
      const summary = `${result.patterns} patterns (${chopOptions.bars} bars, ${result.hits} hits). `
        + `Break: ${result.breakBars} bars; song tempo set to ${Math.round(result.bpm)} BPM`;
      if (result.replaced) notify.success(`Replaced the last generated ${summary}`);
      else if (result.appendedReason) notify.warning(`Added new patterns at the end of the song because ${result.appendedReason}: ${summary}`);
      else notify.success(`Added at the end of the song: ${summary}`);
    } catch (error) {
      console.error('[BeatSlicerPanel] Generate pattern failed:', error);
      notify.error(error instanceof Error ? error.message : 'Generate pattern failed');
    } finally {
      setIsGenerating(false);
    }
  }, [effectiveBuffer, slices, instrument, chopOptions]);

  // Export slices to a single DrumKit
  const handleExportToDrumKit = useCallback(async () => {
    if (slices.length === 0) {
      notify.error('No slices to export');
      return;
    }

    setIsExportingKit(true);

    try {
      const drumKitId = await createDrumKitFromSlices(instrument.id, slices);

      if (drumKitId) {
        notify.success(`Created DrumKit with ${slices.length} slices`);
      } else {
        notify.error('Failed to create DrumKit');
      }
    } catch (error) {
      console.error('[BeatSlicerPanel] DrumKit export failed:', error);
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
      console.error('[BeatSlicerPanel] Drum Pad export failed:', error);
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
    // Run separation
    await stemHook.separate(audioBuffer);
    setIsolateDrums(true);
  }, [isolateDrums, audioBuffer, stemHook]);

  const sectionTitle = 'text-[10px] font-mono text-text-secondary';
  const hint = 'text-[9px] font-mono text-text-muted';
  const noSlices = slices.length === 0;
  const modes: { mode: SliceMode; icon: React.ReactNode; label: string }[] = [
    { mode: 'transient', icon: <Zap size={12} />, label: 'Transient' },
    { mode: 'grid', icon: <Grid3X3 size={12} />, label: 'Grid' },
    { mode: 'manual', icon: <MousePointer2 size={12} />, label: 'Manual' },
  ];

  if (!audioBuffer) {
    return null;
  }

  return (
    <div className="bg-dark-bgSecondary border border-dark-border rounded overflow-hidden">
      {/* Header */}
      <div
        className="flex items-center justify-between px-3 py-2 cursor-pointer hover:bg-dark-bgHover"
        onClick={() => setIsExpanded(!isExpanded)}
      >
        <div className="flex items-center gap-2">
          <Zap size={14} className="text-accent-primary" />
          <span className="text-accent-primary text-[10px] font-mono">Beat Slicer</span>
          <span className={hint}>{noSlices ? 'no slices yet' : `${slices.length} slices`}</span>
          <Button
            variant={isolateDrums && stemHook.hasStems ? 'primary' : 'default'} size="sm"
            loading={stemHook.isBusy} disabled={stemHook.isBusy}
            onClick={(e) => { e.stopPropagation(); void handleToggleDrumIsolation(); }}
            title={isolateDrums ? 'Using drums-only audio for slicing' : 'Isolate drums using AI before slicing'}
          >
            {stemHook.isBusy ? `${Math.round(stemHook.progress * 100)}%` : 'Drums Only'}
          </Button>
        </div>
        <div className="flex items-center gap-1">
          {isExpanded ? <ChevronUp size={14} /> : <ChevronDown size={14} />}
          {onClose && (
            <Button variant="ghost" size="sm" title="Close" onClick={(e) => { e.stopPropagation(); onClose(); }}>
              <X size={14} />
            </Button>
          )}
        </div>
      </div>

      {isExpanded && (
        <div className="p-3 space-y-3 border-t border-dark-border">
          {/* 1. Slice */}
          <div className="space-y-2">
            <div className={sectionTitle}>1. Slice the sample</div>
            <div className="flex gap-1">
              {modes.map(({ mode, icon, label }) => (
                <Button key={mode} size="sm" icon={icon} variant={config.mode === mode ? 'primary' : 'default'}
                  onClick={() => setConfig({ mode })}>
                  {label}
                </Button>
              ))}
            </div>
            <div className="flex items-center gap-3">
              {config.mode === 'transient' && (
                <Knob label="Sensitivity" size="sm" min={0} max={1} defaultValue={DEFAULT_BEAT_SLICE_CONFIG.sensitivity}
                  value={config.sensitivity} formatValue={(v) => `${Math.round(v * 100)}%`}
                  onChange={(v) => setConfig({ sensitivity: v })} />
              )}
              {config.mode === 'grid' && (
                <div className="flex items-center gap-2">
                  <span className={hint}>Division</span>
                  <CustomSelect
                    value={String(config.gridDivision)}
                    onChange={(v) => setConfig({ gridDivision: parseInt(v) })}
                    options={[
                      { value: '4', label: '1/4 (Quarter)' },
                      { value: '8', label: '1/8 (Eighth)' },
                      { value: '16', label: '1/16 (Sixteenth)' },
                      { value: '32', label: '1/32 (32nd)' },
                    ]}
                  />
                  <span className={hint}>at {bpm} BPM</span>
                </div>
              )}
              <Knob label="Min Length" size="sm" min={10} max={200} defaultValue={DEFAULT_BEAT_SLICE_CONFIG.minSliceMs}
                value={config.minSliceMs} formatValue={(v) => `${Math.round(v)} ms`}
                onChange={(v) => setConfig({ minSliceMs: Math.round(v) })} />
              <Toggle label="Snap to Zero Crossing" value={config.snapToZeroCrossing}
                onChange={(v) => setConfig({ snapToZeroCrossing: v })} />
            </div>
            <div className="flex items-end gap-2">
              <TypedField label="Bars" title="Loop length in bars: 0.75, 3, 4.5 or 7/8"
                value={String(config.loopBars ?? breakAnalysis?.bars ?? '')}
                onCommit={(text) => { const bars = parseLoopBars(text); if (bars === null) return false; setConfig({ loopBars: bars }); return true; }} />
              <TypedField label="Tempo" title="Tempo in BPM; sets the bars from the loop length"
                value={breakAnalysis ? String(Math.round(breakAnalysis.bpm * 10) / 10) : ''}
                onCommit={(text) => { const bpm = Number(text); if (!(bpm > 0) || breakSeconds <= 0) return false; setConfig({ loopBars: loopBarsForTempo(bpm, breakSeconds) }); return true; }} />
              <Button variant="ghost" size="sm" onClick={() => setConfig({ loopBars: undefined })} disabled={config.loopBars === undefined}>
                Use Detected
              </Button>
            </div>
            <div className="flex gap-2">
              <Button variant="primary" size="sm" icon={<Zap size={12} />} loading={isAnalyzing}
                onClick={handleDetectSlices} disabled={isAnalyzing || config.mode === 'manual'}>
                {isAnalyzing ? 'Detecting...' : 'Detect Slices'}
              </Button>
              <Button variant="default" size="sm" icon={<Trash2 size={12} />} onClick={handleClearSlices} disabled={noSlices}>
                Clear
              </Button>
            </div>
            <div className={hint}>
              {config.mode === 'transient' && 'Finds drum hits and note onsets.'}
              {config.mode === 'grid' && 'Cuts even slices at the song tempo and the division above.'}
              {' Cuts snap back to zero crossings with a short fade-out; Sample offset (9xx) snaps starts to 256 frames instead.'}
              {config.mode === 'manual' && 'Click the waveform to add a slice marker. Drag a marker to move it; Delete removes the selected slice.'}
            </div>
          </div>

          {/* 2. Audition */}
          <div className="space-y-1">
            <div className={sectionTitle}>2. Listen to the slices</div>
            {noSlices ? (
              <div className={hint}>Detect slices (or click the waveform in Manual mode) to list them here.</div>
            ) : (
              <>
                <div className={hint}>Click a slice here or on the waveform, or press its key, to hear it.</div>
                <div className="max-h-40 overflow-y-auto border border-dark-border rounded bg-dark-bg">
                  {slices.map((slice, index) => {
                    const selected = slice.id === selectedSliceId;
                    const hitClass = hitClasses[index] ?? slice.label;
                    return (
                      <div
                        key={slice.id}
                        onClick={() => void handlePreviewSlice(slice)}
                        className={`flex items-center gap-2 px-2 py-0.5 cursor-pointer text-[10px] font-mono border-b border-dark-border last:border-b-0 ${
                          selected ? 'bg-accent-primary/20 text-accent-primary' : 'hover:bg-dark-bgHover text-text-primary'
                        }`}
                      >
                        <span className="w-5 text-text-muted">{index + 1}</span>
                        <span className="w-4 text-text-muted uppercase">{SLICE_KEYS[index] ?? ''}</span>
                        <span className="w-16">{slice.startTime.toFixed(3)} s</span>
                        <span className="w-14 text-text-secondary">{Math.round((slice.endTime - slice.startTime) * 1000)} ms</span>
                        <div className="flex-1" onClick={(e) => e.stopPropagation()}>
                          <CustomSelect
                            value={slice.hitClass ?? 'auto'}
                            onChange={(v) => setHitClass(index, v === 'auto' ? undefined : v as SliceHitClass)}
                            options={[
                              { value: 'auto', label: `Auto (${hitClass ?? 'none'})` },
                              { value: 'kick', label: 'Kick' },
                              { value: 'snare', label: 'Snare' },
                              { value: 'hat', label: 'Hat' },
                              { value: 'ghost', label: 'Ghost' },
                            ]}
                          />
                        </div>
                        <Button variant="ghost" size="sm" title="Play slice"
                          onClick={(e) => { e.stopPropagation(); void handlePreviewSlice(slice); }}>
                          <Play size={10} />
                        </Button>
                        <Button variant="ghost" size="sm" title="Remove slice"
                          onClick={(e) => { e.stopPropagation(); handleRemoveSlice(slice.id); }}>
                          <X size={10} />
                        </Button>
                      </div>
                    );
                  })}
                </div>
              </>
            )}
          </div>

          {/* 3. Pattern generator */}
          <div className="space-y-2 p-2 bg-dark-bgTertiary border border-dark-borderLight rounded">
            <div className={sectionTitle}>3. Generate a chopped pattern</div>
            <div className="flex items-center gap-2">
              <CustomSelect
                value={chopOptions.style}
                onChange={(v) => setChopOptions((o) => ({ ...o, style: v as ChopStyle }))}
                options={[
                  { value: 'jungle', label: 'Jungle' },
                  { value: 'drum_and_bass', label: 'Drum and Bass' },
                  { value: 'half_time', label: 'Half Time' },
                  { value: 'boom_bap', label: 'Boom Bap' },
                  { value: 'breakcore', label: 'Breakcore' },
                  { value: 'footwork', label: 'Footwork' },
                  { value: 'garage_two_step', label: 'Garage Two-Step' },
                  { value: 'hardcore', label: 'Hardcore' },
                ]}
              />
              <CustomSelect
                value={String(chopOptions.bars)}
                onChange={(v) => setChopOptions((o) => ({ ...o, bars: Number(v) }))}
                options={[
                  { value: '8', label: '8 Bars' },
                  { value: '16', label: '16 Bars' },
                ]}
              />
            </div>
            <div className="flex items-center gap-2">
              <div className="text-[10px] font-mono text-text-muted">Slice method</div>
              <CustomSelect
                value={chopOptions.sliceMethod ?? 'instruments'}
                onChange={(v) => setChopOptions((o) => ({ ...o, sliceMethod: v as 'instruments' | 'offset' }))}
                options={[
                  { value: 'instruments', label: 'Separate instruments' },
                  { value: 'offset', label: 'Sample offset (9xx)' },
                ]}
              />
            </div>
            <div className="flex items-center gap-2">
              <div className="text-[10px] font-mono text-text-muted">Character</div>
              <CustomSelect
                value={chopCharacterOf(chopOptions)}
                onChange={(v) => { if (v !== 'custom') setChopOptions((o) => withChopCharacter(o, v as ChopCharacter)); }}
                options={[
                  { value: 'faithful', label: 'Faithful' },
                  { value: 'loose', label: 'Loose' },
                  { value: 'wild', label: 'Wild' },
                  { value: 'mangled', label: 'Mangled' },
                  { value: 'custom', label: 'Custom', disabled: true },
                ]}
              />
            </div>
            <div className="flex items-center gap-3">
              <Knob
                label="Density" size="sm" min={0} max={1} defaultValue={DEFAULT_CHOP_OPTIONS.density}
                value={chopOptions.density}
                onChange={(v) => setChopOptions((o) => ({ ...o, density: v }))}
              />
              <Knob
                label="Variation" size="sm" min={0} max={100} step={1} defaultValue={DEFAULT_CHOP_OPTIONS.variation * 100}
                title="0 plays the break's own bars in order; 100 re-orders and mutates every bar"
                value={Math.round((chopOptions.drift ?? chopOptions.variation) * 100)}
                onChange={(v) => setChopOptions((o) => ({ ...o, drift: v / 100, variation: v / 100 }))}
              />
              <Knob
                label="Fill Frequency" size="sm" min={0} max={100} step={1} defaultValue={50}
                title="0 writes no fills; 100 fills every phrase end and mid-phrase, and often between"
                value={Math.round((chopOptions.fillFrequency ?? 0.5) * 100)}
                onChange={(v) => setChopOptions((o) => ({ ...o, fillFrequency: v / 100 }))}
              />
              <div className="flex-1 space-y-1">
                <TypedField label="Seed" title="Seed number: the same seed and settings give the same pattern"
                  value={String(chopOptions.seed)}
                  onCommit={(text) => {
                    const seed = Number(text.trim());
                    if (!Number.isInteger(seed) || seed < 1) return false;
                    setChopOptions((o) => ({ ...o, seed }));
                    return true;
                  }} />
                <Button
                  variant="default" size="sm"
                  onClick={() => setChopOptions((o) => ({ ...o, seed: 1 + Math.floor(Math.random() * 99999) }))}
                >
                  New Seed
                </Button>
              </div>
            </div>
            {/* Fill controls follow Variation until turned (the Round 1 rule). */}
            <div className="flex items-center gap-3">
              <Knob
                label="Rolls" size="sm" min={0} max={1} defaultValue={1}
                value={chopOptions.rolls ?? 1}
                onChange={(v) => setChopOptions((o) => ({ ...o, rolls: v }))}
              />
              <Knob
                label="Reverses" size="sm" min={0} max={1} defaultValue={DEFAULT_CHOP_OPTIONS.variation}
                value={chopOptions.reverses ?? chopOptions.variation}
                onChange={(v) => setChopOptions((o) => ({ ...o, reverses: v }))}
              />
              <Knob
                label="Stutter" size="sm" min={0} max={1} defaultValue={DEFAULT_CHOP_OPTIONS.variation}
                value={chopOptions.stutter ?? chopOptions.variation}
                onChange={(v) => setChopOptions((o) => ({ ...o, stutter: v }))}
              />
              <Toggle
                label="Half-Time Switch"
                value={chopOptions.halfTimeSwitch ?? chopOptions.variation > 0.3}
                onChange={(v) => setChopOptions((o) => ({ ...o, halfTimeSwitch: v }))}
              />
            </div>
            <div className="flex items-center gap-3">
              <Knob
                label="Pitch Down" size="sm" min={0} max={1} defaultValue={0}
                value={chopOptions.pitchDown ?? 0}
                onChange={(v) => setChopOptions((o) => ({ ...o, pitchDown: v }))}
              />
              <Knob
                label="Pitch Drop" size="sm" min={0} max={1} defaultValue={0}
                value={chopOptions.pitchDrop ?? 0}
                onChange={(v) => setChopOptions((o) => ({ ...o, pitchDrop: v }))}
              />
              <Knob
                label="Stretch" size="sm" min={0} max={1} defaultValue={0}
                value={chopOptions.stretch ?? 0}
                onChange={(v) => setChopOptions((o) => ({ ...o, stretch: v }))}
              />
              <Toggle
                label="Split onto Channels"
                value={chopOptions.splitChannels ?? false}
                onChange={(v) => setChopOptions((o) => ({ ...o, splitChannels: v }))}
              />
            </div>
            {previewEvents.length > 0 && (
              <div className="space-y-0.5" title="Click a hit to lock it; locked hits stay when you reroll">
                {Array.from({ length: chopOptions.bars }, (_, bar) => (
                  <div key={bar} className="flex gap-px">
                    {Array.from({ length: 16 }, (_, step) => {
                      const event = previewEvents.find((e) => e.bar === bar && e.step === step);
                      const hitClass = event ? breakAnalysis?.slices[event.slice]?.hitClass : undefined;
                      const locked = lockedKeys.has(`${bar}:${step}`);
                      return (
                        <button
                          key={step} type="button" disabled={!event}
                          aria-label={`Bar ${bar + 1} step ${step + 1}${hitClass ? ` ${hitClass}` : ''}${locked ? ' locked' : ''}`}
                          onClick={() => event && toggleLock(event)}
                          className={`h-3 flex-1 rounded-sm border ${locked ? 'border-accent-primary' : 'border-dark-border'} ${hitClass ? '' : 'bg-dark-bgTertiary'} ${step % 4 === 0 ? 'ml-0.5' : ''}`}
                          style={hitClass ? { backgroundColor: HIT_CLASS_COLORS[hitClass] } : undefined}
                        />
                      );
                    })}
                  </div>
                ))}
              </div>
            )}
            <div className="flex gap-2">
              <Button variant="default" size="sm" icon={<Play size={12} />} onClick={startPreview}
                disabled={isPreviewing || previewEvents.length === 0}>
                Preview
              </Button>
              <Button variant="default" size="sm" icon={<Square size={12} />} onClick={stopPreview} disabled={!isPreviewing}>
                Stop
              </Button>
            </div>
            <Button variant="primary" size="sm" fullWidth icon={<Wand2 size={12} />} loading={isGenerating}
              onClick={handleGeneratePattern} disabled={isGenerating || !effectiveBuffer || noSlices}>
              {isGenerating ? 'Generating...' : 'Generate Pattern'}
            </Button>
            <div className={hint}>
              {noSlices
                ? 'Slice the sample first (step 1).'
                : chopOptions.splitChannels
                  ? 'Kick, snare and hats on three channels from the cursor channel. Generate again replaces the last generated patterns; if you edited them, it adds new ones at the end instead.'
                  : 'Writes on the cursor channel. Generate again replaces the last generated patterns; if you edited them, it adds new ones at the end instead.'}
            </div>
          </div>

          {/* 4. Export */}
          <div className="space-y-2">
            <div className={sectionTitle}>4. Export the slices</div>
            <Button variant="default" size="sm" fullWidth icon={<Grid3X3 size={12} />} loading={isExportingPads}
              onClick={handleExportToDrumPads} disabled={noSlices || isExporting || isExportingKit || isExportingPads}>
              {isExportingPads ? 'Loading Pads...' : `Export to Drum Pads (${Math.min(slices.length, 64)} pads)`}
            </Button>
            <Button variant="default" size="sm" fullWidth icon={<Zap size={12} />} loading={isExportingKit}
              onClick={handleExportToDrumKit} disabled={noSlices || isExporting || isExportingKit}>
              {isExportingKit ? 'Creating Drum Kit...' : 'Export to Drum Kit (MIDI 36 and up)'}
            </Button>
            <Button variant="default" size="sm" fullWidth icon={<Download size={12} />} loading={isExporting}
              onClick={handleExportSlices} disabled={noSlices || isExporting || isExportingKit}>
              {isExporting ? 'Creating...' : `Create ${slices.length} Sliced Instrument${slices.length === 1 ? '' : 's'}`}
            </Button>
            {noSlices && <div className={hint}>Slice the sample first (step 1).</div>}
          </div>
        </div>
      )}
    </div>
  );
};

export default BeatSlicerPanel;
