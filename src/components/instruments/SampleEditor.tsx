/**
 * SampleEditor - State-of-the-art sample editor with waveform visualization
 *
 * Features:
 * - Zoom/scroll with mouse wheel + minimap navigation
 * - Range selection via mouse drag
 * - Cut/Copy/Paste/Crop/Delete/Silence on selection
 * - Fade In/Out, Volume adjust, Reverse, Normalize, DC removal
 * - 20-level Undo/Redo (Ctrl+Z / Ctrl+Shift+Z)
 * - Draggable start/end + loop handles
 * - Loop types: Off / Forward / Pingpong
 * - Spectrum/FFT view toggle
 * - Enhancement panel, Amiga resampler, Beat slicer integration
 * - Keyboard shortcuts (focus-gated)
 * - WAV export
 * - Supports Sampler, Player, and GranularSynth instruments
 */

import { Toggle } from '@components/controls/Toggle';
import React, { useRef, useCallback, useEffect, useMemo, useState } from 'react';
import {
  Upload, Trash2, Music, Play, Square, AlertCircle,
  ZoomIn, ZoomOut, Sparkles, Wand2, RefreshCcw, Zap,
  Scissors, Copy, ClipboardPaste, Crop, VolumeX, Volume2, Volume1,
  Undo2, Redo2, Eye, Download,
  ArrowLeft, ArrowRight, Maximize2, FlipHorizontal,
  Activity, Waves, Clock, Filter, Mic, CircleDot, ChevronDown, Layers
} from 'lucide-react';
import { WavetableEditor } from './editors/WavetableEditor';
import { STUDIO_LOOP_PARAMS } from './editors/wavetable/waveformOps';
import { cyclePitch } from '../../utils/audio/cyclePitch';
import { viewLoopToSample, newSampleConfig, sampleAfterReplace, previewLoopSeconds, MIN_LOOP_VIEW_SPAN, buildPingPongCycle, advanceLoopPlayhead, type LoopPlayhead, type LoopType, type SampleLoopView } from '../../utils/audio/sampleLoopView';
import { Button } from '@components/ui/Button';
import { CustomSelect } from '@components/common/CustomSelect';
import { StemSeparatorPanel } from '@components/common/StemSeparatorPanel';
import { useInstrumentStore, useTrackerStore } from '../../stores';
import { sampleSlotsFitOrWarn } from '@engine/libopenmpt/sampleSlots';
import { scan9xxOffsets } from '@/lib/analysis/scan9xxOffsets';
import type { InstrumentConfig, DeepPartial, SampleConfig } from '../../types/instrument';
import { DEFAULT_GRANULAR } from '../../types/instrument';
import * as Tone from 'tone';
import { SampleEnhancerPanel, type EnhanceWaveView } from './SampleEnhancerPanel';
import { useEnhanceAllSamplesStore, rememberEnhanceOriginal, enhanceOriginalFor } from '@/lib/audio/enhanceAllSamples';
import { AmiResamplerModal } from './AmiResamplerModal';
import { MpcResamplerModal } from './MpcResamplerModal';
import { AudioToMidiModal } from './AudioToMidiModal';
import { AmigaPalModal } from './AmigaPalModal';
import { SampleStretchDialog } from './SampleStretchDialog';
import { SampleSpeechDialog } from './SampleSpeechDialog';
import { SampleEchoDialog } from './SampleEchoDialog';
import { SampleAdditiveDialog } from './SampleAdditiveDialog';
import { SampleMilkySynth } from './SampleMilkySynthDialog';
import { SampleEffectDialog } from './SampleEffectDialog';
import { SampleConvolutionDialog } from './SampleConvolutionDialog';
import { SAMPLE_EFFECTS, type SampleEffect, type SampleEffectId } from './sampleEffectKnobs';
import { SampleValueDialog, type SampleValueKind } from './SampleValueDialog';
import { BeatSyncDialog } from './BeatSyncDialog';
import { BeatSlicerPanel } from './BeatSlicerPanel';
import { useBeatSlicer, sliceContextMenuItems, sliceHitClassMenuItems, hitClassLabel } from '../../hooks/useBeatSlicer';
import { deleteKeyAction } from './sliceViewKeys';
import { ContextMenu } from '@components/common/ContextMenu';
import { useGestures } from '../../hooks/useGestures';
import { SampleSpectrumFilter } from './SampleSpectrumFilter';
import type { ProcessedResult } from '../../utils/audio/SampleProcessing';
import { applyAmigaPal8Bit, bufferToDataUrl } from '../../utils/audio/SampleProcessing';
import { useSongCapabilities } from '@hooks/useSongCapabilities';
import { clampToLimits, valueAllowed } from '@/lib/formats/songCapabilities';
import { notify } from '@stores/useNotificationStore';
import { persistSampleBuffer } from '@/lib/audio/persistSampleBuffer';
import { seamlessCycle } from '@/lib/audio/loopTail';
import { drawSampleWaveform, HIT_CLASS_COLORS } from '../../utils/audio/drawSampleWaveform';
import type { WaveformDrawOptions } from '../../utils/audio/drawSampleWaveform';
import { useSampleEditorState } from '../../hooks/useSampleEditorState';
import type { DragTarget, SampleExportFormat } from '../../hooks/useSampleEditorState';
import { SAMPLE_EXPORT_FORMATS } from '../../hooks/useSampleEditorState';
import { addManualSlice, moveSliceMarker } from '../../lib/audio/BeatSliceAnalyzer';
import { commitSliceEdit } from '../../lib/audio/breakPatternToTracker';
import { DEFAULT_BEAT_SLICE_CONFIG, type BeatSlice } from '../../types/beatSlicer';
import { UADELiveParamsBar } from './controls/UADELiveParamsBar';
import { UADEDebuggerPanel } from './controls/UADEDebuggerPanel';
import { SampleLoopEditor } from './SampleLoopEditor';
import { useInstrumentPlaybackState } from '../../hooks/useInstrumentPlaybackState';
import { getInstrumentLastAttack, getInstrumentLastAttackRate, isInstrumentReleased } from '@/engine/instrumentPlaybackTracker';
import { Modal } from '@components/ui/Modal';
import { ModalHeader } from '@components/ui/ModalHeader';
import { Knob } from '@components/controls/Knob';

// ─── Props & types ─────────────────────────────────────────────────────

interface SampleEditorProps {
  instrument: InstrumentConfig;
  onChange?: (updates: Partial<InstrumentConfig>) => void;
}

interface SampleInfo {
  name: string;
  duration: number;
  size: number;
  sampleRate?: number;
  channels?: number;
}

const NOTE_OPTIONS = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];
const OCTAVE_OPTIONS = [1, 2, 3, 4, 5, 6, 7];

// Canvas sizes
// Canvas logical size equals its CSS size, so text and lines are never stretched.
const CANVAS_H = 150;
const MINIMAP_H = 20;
const DEFAULT_CANVAS_W = 1120;

/** A named group of toolbar buttons. */
const ToolGroup: React.FC<{ label: string; children: React.ReactNode }> = ({ label, children }) => (
  <div className="flex flex-wrap items-center gap-0.5 bg-dark-bgSecondary p-0.5 rounded border border-dark-border">
    <span className="text-[10px] text-text-muted px-1">{label}</span>
    {children}
  </div>
);

/** Knob values each effect was last applied with: its dialog opens with them. */
const lastEffectValues: Partial<Record<SampleEffectId, Record<string, number>>> = {};

// ─── Icon button helper ────────────────────────────────────────────────

const IconBtn: React.FC<{
  onClick: () => void;
  title: string;
  disabled?: boolean;
  children: React.ReactNode;
  active?: boolean;
  className?: string;
}> = ({ onClick, title, disabled, children, active, className }) => (
  <Button variant="default" size="sm"
    onClick={onClick}
    disabled={disabled}
    title={title}
    className={
      'px-1.5 rounded transition-colors ' +
      (active
        ? 'bg-accent-primary/30 text-accent-primary'
        : disabled
          ? 'text-text-muted opacity-30 cursor-not-allowed'
          : 'hover:bg-dark-bgActive text-text-secondary') +
      (className ? ' ' + className : '')
    }
  >
    {children}
  </Button>
);

// ─── Component ─────────────────────────────────────────────────────────

