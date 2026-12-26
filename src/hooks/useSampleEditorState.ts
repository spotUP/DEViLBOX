/**
 * useSampleEditorState - Centralized state & logic for SampleEditor
 *
 * Combines view/zoom/scroll, selection, loop, undo/redo, clipboard,
 * and keyboard shortcuts into a single hook.
 */

import { useRef, useState, useCallback, useMemo } from 'react';
import { renderSpeechSample, SAM_SAMPLE_RATE, type SpeechSampleOptions } from '@/engine/sam/renderSpeechSample';
import { renderNarrator } from '@/engine/narrator/narratorRender';
import { useNarratorVoiceStore } from '@/stores/useNarratorVoiceStore';
import type { NarratorConfig } from '@/types/instrument/tonejs';
import { WaveformProcessor } from '../lib/audio/WaveformProcessor';
import { fitLoop, crossfadeFrames, autoCrossfadeMs } from '../lib/audio/loopFit';
import { renderAdditiveSample, ADDITIVE_SAMPLE_RATE, type AdditiveSampleOptions } from '../lib/audio/renderAdditiveSample';
import { stretchKeepPitch } from '../lib/audio/stretchKeepPitch';
import { foldLoop, type LoopRegion } from '../lib/audio/loopTail';
import { reverbSample, convolveSample, delaySample, type ConvolutionOptions, type DelayOptions, type EffectScope, type ReverbOptions } from '../lib/audio/tailEffects';
import { notify } from '../stores/useNotificationStore';
import { useSampleEditorUndo } from './useSampleEditorUndo';
import { sampleLoopToView, viewLoopToSample, LOOP_VIEW_KEYS, type LoopType, type SampleLoopView } from '@/utils/audio/sampleLoopView';
import type { SampleConfig } from '@typedefs/instrument';
import { samplePcm8 } from '@lib/export/chipRamSamplePatch';

/** File formats the sample editor exports. 8SVX and raw are written by OpenMPT's sample writers (WASM). */
export const SAMPLE_EXPORT_FORMATS = [
  { value: 'wav', label: 'WAV', ext: 'wav', mime: 'audio/wav' },
  { value: 'iff8svx', label: 'Amiga IFF 8SVX', ext: '8svx', mime: 'audio/x-8svx' },
  { value: 'raw8', label: 'Raw 8-bit Signed', ext: 'raw', mime: 'application/octet-stream' },
] as const;
export type SampleExportFormat = (typeof SAMPLE_EXPORT_FORMATS)[number]['value'];

// ─── Types ─────────────────────────────────────────────────────────────

/** An effect on the selection or the whole sample. */
export type ScopedEffect = (buffer: AudioBuffer, scope: EffectScope) => AudioBuffer;

/** Repeat Last Effect: kept outside the hook, so it carries over to the next sample. */
let lastEffect: { label: string; effect: ScopedEffect } | null = null;

export type DragTarget = 'loopStart' | 'loopEnd' | 'selection' | null;
export type { LoopType } from '@/utils/audio/sampleLoopView';

export interface SampleEditorParams {
  loopEnabled: boolean;
  loopStart: number;
  loopEnd: number;
  loopType: LoopType;
  baseNote: string;
  playbackRate: number;
  reverse: boolean;
}

export interface SampleEditorState {
  // Audio
  audioBuffer: AudioBuffer | null;
  setAudioBuffer: (buf: AudioBuffer | null) => void;

  // View window (0–1)
  viewStart: number;
  viewEnd: number;
  setView: (start: number, end: number) => void;
  zoomAtPosition: (factor: number, normX: number) => void;
  scrollView: (delta: number) => void;
  showAll: () => void;
  zoomToSelection: () => void;
  
  // Selection (sample indices)
  selectionStart: number;
  selectionEnd: number;
  setSelection: (start: number, end: number) => void;
  clearSelection: () => void;
  selectAll: () => void;
  hasSelection: boolean;
  selectionLength: number;

  // Drag
  dragTarget: DragTarget;
  setDragTarget: (t: DragTarget) => void;
  dragTargetRef: React.MutableRefObject<DragTarget>;

  // Clipboard
  clipboardBuffer: AudioBuffer | null;

  // Undo
  canUndo: boolean;
  canRedo: boolean;
  undoLabel: string | null;
  redoLabel: string | null;
  undoCount: number;
  redoCount: number;

  // Display
  showSpectrum: boolean;
  setShowSpectrum: (v: boolean) => void;
  showEnhancer: boolean;
  setShowEnhancer: (v: boolean) => void;
  showResampleModal: boolean;
  setShowResampleModal: (v: boolean) => void;
  showMpcResampleModal: boolean;
  setShowMpcResampleModal: (v: boolean) => void;
  showAudioToMidiModal: boolean;
  setShowAudioToMidiModal: (v: boolean) => void;
  showBeatSlicer: boolean;
  setShowBeatSlicer: (v: boolean) => void;
  showBeatSync: boolean;
  setShowBeatSync: (v: boolean) => void;
  showAmigaPal: boolean;
  setShowAmigaPal: (v: boolean) => void;
  showSpectrumFilter: boolean;
  setShowSpectrumFilter: (v: boolean) => void;
  showStemSeparator: boolean;
  setShowStemSeparator: (v: boolean) => void;

