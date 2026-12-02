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
  Download, ChevronDown, ChevronUp, X, Wand2,
} from 'lucide-react';
import { CustomSelect } from '@components/common/CustomSelect';
import { useInstrumentStore, notify } from '../../stores';
import { Toggle } from '@components/controls/Toggle';
import { useTransportStore } from '../../stores/useTransportStore';
import type { InstrumentConfig, SampleConfig } from '../../types/instrument';
import type { BeatSlice, BeatSliceConfig, SliceMode } from '../../types/beatSlicer';
import { DEFAULT_BEAT_SLICE_CONFIG } from '../../types/beatSlicer';
import { BeatSliceAnalyzer, removeSlice, extractSliceAudio, analyzeBreak } from '../../lib/audio/BeatSliceAnalyzer';
import { getToneEngine } from '../../engine/ToneEngine';
import { useDrumPadStore } from '../../stores/useDrumPadStore';
import type { SampleData } from '../../types/drumpad';
import { useStemSeparation } from '@/hooks/useStemSeparation';
import { Button } from '@components/ui/Button';
import { Knob } from '@components/controls/Knob';
import { DEFAULT_CHOP_OPTIONS, type ChopOptions, type ChopStyle } from '../../lib/audio/BreakPatternGenerator';
import { writeChopPattern } from '../../lib/audio/breakPatternToTracker';

/** Audition keys, slice 1 first. */
const SLICE_KEYS = '1234567890qwertyuiopasdfghjkl';

interface BeatSlicerPanelProps {
  instrument: InstrumentConfig;
  audioBuffer: AudioBuffer | null;
  onSlicesChange?: (slices: BeatSlice[]) => void;
  onSliceSelect?: (sliceId: string | null) => void;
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

  // Drum class per slice (kick / snare / hat / ghost), the same analysis the generator uses.
  const hitClasses = useMemo(() => {
    if (!effectiveBuffer || slices.length === 0) return [];
    try { return analyzeBreak(effectiveBuffer, slices).slices.map((s) => s.hitClass); } catch { return []; }
  }, [effectiveBuffer, slices]);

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

      const detectedSlices = analyzer.analyze(config, bpm);
      setSlices(detectedSlices);

      notify.success(`Detected ${detectedSlices.length} slices`);
    } catch (error) {
      console.error('[BeatSlicerPanel] Detection failed:', error);
      notify.error('Slice detection failed');
    } finally {
      setIsAnalyzing(false);
    }
  }, [analyzer, effectiveBuffer, config, bpm, setSlices]);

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
      const slice = slices[SLICE_KEYS.indexOf(e.key.toLowerCase())];
      if (!slice) return;
      e.preventDefault();
      e.stopImmediatePropagation();
      void handlePreviewSlice(slice);
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [slices, handlePreviewSlice]);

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
      notify.success(
        `Added ${result.patterns} patterns (${chopOptions.bars} bars, ${result.hits} hits) at the end of the song. `
        + `Break: ${result.breakBars} bars; song tempo set to ${Math.round(result.bpm)} BPM`,
      );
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
              {config.mode === 'manual' && 'Click the waveform to add a slice marker; remove one with its X in the list.'}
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
                        <span className="flex-1 text-text-secondary capitalize">{hitClass ?? ''}</span>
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
                className="flex-1"
                options={[
                  { value: 'jungle', label: 'Jungle' },
                  { value: 'drum_and_bass', label: 'Drum and Bass' },
                  { value: 'half_time', label: 'Half Time' },
                  { value: 'boom_bap', label: 'Boom Bap' },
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
                className="flex-1"
                options={[
                  { value: 'instruments', label: 'Separate instruments' },
                  { value: 'offset', label: 'Sample offset (9xx)' },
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
                label="Variation" size="sm" min={0} max={1} defaultValue={DEFAULT_CHOP_OPTIONS.variation}
                value={chopOptions.variation}
                onChange={(v) => setChopOptions((o) => ({ ...o, variation: v }))}
              />
              <div className="flex-1 space-y-1">
                <div className="text-[10px] font-mono text-text-muted">Seed {chopOptions.seed}</div>
                <Button
                  variant="default" size="sm"
                  onClick={() => setChopOptions((o) => ({ ...o, seed: 1 + Math.floor(Math.random() * 99999) }))}
                >
                  New Seed
                </Button>
              </div>
            </div>
            <Button variant="primary" size="sm" fullWidth icon={<Wand2 size={12} />} loading={isGenerating}
              onClick={handleGeneratePattern} disabled={isGenerating || !effectiveBuffer || noSlices}>
              {isGenerating ? 'Generating...' : 'Generate Pattern'}
            </Button>
            <div className={hint}>
              {noSlices
                ? 'Slice the sample first (step 1).'
                : 'Adds new patterns at the end of the song, on the cursor channel. Existing patterns stay untouched.'}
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