export const SampleEditor: React.FC<SampleEditorProps> = ({ instrument, onChange }) => {
  const storeUpdateInstrument = useInstrumentStore((s) => s.updateInstrument);
  const allInstruments = useInstrumentStore((s) => s.instruments);
  const songLimits = useSongCapabilities().limits;

  const updateInstrument = useCallback(
    (id: number, updates: DeepPartial<InstrumentConfig>) => {
      if (onChange) onChange(updates as Partial<InstrumentConfig>);
      else storeUpdateInstrument(id, updates);
    },
    [onChange, storeUpdateInstrument],
  );

  // ─── Refs ────────────────────────────────────────────────────────
  const fileInputRef = useRef<HTMLInputElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [canvasW, setCanvasW] = useState(DEFAULT_CANVAS_W);
  const canvasWRef = useRef(DEFAULT_CANVAS_W);
  canvasWRef.current = canvasW;
  useEffect(() => {
    const el = canvasRef.current;
    if (!el) return;
    const ro = new ResizeObserver(() => {
      const w = Math.round(el.getBoundingClientRect().width);
      if (w > 0) setCanvasW(w);
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  const playheadCanvasRef = useRef<HTMLCanvasElement>(null);
  const minimapRef = useRef<HTMLCanvasElement>(null);
  const containerRef = useRef<HTMLDivElement>(null);
  const playerRef = useRef<Tone.Player | null>(null);
  const playerBlobUrlRef = useRef<string | null>(null);
  /** Raw AudioBufferSourceNodes used by the preview Play button. Bypasses
   *  Tone.Player so we get fully reliable loop semantics. In loop mode
   *  there are TWO scheduled sources: one for the attack (0 → loopEnd,
   *  no loop) and a second one that starts exactly when the first ends
   *  and loops the [loopStart, loopEnd] region forever. This works around
   *  a Chrome quirk where setting loop=true with offset < loopStart
   *  immediately clamps the playhead to loopStart instead of playing the
   *  pre-loop region first. */
  const previewSourcesRef = useRef<AudioBufferSourceNode[]>([]);
  const animationRef = useRef<number | null>(null);
  const isFileDraggingRef = useRef(false);
  const selectionDragStart = useRef<number>(-1);
  const playbackPosRef = useRef(0);

  // ─── Instrument data ────────────────────────────────────────────
  const params = (instrument.parameters || {}) as Record<string, unknown>;
  const sampleUrl: string | null =
    (instrument.sample?.url as string) ||
    (params.sampleUrl as string) ||
    (instrument.granular?.sampleUrl as string) ||
    null;
  const sampleInfo: SampleInfo | null = (params.sampleInfo as SampleInfo) || null;
  const granular = instrument.granular;
  const isGranular = instrument.synthType === 'GranularSynth';

  // ─── Beat slicer state ──────────────────────────────────────────
  const [selectedSliceId, setSelectedSliceId] = React.useState<string | null>(null);
  // Waveform menu while the slice view is open: every slice action, or the hit class choice of one slice.
  const [sliceMenu, setSliceMenu] = React.useState<{ pos: { x: number; y: number }; kind: 'full' | 'hitClass'; index: number; frame: number } | null>(null);

  // ─── Waveform Studio modal state ────────────────────────────────
  const [showWaveformStudio, setShowWaveformStudio] = React.useState(false);
  const [exportFormat, setExportFormat] = React.useState<SampleExportFormat>('wav');
  const [valueDialog, setValueDialog] = React.useState<SampleValueKind | null>(null);
  const [showStretch, setShowStretch] = React.useState(false);
  const [showSpeech, setShowSpeech] = React.useState(false);
  const [showEcho, setShowEcho] = React.useState(false);
  const [showAdditive, setShowAdditive] = React.useState(false);
  const [effectDialog, setEffectDialog] = React.useState<SampleEffectId | 'convolution' | null>(null);
  const openEffect: SampleEffect | null = effectDialog && effectDialog !== 'convolution' ? SAMPLE_EFFECTS[effectDialog] : null;
  const effectButton = (id: SampleEffectId) => {
    const effect: SampleEffect = SAMPLE_EFFECTS[id];
    return (
      <Button key={id} variant="ghost" size="sm" onClick={() => setEffectDialog(id)} disabled={!audioBuffer || (effect.clipboard && !clipboardBuffer)}
        title={effect.clipboard && !clipboardBuffer ? `${effect.title}. Copy something first` : effect.title}>
        {effect.label}
      </Button>
    );
  };

  // ─── Persist callbacks for the state hook ────────────────────────
  const onPersistBuffer = useCallback(
    async (buffer: AudioBuffer, label: string, loop?: Partial<SampleLoopView>) => {
      await persistSampleBuffer(instrument, buffer, label, loop);
    },
    [instrument],
  );

  const onUpdateParams = useCallback(
    (updates: Record<string, unknown>) => {
      updateInstrument(instrument.id, {
        parameters: { ...instrument.parameters, ...updates },
      });
    },
    [instrument.id, instrument.parameters, updateInstrument],
  );

  // ─── State hook ──────────────────────────────────────────────────
  /** Slice list when a marker drag began; null when no drag runs. */
  const sliceDragStart = useRef<BeatSlice[] | null>(null);
  const onUpdateSample = useCallback(
    (updates: Partial<SampleConfig>) => {
      const sample = { ...(instrument.sample ?? newSampleConfig(sampleUrl)), ...updates };
      // A slice list edit is one undo step; a marker drag writes live and records once on release.
      if ('slices' in updates && !onChange && !sliceDragStart.current && commitSliceEdit(instrument.id, { sample })) return;
      updateInstrument(instrument.id, { sample });
    },
    [instrument.id, instrument.sample, sampleUrl, updateInstrument, onChange],
  );

  const s = useSampleEditorState({
    instrumentId: instrument.id,
    instrumentParameters: instrument.parameters as Record<string, unknown> | undefined,
    onPersistBuffer,
    onUpdateParams,
    sample: instrument.sample,
    onUpdateSample,
  });

  const {
    audioBuffer,
    setAudioBuffer,
    viewStart,
    viewEnd,
    zoomAtPosition,
    scrollView,
    showAll,
    zoomToSelection,
    selectionStart,
    selectionEnd,
    setSelection,
    clearSelection,
    selectAll,
    hasSelection,
    selectionLength,
    setDragTarget,
    dragTargetRef,
    dragTarget,
    clipboardBuffer,
    canUndo,
    canRedo,
    undoLabel,
    redoLabel,
    undoCount,
    redoCount,
    showSpectrum,
    setShowSpectrum,
    showEnhancer,
    setShowEnhancer,
    showResampleModal,
    setShowResampleModal,
    showMpcResampleModal,
    setShowMpcResampleModal,
    showAudioToMidiModal,
    setShowAudioToMidiModal,
    showBeatSlicer,
    setShowBeatSlicer,
    showBeatSync,
    setShowBeatSync,
    showAmigaPal,
    setShowAmigaPal,
    showSpectrumFilter,
    setShowSpectrumFilter,
    showStemSeparator,
    setShowStemSeparator,
    isPlaying,
    setIsPlaying,
    isLoading,
    setIsLoading,
    error,
    setError,
    doCut,
    doCopy,
    doPaste,
    doCrop,
    doDelete,
    doSilence,
    doFadeIn,
    doFadeOut,
    doVolumeUp,
    doVolumeDown,
    doReverse,
    doNormalize,
    doDcRemoval,
    doPasteReplace,
    doPasteMix,
    doAmplify,
    doResize,
    doInsertSilence,
    doResample,
    doStretch,
    doSpeech,
    doEcho,
    doAdditive,
    doConvolution,
    doLoopFold,
    applyScoped,
    listenScoped,
    cancelListen,
    repeatLastEffect,
    lastEffectLabel,
    doUndo,
    doRedo,
    doExportSample,
    doFindLoop,
    doSnapLoopToZero,
    doFitLoop,
    doCrossfadeLoop,
    autoCrossfadeMs,
    params: editorParams,
    updateParam,
    updateParams,
  } = s;

  // ─── Beat slicer (one instance: panel buttons, hotkeys and the waveform menu share it) ───
  const slicer = useBeatSlicer({
    instrument, audioBuffer, enabled: showBeatSlicer, selectedSliceId,
    onSliceSelect: setSelectedSliceId, onSampleChange: onUpdateSample, onViewWindow: s.setView,
  });
  // Drum class per slice from the slicer's analysis: colours the markers.
  const sliceHitClasses = slicer.hitClasses;

  const {
    loopEnabled,
    loopStart,
    loopEnd,
    loopType,
    baseNote,
    playbackRate,
    reverse,
  } = editorParams;

  // The loop as it is now, read by the playhead animations each frame: a handle dragged while a note
  // sounds moves the audio's next wrap, so it moves the playhead's too.
  const liveLoopRef = useRef({ loopEnabled, loopStart, loopEnd, loopType });
  liveLoopRef.current = { loopEnabled, loopStart, loopEnd, loopType };
  /** The loop now in seconds of a buffer `duration` long, and how it plays ('off' when it does not loop). */
  const liveLoopSeconds = useCallback((duration: number): { loopStartSec: number; loopEndSec: number; type: LoopType } => {
    const l = liveLoopRef.current;
    const { loopStartSec, loopEndSec } = previewLoopSeconds(l.loopStart, l.loopEnd, duration);
    return { loopStartSec, loopEndSec, type: !l.loopEnabled ? 'off' : l.loopType === 'pingpong' ? 'pingpong' : 'forward' };
  }, []);

  // ─── Playhead overlay — refs for flicker-free direct canvas draws ──
  const viewStartRef = useRef(viewStart);
  const viewEndRef = useRef(viewEnd);
  useEffect(() => { viewStartRef.current = viewStart; viewEndRef.current = viewEnd; }, [viewStart, viewEnd]);

  /** Draw (or clear) the playhead line with a trailing glow on the overlay canvas. */
  const drawPlayhead = useCallback((pos: number) => {
    const prevPos = playbackPosRef.current;
    playbackPosRef.current = pos;
    const canvas = playheadCanvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    const dpr = window.devicePixelRatio || 1;
    const w = canvasWRef.current;
    const h = CANVAS_H;
    if (canvas.width !== w * dpr || canvas.height !== h * dpr) {
      canvas.width = w * dpr;
      canvas.height = h * dpr;
      ctx.scale(dpr, dpr);
    }
    ctx.clearRect(0, 0, w, h);
    if (pos <= 0) return;
    const vs = viewStartRef.current;
    const ve = viewEndRef.current;
    const range = ve - vs;
    if (range <= 0) return;
    const x = ((pos - vs) / range) * w;
    if (x < 0 || x > w) return;

    // Trailing glow — fading gradient behind the playhead
    const trailPx = 240;
    const prevX = prevPos > 0 ? ((prevPos - vs) / range) * w : x;
    const movingRight = x >= prevX;
    const trailStart = movingRight ? x - trailPx : x + trailPx;
    const grad = ctx.createLinearGradient(trailStart, 0, x, 0);
    grad.addColorStop(0, 'rgba(251, 191, 36, 0)');
    grad.addColorStop(1, 'rgba(251, 191, 36, 0.18)');
    ctx.fillStyle = grad;
    if (movingRight) {
      ctx.fillRect(Math.max(0, trailStart), 0, Math.min(trailPx, x), h);
    } else {
      ctx.fillRect(x, 0, Math.min(trailPx, w - x), h);
    }

    // Soft glow behind the line
    ctx.shadowColor = '#fbbf24';
    ctx.shadowBlur = 24;
    ctx.strokeStyle = '#fbbf24';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(x, 0);
    ctx.lineTo(x, h);
    ctx.stroke();
    ctx.shadowBlur = 0;
  }, []);

  // ─── Song playback position for this instrument (WASM + ToneEngine) ─────────
  const songPlayback = useInstrumentPlaybackState(
    instrument.id, instrument.synthType, audioBuffer?.duration,
  );
  useEffect(() => {
    if (songPlayback.isPlaying && songPlayback.position >= 0) {
      drawPlayhead(songPlayback.position);
      if (!isPlaying) setIsPlaying(true);
    } else if (!songPlayback.isPlaying && isPlaying && playerRef.current?.state !== 'started') {
      drawPlayhead(0);
    }
  }, [songPlayback.isPlaying, songPlayback.position, isPlaying, setIsPlaying, drawPlayhead]);

  // ─── Test-keyboard / external-MIDI playhead overlay ───────────────
  // When the user triggers notes via the test keyboard, test piano, or
  // external MIDI, ToneEngine records the attack time in
  // instrumentPlaybackTracker. This effect polls it and animates the
  // editor's playhead from there using the same loop math as the
  // editor's own Play button. Inactive when the editor's own Play
  // button is running its own animation.
  useEffect(() => {
    if (isPlaying) return; // handlePlay owns the playhead in this case
    if (!audioBuffer) return;
    const duration = audioBuffer.duration;
    if (!duration || duration <= 0) return;

    let rafId = 0;
    let lastSeenAttack = -1;
    let attackCtxTime = 0;
    let head: LoopPlayhead = { pos: 0, dir: 1 };
    let headTime = 0;

    const tick = () => {
      const lastAttack = getInstrumentLastAttack(instrument.id);
      if (lastAttack !== null && lastAttack !== lastSeenAttack) {
        lastSeenAttack = lastAttack;
        attackCtxTime = lastAttack;
        head = { pos: 0, dir: 1 };
        headTime = lastAttack;
      }

      // Clear playhead when key is released
      if (lastSeenAttack > 0 && isInstrumentReleased(instrument.id)) {
        lastSeenAttack = -1;
        drawPlayhead(0);
        rafId = requestAnimationFrame(tick);
        return;
      }

      if (lastSeenAttack > 0) {
        const now = (Tone.getContext().rawContext as AudioContext).currentTime;
        // Seconds of the sample played: a note an octave up plays it twice as fast.
        if (now > headTime) {
          const loop = liveLoopSeconds(duration);
          head = advanceLoopPlayhead(head, (now - headTime) * getInstrumentLastAttackRate(instrument.id), loop.loopStartSec, loop.loopEndSec, loop.type);
          headTime = now;
        }
        const looping = liveLoopRef.current.loopEnabled;
        if (looping ? now - attackCtxTime > 60 : head.pos >= duration) {
          lastSeenAttack = -1;
          drawPlayhead(0);
        } else {
          drawPlayhead(head.pos / duration);
        }
      }

      rafId = requestAnimationFrame(tick);
    };
    rafId = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(rafId);
  }, [isPlaying, audioBuffer, instrument.id, drawPlayhead, liveLoopSeconds]);

  // ─── Scan current pattern for 9xx offset markers ─────────────────
  // Subscribe to pattern data so we re-scan when cells change
  const currentPattern = useTrackerStore((s) => s.patterns[s.currentPatternIndex]);
  const offsetMarkers = useMemo(() => {
    if (!currentPattern || !audioBuffer || !instrument.id) return undefined;
    const offsets = scan9xxOffsets(currentPattern, instrument.id);
    return offsets.length > 0 ? offsets : undefined;
  }, [currentPattern, audioBuffer, instrument.id]);

  // ─── Load audio buffer when URL changes ──────────────────────────
  useEffect(() => {
    if (!sampleUrl) {
      setAudioBuffer(null);
      return;
    }

    const loadBuffer = async () => {
      setIsLoading(true);
      setError(null);
      try {
        const response = await fetch(sampleUrl);
        if (!response.ok) throw new Error('HTTP ' + response.status);
        const ct = response.headers.get('content-type') || '';
        if (ct.includes('text/html')) throw new Error('Server returned HTML (404?)');
        const arrayBuffer = await response.arrayBuffer();
        const { getDevilboxAudioContext } = await import('@utils/audio-context');
        let ctx: AudioContext;
        try {
          ctx = getDevilboxAudioContext();
        } catch {
          ctx = new AudioContext();
        }
        const { decodeAudioWithWavFallback } = await import('@/utils/audio/wavParser');
        const buffer = await decodeAudioWithWavFallback(ctx, arrayBuffer);
        setAudioBuffer(buffer);

        if (!sampleInfo) {
          updateInstrument(instrument.id, {
            parameters: {
              ...instrument.parameters,
              sampleInfo: {
                name: 'Sample',
                duration: buffer.duration,
                size: arrayBuffer.byteLength,
                sampleRate: buffer.sampleRate,
                channels: buffer.numberOfChannels,
              },
            },
          });
        }

        if (playerRef.current) playerRef.current.dispose();
        if (playerBlobUrlRef.current) URL.revokeObjectURL(playerBlobUrlRef.current);
        // Create a Blob URL from the raw WAV bytes for Tone.Player —
        // more efficient than re-fetching large base64 data URLs
        const blob = new Blob([arrayBuffer.slice(0)], { type: 'audio/wav' });
        const blobUrl = URL.createObjectURL(blob);
        playerBlobUrlRef.current = blobUrl;
        playerRef.current = new Tone.Player(blobUrl).toDestination();
      } catch (err) {
        console.error('[SampleEditor] Failed to load audio:', err);
        setError('Failed to load audio file');
      } finally {
        setIsLoading(false);
      }
    };

    loadBuffer();
    return () => {
      if (playerRef.current) {
        playerRef.current.dispose();
        playerRef.current = null;
      }
      if (playerBlobUrlRef.current) {
        URL.revokeObjectURL(playerBlobUrlRef.current);
        playerBlobUrlRef.current = null;
      }
      // Tear down any in-flight preview sources
      for (const s of previewSourcesRef.current) {
        try { s.stop(); } catch { /* ok */ }
        try { s.disconnect(); } catch { /* ok */ }
      }
      previewSourcesRef.current = [];
      if (animationRef.current) cancelAnimationFrame(animationRef.current);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sampleUrl]);

  // ─── Keep Tone.Player buffer in sync with audioBuffer ────────────
  // After in-place edits (cut/delete/paste/reverse/normalize/etc.) the
  // hook updates `audioBuffer` synchronously and persists a new dataUrl
  // asynchronously. The dataUrl roundtrip can take a moment, and during
  // that window the player would still hold the OLD buffer — meaning
  // Play would use new offsets (audioBuffer.duration) but play old audio.
  // Push the edited buffer straight into the existing player so playback
  // is always in sync with the visible waveform.
  useEffect(() => {
    if (!audioBuffer || !playerRef.current) return;
    try {
      playerRef.current.buffer = new Tone.ToneAudioBuffer(audioBuffer);
    } catch (err) {
      console.warn('[SampleEditor] failed to sync player buffer:', err);
    }
  }, [audioBuffer]);

  // Original kept by the enhancer: the main view draws it translucent over the enhanced wave while the
  // instrument still plays that enhanced url (any other replacement changes the url and drops it).
  const enhanceCompare = useEnhanceAllSamplesStore((s) => s.compare);
  const enhanceOriginal = enhanceOriginalFor(enhanceCompare, instrument.id, sampleUrl);
  // The enhancer panel's pending result / progress, and Enhance All working on this instrument: same view.
  const [enhancerView, setEnhancerView] = useState<EnhanceWaveView | null>(null);
  const enhanceAllRun = useEnhanceAllSamplesStore((s) => (s.progress?.id === instrument.id ? s.progress : null));
  const waveView: EnhanceWaveView | null = enhancerView
    ?? (enhanceAllRun?.buffer ? { buffer: enhanceAllRun.buffer, compare: null, progress: enhanceAllRun.fraction } : null);

  // ─── Canvas draw: main waveform ──────────────────────────────────
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const dpr = window.devicePixelRatio || 1;
    if (canvas.width !== canvasW * dpr || canvas.height !== CANVAS_H * dpr) {
      canvas.width = canvasW * dpr;
      canvas.height = CANVAS_H * dpr;
      ctx.scale(dpr, dpr);
    }

    const opts: WaveformDrawOptions = {
      audioBuffer: waveView?.buffer ?? audioBuffer,
      viewStart,
      viewEnd,
      selectionStart,
      selectionEnd,
      loopEnabled,
      loopStart,
      loopEnd,
      loopType: loopType || 'forward',
      playbackPosition: 0, // playhead drawn on overlay canvas for smooth animation
      compareBuffer: waveView ? waveView.compare : enhanceOriginal,
      progress: waveView?.progress,
      granularPosition: isGranular ? (granular?.scanPosition ?? undefined) : undefined,
      activeDrag: dragTarget,
      showSpectrum,
      slices: instrument.sample?.slices,
      sliceHitClasses,
      selectedSliceId: showBeatSlicer ? selectedSliceId : null,
      offsetMarkers,
    };
    drawSampleWaveform(ctx, canvasW, CANVAS_H, opts);
    // Re-draw playhead on overlay after waveform redraws (zoom, selection, etc.)
    drawPlayhead(playbackPosRef.current);
  }, [
    audioBuffer, viewStart, viewEnd,
    selectionStart, selectionEnd, loopEnabled, loopStart, loopEnd, loopType,
    isGranular, granular, dragTarget, showSpectrum,
    showBeatSlicer, instrument.sample?.slices, sliceHitClasses, selectedSliceId, offsetMarkers,
    drawPlayhead, canvasW, enhanceOriginal, waveView?.buffer, waveView?.compare, waveView?.progress,
  ]);

  // ─── Canvas draw: minimap ────────────────────────────────────────
  useEffect(() => {
    const canvas = minimapRef.current;
    // Same wave as the main view: the enhancer's pending result or Enhance All's input while they run.
    const minimapBuffer = waveView?.buffer ?? audioBuffer;
    if (!canvas || !minimapBuffer) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const dpr = window.devicePixelRatio || 1;
    if (canvas.width !== canvasW * dpr || canvas.height !== MINIMAP_H * dpr) {
      canvas.width = canvasW * dpr;
      canvas.height = MINIMAP_H * dpr;
      ctx.scale(dpr, dpr);
    }

    const opts: WaveformDrawOptions = {
      audioBuffer: minimapBuffer,
      viewStart: 0,
      viewEnd: 1,
      selectionStart,
      selectionEnd,
      loopEnabled,
      loopStart,
      loopEnd,
      loopType: loopType || 'forward',
      playbackPosition: 0,
      activeDrag: null,
      simplified: true,
      viewportRect: { start: viewStart, end: viewEnd },
    };
    drawSampleWaveform(ctx, canvasW, MINIMAP_H, opts);
  }, [
    audioBuffer, waveView?.buffer, viewStart, viewEnd,
    selectionStart, selectionEnd, loopEnabled, loopStart, loopEnd, loopType, canvasW,
  ]);

  // ─── Granular helper ─────────────────────────────────────────────
  const updateGranular = useCallback(
    (key: string, value: string | number | boolean) => {
      updateInstrument(instrument.id, {
        granular: { ...DEFAULT_GRANULAR, ...instrument.granular, [key]: value },
      });
    },
    [instrument.id, instrument.granular, updateInstrument],
  );

  // ─── File handling ───────────────────────────────────────────────
  const handleFileSelect = useCallback(
    async (file: File) => {
      if (!file.type.startsWith('audio/') && !file.name.match(/\.(wav|mp3|ogg|flac|webm)$/i)) {
        setError('Invalid file type');
        return;
      }
      if (file.size > 15 * 1024 * 1024) {
        setError('File too large (max 15MB)');
        return;
      }
      setIsLoading(true);
      setError(null);
      try {
        let dataUrl = await new Promise<string>((resolve, reject) => {
          const reader = new FileReader();
          reader.onload = () => resolve(reader.result as string);
          reader.onerror = reject;
          reader.readAsDataURL(file);
        });
        // Answer 13: an 8-bit-only song never holds a 16-bit sample; convert at load and say so.
        const depthCheck = valueAllowed(songLimits, 'sampleBitDepth', 16);
        if (!depthCheck.ok && clampToLimits(songLimits, 'sampleBitDepth', 16) === 8) {
          const { getDevilboxAudioContext } = await import('@utils/audio-context');
          const { decodeAudioWithWavFallback } = await import('@/utils/audio/wavParser');
          const decoded = await decodeAudioWithWavFallback(getDevilboxAudioContext(), await file.arrayBuffer());
          dataUrl = (await applyAmigaPal8Bit(decoded)).dataUrl;
          notify.info(`${file.name} converted to 8-bit: ${depthCheck.reason}`);
        }
        const duration = await new Promise<number>((resolve, reject) => {
          const audio = new Audio();
          audio.onloadedmetadata = () => resolve(audio.duration);
          audio.onerror = reject;
          audio.src = dataUrl;
        });
        const updates: Partial<InstrumentConfig> = {
          parameters: {
            ...instrument.parameters,
            sampleUrl: dataUrl,
            sampleInfo: { name: file.name, duration, size: file.size },
            loopStart: 0,
            loopEnd: 1,
          },
        };
        if (isGranular) {
          updates.granular = { ...DEFAULT_GRANULAR, ...instrument.granular, sampleUrl: dataUrl };
        }
        // If instrument.sample?.url exists it takes priority in sampleUrl derivation,
        // so we must also update it here to ensure the waveform useEffect re-fires.
        // Clear audioBuffer so the engine uses the new URL, not a stale buffer.
        if (instrument.sample) {
          updates.sample = { ...instrument.sample, url: dataUrl, audioBuffer: undefined };
        }
        updateInstrument(instrument.id, updates);
        clearSelection();
        showAll();
      } catch {
        setError('Failed to load audio file');
      } finally {
        setIsLoading(false);
      }
    },
    [instrument, updateInstrument, isGranular, clearSelection, showAll, setIsLoading, setError, songLimits],
  );

  const handleFileInputChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (file) handleFileSelect(file);
    if (fileInputRef.current) fileInputRef.current.value = '';
  };

  // ─── File drag & drop ───────────────────────────────────────────
  const handleDragOver = (e: React.DragEvent) => {
    e.preventDefault();
    isFileDraggingRef.current = true;
  };
  const handleDragLeave = () => {
    isFileDraggingRef.current = false;
  };
  const handleDrop = (e: React.DragEvent) => {
    e.preventDefault();
    isFileDraggingRef.current = false;
    const file = e.dataTransfer.files[0];
    if (file) handleFileSelect(file);
  };

  // ─── Canvas interaction helpers ──────────────────────────────────
  const getCanvasNorm = useCallback(
    (e: MouseEvent | React.MouseEvent): { x: number; y: number } => {
      const canvas = canvasRef.current;
      if (!canvas) return { x: 0, y: 0 };
      const rect = canvas.getBoundingClientRect();
      return {
        x: Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width)),
        y: Math.max(0, Math.min(1, (e.clientY - rect.top) / rect.height)),
      };
    },
    [],
  );

  const canvasXToNorm = useCallback(
    (cx: number) => viewStart + cx * (viewEnd - viewStart),
    [viewStart, viewEnd],
  );

  const canvasXToSample = useCallback(
    (cx: number) => {
      if (!audioBuffer) return 0;
      return Math.round(canvasXToNorm(cx) * audioBuffer.length);
    },
    [audioBuffer, canvasXToNorm],
  );

  // Hit-test handles
  const hitTestHandle = useCallback(
    (normX: number, normY: number): DragTarget => {
      const viewRange = viewEnd - viewStart;
      const hitRadius = 0.015 / (viewRange || 1);
      const pos = canvasXToNorm(normX);
      const handleZone = 0.12;

      // Loop handles (top OR bottom — easier to grab anywhere along the
      // edges, since start/end markers are gone)
      if (loopEnabled && (normY < handleZone || normY > 1 - handleZone)) {
        if (Math.abs(pos - loopStart) < hitRadius * viewRange) return 'loopStart';
        if (Math.abs(pos - loopEnd) < hitRadius * viewRange) return 'loopEnd';
      }
      // Fallback — anywhere on the canvas
      if (loopEnabled) {
        if (Math.abs(pos - loopStart) < hitRadius * viewRange) return 'loopStart';
        if (Math.abs(pos - loopEnd) < hitRadius * viewRange) return 'loopEnd';
      }
      return null;
    },
    [viewStart, viewEnd, loopStart, loopEnd, loopEnabled, canvasXToNorm],
  );

  // Slice marker under the pointer (slicer open): index of the slice it starts, or -1.
  // Slice 0's start is the sample start and does not move.
  const sliceDragIndex = useRef(-1);
  const slicesRef = useRef(instrument.sample?.slices);
  slicesRef.current = instrument.sample?.slices;
  const sliceConfigRef = useRef(instrument.sample?.sliceConfig);
  sliceConfigRef.current = instrument.sample?.sliceConfig;
  const hitTestSliceMarker = useCallback(
    (normX: number): number => {
      const slices = slicesRef.current;
      const width = canvasRef.current?.getBoundingClientRect().width;
      if (!showBeatSlicer || !slices || !audioBuffer || !width) return -1;
      const radius = 5 / width; // 5 px either side
      for (let i = 1; i < slices.length; i++) {
        const x = (slices[i].startFrame / audioBuffer.length - viewStart) / (viewEnd - viewStart || 1);
        if (Math.abs(x - normX) < radius) return i;
      }
      return -1;
    },
    [showBeatSlicer, audioBuffer, viewStart, viewEnd],
  );

  /** Add a slice marker at `frame` (manual mode click, and the waveform menu's Add Slice Marker Here). */
  const addSliceMarkerAt = useCallback((frame: number) => {
    if (!audioBuffer) return;
    const currentSlices = instrument.sample?.slices || [];
    const newSlices = addManualSlice(currentSlices, frame, audioBuffer,
      instrument.sample?.sliceConfig ?? DEFAULT_BEAT_SLICE_CONFIG);
    if (newSlices.length !== currentSlices.length) onUpdateSample({ slices: newSlices });
  }, [audioBuffer, instrument.sample?.slices, instrument.sample?.sliceConfig, onUpdateSample]);

  /** Slice view: select the slice under the pointer, then open the menu of every slice action there. */
  const openSliceMenuAt = useCallback((clientX: number, clientY: number) => {
    const canvas = canvasRef.current;
    if (!showBeatSlicer || !audioBuffer || !canvas) return;
    const rect = canvas.getBoundingClientRect();
    const frame = canvasXToSample(Math.max(0, Math.min(1, (clientX - rect.left) / (rect.width || 1))));
    const slices = instrument.sample?.slices ?? [];
    const index = slices.findIndex((sl) => frame >= sl.startFrame && frame < sl.endFrame);
    if (index >= 0) setSelectedSliceId(slices[index].id);
    setSliceMenu({ pos: { x: clientX, y: clientY }, kind: 'full', index, frame });
  }, [showBeatSlicer, audioBuffer, canvasXToSample, instrument.sample?.slices]);
  const sliceLongPress = useGestures({ onLongPress: openSliceMenuAt, enabled: showBeatSlicer && !!audioBuffer });

  // ─── Canvas mouse down ──────────────────────────────────────────
  const handleCanvasPointerDown = useCallback(
    (e: React.MouseEvent<HTMLCanvasElement>) => {
      e.stopPropagation();
      e.preventDefault();
      if (!audioBuffer) {
        fileInputRef.current?.click();
        return;
      }

      // Slicer open: a press on a slice marker drags it (before manual mode adds a slice there)
      const markerIndex = hitTestSliceMarker(getCanvasNorm(e).x);
      if (markerIndex >= 1) {
        sliceDragIndex.current = markerIndex;
        sliceDragStart.current = instrument.sample?.slices ?? [];
        setSelectedSliceId(instrument.sample?.slices?.[markerIndex]?.id ?? null);
        return;
      }

      // Manual slice mode: add slice at click position
      if (showBeatSlicer && instrument.sample?.sliceConfig?.mode === 'manual') {
        addSliceMarkerAt(canvasXToSample(getCanvasNorm(e).x));
        return;
      }

      // Ctrl+Click: granular scan position
      if (isGranular && (e.ctrlKey || e.metaKey)) {
        const { x } = getCanvasNorm(e);
        updateGranular('scanPosition', canvasXToNorm(x) * 100);
        return;
      }
      const { x, y } = getCanvasNorm(e);
      const handle = hitTestHandle(x, y);
      if (handle) {
        setDragTarget(handle);
        dragTargetRef.current = handle;
        return;
      }
      // Slicer open: a click inside a slice selects it and plays it
      const clickedSlice = showBeatSlicer
        ? instrument.sample?.slices?.find((sl) => { const f = canvasXToSample(x); return f >= sl.startFrame && f < sl.endFrame; })
        : undefined;
      if (clickedSlice) {
        setSelectedSliceId(clickedSlice.id);
        void import('@engine/ToneEngine').then(({ getToneEngine }) =>
          getToneEngine().previewSlice(instrument.id, clickedSlice.startFrame, clickedSlice.endFrame, audioBuffer));
        return;
      }
      // Start range selection
      const sample = canvasXToSample(x);
      selectionDragStart.current = sample;
      setDragTarget('selection');
      dragTargetRef.current = 'selection';
      setSelection(sample, sample);
    },
    [
      audioBuffer, isGranular, getCanvasNorm, hitTestHandle, setDragTarget,
      dragTargetRef, canvasXToSample, canvasXToNorm, setSelection, updateGranular,
      showBeatSlicer, instrument, setSelectedSliceId, hitTestSliceMarker, addSliceMarkerAt,
    ],
  );

  // ─── Window-level mouse move/up for dragging ────────────────────
  useEffect(() => {
    const handlePointerMove = (e: PointerEvent) => {
      const markerIndex = sliceDragIndex.current;
      const slices = slicesRef.current;
      if (markerIndex >= 1 && slices && audioBuffer) {
        const minMs = sliceConfigRef.current?.minSliceMs ?? DEFAULT_BEAT_SLICE_CONFIG.minSliceMs;
        const moved = moveSliceMarker(slices, markerIndex, canvasXToSample(getCanvasNorm(e).x),
          audioBuffer.sampleRate, Math.round(audioBuffer.sampleRate * minMs / 1000));
        if (moved !== slices) { slicesRef.current = moved; onUpdateSample({ slices: moved }); }
        return;
      }
      const target = dragTargetRef.current;
      if (!target) return;
      const { x } = getCanvasNorm(e);
      const pos = canvasXToNorm(x);

      switch (target) {
        case 'loopStart':
          updateParam('loopStart', Math.max(0, Math.min(pos, loopEnd - MIN_LOOP_VIEW_SPAN)));
          break;
        case 'loopEnd':
          updateParam('loopEnd', Math.min(1, Math.max(pos, loopStart + MIN_LOOP_VIEW_SPAN)));
          break;
        case 'selection': {
          if (!audioBuffer) break;
          const sample = canvasXToSample(x);
          const lo = Math.min(selectionDragStart.current, sample);
          const hi = Math.max(selectionDragStart.current, sample);
          setSelection(Math.max(0, lo), Math.min(audioBuffer.length, hi));
          break;
        }
      }
    };

    const handlePointerUp = () => {
      sliceDragIndex.current = -1;
      const dragStart = sliceDragStart.current;
      sliceDragStart.current = null;
      if (dragStart && slicesRef.current !== dragStart && !onChange) commitSliceEdit(instrument.id, { beforeSlices: dragStart });
      const target = dragTargetRef.current;
      if (target === 'selection' && selectionStart >= 0 && selectionEnd <= selectionStart + 1) {
        clearSelection();
      }
      setDragTarget(null);
      dragTargetRef.current = null;
      selectionDragStart.current = -1;
    };

    window.addEventListener('pointermove', handlePointerMove);
    window.addEventListener('pointerup', handlePointerUp);
    window.addEventListener('pointercancel', handlePointerUp);
    return () => {
      window.removeEventListener('pointermove', handlePointerMove);
      window.removeEventListener('pointerup', handlePointerUp);
      window.removeEventListener('pointercancel', handlePointerUp);
    };
  }, [
    getCanvasNorm, canvasXToNorm, canvasXToSample,
    loopStart, loopEnd, audioBuffer, selectionStart, selectionEnd,
    updateParam, setSelection, clearSelection, setDragTarget, dragTargetRef, onUpdateSample,
    onChange, instrument.id,
  ]);

  // ─── Canvas hover cursor ─────────────────────────────────────────
  const handleCanvasPointerMove = useCallback(
    (e: React.MouseEvent<HTMLCanvasElement>) => {
      if (!audioBuffer || dragTargetRef.current || sliceDragIndex.current >= 1) return;
      const { x, y } = getCanvasNorm(e);
      const handle = hitTestHandle(x, y) ?? (hitTestSliceMarker(x) >= 1 ? 'slice' : null);
      const canvas = canvasRef.current;
      if (canvas) canvas.style.cursor = handle ? 'ew-resize' : 'crosshair';
    },
    [audioBuffer, getCanvasNorm, hitTestHandle, hitTestSliceMarker, dragTargetRef],
  );

  // ─── Mouse wheel: zoom / scroll ──────────────────────────────────
  // Must use native addEventListener with { passive: false } to allow
  // preventDefault() — React's onWheel registers as passive in Chrome.
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;

    const handleWheel = (e: WheelEvent) => {
      e.preventDefault();
      if (!audioBuffer) return;
      if (e.shiftKey) {
        scrollView(e.deltaY > 0 ? 1 : -1);
      } else {
        const rect = canvas.getBoundingClientRect();
        const x = (e.clientX - rect.left) / rect.width;
        zoomAtPosition(e.deltaY > 0 ? 1.25 : 0.8, x);
      }
    };

    canvas.addEventListener('wheel', handleWheel, { passive: false });
    return () => canvas.removeEventListener('wheel', handleWheel);
  }, [audioBuffer, zoomAtPosition, scrollView]);

  // ─── Minimap click ────────────────────────────────────────────────
  const handleMinimapClick = useCallback(
    (e: React.MouseEvent<HTMLCanvasElement>) => {
      const canvas = minimapRef.current;
      if (!canvas || !audioBuffer) return;
      const rect = canvas.getBoundingClientRect();
      const x = (e.clientX - rect.left) / rect.width;
      const range = viewEnd - viewStart;
      let ns = x - range / 2;
      let ne = ns + range;
      if (ns < 0) { ne -= ns; ns = 0; }
      if (ne > 1) { ns -= ne - 1; ne = 1; ns = Math.max(0, ns); }
      s.setView(ns, ne);
    },
    [audioBuffer, viewStart, viewEnd, s],
  );

  // ─── Preview playback ────────────────────────────────────────────
  const stopPreviewSources = useCallback(() => {
    for (const s of previewSourcesRef.current) {
      try { s.onended = null; } catch { /* ok */ }
      try { s.stop(); } catch { /* ok */ }
      try { s.disconnect(); } catch { /* ok */ }
    }
    previewSourcesRef.current = [];
  }, []);

  // A loop handle moved while the preview plays: the looping source follows, so the drag is heard.
  // shortcut: a pingpong preview loops a prebuilt cycle buffer and keeps its old points until replayed.
  useEffect(() => {
    const loopSrc = previewSourcesRef.current[1];
    if (!loopSrc || !audioBuffer || loopType === 'pingpong' || loopSrc.buffer?.length !== audioBuffer.length) return;
    const { loopStartSec, loopEndSec } = previewLoopSeconds(loopStart, loopEnd, audioBuffer.duration);
    loopSrc.loopStart = loopStartSec;
    loopSrc.loopEnd = loopEndSec;
  }, [loopStart, loopEnd, loopType, audioBuffer]);

  const handlePlay = useCallback(async () => {
    console.log('[SampleEditor] handlePlay called ' + JSON.stringify({
      hasBuffer: !!audioBuffer,
      isPlaying,
      sourcesActive: previewSourcesRef.current.length,
      loopEnabled,
      loopStart,
      loopEnd,
    }));
    if (!audioBuffer) {
      console.warn('[SampleEditor] handlePlay: no audioBuffer');
      return;
    }
    
    // Resume audio context FIRST (synchronously) before checking playback state
    // This prevents the first keypress from being silent
    await Tone.start();
    const ctx = Tone.getContext().rawContext as AudioContext;
    if (ctx.state === 'suspended') {
      await ctx.resume();
    }

    // Toggle: stop if currently playing (AFTER context resume)
    if (isPlaying || previewSourcesRef.current.length > 0) {
      console.log('[SampleEditor] handlePlay: stopping playback');
      stopPreviewSources();
      setIsPlaying(false);
      drawPlayhead(0);
      if (animationRef.current) cancelAnimationFrame(animationRef.current);
      return;
    }

    const duration = audioBuffer.duration;
    if (!duration || duration <= 0) {
      console.warn('[SampleEditor] cannot play: audioBuffer has no duration');
      return;
    }

    // Pre-flip the buffer for reverse (AudioBufferSourceNode has no
    // built-in reverse property).
    let bufToPlay = audioBuffer;
    if (reverse) {
      bufToPlay = ctx.createBuffer(audioBuffer.numberOfChannels, audioBuffer.length, audioBuffer.sampleRate);
      for (let ch = 0; ch < audioBuffer.numberOfChannels; ch++) {
        const src = audioBuffer.getChannelData(ch);
        const dst = bufToPlay.getChannelData(ch);
        for (let i = 0; i < src.length; i++) dst[i] = src[src.length - 1 - i];
      }
    }

    // Loop region: the sample's own loop, in the editor's 0-1 form
    // (useSampleEditorState reads it from instrument.sample).
    const { startNorm: loopStartNorm, endNorm: loopEndNorm, loopStartSec, loopEndSec } = previewLoopSeconds(loopStart, loopEnd, duration);
    const totalFrames = audioBuffer.length;

    console.log('[SampleEditor] play raw values ' + JSON.stringify({
      loopEnabled,
      loopStart_param: loopStart,
      loopEnd_param: loopEnd,
      totalFrames,
      duration,
      loopStartNorm,
      loopEndNorm,
      loopStartSec,
      loopEndSec,
    }));

    const now = ctx.currentTime;
    setIsPlaying(true);

    if (loopEnabled) {
      // === TWO-SOURCE SCHEDULING ===
      // Chrome clamps source.start(when, offset) to loopStart whenever
      // loop=true and offset < loopStart, so a single source can't
      // produce "play attack then loop". Workaround:
      //   1) attack source: loop=false, plays 0 → loopEnd as a one-shot
      //   2) loop source:   loop=true, scheduled to overlap the last
      //                     XFADE_SEC of the attack and fade in over
      //                     the same window. Equal-power crossfade
      //                     masks the sample-level discontinuity at
      //                     the handoff (attack ends at ~s[loopEnd-1],
      //                     loop begins at s[loopStart]).
      // Behavior depends on loopType:
      //   'forward'  → loops [loopStart, loopEnd]
      //   'pingpong' → loops a pre-built pingpong cycle buffer
      //                (reverse + forward, continuous across the
      //                attack handoff, the turn and the wrap)
      const XFADE_SEC = 0.005;
      const attackBufferSec = loopEndSec;
      const attackWallSec = attackBufferSec / playbackRate;
      const attackEndTime = now + attackWallSec;
      const loopStartTime = Math.max(now, attackEndTime - XFADE_SEC);

      // Attack source + fade-out gain
      const attackGain = ctx.createGain();
      attackGain.gain.value = 1.0;
      attackGain.gain.setValueAtTime(1.0, loopStartTime);
      attackGain.gain.linearRampToValueAtTime(0.0001, attackEndTime);
      attackGain.connect(ctx.destination);

      const attackSrc = ctx.createBufferSource();
      attackSrc.buffer = bufToPlay;
      attackSrc.playbackRate.value = playbackRate;
      attackSrc.connect(attackGain);
      attackSrc.start(now, 0, attackBufferSec);

      // Loop source + fade-in gain
      const loopGain = ctx.createGain();
      loopGain.gain.value = 0.0001;
      loopGain.gain.setValueAtTime(0.0001, loopStartTime);
      loopGain.gain.linearRampToValueAtTime(1.0, attackEndTime);
      loopGain.connect(ctx.destination);

      const loopSrc = ctx.createBufferSource();
      loopSrc.playbackRate.value = playbackRate;
      loopSrc.loop = true;

      if (loopType === 'pingpong') {
        const startFrame = Math.round(loopStartNorm * totalFrames);
        const endFrame = Math.round(loopEndNorm * totalFrames);
        const cycleLen = Math.max(0, 2 * (endFrame - startFrame) - 2);
        if (cycleLen > 0) {
          // The attack ends at the loop end, so the cycle starts on the
          // backward leg: the first loop-end crossing reverses.
          const cycleBuf = ctx.createBuffer(
            bufToPlay.numberOfChannels,
            cycleLen,
            bufToPlay.sampleRate,
          );
          for (let ch = 0; ch < bufToPlay.numberOfChannels; ch++) {
            cycleBuf.copyToChannel(buildPingPongCycle(bufToPlay.getChannelData(ch), startFrame, endFrame), ch);
          }
          loopSrc.buffer = cycleBuf;
          loopSrc.loopStart = 0;
          loopSrc.loopEnd = cycleLen / bufToPlay.sampleRate;
          loopSrc.connect(loopGain);
          loopSrc.start(loopStartTime, 0);
        } else {
          // Loop region too small for pingpong — fall back to forward.
          loopSrc.buffer = bufToPlay;
          loopSrc.loopStart = loopStartSec;
          loopSrc.loopEnd = loopEndSec;
          loopSrc.connect(loopGain);
          loopSrc.start(loopStartTime, loopStartSec);
        }
      } else {
        // Forward loop
        loopSrc.buffer = bufToPlay;
        loopSrc.loopStart = loopStartSec;
        loopSrc.loopEnd = loopEndSec;
        loopSrc.connect(loopGain);
        loopSrc.start(loopStartTime, loopStartSec);
      }

      previewSourcesRef.current = [attackSrc, loopSrc];
    } else {
      // === ONE-SHOT === plays the entire sample once
      const src = ctx.createBufferSource();
      src.buffer = bufToPlay;
      src.playbackRate.value = playbackRate;
      src.connect(ctx.destination);
      src.start(now, 0);
      src.onended = () => {
        if (previewSourcesRef.current.includes(src)) {
          stopPreviewSources();
          setIsPlaying(false);
          drawPlayhead(0);
          if (animationRef.current) cancelAnimationFrame(animationRef.current);
        }
      };
      previewSourcesRef.current = [src];
    }

    // Playhead animation. The pingpong preview loops a cycle built at play time (it keeps its points
    // until replayed), so its playhead keeps them too; a forward loop follows the handles.
    const playLoop = { loopStartSec, loopEndSec, type: (loopEnabled ? loopType : 'off') as LoopType };
    let head: LoopPlayhead = { pos: 0, dir: 1 };
    let headTime = now;

    const animate = () => {
      const t = ctx.currentTime;
      if (t > headTime) {
        const loop = loopType === 'pingpong' ? playLoop : liveLoopSeconds(duration);
        head = advanceLoopPlayhead(head, (t - headTime) * playbackRate, loop.loopStartSec, loop.loopEndSec, loop.type);
        headTime = t;
      }
      // One-shot: onended clears the state.
      if (!loopEnabled && head.pos >= duration) return;
      drawPlayhead(head.pos / duration);
      animationRef.current = requestAnimationFrame(animate);
    };
    animate();
  }, [
    audioBuffer, isPlaying, playbackRate, reverse,
    loopEnabled, loopStart, loopEnd, loopType,
    setIsPlaying, drawPlayhead, stopPreviewSources, liveLoopSeconds,
  ]);

  // ─── Keyboard shortcuts (focus-gated) ─────────────────────────────
  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;

    const handleKeyDown = (e: KeyboardEvent) => {
      const mod = e.ctrlKey || e.metaKey;

      if (mod && e.key === 'z' && !e.shiftKey) { e.preventDefault(); doUndo(); return; }
      if (mod && e.key === 'z' && e.shiftKey) { e.preventDefault(); doRedo(); return; }
      if (mod && e.key === 'y') { e.preventDefault(); doRedo(); return; }

      if (mod && e.key === 'x') { e.preventDefault(); doCut(); return; }
      if (mod && e.key === 'c') { e.preventDefault(); doCopy(); return; }
      if (mod && e.key === 'v') { e.preventDefault(); doPaste(); return; }

      if (mod && e.key === 'a') { e.preventDefault(); selectAll(); return; }
      if (e.key === 'Escape') {
        // Stop preview playback first (especially relevant when looping),
        // then clear any selection.
        if (isPlaying || previewSourcesRef.current.length > 0) handlePlay();
        clearSelection();
        return;
      }
      if (e.key === 'Delete' || e.key === 'Backspace') {
        // Slice view: never edits audio (the slicer's own key handler removes the selected slice).
        const action = deleteKeyAction({ sliceViewOpen: showBeatSlicer, selectedSliceExists: false, hasAudioSelection: hasSelection });
        if (action === 'deleteAudio') { e.preventDefault(); doDelete(); }
        else if (showBeatSlicer) e.preventDefault();
        return;
      }

      if (e.key === ' ') { e.preventDefault(); handlePlay(); return; }

      if (e.key === '+' || e.key === '=') { zoomAtPosition(0.8, 0.5); return; }
      if (e.key === '-') { zoomAtPosition(1.25, 0.5); return; }
      if (e.key === '0') { showAll(); return; }

      if (e.key === 'ArrowLeft') { scrollView(-1); return; }
      if (e.key === 'ArrowRight') { scrollView(1); return; }
    };

    container.addEventListener('keydown', handleKeyDown);
    return () => container.removeEventListener('keydown', handleKeyDown);
  }, [
    doUndo, doRedo, doCut, doCopy, doPaste, selectAll, clearSelection,
    doDelete, hasSelection, zoomAtPosition, showAll, scrollView, handlePlay, isPlaying, showBeatSlicer,
  ]);

  // ─── Clear sample ────────────────────────────────────────────────
  const handleClear = useCallback(() => {
    if (isPlaying) {
      stopPreviewSources();
      setIsPlaying(false);
    }
    setAudioBuffer(null);
    clearSelection();
    updateInstrument(instrument.id, {
      parameters: { ...instrument.parameters, sampleUrl: null, sampleInfo: null },
      ...(isGranular
        ? { granular: { ...DEFAULT_GRANULAR, ...instrument.granular, sampleUrl: '' } }
        : {}),
    });
  }, [isPlaying, setIsPlaying, setAudioBuffer, clearSelection, instrument, updateInstrument, isGranular, stopPreviewSources]);

  // ─── Buffer processed (enhancer / resampler / beat sync / filter) ─
  const handleBufferProcessed = useCallback(
    async (result: ProcessedResult, prefix: string, loop?: Partial<SampleLoopView>, pitch?: { baseNote: string; detune: number }) => {
      const { buffer: newBuf, dataUrl } = result;
      if (prefix === 'Enhanced' && audioBuffer) rememberEnhanceOriginal(instrument.id, dataUrl, audioBuffer);
      setAudioBuffer(newBuf);
      // The loop lives on the sample (see useSampleEditorState); sample.url wins over parameters.sampleUrl.
      const loopFields = loop ? viewLoopToSample(loop, instrument.sample, newBuf.duration, newBuf.sampleRate) : null;
      const sample = sampleAfterReplace(instrument.sample, dataUrl, loopFields, pitch);
      updateInstrument(instrument.id, {
        ...(sample ? { sample } : {}),
        parameters: {
          ...instrument.parameters,
          sampleUrl: dataUrl,
          sampleInfo: {
            name: sampleInfo?.name
              ? sampleInfo.name.startsWith(prefix + '_')
                ? sampleInfo.name
                : prefix + '_' + sampleInfo.name
              : prefix + '_Sample',
            duration: newBuf.duration,
            size: Math.round(((dataUrl.split(',')[1] || '').length * 3) / 4),
            sampleRate: newBuf.sampleRate,
            channels: newBuf.numberOfChannels,
          },
        },
      });
      // Force ToneEngine to recreate its Player with the new buffer
      try {
        const { getToneEngine } = await import('@engine/ToneEngine');
        getToneEngine().invalidateInstrument(instrument.id);
      } catch { /* ToneEngine not active */ }
    },
    [instrument.id, instrument.parameters, instrument.sample, sampleInfo, updateInstrument, setAudioBuffer, audioBuffer],
  );

  // ─── Stem separation handlers ────────────────────────────────────
  const handleStemReplace = useCallback(
    async (stemName: string, buffer: AudioBuffer) => {
      const dataUrl = await bufferToDataUrl(buffer);
      handleBufferProcessed({ buffer, dataUrl }, `Stem_${stemName}`);
    },
    [handleBufferProcessed],
  );

  const handleStemExtract = useCallback(
    async (stemName: string, buffer: AudioBuffer) => {
      const { addInstrument } = await import('../../stores/useInstrumentStore').then(m => m.useInstrumentStore.getState());
      const dataUrl = await bufferToDataUrl(buffer);
      const baseName = sampleInfo?.name || instrument.name || 'Sample';
      const newInst = {
        id: 0, // addInstrument will assign a real ID
        name: `${baseName} - ${stemName.charAt(0).toUpperCase() + stemName.slice(1)}`,
        type: 'sample' as const,
        synthType: 'Sampler' as const,
        effects: [],
        volume: 0,
        pan: 0,
        sample: {
          url: dataUrl,
          baseNote: instrument.sample?.baseNote || 'C3',
          detune: 0,
          loop: false,
          loopType: 'off' as const,
          loopStart: 0,
          loopEnd: 0,
          sampleRate: buffer.sampleRate,
          reverse: false,
          playbackRate: 1.0,
        },
        parameters: {
          sampleUrl: dataUrl,
          sampleInfo: {
            name: `${baseName} - ${stemName}`,
            duration: buffer.duration,
            size: Math.round(((dataUrl.split(',')[1] || '').length * 3) / 4),
            sampleRate: buffer.sampleRate,
            channels: buffer.numberOfChannels,
          },
        },
      };
      addInstrument(newInst as InstrumentConfig);
      const { notify } = await import('../../stores');
      notify.success(`Extracted ${stemName} as new instrument`);
    },
    [instrument, sampleInfo],
  );

  const handleStemExtractAll = useCallback(
    async (stems: Map<string, AudioBuffer>) => {
      if (!(await sampleSlotsFitOrWarn(useInstrumentStore.getState().instruments, stems.size))) return;
      for (const [stemName, buffer] of stems) {
        await handleStemExtract(stemName, buffer);
      }
    },
    [handleStemExtract],
  );

  // ─── Format helpers ──────────────────────────────────────────────
  const formatDuration = (sec: number) => {
    const m = Math.floor(sec / 60);
    const ss = (sec % 60).toFixed(2);
    return m + ':' + ss.padStart(5, '0');
  };
  const formatSize = (b: number) => {
    if (b < 1024) return b + ' B';
    if (b < 1048576) return (b / 1024).toFixed(1) + ' KB';
    return (b / 1048576).toFixed(2) + ' MB';
  };
  const formatSamples = (n: number) => (n >= 1000 ? (n / 1000).toFixed(1) + 'k' : String(n));

  const zoomLevel = 1 / (viewEnd - viewStart);
  const isZoomed = viewEnd - viewStart < 0.999;

  // ═══════════════════════════════════════════════════════════════════
  // RENDER
  // ═══════════════════════════════════════════════════════════════════

  return (
    <div className="space-y-3" ref={containerRef} tabIndex={0} style={{ outline: 'none' }}>
      {/* ─── Waveform canvas ─────────────────────────────────────── */}
      <div
        className={
          'relative rounded-lg overflow-hidden border-2 transition-colors ' +
          (isFileDraggingRef.current
            ? 'border-accent-primary border-dashed bg-accent-primary/10'
            : 'border-dark-border')
        }
        data-sample-drop-zone="true"
        onDragOver={handleDragOver}
        onDragLeave={handleDragLeave}
        onDrop={handleDrop}
      >
        <canvas
          ref={canvasRef}
          className="w-full h-[150px]"
          style={{ touchAction: 'none' }}
          onPointerDown={handleCanvasPointerDown}
          onPointerMove={handleCanvasPointerMove}
          // Slice view: no select-all, a whole-sample selection is what Delete would wipe.
          onDoubleClick={(e) => { e.preventDefault(); if (!showBeatSlicer) selectAll(); }}
          onContextMenu={showBeatSlicer ? (e) => { e.preventDefault(); openSliceMenuAt(e.clientX, e.clientY); } : undefined}
          {...(showBeatSlicer ? sliceLongPress : {})}
        />
        <canvas
          ref={playheadCanvasRef}
          className="absolute inset-0 w-full h-[150px] pointer-events-none"
          
        />
        {waveView?.label && (
          <span className="absolute top-1 right-2 px-1 rounded bg-dark-bg/80 text-[10px] font-mono text-accent-warning pointer-events-none">
            {waveView.label}
          </span>
        )}
        {/* Slice view: hit class label at each slice start; dimmed = detected, solid = set by hand. Click to change. */}
        {showBeatSlicer && audioBuffer && slicer.slices.map((sl, i) => {
          const hitClass = sl.hitClass ?? slicer.hitClasses[i];
          const span = viewEnd - viewStart || 1;
          const left = (sl.startFrame / audioBuffer.length - viewStart) / span;
          const right = (sl.endFrame / audioBuffer.length - viewStart) / span;
          if (!hitClass || right <= 0 || left >= 1) return null;
          return (
            <Button variant="ghost" size="sm"
              key={sl.id} type="button"
              className={`absolute bottom-1 px-1 rounded-sm text-[9px] font-mono text-text-inverse truncate ${sl.hitClass ? '' : 'opacity-50'}`}
              style={{ left: `calc(${Math.max(0, left) * 100}% + 6px)`, maxWidth: `${(Math.min(1, right) - Math.max(0, left)) * 100}%`, backgroundColor: HIT_CLASS_COLORS[hitClass] }}
              title={`Slice ${i + 1}: ${hitClassLabel(hitClass)} (${sl.hitClass ? 'set by hand' : 'detected'}). Click to change.`}
              onPointerDown={(e) => e.stopPropagation()}
              onClick={(e) => {
                setSelectedSliceId(sl.id);
                setSliceMenu({ pos: { x: e.clientX, y: e.clientY }, kind: 'hitClass', index: i, frame: sl.startFrame });
              }}
            >
              {hitClassLabel(hitClass)}
            </Button>
          );
        })}
        {isLoading && (
          <div className="absolute inset-0 bg-dark-bg/80 flex items-center justify-center">
            <div className="animate-spin w-8 h-8 border-2 border-accent-primary border-t-transparent rounded-full" />
          </div>
        )}
      </div>

      {/* ─── Minimap (when zoomed) ───────────────────────────────── */}
      {audioBuffer && isZoomed && (
        <canvas
          ref={minimapRef}
          className="w-full h-[20px] rounded border border-dark-border cursor-pointer"
          
          onClick={handleMinimapClick}
        />
      )}

      {/* ─── Beat Slicer: actions and controls under the waveform ─── */}
      {showBeatSlicer && audioBuffer && (
        <BeatSlicerPanel slicer={slicer} audioBuffer={audioBuffer} onClose={() => setShowBeatSlicer(false)} />
      )}
      {sliceMenu && (
        <ContextMenu
          position={sliceMenu.pos}
          onClose={() => setSliceMenu(null)}
          items={sliceMenu.kind === 'hitClass'
            ? sliceHitClassMenuItems(slicer, sliceMenu.index)
            : sliceContextMenuItems(slicer, { onAddMarkerHere: () => addSliceMarkerAt(sliceMenu.frame) })}
        />
      )}

      {/* ─── Header ──────────────────────────────────────────────── */}
      <div className="flex items-center justify-between">
        <h3 className="font-mono text-text-primary text-sm font-bold flex items-center gap-2">
          {isGranular
            ? <Sparkles size={16} className="text-accent-secondary" />
            : <Music size={16} className="text-accent-primary" />}
          {isGranular ? 'GRANULAR SAMPLE' : 'SAMPLE EDITOR'}
        </h3>
        <div className="flex flex-wrap items-center gap-1.5 [&_button]:h-6 [&_button]:py-0">
          {audioBuffer && (
            <>
              <Button variant="ghost" size="sm"
                aria-pressed={showBeatSlicer}
                onClick={() => setShowBeatSlicer(!showBeatSlicer)}
                className={
                  'flex items-center gap-1 px-2 py-1 rounded text-[10px] uppercase transition-colors ' +
                  (showBeatSlicer
                    ? 'bg-accent-secondary text-text-inverse'
                    : 'bg-accent-secondary/10 text-accent-secondary border border-accent-secondary/30 hover:bg-accent-secondary/20')
                }
              >
                <Scissors size={11} />
                Slicer
              </Button>
              <Button variant="ghost" size="sm" data-ui="button"
                onClick={() => setShowBeatSync(true)}
                className="flex items-center gap-1 px-2 py-1 rounded text-[10px] uppercase transition-colors bg-accent-highlight/10 text-accent-highlight border border-accent-highlight/30 hover:bg-accent-highlight/20"
              >
                <Clock size={11} />
                Beat Sync
              </Button>
              <Button variant="primary" size="sm"
                aria-pressed={showSpectrumFilter}
                onClick={() => setShowSpectrumFilter(!showSpectrumFilter)}
                className={
                  'flex items-center gap-1 px-2 py-1 rounded text-[10px] uppercase transition-colors ' +
                  (showSpectrumFilter
                    ? 'bg-accent-primary text-text-inverse'
                    : 'bg-accent-primary/10 text-accent-primary border border-accent-primary/30 hover:bg-accent-primary/20')
                }
              >
                <Filter size={11} />
                Filter
              </Button>
              <Button variant="ghost" size="sm"
                onClick={() => setShowResampleModal(true)}
                className="flex items-center gap-1 px-2 py-1 rounded text-[10px] uppercase transition-colors bg-accent-warning/10 text-accent-warning border border-accent-warning/30 hover:bg-accent-warning/20"
              >
                <RefreshCcw size={11} />
                Resample
              </Button>
              <Button variant="ghost" size="sm"
                onClick={() => setShowMpcResampleModal(true)}
                className="flex items-center gap-1 px-2 py-1 rounded text-[10px] uppercase transition-colors bg-accent-warning/10 text-accent-warning border border-accent-warning/30 hover:bg-accent-warning/20"
              >
                <Zap size={11} />
                MPC
              </Button>
              <Button variant="ghost" size="sm"
                onClick={() => setShowAudioToMidiModal(true)}
                className="flex items-center gap-1 px-2 py-1 rounded text-[10px] uppercase transition-colors bg-accent-success/10 text-accent-success border border-accent-success/30 hover:bg-accent-success/20"
              >
                <Music size={11} />
                To MIDI
              </Button>
              <Button variant="ghost" size="sm"
                aria-pressed={showStemSeparator}
                onClick={() => setShowStemSeparator(!showStemSeparator)}
                className={
                  'flex items-center gap-1 px-2 py-1 rounded text-[10px] uppercase transition-colors ' +
                  (showStemSeparator
                    ? 'bg-accent-secondary text-text-inverse'
                    : 'bg-accent-secondary/10 text-accent-secondary border border-accent-secondary/30 hover:bg-accent-secondary/20')
                }
              >
                <Layers size={11} />
                Stems
              </Button>
              <Button variant="primary" size="sm"
                aria-pressed={showEnhancer}
                onClick={() => setShowEnhancer(!showEnhancer)}
                className={
                  'flex items-center gap-1 px-2 py-1 rounded text-[10px] uppercase transition-colors ' +
                  (showEnhancer
                    ? 'bg-accent-primary text-text-inverse'
                    : 'bg-accent-primary/10 text-accent-primary border border-accent-primary/30 hover:bg-accent-primary/20')
                }
              >
                <Wand2 size={11} />
                Enhance
              </Button>
            </>
          )}
          {sampleInfo && (
            <span className="text-xs text-text-muted font-mono truncate max-w-[140px]">
              {sampleInfo.name}
            </span>
          )}
        </div>
      </div>

      {/* ─── Enhancement Panel ───────────────────────────────────── */}
      {showEnhancer && audioBuffer && (
        <SampleEnhancerPanel
          audioBuffer={audioBuffer}
          isLoading={isLoading}
          onBufferProcessed={(r: ProcessedResult) => handleBufferProcessed(r, 'Enhanced')}
          onWaveView={setEnhancerView}
        />
      )}

      {/* ─── Error ───────────────────────────────────────────────── */}
      {error && (
        <div className="flex items-center gap-2 p-2 bg-accent-error/20 border border-accent-error/40 rounded text-accent-error text-xs select-text cursor-text">
          <AlertCircle size={14} className="shrink-0" />
          {error}
        </div>
      )}

      {/* ─── Hidden file input ───────────────────────────────────── */}
      <input
        ref={fileInputRef}
        type="file"
        accept="audio/*,.wav,.mp3,.ogg,.flac,.webm,.opus,.aac,.m4a,.aiff,.aif"
        onChange={handleFileInputChange}
        className="hidden"
      />

      {/* ═══════════════ Controls (always shown, disabled when empty) ═══════════════ */}
      <>
          {/* ─── Info bar ────────────────────────────────────────── */}
          {audioBuffer && sampleInfo ? (
            <div className="flex items-center justify-between text-[10px] font-mono text-text-muted px-1">
              <span>{formatDuration(sampleInfo.duration)} | {formatSize(sampleInfo.size)}</span>
              <span>
                {sampleInfo.sampleRate ? (sampleInfo.sampleRate / 1000).toFixed(1) + 'kHz' : ''}
                {sampleInfo.channels === 1 ? ' Mono' : sampleInfo.channels === 2 ? ' Stereo' : ''}
                {' | '}{audioBuffer.length.toLocaleString()} samples
              </span>
              {hasSelection && (
                <span className="text-accent-primary">
                  Sel: {formatSamples(selectionLength)} ({((selectionLength / audioBuffer.length) * 100).toFixed(1)}%)
                </span>
              )}
              <span>Zoom: {zoomLevel.toFixed(1)}x</span>
            </div>
          ) : (
            <div className="flex items-center justify-center text-[10px] font-mono text-text-muted px-1">
              <span>No sample — click the waveform, upload a file, or record from mic</span>
            </div>
          )}

          {/* ─── Main toolbar ────────────────────────────────────── */}
          {/* Every control in this row is 24px, the CustomSelect trigger height (h-6). */}
          <div className="flex items-center gap-2 flex-wrap [&_button]:h-6 [&_button]:py-0">
            {/* File & playback */}
            <Button
              variant="primary"
              size="sm"
              icon={<Upload size={12} />}
              onClick={() => fileInputRef.current?.click()}
              title="Replace sample with a file"
            >
              Replace
            </Button>
            <Button
              variant={isPlaying ? 'danger' : 'default'}
              size="sm"
              onClick={handlePlay}
              title={isPlaying ? 'Stop (Space)' : 'Play (Space)'}
            >
              {isPlaying ? <Square size={14} /> : <Play size={14} />}
            </Button>
            <Button
              variant="danger"
              size="sm"
              onClick={handleClear}
              title="Remove sample"
            >
              <Trash2 size={14} />
            </Button>
            <RecordButton instrumentId={instrument.id} onRecorded={async (dataUrl, _duration, buffer) => {
              // Route through handleBufferProcessed so ToneEngine invalidates
              // its cached Player — otherwise the test keyboard plays the
              // stale sample while only our local Tone.Player has the new audio.
              await handleBufferProcessed({ buffer, dataUrl }, 'Recording');
              // Also update sample.url if the instrument has a sample object
              if (instrument.sample) {
                updateInstrument(instrument.id, { sample: { ...instrument.sample, url: dataUrl } });
              }
              clearSelection();
              showAll();
            }} />

            {/* Open Waveform Studio (chip-style cycle drawing) */}
            <Button
              variant="primary"
              size="sm"
              icon={<Waves size={12} />}
              onClick={() => setShowWaveformStudio(true)}
              title="Open Waveform Studio — draw single-cycle chip waveforms (Protracker, AHX, etc.)"
            >
              Studio
            </Button>

            <div className="w-px h-6 bg-dark-border mx-1" />

            {/* Undo / Redo */}
            <IconBtn onClick={doUndo} title={'Undo' + (undoLabel ? ': ' + undoLabel : '') + ' (Ctrl+Z)'} disabled={!canUndo}>
              <Undo2 size={14} />
            </IconBtn>
            {undoCount > 0 && <span className="text-[9px] font-mono text-text-muted -ml-1">{undoCount}</span>}
            <IconBtn onClick={doRedo} title={'Redo' + (redoLabel ? ': ' + redoLabel : '') + ' (Ctrl+Shift+Z)'} disabled={!canRedo}>
              <Redo2 size={14} />
            </IconBtn>
            {redoCount > 0 && <span className="text-[9px] font-mono text-text-muted -ml-1">{redoCount}</span>}

            <div className="w-px h-6 bg-dark-border mx-1" />

            {/* Clipboard */}
            <ToolGroup label="Clipboard">
              <IconBtn onClick={doCut} title="Cut (Ctrl+X)" disabled={!hasSelection}><Scissors size={13} /></IconBtn>
              <IconBtn onClick={doCopy} title="Copy (Ctrl+C)" disabled={!hasSelection}><Copy size={13} /></IconBtn>
              <IconBtn onClick={doPaste} title="Paste (Ctrl+V)" disabled={!clipboardBuffer}><ClipboardPaste size={13} /></IconBtn>
              <IconBtn onClick={doCrop} title="Crop to selection" disabled={!hasSelection}><Crop size={13} /></IconBtn>
              <IconBtn onClick={doDelete} title="Delete selection (Del)" disabled={!hasSelection}><Trash2 size={13} /></IconBtn>
              <IconBtn onClick={doSilence} title="Silence selection" disabled={!hasSelection}><VolumeX size={13} /></IconBtn>
              <Button variant="ghost" size="sm" onClick={doPasteReplace} disabled={!clipboardBuffer} title="Paste over existing audio">Paste Replace</Button>
              <Button variant="ghost" size="sm" onClick={doPasteMix} disabled={!clipboardBuffer} title="Paste mixed onto existing audio">Paste Mix</Button>
            </ToolGroup>

            <ToolGroup label="Length">
              <Button variant="ghost" size="sm" onClick={() => setValueDialog('insertSilence')} title="Insert silence at selection start or the end">Insert Silence</Button>
              <Button variant="ghost" size="sm" onClick={() => setValueDialog('resize')} title="Resize to a frame count">Resize</Button>
              <Button variant="ghost" size="sm" onClick={() => setValueDialog('resample')} title="Resample to a new rate">Resample</Button>
              <Button variant="ghost" size="sm" onClick={() => setShowStretch(true)} title="Change speed, optionally keeping the pitch">Speed</Button>
              {effectButton('grainStretch')}
            </ToolGroup>

            <ToolGroup label="Level">
              <Button variant="ghost" size="sm" onClick={() => setValueDialog('amplify')} title="Amplify by a percentage">Amplify</Button>
              {effectButton('compressor')}
              {effectButton('saturation')}
            </ToolGroup>

            <ToolGroup label="Tone">
              {(['sweptFilter', 'exciter', 'equaliser3', 'equaliser10'] as const).map(effectButton)}
            </ToolGroup>

            <ToolGroup label="Space">
              <Button variant="ghost" size="sm" onClick={() => setShowEcho(true)} disabled={!audioBuffer} title="Feedback echo into the selection or the whole sample">Echo</Button>
              {effectButton('reverb')}
              <Button variant="ghost" size="sm" onClick={() => setEffectDialog('convolution')} disabled={!audioBuffer} title="Convolve with another sample or the clipboard; the tail goes into the loop, or lengthens a sample without one">Convolution</Button>
              {effectButton('delay')}
            </ToolGroup>

            <ToolGroup label="Clipboard as Modulator">
              {(['amplitudeModulation', 'frequencyModulation', 'phaseModulation', 'flanger', 'vocoder', 'selectiveEqualiser', 'pasteMixStretched', 'pasteMixRepeated'] as const).map(effectButton)}
            </ToolGroup>

            <ToolGroup label="Loop">
              <Button variant="ghost" size="sm" onClick={() => void doLoopFold(false)} disabled={!audioBuffer} title="Lay the second half of the selection or the sample over the first and loop it">Loop Fold</Button>
              <Button variant="ghost" size="sm" onClick={() => void doLoopFold(true)} disabled={!audioBuffer} title="Cross-fade the second half of the selection or the sample into the first and loop it without a seam">Loop Fold Cross-fade</Button>
            </ToolGroup>

            <ToolGroup label="Create">
              <Button variant="ghost" size="sm" onClick={() => setShowSpeech(true)} title="Replace the sample with typed text, spoken by SAM or the Amiga Narrator">Text to Speech</Button>
              <Button variant="ghost" size="sm" onClick={() => setShowAdditive(true)} title="Replace the sample with an additive synth render (harmonics + envelope)">Additive Synth</Button>
              <SampleMilkySynth name={instrument.name} onRender={(pcm, rate, loop, presetName) => { void s.replaceWithPcm(pcm, rate, 'MilkySynth', loop); if (presetName) updateInstrument(instrument.id, { name: presetName }); }} />
            </ToolGroup>

            <Button variant="default" size="sm" onClick={() => void repeatLastEffect()} disabled={!audioBuffer || !lastEffectLabel}
              title={lastEffectLabel ? `Apply ${lastEffectLabel} again with the same settings, to this or any other sample` : 'Applies the last effect again with the same settings; no effect used yet'}>
              Repeat Last Effect
            </Button>

            <div className="w-px h-6 bg-dark-border mx-1" />

            {/* Processing */}
            <div className="flex flex-wrap items-center gap-0.5 bg-dark-bgSecondary p-0.5 rounded border border-dark-border">
              <IconBtn onClick={doFadeIn} title="Fade In" disabled={!hasSelection}>
                <svg width="13" height="13" viewBox="0 0 16 16" fill="none"><path d="M2 14 L14 2" stroke="currentColor" strokeWidth="2" /><path d="M2 14 Q2 2 14 2" stroke="currentColor" strokeWidth="1.5" fill="none" opacity="0.4" /></svg>
              </IconBtn>
              <IconBtn onClick={doFadeOut} title="Fade Out" disabled={!hasSelection}>
                <svg width="13" height="13" viewBox="0 0 16 16" fill="none"><path d="M2 2 L14 14" stroke="currentColor" strokeWidth="2" /><path d="M2 2 Q14 2 14 14" stroke="currentColor" strokeWidth="1.5" fill="none" opacity="0.4" /></svg>
              </IconBtn>
              <IconBtn onClick={doVolumeUp} title="Volume +3dB"><Volume2 size={13} /></IconBtn>
              <IconBtn onClick={doVolumeDown} title="Volume -3dB"><Volume1 size={13} /></IconBtn>
              <IconBtn onClick={doReverse} title="Reverse"><FlipHorizontal size={13} /></IconBtn>
              <IconBtn onClick={doNormalize} title="Normalize"><Maximize2 size={13} /></IconBtn>
              <IconBtn onClick={() => setShowAmigaPal(true)} title="AmigaPal 8-bit (Perfect Amiga samples!)" className="text-accent-warning hover:text-accent-warning"><Waves size={13} /></IconBtn>
              <IconBtn onClick={doDcRemoval} title="DC Offset Removal"><Activity size={13} /></IconBtn>
            </div>

            <div className="flex-1" />

            {/* View */}
            <IconBtn onClick={() => setShowSpectrum(!showSpectrum)} title="Toggle Spectrum View" active={showSpectrum}>
              <Waves size={14} />
            </IconBtn>

            <div className="w-px h-6 bg-dark-border mx-1" />

            {/* Zoom / scroll */}
            <IconBtn onClick={() => scrollView(-1)} title="Scroll Left" disabled={viewStart <= 0.001}>
              <ArrowLeft size={13} />
            </IconBtn>
            <IconBtn onClick={() => zoomAtPosition(0.7, 0.5)} title="Zoom In (+)" disabled={zoomLevel >= 100}>
              <ZoomIn size={13} />
            </IconBtn>
            <span className="text-[10px] font-mono text-text-muted w-8 text-center">{zoomLevel.toFixed(1)}x</span>
            <IconBtn onClick={() => zoomAtPosition(1.4, 0.5)} title="Zoom Out (-)" disabled={zoomLevel <= 1.01}>
              <ZoomOut size={13} />
            </IconBtn>
            <IconBtn onClick={() => scrollView(1)} title="Scroll Right" disabled={viewEnd >= 0.999}>
              <ArrowRight size={13} />
            </IconBtn>
            {isZoomed && (
              <IconBtn onClick={showAll} title="Show All (0)"><Eye size={13} /></IconBtn>
            )}
            {hasSelection && (
              <IconBtn onClick={zoomToSelection} title="Zoom to Selection"><Crop size={13} /></IconBtn>
            )}

            <div className="w-px h-6 bg-dark-border mx-1" />

            {/* Export */}
            <CustomSelect
              value={exportFormat}
              onChange={(v) => setExportFormat(v as SampleExportFormat)}
              options={SAMPLE_EXPORT_FORMATS.map((f) => ({ value: f.value, label: f.label }))}
              title="File format for Export"
            />
            <Button
              variant="primary"
              size="sm"
              onClick={() => void doExportSample(exportFormat)}
              title="Export the sample in the chosen format to your disk"
              icon={<Download size={13} />}
            >
              Export
            </Button>
          </div>

          {/* ─── Panels: as many columns as the width allows, so the editor fits one page ─── */}
          <div className="grid gap-3 items-start grid-cols-[repeat(auto-fit,minmax(min(22rem,100%),1fr))]">
          {/* ─── Parameters Panel ────────────────────────────────── */}
          <div className="panel p-3 rounded-lg grid gap-x-6 gap-y-3 items-start grid-cols-[repeat(auto-fit,minmax(16rem,1fr))]">
            <div className="space-y-3">
            {/* Base Note (Sampler) */}
            {instrument.synthType === 'Sampler' && (
              <div className="grid grid-cols-2 gap-4">
                <div>
                  <label className="block font-mono text-text-muted text-xs mb-1">BASE NOTE</label>
                  <div className="flex gap-1">
                    <CustomSelect
                      value={baseNote.replace(/\d/, '')}
                      onChange={(v) => {
                        const oct = baseNote.match(/\d/)?.[0] || '4';
                        updateParam('baseNote', v + oct);
                      }}
                      className="input flex-1"
                      options={NOTE_OPTIONS.map((n) => ({ value: n, label: n }))}
                    />
                    <CustomSelect
                      value={baseNote.match(/\d/)?.[0] || '4'}
                      onChange={(v) => {
                        const note = baseNote.replace(/\d/, '');
                        updateParam('baseNote', note + v);
                      }}
                      className="input w-14"
                      options={OCTAVE_OPTIONS.map((o) => ({ value: String(o), label: String(o) }))}
                    />
                  </div>
                </div>
                <div>
                  <label className="block font-mono text-text-muted text-xs mb-1">
                    {'PLAYBACK: '}<span className="text-accent-primary">{playbackRate.toFixed(2)}x</span>
                  </label>
                  <Knob value={playbackRate} min={0.25} max={4} step={0.01} onChange={(v) => updateParam('playbackRate', v)} size="sm" hideValue />
                </div>
              </div>
            )}

            {/* Reverse */}
            <div className="flex items-center gap-4">
              <label className="flex items-center gap-2 cursor-pointer">
                <Toggle label="Reverse" value={reverse} onChange={(v) => { updateParam('reverse', v); }} size="sm" hideLabel />
                <span className="font-mono text-text-secondary text-xs">REVERSE</span>
              </label>
            </div>
            </div>

            {/* ─── Loop Section ───────────────────────────────────── */}
            <SampleLoopEditor
              loopEnabled={loopEnabled}
              loopStart={loopStart}
              loopEnd={loopEnd}
              loopType={loopType}
              updateParam={updateParam}
              updateParams={updateParams}
              doFindLoop={doFindLoop}
              doSnapLoopToZero={doSnapLoopToZero}
              // shortcut: 8-bit-only formats (MOD family) are taken as word-addressed loops; add a loop-alignment field to FormatConstraints when a format breaks that.
              doFitLoop={() => doFitLoop(!!songLimits && !songLimits.sampleBitDepth.includes(16))}
              doCrossfadeLoop={doCrossfadeLoop}
              autoCrossfadeMs={autoCrossfadeMs}
              disabled={isLoading || !audioBuffer}
            />

            {/* ─── Granular controls ──────────────────────────────── */}
            {isGranular && granular && (
              <div className="space-y-3">
                <h4 className="font-mono text-accent-secondary text-xs font-bold flex items-center gap-2">
                  <Sparkles size={12} />
                  GRANULAR
                </h4>
                <div className="grid grid-cols-3 gap-3">
                  <div>
                    <label className="block font-mono text-text-muted text-[10px] mb-1">
                      {'GRAIN: '}<span className="text-accent-secondary">{granular.grainSize}ms</span>
                    </label>
                    <Knob value={granular.grainSize} min={10} max={500} step={1} onChange={(v) => updateGranular('grainSize', Math.round(v))} size="sm" hideValue />
                  </div>
                  <div>
                    <label className="block font-mono text-text-muted text-[10px] mb-1">
                      {'OVERLAP: '}<span className="text-accent-secondary">{granular.grainOverlap}%</span>
                    </label>
                    <Knob value={granular.grainOverlap} min={0} max={100} step={1} onChange={(v) => updateGranular('grainOverlap', Math.round(v))} size="sm" hideValue />
                  </div>
                  <div>
                    <label className="block font-mono text-text-muted text-[10px] mb-1">
                      {'DENSITY: '}<span className="text-accent-secondary">{granular.density}</span>
                    </label>
                    <Knob value={granular.density} min={1} max={16} step={1} onChange={(v) => updateGranular('density', Math.round(v))} size="sm" hideValue />
                  </div>
                </div>
                <div className="grid grid-cols-3 gap-3">
                  <div>
                    <label className="block font-mono text-text-muted text-[10px] mb-1">
                      {'SCAN: '}<span className="text-accent-secondary">{granular.scanPosition.toFixed(0)}%</span>
                    </label>
                    <Knob value={granular.scanPosition} min={0} max={100} step={0.1} onChange={(v) => updateGranular('scanPosition', v)} size="sm" hideValue />
                  </div>
                  <div>
                    <label className="block font-mono text-text-muted text-[10px] mb-1">
                      {'SPEED: '}<span className="text-accent-secondary">{granular.scanSpeed}%</span>
                    </label>
                    <Knob value={granular.scanSpeed} min={-100} max={100} step={1} onChange={(v) => updateGranular('scanSpeed', Math.round(v))} size="sm" hideValue />
                  </div>
                  <div>
                    <label className="block font-mono text-text-muted text-[10px] mb-1">
                      {'PITCH RND: '}<span className="text-accent-secondary">{granular.randomPitch}%</span>
                    </label>
                    <Knob value={granular.randomPitch} min={0} max={100} step={1} onChange={(v) => updateGranular('randomPitch', Math.round(v))} size="sm" hideValue />
                  </div>
                </div>
                <label className="flex items-center gap-2 cursor-pointer">
                  <Toggle label="Reverse Grains" value={granular.reverse} onChange={(v) => { updateGranular('reverse', v); }} size="sm" hideLabel />
                  <span className="font-mono text-text-secondary text-xs">REVERSE GRAINS</span>
                </label>
              </div>
            )}
          </div>
          {/* ─── Spectrum Filter Panel ───────────────────────────────── */}
          {showSpectrumFilter && (
            <SampleSpectrumFilter
              audioBuffer={audioBuffer}
              selectionStart={selectionStart}
              selectionEnd={selectionEnd}
              onApply={async (buf) => {
                const dataUrl = await bufferToDataUrl(buf);
                handleBufferProcessed({ buffer: buf, dataUrl }, 'Filter');
                setShowSpectrumFilter(false);
              }}
              onClose={() => setShowSpectrumFilter(false)}
            />
          )}

          {/* ─── Stem Separator Panel ────────────────────────────────── */}
          {showStemSeparator && audioBuffer && (
            <StemSeparatorPanel
              audioBuffer={audioBuffer}
              onReplace={handleStemReplace}
              onExtract={handleStemExtract}
              onExtractAll={handleStemExtractAll}
              onClose={() => setShowStemSeparator(false)}
            />
          )}

          {/* ─── UADE Live Params (enhanced-scan instruments only) ──── */}
          {(instrument.uadeChipRam?.sections?.volume != null ||
            instrument.uadeChipRam?.sections?.period != null) && (
            <UADELiveParamsBar instrument={instrument} />
          )}

          {/* ─── UADE Paula Debugger (all UADE instruments) ──────────── */}
          {instrument.uadeChipRam != null && (
            <UADEDebuggerPanel instruments={allInstruments} />
          )}
          </div>

          {/* ─── Help text ───────────────────────────────────────── */}
          <div className="text-[10px] text-text-muted leading-relaxed px-1">
            <span className="text-text-secondary">Drag handles</span>{' start/end \u2022 '}
            <span className="text-text-secondary">Click+drag</span>{' select range \u2022 '}
            <span className="text-text-secondary">Wheel</span>{' zoom \u2022 '}
            <span className="text-text-secondary">Shift+Wheel</span>{' scroll \u2022 '}
            <span className="text-text-secondary">Dbl-click</span>{' select all \u2022 '}
            <span className="text-text-secondary">Ctrl+Z</span>{' undo'}
            {loopEnabled && (
              <>{' \u2022 '}<span className="text-text-secondary">Drag blue handles</span>{' loop'}</>
            )}
            {isGranular && (
              <>{' \u2022 '}<span className="text-text-secondary">Ctrl+Click</span>{' granular pos'}</>
            )}
          </div>
      </>

      {/* ─── Empty state ─────────────────────────────────────────── */}
      {!audioBuffer && (
        <div className="text-center text-text-muted text-sm py-2">
          {instrument.synthType === 'Sampler' && 'Sampler maps the sample to C4 and pitches across the keyboard'}
          {instrument.synthType === 'Player' && 'Player plays the full sample as a one-shot or loop'}
          {instrument.synthType === 'GranularSynth' && 'Granular breaks the sample into tiny grains for texture and pads'}
        </div>
      )}

      {/* ─── AmiResamplerModal ───────────────────────────────────── */}
      <AmiResamplerModal
        isOpen={showResampleModal}
        onClose={() => setShowResampleModal(false)}
        audioBuffer={audioBuffer}
        onBufferProcessed={(r: ProcessedResult) => {
          setShowResampleModal(false);
          handleBufferProcessed(r, 'Ami');
        }}
      />

      {/* ─── MpcResamplerModal ───────────────────────────────────── */}
      <MpcResamplerModal
        isOpen={showMpcResampleModal}
        onClose={() => setShowMpcResampleModal(false)}
        audioBuffer={audioBuffer}
        onBufferProcessed={(r: ProcessedResult) => {
          setShowMpcResampleModal(false);
          handleBufferProcessed(r, 'MPC');
        }}
      />

      <SampleValueDialog
        kind={valueDialog}
        frames={audioBuffer?.length ?? 0}
        sampleRate={audioBuffer?.sampleRate ?? 0}
        onClose={() => setValueDialog(null)}
        onApply={(kind, value) => {
          setValueDialog(null);
          if (kind === 'amplify') void doAmplify(value);
          else if (kind === 'resize') void doResize(value);
          else if (kind === 'insertSilence') void doInsertSilence(value);
          else void doResample(value);
        }}
      />

      <SampleSpeechDialog
        isOpen={showSpeech}
        onClose={() => setShowSpeech(false)}
        onApply={(text, opts, narrator) => { setShowSpeech(false); void doSpeech(text, opts, narrator); }}
        // shortcut: an Audio Sculpture song is told by its AM instruments (every song we have holds some), as UADEEngine does
        defaultEngine={allInstruments.some((i) => i.startrekkerAM?.variant === 'audioSculpture') ? 'narrator' : 'sam'}
      />

      <SampleEchoDialog
        isOpen={showEcho}
        onClose={() => setShowEcho(false)}
        onApply={(delayMs, feedback) => { setShowEcho(false); void doEcho(delayMs, feedback); }}
      />

      <SampleAdditiveDialog
        isOpen={showAdditive}
        onClose={() => setShowAdditive(false)}
        onApply={(opts) => { setShowAdditive(false); void doAdditive(opts); }}
      />

      {openEffect && effectDialog && effectDialog !== 'convolution' && (
        <SampleEffectDialog
          key={effectDialog}
          isOpen
          title={openEffect.label}
          knobs={openEffect.knobs}
          initial={lastEffectValues[effectDialog]}
          onClose={() => { cancelListen(); setEffectDialog(null); }}
          onListen={(values) => void listenScoped(openEffect.label, (buf, scope) => openEffect.run(buf, scope, values, clipboardBuffer))}
          onListenEnd={cancelListen}
          onApply={(values) => {
            lastEffectValues[effectDialog] = values;
            setEffectDialog(null);
            void applyScoped(openEffect.label, (buf, scope) => openEffect.run(buf, scope, values, clipboardBuffer));
          }}
        />
      )}

      <SampleConvolutionDialog
        isOpen={effectDialog === 'convolution'}
        clipboard={clipboardBuffer}
        instruments={allInstruments}
        onClose={() => setEffectDialog(null)}
        onApply={(impulse, opts) => { setEffectDialog(null); void doConvolution(impulse, opts); }}
      />

      <SampleStretchDialog
        isOpen={showStretch}
        onClose={() => setShowStretch(false)}
        onApply={(speed, keepPitch) => { setShowStretch(false); void doStretch(speed, keepPitch); }}
      />

      {/* ─── AudioToMidiModal ─────────────────────────────────────── */}
      <AudioToMidiModal
        isOpen={showAudioToMidiModal}
        onClose={() => setShowAudioToMidiModal(false)}
        audioBuffer={audioBuffer}
        instrument={instrument}
      />

      {/* ─── AmigaPalModal ────────────────────────────────────────── */}
      <AmigaPalModal
        isOpen={showAmigaPal}
        onClose={() => setShowAmigaPal(false)}
        buffer={audioBuffer}
        onApply={(r: ProcessedResult) => {
          setShowAmigaPal(false);
          handleBufferProcessed(r, 'AmigaPal');
        }}
      />

      {/* ─── BeatSyncDialog ────────────────────────────────────────── */}
      <BeatSyncDialog
        isOpen={showBeatSync}
        onClose={() => setShowBeatSync(false)}
        audioBuffer={audioBuffer}
        onApply={async (buf) => {
          setShowBeatSync(false);
          const dataUrl = await bufferToDataUrl(buf);
          handleBufferProcessed({ buffer: buf, dataUrl }, 'BeatSync');
        }}
      />

      {/* ─── Waveform Studio modal ───────────────────────────────── */}
      {showWaveformStudio && (
        <SampleWaveformStudioModal
          audioBuffer={audioBuffer}
          onClose={() => setShowWaveformStudio(false)}
          onCommit={async (buf, label, keepOpen, pitch) => {
            const dataUrl = await bufferToDataUrl(buf);
            handleBufferProcessed({ buffer: buf, dataUrl }, label, STUDIO_LOOP_PARAMS, pitch);
            if (!keepOpen) setShowWaveformStudio(false);
          }}
        />
      )}
    </div>
  );
};