  // Playback
  isPlaying: boolean;
  setIsPlaying: (v: boolean) => void;
  playbackPosition: number;
  setPlaybackPosition: (v: number) => void;

  // Loading
  isLoading: boolean;
  setIsLoading: (v: boolean) => void;
  error: string | null;
  setError: (e: string | null) => void;

  // Operations (all push undo state)
  doCut: () => Promise<void>;
  doCopy: () => void;
  doPaste: () => Promise<void>;
  doCrop: () => Promise<void>;
  doDelete: () => Promise<void>;
  doSilence: () => Promise<void>;
  doFadeIn: () => Promise<void>;
  doFadeOut: () => Promise<void>;
  doVolumeUp: () => Promise<void>;
  doVolumeDown: () => Promise<void>;
  doReverse: () => Promise<void>;
  doNormalize: () => Promise<void>;
  doDcRemoval: () => Promise<void>;
  doPasteReplace: () => Promise<void>;
  doPasteMix: () => Promise<void>;
  doAmplify: (percent: number) => Promise<void>;
  doResize: (frames: number) => Promise<void>;
  doInsertSilence: (frames: number) => Promise<void>;
  doResample: (rate: number) => Promise<void>;
  /** Change speed: length = 1 / (speedPercent / 100). keepPitch uses the Key Lock stretcher, else a resample. */
  doStretch: (speedPercent: number, keepPitch: boolean) => Promise<void>;
  doSpeech: (text: string, opts: SpeechSampleOptions, narrator?: NarratorConfig) => Promise<void>;
  /** Feedback echo on the selection (or the whole sample); length stays. */
  doEcho: (delayMs: number, feedbackPercent: number) => Promise<void>;
  /**
   * Effects with a tail, on the selection or the whole sample: the tail goes into the loop, reflected for
   * a ping-pong loop, and without a loop the sample grows.
   */
  doReverb: (opts: ReverbOptions) => Promise<void>;
  doConvolution: (impulse: AudioBuffer, opts: ConvolutionOptions) => Promise<void>;
  doDelay: (opts: DelayOptions) => Promise<void>;
  applyScoped: (label: string, effect: ScopedEffect) => Promise<void>;
  /** Live listening: put the effect into the playing sample without committing it. */
  listenScoped: (label: string, effect: ScopedEffect) => Promise<void>;
  /** Take a listened effect back. */
  cancelListen: () => void;
  repeatLastEffect: () => Promise<void>;
  /** Name of the effect Repeat Last Effect would apply, or null. */
  lastEffectLabel: string | null;
  /** Fold the selection (or the whole sample) into a forward loop of half its length. */
  doLoopFold: (crossfade: boolean) => Promise<void>;
  /** Replace the sample with the additive envelope synth's render. */
  doAdditive: (opts: AdditiveSampleOptions) => Promise<void>;
  /** Replace the whole sample with generated mono PCM, with undo (MilkySynth). */
  replaceWithPcm: (pcm: Float32Array, sampleRate: number, label: string, loop?: Partial<SampleLoopView>) => Promise<void>;
  doUndo: () => void;
  doRedo: () => void;
  doExportSample: (format: SampleExportFormat) => Promise<void>;
  doFindLoop: () => void;
  doSnapLoopToZero: () => void;
  /** Move the loop points to the best seam nearby; `even` keeps them on even frames (Amiga word offsets). */
  doFitLoop: (even: boolean) => void;
  /** Blend the audio before the loop start into the loop's tail over `ms` milliseconds (undoable). */
  doCrossfadeLoop: (ms: number) => Promise<void>;
  /** Crossfade length that fits the current loop (short loop, short fade). */
  autoCrossfadeMs: number;

  // Params
  params: SampleEditorParams;
  updateParam: (key: string, value: string | number | boolean | null) => void;
  /** Several keys in one write (separate writes would each spread the same stale sample). */
  updateParams: (updates: Record<string, unknown>) => void;
}

interface UseSampleEditorStateOptions {
  instrumentId: number;
  instrumentParameters: Record<string, unknown> | undefined;
  onPersistBuffer: (buffer: AudioBuffer, label: string, loop?: Partial<SampleLoopView>) => Promise<void>;
  onUpdateParams: (updates: Record<string, unknown>) => void;
  /** The instrument's sample: the loop the editor shows and edits lives here. */
  sample: SampleConfig | undefined;
  /** Write sample fields (loop changes). */
  onUpdateSample: (updates: Partial<SampleConfig>) => void;
}