/**
 * RecordButton — mic recording with input device dropdown, live level meter,
 * effects toggle (opens master effects dialog), and proper diagnostics.
 */
const RecordButton: React.FC<{
  instrumentId: number;
  onRecorded: (dataUrl: string, duration: number, buffer: AudioBuffer) => void | Promise<void>;
}> = ({ onRecorded }) => {
  const [recording, setRecording] = useState(false);
  const [connected, setConnected] = useState(false);
  const [withEffects, setWithEffects] = useState(false);
  const [level, setLevel] = useState(0);
  const [elapsed, setElapsed] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [devices, setDevices] = useState<Array<{ deviceId: string; label: string }>>([]);
  const [deviceId, setDeviceId] = useState<string>('');
  const [showDeviceMenu, setShowDeviceMenu] = useState(false);
  const [showMasterFx, setShowMasterFx] = useState(false);
  const timerRef = useRef<number | null>(null);
  const meterRef = useRef<number | null>(null);

  // ── Always-on level meter (helps verify mic before recording) ──────
  useEffect(() => {
    let mounted = true;
    const tick = async () => {
      try {
        const { getAudioInputManager } = await import('@engine/AudioInputManager');
        const mgr = getAudioInputManager();
        if (mounted && mgr.isConnected()) {
          setLevel(mgr.getInputLevel());
        }
      } catch { /* ignore */ }
    };
    const id = window.setInterval(tick, 80);
    return () => { mounted = false; clearInterval(id); };
  }, []);

  // ── Enumerate input devices on mount ────────────────────────────────
  const refreshDevices = useCallback(async () => {
    try {
      const { getAudioInputManager } = await import('@engine/AudioInputManager');
      const mgr = getAudioInputManager();
      const list = await mgr.getInputDevices();
      setDevices(list.map((d) => ({ deviceId: d.deviceId, label: d.label })));
      if (list.length > 0 && !deviceId) {
        setDeviceId(list[0].deviceId);
      }
    } catch (err) {
      console.error('[RecordButton] Failed to enumerate devices:', err);
    }
  }, [deviceId]);

  const ensureConnected = useCallback(async (): Promise<boolean> => {
    try {
      const { getAudioInputManager } = await import('@engine/AudioInputManager');
      const mgr = getAudioInputManager();
      // Resume audio context if suspended (iOS, autoplay policies)
      try {
        const Tone = await import('tone');
        await Tone.start();
        const ctx = Tone.getContext().rawContext as AudioContext;
        if (ctx.state === 'suspended') await ctx.resume();
      } catch { /* ok */ }

      if (!mgr.isConnected() || (deviceId && mgr.getCurrentDeviceId() !== deviceId)) {
        const ok = await mgr.selectDevice(deviceId || undefined);
        if (!ok) {
          setError('Failed to access microphone. Check browser permissions.');
          return false;
        }
        setConnected(true);
        // Refresh device list now that we have permission (so labels show)
        await refreshDevices();
      }
      return true;
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
      return false;
    }
  }, [deviceId, refreshDevices]);

  const handleSelectDevice = useCallback(async (id: string) => {
    setDeviceId(id);
    setShowDeviceMenu(false);
    setError(null);
    try {
      const { getAudioInputManager } = await import('@engine/AudioInputManager');
      const mgr = getAudioInputManager();
      const ok = await mgr.selectDevice(id);
      setConnected(ok);
      if (!ok) setError('Failed to switch device.');
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    }
  }, []);

  const startRecording = useCallback(async () => {
    setError(null);
    const ok = await ensureConnected();
    if (!ok) return;

    const { getAudioInputManager } = await import('@engine/AudioInputManager');
    const mgr = getAudioInputManager();

    if (withEffects) {
      await mgr.enableEffectsRouting();
    }
    mgr.setMonitoring(true);
    try {
      mgr.startRecording(withEffects);
    } catch (err) {
      setError('startRecording failed: ' + (err instanceof Error ? err.message : String(err)));
      return;
    }
    setRecording(true);
    setElapsed(0);
    const start = Date.now();
    timerRef.current = window.setInterval(() => setElapsed((Date.now() - start) / 1000), 100);
    meterRef.current = window.setInterval(() => setLevel(mgr.getInputLevel()), 50);
  }, [withEffects, ensureConnected]);

  const stopRecording = useCallback(async () => {
    if (timerRef.current) { clearInterval(timerRef.current); timerRef.current = null; }
    if (meterRef.current) { clearInterval(meterRef.current); meterRef.current = null; }
    setRecording(false);

    const { getAudioInputManager } = await import('@engine/AudioInputManager');
    const mgr = getAudioInputManager();
    mgr.setMonitoring(false);
    let buffer: AudioBuffer | null = null;
    try {
      buffer = await mgr.stopRecording();
    } catch (err) {
      setError('stopRecording failed: ' + (err instanceof Error ? err.message : String(err)));
    }
    if (mgr.isEffectsRouted()) await mgr.disableEffectsRouting();

    if (!buffer || buffer.length === 0) {
      setError('Recording was empty. Check your input device and mic level.');
      return;
    }

    try {
      const { bufferToDataUrl } = await import('@utils/audio/SampleProcessing');
      const dataUrl = await bufferToDataUrl(buffer);
      await onRecorded(dataUrl, buffer.duration, buffer);
    } catch (err) {
      setError('Encode failed: ' + (err instanceof Error ? err.message : String(err)));
    }
  }, [onRecorded]);

  const toggleDeviceMenu = useCallback(async () => {
    if (!showDeviceMenu) {
      await refreshDevices();
    }
    setShowDeviceMenu(!showDeviceMenu);
  }, [showDeviceMenu, refreshDevices]);

  useEffect(() => {
    return () => {
      if (timerRef.current) clearInterval(timerRef.current);
      if (meterRef.current) clearInterval(meterRef.current);
    };
  }, []);

  return (
    <div className="flex items-center gap-2 relative">
      {/* Record / Stop button */}
      {recording ? (
        <Button
          variant="danger"
          size="sm"
          icon={<CircleDot size={12} />}
          onClick={stopRecording}
          title="Stop recording"
          className="animate-pulse"
        >
          {elapsed.toFixed(1)}s
        </Button>
      ) : (
        <Button
          variant={connected ? 'danger' : 'default'}
          size="sm"
          icon={<Mic size={12} />}
          onClick={startRecording}
          title="Record from microphone"
        >
          Record
        </Button>
      )}

      {/* Live level meter (always visible) */}
      <div
        className="w-14 h-3 bg-dark-bg rounded overflow-hidden border border-dark-border"
        title={`Input level: ${(level * 100).toFixed(0)}%`}
      >
        <div
          className={`h-full transition-all ${level > 0.85 ? 'bg-accent-error' : 'bg-accent-success'}`}
          style={{ width: `${Math.min(100, level * 300)}%` }}
        />
      </div>

      {/* Input device dropdown */}
      <Button
        variant="default"
        size="sm"
        onClick={toggleDeviceMenu}
        title="Select input device"
      >
        <Music size={12} />
        <ChevronDown size={10} />
      </Button>
      {showDeviceMenu && (
        <div className="absolute top-full left-0 mt-1 z-50 bg-dark-bg border border-dark-border rounded shadow-xl min-w-[200px] py-1">
          {devices.length === 0 ? (
            <div className="px-3 py-2 text-[10px] font-mono text-text-muted">
              No input devices found.
              <br />
              Grant mic permission first.
            </div>
          ) : (
            devices.map((d) => (
              <Button variant="default" size="sm"
                key={d.deviceId}
                onClick={() => handleSelectDevice(d.deviceId)}
                className={`w-full text-left px-3 py-1.5 text-[10px] font-mono hover:bg-dark-bgSecondary ${
                  d.deviceId === deviceId ? 'text-accent-highlight' : 'text-text-primary'
                }`}
              >
                {d.label}
              </Button>
            ))
          )}
        </div>
      )}

      {/* Effects: opens master effects dialog and enables effects routing */}
      <Button
        variant={withEffects ? 'primary' : 'default'}
        size="sm"
        icon={<Sparkles size={12} />}
        onClick={() => {
          setWithEffects(true);
          setShowMasterFx(true);
        }}
        title="Configure master effects applied to recording"
      >
        Effects
      </Button>

      {/* Error toast */}
      {error && (
        <div className="absolute top-full left-0 mt-1 z-50 px-2 py-1 bg-accent-error/20 border border-accent-error/50 rounded text-[9px] font-mono text-accent-error max-w-[300px]">
          {error}
          <Button variant="ghost" size="sm" onClick={() => setError(null)} className="ml-2 underline">dismiss</Button>
        </div>
      )}

      {/* Master Effects modal portal */}
      {showMasterFx && (
        <RecordingEffectsDialog onClose={() => setShowMasterFx(false)} />
      )}
    </div>
  );
};

/** Lazy-loaded MasterEffectsModal so we don't pull it into every Sample Editor */
const RecordingEffectsDialog: React.FC<{ onClose: () => void }> = ({ onClose }) => {
  const [Modal, setModal] = useState<React.ComponentType<{ isOpen: boolean; onClose: () => void }> | null>(null);
  useEffect(() => {
    let mounted = true;
    import('@components/effects/MasterEffectsModal').then((m) => {
      if (mounted) setModal(() => m.MasterEffectsModal);
    });
    return () => { mounted = false; };
  }, []);
  if (!Modal) return null;
  return <Modal isOpen={true} onClose={onClose} />;
};

/**
 * SampleWaveformStudioModal — opens the Waveform Studio for a sample.
 *
 * Adapts the sample's AudioBuffer (Float32 -1..+1) to the studio's int
 * array format (0..maxValue). On commit, renders the studio waveform
 * back to a one-cycle AudioBuffer that can be used as a Protracker /
 * AHX / chip-music sample. The cycle gets played back at the sampler's
 * base note as a tonal source.
 *
 * If the sample is empty, opens at default 32 samples × 8-bit (a good
 * Amiga MOD starting point).
 */
const SampleWaveformStudioModal: React.FC<{
  audioBuffer: AudioBuffer | null;
  onClose: () => void;
  onCommit: (buf: AudioBuffer, label: string, keepOpen?: boolean, pitch?: { baseNote: string; detune: number }) => Promise<void>;
}> = ({ audioBuffer, onClose, onCommit }) => {
  // Build initial WavetableData from the existing sample (resampled to one cycle)
  // or default if there's no sample.
  const buildInitial = useCallback((): { id: number; data: number[]; len: number; max: number } => {
    const maxValue = 255; // 8-bit, matches Amiga sample resolution
    const len = 64; // single-cycle default — tweakable in the studio toolbar

    if (audioBuffer && audioBuffer.length > 0) {
      const channel = audioBuffer.getChannelData(0);
      // Resample down to `len` samples by taking every Nth sample (or interp)
      const out: number[] = [];
      const ratio = channel.length / len;
      const mid = maxValue / 2;
      // Find peak for normalization
      let peak = 0;
      for (let i = 0; i < channel.length; i++) {
        const a = Math.abs(channel[i]);
        if (a > peak) peak = a;
      }
      const gain = peak > 0 ? 1 / peak : 1;
      for (let i = 0; i < len; i++) {
        const srcPos = i * ratio;
        const idx = Math.floor(srcPos);
        const frac = srcPos - idx;
        const a = channel[idx] ?? 0;
        const b = channel[Math.min(channel.length - 1, idx + 1)] ?? 0;
        const v = (a + (b - a) * frac) * gain;
        out.push(Math.max(0, Math.min(maxValue, Math.round(v * mid + mid))));
      }
      return { id: 0, data: out, len, max: maxValue };
    }

    // Empty: a sine wave is a friendlier starting point than silence
    const out: number[] = [];
    const mid = maxValue / 2;
    for (let i = 0; i < len; i++) {
      out.push(Math.round(Math.sin((i / len) * Math.PI * 2) * mid + mid));
    }
    return { id: 0, data: out, len, max: maxValue };
  }, [audioBuffer]);

  const [wavetable, setWavetable] = React.useState<{ id: number; data: number[]; len?: number; max?: number }>(buildInitial);
  const [seamless, setSeamless] = React.useState(false);

  // Convert the int array back to a Float32 AudioBuffer at the audio context's
  // sample rate. The cycle is repeated enough times to be a usable sample
  // (the user can loop it in the sample editor for sustain).
  const handleCommit = useCallback(async (keepOpen = false) => {
    const { getDevilboxAudioContext } = await import('@utils/audio-context');
    let ctx: AudioContext;
    try { ctx = getDevilboxAudioContext(); }
    catch { ctx = new AudioContext(); }

    const max = wavetable.max ?? 255;
    const mid = max / 2;
    const drawn = wavetable.data.map((v) => (v - mid) / mid);
    const cycle = seamless ? seamlessCycle(drawn) : drawn;

    // Render N cycles of the waveform so it's a usable note-length sample.
    // 16 cycles at 64-sample length = 1024 samples ≈ 21ms at 44.1kHz which
    // is a perfect tonal source. The sampler will pitch it across notes.
    const cyclesToRender = Math.max(8, Math.ceil(2048 / cycle.length));
    const totalSamples = cycle.length * cyclesToRender;

    const buf = ctx.createBuffer(1, totalSamples, ctx.sampleRate);
    const out = buf.getChannelData(0);
    for (let i = 0; i < totalSamples; i++) {
      out[i] = cycle[i % cycle.length];
    }

    // Fundamental = one cycle per sampleRate/cycle.length Hz; the key plays relative to it.
    await onCommit(buf, 'Waveform Studio', keepOpen, cyclePitch(ctx.sampleRate, cycle.length));
  }, [wavetable, seamless, onCommit]);

  // Live preview: every edit re-renders and writes the sample (same path as
  // Apply and Audition) after a short pause, so held keys play what is drawn.
  // The first render is skipped so opening the studio does not rewrite the sample.
  const commitRef = React.useRef(handleCommit);
  commitRef.current = handleCommit;
  const firstRender = React.useRef(true);
  React.useEffect(() => {
    if (firstRender.current) { firstRender.current = false; return; }
    const t = setTimeout(() => { void commitRef.current(true); }, 150);
    return () => clearTimeout(t);
  }, [wavetable, seamless]);

  return (
    <Modal
      isOpen
      onClose={onClose}
      closeOnEnter={false}
      closeOnBackdropClick={false}
      size="2xl"
      className="flex flex-col"
    >
        <ModalHeader
          title="Waveform Studio — single-cycle sample"
          subtitle="Draw a chip-style waveform. On save, it's rendered as a looped sample for Protracker / AHX / etc."
          onClose={onClose}
        />

        <div className="flex-1 overflow-y-auto p-3">
          <WavetableEditor
            wavetable={wavetable}
            onChange={setWavetable}
            initialLayout="studio"
          />
        </div>

        <div className="flex items-center justify-end gap-2 px-4 py-2 border-t border-dark-border">
          <Toggle label="Render Seamless" value={seamless} onChange={setSeamless} size="sm"
            title="Glide the end of the cycle to its start, so the repeat has no step" />
          <Button variant="default" size="sm" data-ui="button"
            onClick={onClose}
            className="px-3 py-1.5 rounded text-[10px] font-mono uppercase bg-dark-bgSecondary text-text-muted hover:text-text-primary border border-dark-border"
          >
            Cancel
          </Button>
          <Button variant="default" size="sm" data-ui="button"
            onClick={() => handleCommit(true)}
            title="Edits already play live from the keyboard; this writes the current waveform immediately and keeps the studio open"
            className="px-3 py-1.5 rounded text-[10px] font-mono uppercase bg-dark-bgSecondary text-text-primary hover:bg-dark-bgHover border border-dark-border"
          >
            Apply Now
          </Button>
          <Button variant="ghost" size="sm" data-ui="button"
            onClick={() => handleCommit(false)}
            className="px-3 py-1.5 rounded text-[10px] font-mono uppercase bg-accent-highlight/20 text-accent-highlight hover:bg-accent-highlight/30 border border-accent-highlight/50"
          >
            Save as sample
          </Button>
        </div>
    </Modal>
  );
};