// ─── Hook ──────────────────────────────────────────────────────────────

export function useSampleEditorState(opts: UseSampleEditorStateOptions): SampleEditorState {
  const { instrumentId, instrumentParameters, onPersistBuffer, onUpdateParams: onUpdateOtherParams, sample, onUpdateSample } = opts;

  // ─── Audio buffer ────────────────────────────────────────────────
  const [audioBuffer, setAudioBuffer] = useState<AudioBuffer | null>(null);

  // ─── Loop: read from and written to the sample, never a copy ────
  const loopView = useMemo(
    () => sampleLoopToView(sample, audioBuffer?.duration, audioBuffer?.sampleRate),
    [sample, audioBuffer],
  );
  /** The parameters with the sample's loop in the editor's 0-1 form. */
  const viewParams = useMemo(
    () => ({ ...(instrumentParameters || {}), ...loopView }) as Record<string, unknown>,
    [instrumentParameters, loopView],
  );
  /** Loop keys go to the sample, everything else to the parameters. */
  const onUpdateParams = useCallback((updates: Record<string, unknown>) => {
    const loopChange: Partial<SampleLoopView> = {};
    const rest: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(updates)) {
      if ((LOOP_VIEW_KEYS as readonly string[]).includes(k)) (loopChange as Record<string, unknown>)[k] = v;
      else rest[k] = v;
    }
    // Without a decoded buffer positions can not convert (total 0), but enable and type still write.
    const fields = viewLoopToSample(loopChange, sample, audioBuffer?.duration ?? 0, audioBuffer?.sampleRate ?? 0);
    if (fields) onUpdateSample(fields);
    if (Object.keys(rest).length) onUpdateOtherParams(rest);
  }, [audioBuffer, sample, onUpdateSample, onUpdateOtherParams]);

  // ─── View window ─────────────────────────────────────────────────
  const [viewStart, setViewStart] = useState(0);
  const [viewEnd, setViewEnd] = useState(1);

  const setView = useCallback((start: number, end: number) => {
    const s = Math.max(0, Math.min(start, 0.9999));
    const e = Math.max(s + 0.0001, Math.min(end, 1));
    setViewStart(s);
    setViewEnd(e);
  }, []);

  const zoomAtPosition = useCallback((factor: number, normX: number) => {
    const currentRange = viewEnd - viewStart;
    const newRange = Math.max(0.001, Math.min(1, currentRange * factor));
    // Center on mouse position
    const viewPos = viewStart + normX * currentRange;
    let newStart = viewPos - normX * newRange;
    let newEnd = newStart + newRange;
    // Clamp
    if (newStart < 0) { newEnd -= newStart; newStart = 0; }
    if (newEnd > 1) { newStart -= (newEnd - 1); newEnd = 1; newStart = Math.max(0, newStart); }
    setView(newStart, newEnd);
  }, [viewStart, viewEnd, setView]);

  const scrollView = useCallback((delta: number) => {
    const range = viewEnd - viewStart;
    const shift = delta * range * 0.25;
    let ns = viewStart + shift;
    let ne = viewEnd + shift;
    if (ns < 0) { ne -= ns; ns = 0; }
    if (ne > 1) { ns -= (ne - 1); ne = 1; ns = Math.max(0, ns); }
    setView(ns, ne);
  }, [viewStart, viewEnd, setView]);

  const showAll = useCallback(() => setView(0, 1), [setView]);

  // ─── Selection ───────────────────────────────────────────────────
  const [selectionStart, setSelectionStart] = useState(-1);
  const [selectionEnd, setSelectionEnd] = useState(-1);
  const hasSelection = selectionStart >= 0 && selectionEnd > selectionStart;
  const selectionLength = hasSelection ? selectionEnd - selectionStart : 0;

  const setSelection = useCallback((start: number, end: number) => {
    setSelectionStart(start);
    setSelectionEnd(end);
  }, []);

  const clearSelection = useCallback(() => { setSelectionStart(-1); setSelectionEnd(-1); }, []);

  const selectAll = useCallback(() => {
    if (!audioBuffer) return;
    setSelection(0, audioBuffer.length);
  }, [audioBuffer, setSelection]);

  const zoomToSelection = useCallback(() => {
    if (!hasSelection || !audioBuffer) return;
    const total = audioBuffer.length;
    const padding = (selectionEnd - selectionStart) * 0.1;
    setView(
      Math.max(0, (selectionStart - padding) / total),
      Math.min(1, (selectionEnd + padding) / total),
    );
  }, [hasSelection, audioBuffer, selectionStart, selectionEnd, setView]);

  // ─── Drag ────────────────────────────────────────────────────────
  const [dragTarget, setDragTarget] = useState<DragTarget>(null);
  const dragTargetRef = useRef<DragTarget>(null);

  // ─── Clipboard ───────────────────────────────────────────────────
  const [clipboardBuffer, setClipboardBuffer] = useState<AudioBuffer | null>(null);

  // ─── Undo/Redo (extracted to useSampleEditorUndo) ─────────────────
  const {
    canUndo, canRedo, undoLabel, redoLabel, undoCount, redoCount,
    pushUndo, doUndo, doRedo,
  } = useSampleEditorUndo({
    audioBuffer, instrumentParameters: viewParams, setAudioBuffer, onPersistBuffer,
  });

  // ─── Display toggles ────────────────────────────────────────────
  const [showSpectrum, setShowSpectrum] = useState(false);
  const [showEnhancer, setShowEnhancer] = useState(false);
  const [showResampleModal, setShowResampleModal] = useState(false);
  const [showMpcResampleModal, setShowMpcResampleModal] = useState(false);
  const [showAudioToMidiModal, setShowAudioToMidiModal] = useState(false);
  const [showBeatSlicer, setShowBeatSlicer] = useState(false);
  const [showBeatSync, setShowBeatSync] = useState(false);
  const [showAmigaPal, setShowAmigaPal] = useState(false);
  const [showSpectrumFilter, setShowSpectrumFilter] = useState(false);
  const [showStemSeparator, setShowStemSeparator] = useState(false);

  // ─── Playback ────────────────────────────────────────────────────
  const [isPlaying, setIsPlaying] = useState(false);
  const [playbackPosition, setPlaybackPosition] = useState(0);

  // ─── Loading ─────────────────────────────────────────────────────
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // ─── Params (derived from instrument parameters) ─────────────────
  const params = useMemo((): SampleEditorParams => {
    const p = instrumentParameters || {};
    return {
      ...loopView,
      baseNote: (p.baseNote as string) ?? 'C4',
      playbackRate: (p.playbackRate as number) ?? 1,
      reverse: (p.reverse as boolean) ?? false,
    };
  }, [instrumentParameters, loopView]);

  const updateParam = useCallback((key: string, value: string | number | boolean | null) => {
    onUpdateParams({ [key]: value });
  }, [onUpdateParams]);

  // ─── Destructive operations (with undo) ──────────────────────────

  const applyOperation = useCallback(async (
    label: string,
    operation: (buffer: AudioBuffer) => AudioBuffer,
  ): Promise<void> => {
    if (!audioBuffer) return;
    pushUndo(label);
    const result = operation(audioBuffer);
    setAudioBuffer(result);
    await onPersistBuffer(result, label);
    notify.success(label);
  }, [audioBuffer, pushUndo, onPersistBuffer]);

  const doCut = useCallback(async () => {
    if (!hasSelection || !audioBuffer) return;
    pushUndo('Cut');
    const { remaining, cut } = WaveformProcessor.cut(audioBuffer, selectionStart, selectionEnd);
    setClipboardBuffer(cut);
    setAudioBuffer(remaining);
    clearSelection();
    await onPersistBuffer(remaining, 'Cut');
    notify.success(`Cut ${selectionLength} samples`);
  }, [hasSelection, audioBuffer, selectionStart, selectionEnd, selectionLength, pushUndo, clearSelection, onPersistBuffer]);

  const doCopy = useCallback(() => {
    if (!hasSelection || !audioBuffer) return;
    const copied = WaveformProcessor.copy(audioBuffer, selectionStart, selectionEnd);
    setClipboardBuffer(copied);
    notify.success(`Copied ${selectionLength} samples`);
  }, [hasSelection, audioBuffer, selectionStart, selectionEnd, selectionLength]);

  const doPaste = useCallback(async () => {
    if (!clipboardBuffer || !audioBuffer) return;
    const pos = hasSelection ? selectionStart : audioBuffer.length;
    await applyOperation('Paste', buf => WaveformProcessor.paste(buf, pos, clipboardBuffer));
  }, [clipboardBuffer, audioBuffer, hasSelection, selectionStart, applyOperation]);

  const doCrop = useCallback(async () => {
    if (!hasSelection || !audioBuffer) return;
    await applyOperation('Crop', buf => WaveformProcessor.crop(buf, selectionStart, selectionEnd));
    clearSelection();
    showAll();
  }, [hasSelection, audioBuffer, selectionStart, selectionEnd, applyOperation, clearSelection, showAll]);

  const doDelete = useCallback(async () => {
    if (!hasSelection || !audioBuffer) return;
    await applyOperation('Delete', buf => WaveformProcessor.deleteRange(buf, selectionStart, selectionEnd));
    clearSelection();
  }, [hasSelection, audioBuffer, selectionStart, selectionEnd, applyOperation, clearSelection]);

  const doSilence = useCallback(async () => {
    if (!hasSelection || !audioBuffer) return;
    await applyOperation('Silence', buf => WaveformProcessor.silence(buf, selectionStart, selectionEnd));
  }, [hasSelection, audioBuffer, selectionStart, selectionEnd, applyOperation]);

  const doFadeIn = useCallback(async () => {
    if (!hasSelection || !audioBuffer) return;
    await applyOperation('Fade In', buf => WaveformProcessor.fadeIn(buf, selectionStart, selectionEnd));
  }, [hasSelection, audioBuffer, selectionStart, selectionEnd, applyOperation]);

  const doFadeOut = useCallback(async () => {
    if (!hasSelection || !audioBuffer) return;
    await applyOperation('Fade Out', buf => WaveformProcessor.fadeOut(buf, selectionStart, selectionEnd));
  }, [hasSelection, audioBuffer, selectionStart, selectionEnd, applyOperation]);

  const doVolumeUp = useCallback(async () => {
    if (!audioBuffer) return;
    if (hasSelection) {
      await applyOperation('Volume +3dB', buf => WaveformProcessor.adjustVolume(buf, selectionStart, selectionEnd, 1.4125));
    } else {
      await applyOperation('Volume +3dB', buf => WaveformProcessor.applyGain(buf, 1.4125));
    }
  }, [audioBuffer, hasSelection, selectionStart, selectionEnd, applyOperation]);

  const doVolumeDown = useCallback(async () => {
    if (!audioBuffer) return;
    if (hasSelection) {
      await applyOperation('Volume -3dB', buf => WaveformProcessor.adjustVolume(buf, selectionStart, selectionEnd, 0.7079));
    } else {
      await applyOperation('Volume -3dB', buf => WaveformProcessor.applyGain(buf, 0.7079));
    }
  }, [audioBuffer, hasSelection, selectionStart, selectionEnd, applyOperation]);

  const doReverse = useCallback(async () => {
    if (!audioBuffer) return;
    if (hasSelection) {
      await applyOperation('Reverse Selection', buf => WaveformProcessor.reverseRange(buf, selectionStart, selectionEnd));
    } else {
      await applyOperation('Reverse', buf => WaveformProcessor.reverse(buf));
    }
  }, [audioBuffer, hasSelection, selectionStart, selectionEnd, applyOperation]);

  const doNormalize = useCallback(async () => {
    if (!audioBuffer) return;
    if (hasSelection) {
      await applyOperation('Normalize Selection', buf => WaveformProcessor.normalizeRange(buf, selectionStart, selectionEnd));
    } else {
      await applyOperation('Normalize', buf => WaveformProcessor.normalize(buf));
    }
  }, [audioBuffer, hasSelection, selectionStart, selectionEnd, applyOperation]);

  const doDcRemoval = useCallback(async () => {
    if (!audioBuffer) return;
    if (hasSelection) {
      await applyOperation('DC Offset Removal', buf => WaveformProcessor.dcOffsetRemoval(buf, selectionStart, selectionEnd));
    } else {
      await applyOperation('DC Offset Removal', buf => WaveformProcessor.dcOffsetRemoval(buf));
    }
  }, [audioBuffer, hasSelection, selectionStart, selectionEnd, applyOperation]);

  const doPasteReplace = useCallback(async () => {
    if (!clipboardBuffer || !audioBuffer) return;
    const pos = hasSelection ? selectionStart : 0;
    await applyOperation('Paste Replace', buf => WaveformProcessor.pasteReplace(buf, pos, clipboardBuffer));
  }, [clipboardBuffer, audioBuffer, hasSelection, selectionStart, applyOperation]);

  const doPasteMix = useCallback(async () => {
    if (!clipboardBuffer || !audioBuffer) return;
    const pos = hasSelection ? selectionStart : 0;
    await applyOperation('Paste Mix', buf => WaveformProcessor.pasteMix(buf, pos, clipboardBuffer));
  }, [clipboardBuffer, audioBuffer, hasSelection, selectionStart, applyOperation]);

  /** Amplify the selection (or the whole sample) by an arbitrary percentage, 100 = unchanged. */
  const doAmplify = useCallback(async (percent: number) => {
    if (!audioBuffer) return;
    const gain = percent / 100;
    await applyOperation(`Amplify ${percent}%`, buf =>
      hasSelection ? WaveformProcessor.adjustVolume(buf, selectionStart, selectionEnd, gain) : WaveformProcessor.applyGain(buf, gain));
  }, [audioBuffer, hasSelection, selectionStart, selectionEnd, applyOperation]);

  const doResize = useCallback(async (frames: number) => {
    await applyOperation('Resize', buf => WaveformProcessor.resize(buf, frames));
    clearSelection();
    showAll();
  }, [applyOperation, clearSelection, showAll]);

  const doInsertSilence = useCallback(async (frames: number) => {
    if (!audioBuffer) return;
    const pos = hasSelection ? selectionStart : audioBuffer.length;
    await applyOperation('Insert Silence', buf => WaveformProcessor.insertSilence(buf, pos, frames));
  }, [audioBuffer, hasSelection, selectionStart, applyOperation]);

  const doResample = useCallback(async (rate: number) => {
    await applyOperation('Resample', buf => WaveformProcessor.resample(buf, rate));
    clearSelection();
    showAll();
  }, [applyOperation, clearSelection, showAll]);

  const doStretch = useCallback(async (speedPercent: number, keepPitch: boolean) => {
    if (!audioBuffer || !(speedPercent > 0)) return;
    const factor = 100 / speedPercent;
    try {
      const result = keepPitch
        ? await stretchKeepPitch(audioBuffer, factor)
        : WaveformProcessor.varispeed(audioBuffer, factor);
      pushUndo('Stretch');
      setAudioBuffer(result);
      // Same 0-1 loop view on the new buffer = loop frames scaled with length.
      await onPersistBuffer(result, 'Stretch', { loopStart: loopView.loopStart, loopEnd: loopView.loopEnd });
      clearSelection();
      showAll();
      notify.success(`Speed ${speedPercent}%${keepPitch ? ', pitch kept' : ''}`);
    } catch (err) {
      notify.error(`Stretch failed: ${err instanceof Error ? err.message : String(err)}`);
    }
  }, [audioBuffer, loopView, pushUndo, setAudioBuffer, onPersistBuffer, clearSelection, showAll]);

  /** Replace the sample with `text` spoken by SAM (Audio Sculpture's "Text to synthesize"). */
  /** Replace the whole sample with generated mono PCM (speech, additive synth). */
  const replaceWithPcm = useCallback(async (pcm: Float32Array, sampleRate: number, label: string, loop?: Partial<SampleLoopView>) => {
    const result = new AudioBuffer({ length: pcm.length, numberOfChannels: 1, sampleRate });
    result.getChannelData(0).set(pcm);
    if (audioBuffer) pushUndo(label);
    setAudioBuffer(result);
    await onPersistBuffer(result, label, loop);
    clearSelection();
    showAll();
  }, [audioBuffer, pushUndo, setAudioBuffer, onPersistBuffer, clearSelection, showAll]);

  const doSpeech = useCallback(async (text: string, opts: SpeechSampleOptions, narrator?: NarratorConfig) => {
    if (narrator) {
      const voice = narrator.voice === 'amiga' ? useNarratorVoiceStore.getState().amigaVoice : null;
      const out = renderNarrator({ ...narrator, text }, voice);
      if (!out) { notify.warning('Nothing to speak'); return; }
      await replaceWithPcm(out.pcm, out.sampleRate, 'Narrator');
      return;
    }
    const pcm = renderSpeechSample(text, opts);
    if (!pcm) { notify.warning('Nothing to speak'); return; }
    await replaceWithPcm(pcm, SAM_SAMPLE_RATE, 'Speech');
  }, [replaceWithPcm]);

  const doAdditive = useCallback(async (opts: AdditiveSampleOptions) => {
    const pcm = renderAdditiveSample(opts);
    if (!pcm) { notify.warning('Every harmonic is at 0'); return; }
    await replaceWithPcm(pcm, ADDITIVE_SAMPLE_RATE, 'Additive Synth',
      opts.seamless ? { loopEnabled: true, loopType: 'forward', loopStart: 0, loopEnd: 1 } : undefined);
  }, [replaceWithPcm]);

  const doEcho = useCallback(async (delayMs: number, feedbackPercent: number) => {
    if (!audioBuffer) return;
    const delay = (delayMs * audioBuffer.sampleRate) / 1000;
    const [start, end] = hasSelection ? [selectionStart, selectionEnd] : [0, audioBuffer.length];
    await applyOperation('Echo', buf => WaveformProcessor.echo(buf, start, end, delay, feedbackPercent / 100));
  }, [audioBuffer, hasSelection, selectionStart, selectionEnd, applyOperation]);

  const scopeOf = useCallback((buf: AudioBuffer): EffectScope => {
    const total = buf.length;
    const [start, end] = hasSelection ? [selectionStart, Math.min(selectionEnd, total)] : [0, total];
    const loop: LoopRegion = {
      start: Math.round(loopView.loopStart * total),
      end: Math.round(loopView.loopEnd * total),
      pingPong: loopView.loopType === 'pingpong',
    };
    return { start, end, loop: loopView.loopEnabled && loop.end - loop.start > 1 ? loop : null };
  }, [hasSelection, selectionStart, selectionEnd, loopView]);

  /** The sample as it was before live listening began, and what the effect works on. Its undo step is already pushed. */
  const listenRef = useRef<{ base: AudioBuffer; scope: EffectScope } | null>(null);
  const [lastEffectLabel, setLastEffectLabel] = useState<string | null>(lastEffect?.label ?? null);

  /** One effect on the selection or the whole sample, following the active loop. Remembered for Repeat Last Effect. */
  const applyScoped = useCallback(async (label: string, effect: ScopedEffect) => {
    if (!audioBuffer) return;
    lastEffect = { label, effect };
    setLastEffectLabel(label);
    const listened = listenRef.current;
    listenRef.current = null;
    if (!listened) { await applyOperation(label, (buf) => effect(buf, scopeOf(buf))); return; }
    const result = effect(listened.base, listened.scope);
    setAudioBuffer(result);
    await onPersistBuffer(result, label);
    notify.success(label);
  }, [audioBuffer, scopeOf, applyOperation, onPersistBuffer]);

  /** Live listening: the effect goes into the playing sample at once; applyScoped keeps it, cancelListen takes it back. */
  const listenScoped = useCallback(async (label: string, effect: ScopedEffect) => {
    if (!audioBuffer) return;
    if (!listenRef.current) {
      pushUndo(label);
      listenRef.current = { base: audioBuffer, scope: scopeOf(audioBuffer) };
    }
    const result = effect(listenRef.current.base, listenRef.current.scope);
    setAudioBuffer(result);
    await onPersistBuffer(result, label);
  }, [audioBuffer, scopeOf, pushUndo, onPersistBuffer]);

  const cancelListen = useCallback(() => {
    if (!listenRef.current) return;
    listenRef.current = null;
    doUndo();
  }, [doUndo]);

  const repeatLastEffect = useCallback(async () => {
    if (lastEffect) await applyScoped(lastEffect.label, lastEffect.effect);
  }, [applyScoped]);

  const doReverb = useCallback((o: ReverbOptions) => applyScoped('Reverb', (buf, scope) => reverbSample(buf, scope, o)), [applyScoped]);
  const doConvolution = useCallback((impulse: AudioBuffer, o: ConvolutionOptions) =>
    applyScoped('Convolution', (buf, scope) => convolveSample(buf, scope, impulse, o)), [applyScoped]);
  const doDelay = useCallback((o: DelayOptions) => applyScoped('Delay', (buf, scope) => delaySample(buf, scope, o)), [applyScoped]);

  const doLoopFold = useCallback(async (crossfade: boolean) => {
    if (!audioBuffer) return;
    const [start, end] = hasSelection ? [selectionStart, Math.min(selectionEnd, audioBuffer.length)] : [0, audioBuffer.length];
    if (end - start < 4) { notify.warning('Loop Fold needs at least 4 frames'); return; }
    const label = crossfade ? 'Loop Fold Cross-fade' : 'Loop Fold';
    pushUndo(label);
    const { buffer, loop } = foldLoop(audioBuffer, start, end, crossfade);
    setAudioBuffer(buffer);
    await onPersistBuffer(buffer, label, {
      loopEnabled: true, loopType: 'forward', loopStart: loop.start / buffer.length, loopEnd: loop.end / buffer.length,
    });
    clearSelection();
    showAll();
    notify.success(label);
  }, [audioBuffer, hasSelection, selectionStart, selectionEnd, pushUndo, onPersistBuffer, clearSelection, showAll]);

  const doExportSample = useCallback(async (format: SampleExportFormat) => {
    if (!audioBuffer) return;
    const fmt = SAMPLE_EXPORT_FORMATS.find((f) => f.value === format) ?? SAMPLE_EXPORT_FORMATS[0];
    try {
      const wavData = await WaveformProcessor.bufferToWav(audioBuffer);
      let data: ArrayBuffer = wavData;
      if (fmt.value !== 'wav') {
        const pcm = samplePcm8({ audioBuffer: wavData } as SampleConfig);
        if (!pcm) throw new Error('could not read the sample PCM');
        const loop = loopView.loopEnabled && loopView.loopType !== 'off'
          ? [Math.round(loopView.loopStart * pcm.length), Math.round(loopView.loopEnd * pcm.length)]
          : [0, 0];
        const { saveSample8 } = await import('@lib/import/wasm/OpenMPTSoundlib');
        const out = await saveSample8(pcm, audioBuffer.sampleRate, fmt.value, loop[0], loop[1]);
        if (!out) throw new Error('the sample writer returned no data');
        data = out;
      }
      const blob = new Blob([data], { type: fmt.mime });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `sample.${fmt.ext}`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      // Revoking at once can cancel the download before the browser reads the blob.
      setTimeout(() => URL.revokeObjectURL(url), 10_000);
      notify.success(`Sample exported as ${fmt.label}`);
    } catch (err) {
      console.error(`[SampleEditor] ${fmt.label} export failed`, err);
      notify.error(`Failed to export ${fmt.label}: ${err instanceof Error ? err.message : String(err)}`);
    }
  }, [audioBuffer, loopView]);

  const doFindLoop = useCallback(() => {
    if (!audioBuffer) return;
    const { start, end } = WaveformProcessor.findBestLoopPoint(audioBuffer);
    const total = audioBuffer.length;
    onUpdateParams({
      loopStart: start / total,
      loopEnd: end / total,
      loopEnabled: true,
      loopType: 'forward',
    });
    notify.success('Auto-loop point found');
  }, [audioBuffer, onUpdateParams]);

  /** Snap loopStart and loopEnd to the nearest zero crossings. Eliminates
   *  click/pop artifacts at the loop seam. */
  const doSnapLoopToZero = useCallback(() => {
    if (!audioBuffer) return;
    const total = audioBuffer.length;
    if (total <= 0) return;
    const currentLoopStart = loopView.loopStart;
    const currentLoopEnd = loopView.loopEnd;
    const startFrame = Math.round(currentLoopStart * total);
    const endFrame = Math.round(currentLoopEnd * total);
    const snappedStart = WaveformProcessor.findNearestZeroCrossing(audioBuffer, startFrame);
    const snappedEnd = WaveformProcessor.findNearestZeroCrossing(audioBuffer, endFrame);
    onUpdateParams({
      loopStart: snappedStart / total,
      loopEnd: Math.max(snappedEnd, snappedStart + 1) / total,
    });
    notify.success('Loop points snapped to zero crossings');
  }, [audioBuffer, loopView, onUpdateParams]);

  const doFitLoop = useCallback((even: boolean) => {
    const total = audioBuffer?.length ?? 0;
    if (!audioBuffer || total < 4) return;
    const fit = fitLoop(audioBuffer.getChannelData(0), Math.round(loopView.loopStart * total), Math.round(loopView.loopEnd * total), { even });
    const fields = viewLoopToSample({ loopStart: fit.start / total, loopEnd: fit.end / total }, sample, audioBuffer.duration, audioBuffer.sampleRate);
    if (!fields) return;
    // The format stores the loop in the sample's own frames; even there too when its rate differs from the buffer's.
    if (even) {
      if (fields.loopStart !== undefined) fields.loopStart &= ~1;
      if (fields.loopEnd !== undefined) fields.loopEnd &= ~1;
    }
    onUpdateSample(fields);
    const step = (e: { jump: number }) => (e.jump * 100).toFixed(1);
    notify.success(`Loop fitted: seam step ${step(fit.before)}% to ${step(fit.after)}%`);
  }, [audioBuffer, loopView, sample, onUpdateSample]);

  const doCrossfadeLoop = useCallback(async (ms: number) => {
    if (!audioBuffer) return;
    const total = audioBuffer.length;
    const start = Math.round(loopView.loopStart * total), end = Math.round(loopView.loopEnd * total);
    const frames = crossfadeFrames(start, end, Math.round((ms / 1000) * audioBuffer.sampleRate));
    if (frames < 1) {
      notify.warning('Crossfade needs audio before the loop start');
      return;
    }
    await applyOperation('Crossfade Loop', buf => WaveformProcessor.crossfadeLoop(buf, start, end, frames));
  }, [audioBuffer, loopView, applyOperation]);

  const autoXfadeMs = audioBuffer
    ? autoCrossfadeMs(Math.round(loopView.loopStart * audioBuffer.length), Math.round(loopView.loopEnd * audioBuffer.length), audioBuffer.sampleRate)
    : 20;

  void instrumentId;

  return {
    audioBuffer, setAudioBuffer,
    viewStart, viewEnd, setView, zoomAtPosition, scrollView, showAll, zoomToSelection,
    selectionStart, selectionEnd, setSelection, clearSelection, selectAll, hasSelection, selectionLength,
    dragTarget, setDragTarget, dragTargetRef,
    clipboardBuffer,
    canUndo, canRedo, undoLabel, redoLabel, undoCount, redoCount,
    showSpectrum, setShowSpectrum,
    showEnhancer, setShowEnhancer,
    showResampleModal, setShowResampleModal,
    showMpcResampleModal, setShowMpcResampleModal,
    showAudioToMidiModal, setShowAudioToMidiModal,
    showBeatSlicer, setShowBeatSlicer,
    showBeatSync, setShowBeatSync,
    showAmigaPal, setShowAmigaPal,
    showSpectrumFilter, setShowSpectrumFilter,
    showStemSeparator, setShowStemSeparator,
    isPlaying, setIsPlaying,
    playbackPosition, setPlaybackPosition,
    isLoading, setIsLoading,
    error, setError,
    doCut, doCopy, doPaste, doCrop, doDelete, doSilence,
    doFadeIn, doFadeOut, doVolumeUp, doVolumeDown,
    doReverse, doNormalize, doDcRemoval,
    doPasteReplace, doPasteMix, doAmplify, doResize, doInsertSilence, doResample, doStretch, doSpeech, doEcho, doAdditive, replaceWithPcm,
    doReverb, doConvolution, doDelay, doLoopFold,
    applyScoped, listenScoped, cancelListen, repeatLastEffect, lastEffectLabel,
    doUndo, doRedo, doExportSample, doFindLoop, doSnapLoopToZero, doFitLoop, doCrossfadeLoop, autoCrossfadeMs: autoXfadeMs,
    params, updateParam, updateParams: onUpdateParams,
  };
}
