import React, { useState, useCallback, useRef, useEffect } from 'react';
import { Sparkles, Zap, Wand2, RefreshCw, Eraser, MoveHorizontal, Hammer, Volume2, Scissors, RotateCcw, Play, Square, Check, Undo2 } from 'lucide-react';
import { 
  applySpectralExciter, 
  applyDenoise, 
  applyPseudoStereo, 
  applyTransientSharpening,
  applyNormalization,
  applyTrimSilence,
  applyReverse,
} from '../../utils/audio/SampleProcessing';
import type { ProcessedResult } from '../../utils/audio/SampleProcessing';
import { previewEnhanceBuffer, type EnhancePreviewStage } from '../../lib/audio/enhancePreview';
import { runNeuralEnhancement } from '../../utils/audio/NeuralEnhancerWorker';
import { Knob } from '../controls/Knob';
import { Button } from '../ui/Button';
import { notify } from '../../stores/useNotificationStore';
import * as Tone from 'tone';

/** What the Sample Editor's waveform shows for the enhancer: the pending result over its original, or the progress. */
export interface EnhanceWaveView {
  buffer: AudioBuffer;
  compare: AudioBuffer | null;
  /** 0-1 of the sample processed so far, while the neural enhancer runs. */
  progress?: number;
  /** Shown over the waveform, e.g. while it is a knob preview rather than a rendered result. */
  label?: string;
}

export interface SampleEnhancerPanelProps {
  audioBuffer: AudioBuffer | null;
  onBufferProcessed: (result: ProcessedResult) => void;
  isLoading: boolean;
  /** Drives the Sample Editor's own waveform (the only waveform view); null = show the sample as it is. */
  onWaveView: (view: EnhanceWaveView | null) => void;
}

export const SampleEnhancerPanel: React.FC<SampleEnhancerPanelProps> = ({
  audioBuffer,
  onBufferProcessed,
  isLoading: parentLoading,
  onWaveView,
}) => {
  const [isProcessing, setIsProcessing] = useState(false);
  const [processStage, setProcessStage] = useState<string>('');
  const [processProgress, setProcessProgress] = useState(0);
  const [beforeBuffer, setBeforeBuffer] = useState<AudioBuffer | null>(null);
  const [afterBuffer, setAfterBuffer] = useState<AudioBuffer | null>(null);
  /** Pending result waiting for user approval */
  const [pendingResult, setPendingResult] = useState<ProcessedResult | null>(null);
  /** Model chunks done (0-1) while the neural enhancer runs; undefined otherwise. */
  const [waveProgress, setWaveProgress] = useState<number | undefined>(undefined);

  // Preview playback
  const previewPlayerRef = useRef<Tone.Player | null>(null);
  const [previewingWhat, setPreviewingWhat] = useState<'before' | 'after' | null>(null);

  const [drive, setDrive] = useState(40);
  const [mix, setMix] = useState(30);
  const [freq, setFreq] = useState(4000);
  const [denoiseThresh, setDenoiseThresh] = useState(-60);
  const [stereoWidth, setStereoWidth] = useState(20);
  const [punchAmount, setPunchAmount] = useState(30);

  // Knob preview: the stage whose knob moved last, re-estimated in JS once per frame and drawn on the editor's waveform.
  const [previewKind, setPreviewKind] = useState<EnhancePreviewStage['kind'] | null>(null);
  const [previewBuffer, setPreviewBuffer] = useState<AudioBuffer | null>(null);
  // A knob move makes an unapplied result stale (rendered with the old settings) and it would hide the estimate: drop it.
  const previewStage = useCallback((kind: EnhancePreviewStage['kind']) => {
    previewPlayerRef.current?.stop();
    setPreviewKind(kind); setPendingResult(null); setAfterBuffer(null); setBeforeBuffer(null);
  }, []);
  const onDrive = useCallback((v: number) => { setDrive(v); previewStage('exciter'); }, [previewStage]);
  const onFreq = useCallback((v: number) => { setFreq(v); previewStage('exciter'); }, [previewStage]);
  const onMix = useCallback((v: number) => { setMix(v); previewStage('exciter'); }, [previewStage]);
  const onThresh = useCallback((v: number) => { setDenoiseThresh(v); previewStage('denoise'); }, [previewStage]);
  const onPunch = useCallback((v: number) => { setPunchAmount(v); previewStage('punch'); }, [previewStage]);
  useEffect(() => {
    if (!previewKind || !audioBuffer) { setPreviewBuffer(null); return; }
    const stage: EnhancePreviewStage = previewKind === 'exciter' ? { kind: 'exciter', drive, mix, frequency: freq }
      : previewKind === 'denoise' ? { kind: 'denoise', threshold: denoiseThresh }
      : { kind: 'punch', amount: punchAmount };
    const id = requestAnimationFrame(() => setPreviewBuffer(previewEnhanceBuffer(audioBuffer, stage)));
    return () => cancelAnimationFrame(id);
  }, [previewKind, audioBuffer, drive, mix, freq, denoiseThresh, punchAmount]);

  const handleProcess = useCallback(async (
    type: 'exciter' | 'denoise' | 'stereo' | 'punch' | 'neural' | 'normalize' | 'trim' | 'reverse'
  ) => {
    if (!audioBuffer) return;
    
    setIsProcessing(true);
    setProcessProgress(0);
    setProcessStage(type === 'neural' ? 'Loading AI model...' : `Applying ${type}...`);
    // Snapshot the current buffer as "before" for overlay comparison
    setBeforeBuffer(audioBuffer);
    setAfterBuffer(null);
    try {
      await new Promise(r => setTimeout(r, 50));
      let result: ProcessedResult;

      if (type !== 'neural') setProcessProgress(0.3);

      switch (type) {
        case 'exciter':
          setProcessStage('Applying spectral exciter...');
          result = await applySpectralExciter(audioBuffer, { drive, mix, frequency: freq });
          break;
        case 'denoise':
          setProcessStage('Removing noise...');
          result = await applyDenoise(audioBuffer, denoiseThresh);
          break;
        case 'stereo':
          setProcessStage('Widening stereo...');
          result = await applyPseudoStereo(audioBuffer, stereoWidth);
          break;
        case 'punch':
          setProcessStage('Sharpening transients...');
          result = await applyTransientSharpening(audioBuffer, punchAmount);
          break;
        case 'neural':
          setProcessStage('Running AI inference...');
          setWaveProgress(0);
          result = await runNeuralEnhancement(audioBuffer, {
            modelType: 'resurrect', strength: 1.0,
            onProgress: (done, total) => { setProcessProgress(done / total); setWaveProgress(done / total); },
          });
          break;
        case 'normalize':
          setProcessStage('Normalizing levels...');
          result = await applyNormalization(audioBuffer);
          break;
        case 'trim':
          setProcessStage('Trimming silence...');
          result = await applyTrimSilence(audioBuffer);
          break;
        case 'reverse':
          setProcessStage('Reversing...');
          result = await applyReverse(audioBuffer);
          break;
        default:
          return;
      }
      
      // Store the result for preview — don't apply yet, let user decide
      setProcessProgress(1.0);
      setProcessStage('Done — preview and apply');
      setAfterBuffer(result.buffer);
      setPendingResult(result);
      notify.success(`${type.toUpperCase()} ready — preview and apply below`);
    } catch (err) {
      console.error('Processing failed:', err);
      notify.error('Processing failed');
    } finally {
      setIsProcessing(false);
      setWaveProgress(undefined);
      setProcessProgress(0);
      setProcessStage('');
    }
  }, [audioBuffer, drive, mix, freq, denoiseThresh, stereoWidth, punchAmount]);

  // ── Preview playback ────────────────────────────────────────────────
  const stopPreview = useCallback(() => {
    if (previewPlayerRef.current) {
      previewPlayerRef.current.stop();
      previewPlayerRef.current.dispose();
      previewPlayerRef.current = null;
    }
    setPreviewingWhat(null);
  }, []);

  const handlePreview = useCallback((which: 'before' | 'after') => {
    // If already playing this one, toggle off
    if (previewPlayerRef.current && previewingWhat === which) {
      stopPreview();
      return;
    }
    // Stop any current preview first
    stopPreview();
    const buf = which === 'before' ? beforeBuffer : afterBuffer;
    if (!buf) return;

    const toneBuffer = new Tone.ToneAudioBuffer(buf);
    const player = new Tone.Player(toneBuffer).toDestination();
    player.onstop = () => {
      setPreviewingWhat(null);
      previewPlayerRef.current = null;
    };
    player.start();
    previewPlayerRef.current = player;
    setPreviewingWhat(which);
  }, [stopPreview, beforeBuffer, afterBuffer, previewingWhat]);

  // Cleanup preview on unmount
  useEffect(() => () => { stopPreview(); }, [stopPreview]);

  // The editor's waveform shows the pending result with the original over it, or the run's progress.
  useEffect(() => {
    if (afterBuffer) onWaveView({ buffer: afterBuffer, compare: beforeBuffer });
    else if (waveProgress !== undefined && beforeBuffer) onWaveView({ buffer: beforeBuffer, compare: null, progress: waveProgress });
    else if (previewBuffer && audioBuffer) onWaveView({ buffer: previewBuffer, compare: audioBuffer, label: 'Preview (estimate)' });
    else onWaveView(null);
  }, [afterBuffer, beforeBuffer, waveProgress, previewBuffer, audioBuffer, onWaveView]);
  useEffect(() => () => onWaveView(null), [onWaveView]);

  // ── Apply / Discard ─────────────────────────────────────────────────
  const handleApply = useCallback(() => {
    if (!pendingResult) return;
    stopPreview();
    onBufferProcessed(pendingResult);
    notify.success('Enhancement applied');
    setPreviewKind(null);
    setPendingResult(null);
    setBeforeBuffer(null);
    setAfterBuffer(null);
  }, [pendingResult, onBufferProcessed, stopPreview]);

  const handleDiscard = useCallback(() => {
    stopPreview();
    setPendingResult(null);
    setAfterBuffer(null);
    setBeforeBuffer(null);
    notify.warning('Enhancement discarded');
  }, [stopPreview]);

  return (
    <div className="bg-dark-bgSecondary border border-dark-border rounded-lg overflow-hidden mb-4">
      {/* Header */}
      <div className="bg-accent-primary/10 border-b border-dark-border px-4 py-2 flex items-center justify-between">
        <h4 className="font-mono text-xs font-bold text-accent-primary flex items-center gap-2">
          <Sparkles size={12} />
          ENHANCEMENT ENGINE
        </h4>
        {isProcessing && (
          <div className="flex items-center gap-2 text-[10px] text-accent-primary">
            <RefreshCw size={10} className="animate-spin" />
            <span className="text-text-secondary">{processStage}</span>
          </div>
        )}
      </div>

      {/* Progress bar */}
      {isProcessing && (
        <div className="px-4 pb-1">
          <div className="h-1.5 bg-dark-bgTertiary rounded-full overflow-hidden">
            <div
              className="h-full bg-accent-primary rounded-full transition-all duration-500 ease-out"
              style={{ width: `${Math.round(processProgress * 100)}%` }}
            />
          </div>
          <div className="flex justify-between text-[9px] font-mono mt-0.5">
            <span className="text-text-muted">{processStage}</span>
            <span className="text-accent-primary">{Math.round(processProgress * 100)}%</span>
          </div>
        </div>
      )}

      {/* Preview / Apply / Discard controls — shown when result is pending */}
      {pendingResult && !isProcessing && (
        <div className="px-4 pt-2 flex items-center gap-2">
          {/* Preview Before */}
          <Button variant="default" size="sm" data-ui="button" aria-pressed={previewingWhat === 'before'}
            onClick={() => handlePreview('before')}
            className={`flex items-center gap-1 px-2 py-1 rounded border text-[10px] font-mono transition-all ${
              previewingWhat === 'before'
                ? 'border-accent-secondary bg-accent-secondary/10 text-accent-secondary'
                : 'border-dark-borderLight bg-dark-bgTertiary text-text-muted hover:text-text-secondary'
            }`}
            title="Preview original"
          >
            {previewingWhat === 'before' ? <Square size={10} /> : <Play size={10} />}
            Before
          </Button>

          {/* Preview After */}
          <Button variant="default" size="sm"
            onClick={() => handlePreview('after')}
            className={`flex items-center gap-1 px-2 py-1 rounded border text-[10px] font-mono transition-all ${
              previewingWhat === 'after'
                ? 'border-accent-success bg-accent-success/10 text-accent-success'
                : 'border-dark-borderLight bg-dark-bgTertiary text-text-muted hover:text-text-secondary'
            }`}
            title="Preview enhanced"
          >
            {previewingWhat === 'after' ? <Square size={10} /> : <Play size={10} />}
            Enhanced
          </Button>

          <div className="flex-1" />

          {/* Discard */}
          <Button variant="ghost" size="sm"
            onClick={handleDiscard}
            className="flex items-center gap-1 px-2 py-1 rounded border border-accent-error/30 bg-accent-error/5 text-accent-error hover:bg-accent-error/20 text-[10px] font-mono transition-all"
            title="Discard — keep original"
          >
            <Undo2 size={10} />
            Discard
          </Button>

          {/* Apply */}
          <Button variant="ghost" size="sm"
            onClick={handleApply}
            className="flex items-center gap-1 px-2.5 py-1 rounded border border-accent-success bg-accent-success/10 text-accent-success hover:bg-accent-success/25 text-[10px] font-mono transition-all"
            title="Apply — replace sample with enhanced version"
          >
            <Check size={10} />
            Apply
          </Button>
        </div>
      )}

      {/* Tier 1: Neural Super-Res — shown first so it's always visible */}
      <div className="px-4 pt-3">
        <div className="flex items-center gap-4 p-3 bg-accent-secondary/5 border border-accent-secondary/20 rounded-lg">
          <div className="flex items-center gap-2 shrink-0">
            <Sparkles size={16} className="text-accent-secondary" />
            <span className="text-[10px] font-bold text-accent-secondary uppercase tracking-wider">Neural 8-bit Upscaler</span>
          </div>
          <p className="text-[10px] text-text-muted leading-snug flex-1 hidden sm:block">
            Deep Learning — hallucinate missing high frequencies &amp; remove 8-bit noise.
          </p>
          <div className="shrink-0">
            <Button variant="ft2" size="sm" onClick={() => handleProcess('neural')} disabled={isProcessing || parentLoading || !!pendingResult} icon={<Sparkles size={12} />}>
              AI Resurrect
            </Button>
          </div>
        </div>
      </div>

      <div className="p-4 grid grid-cols-1 md:grid-cols-3 gap-6">
        {/* Tier 2: Restoration Tools */}
        <div className="space-y-6">
          {/* Exciter */}
          <div className="space-y-3">
            <div className="flex items-center gap-2">
              <Zap size={14} className="text-accent-warning" />
              <span className="text-[10px] font-bold text-text-muted uppercase tracking-wider">Harmonic Exciter</span>
            </div>
            <div className="grid grid-cols-3 gap-2">
              <Knob label="DRIVE" value={drive} min={0} max={100} onChange={onDrive} size="sm" color="var(--color-accent)" />
              <Knob label="FREQ" value={freq} min={2000} max={10000} unit="Hz" onChange={onFreq} size="sm" color="var(--color-accent-secondary)" />
              <Knob label="MIX" value={mix} min={0} max={100} unit="%" onChange={onMix} size="sm" tone="success" />
            </div>
            <Button variant="primary" size="sm" fullWidth onClick={() => handleProcess('exciter')} disabled={isProcessing || parentLoading || !!pendingResult} icon={<Wand2 size={12} />}>
              Apply Exciter
            </Button>
          </div>

          {/* Denoise */}
          <div className="space-y-3 pt-4 border-t border-dark-border/50">
            <div className="flex items-center gap-2">
              <Eraser size={14} className="text-accent-highlight" />
              <span className="text-[10px] font-bold text-text-muted uppercase tracking-wider">Quantization Denoise</span>
            </div>
            <Knob label="THRESH" value={denoiseThresh} min={-100} max={-20} unit="dB" onChange={onThresh} size="sm" color="var(--color-synth-modulation)" />
            <Button variant="default" size="sm" fullWidth onClick={() => handleProcess('denoise')} disabled={isProcessing || parentLoading || !!pendingResult} icon={<Eraser size={12} />}>
              Clean 8-bit Noise
            </Button>
          </div>
        </div>

        {/* Tier 3: Modernizer Tools */}
        <div className="space-y-6">
          {/* Transient Punch */}
          <div className="space-y-3">
            <div className="flex items-center gap-2">
              <Hammer size={14} className="text-accent-warning" />
              <span className="text-[10px] font-bold text-text-muted uppercase tracking-wider">Transient Punch</span>
            </div>
            <Knob label="PUNCH" value={punchAmount} min={0} max={100} onChange={onPunch} size="sm" color="var(--color-accent)" />
            <Button variant="default" size="sm" fullWidth onClick={() => handleProcess('punch')} disabled={isProcessing || parentLoading || !!pendingResult} icon={<Hammer size={12} />}>
              Sharpen Attacks
            </Button>
          </div>

          {/* Pseudo Stereo */}
          <div className="space-y-3 pt-4 border-t border-dark-border/50">
            <div className="flex items-center gap-2">
              <MoveHorizontal size={14} className="text-accent-primary" />
              <span className="text-[10px] font-bold text-text-muted uppercase tracking-wider">Pseudo Stereo</span>
            </div>
            <Knob label="WIDTH" value={stereoWidth} min={0} max={100} onChange={setStereoWidth} size="sm" color="var(--color-synth-pan)" />
            <Button variant="default" size="sm" fullWidth onClick={() => handleProcess('stereo')} disabled={isProcessing || parentLoading || !!pendingResult} icon={<MoveHorizontal size={12} />}>
              Make Stereo
            </Button>
          </div>
        </div>

        {/* Tier 4: Standard Edits */}
        <div className="space-y-6">
          <div className="space-y-3">
            <div className="flex items-center gap-2">
              <Volume2 size={14} className="text-accent-success" />
              <span className="text-[10px] font-bold text-text-muted uppercase tracking-wider">Basic Editing</span>
            </div>
            
            <div className="grid grid-cols-1 gap-2">
              <Button variant="default" size="sm" fullWidth onClick={() => handleProcess('normalize')} disabled={isProcessing || parentLoading || !!pendingResult} icon={<Volume2 size={12} />}>
                Normalize (0dB Peak)
              </Button>
              <Button variant="default" size="sm" fullWidth onClick={() => handleProcess('trim')} disabled={isProcessing || parentLoading || !!pendingResult} icon={<Scissors size={12} />}>
                Trim Silence
              </Button>
              <Button variant="default" size="sm" fullWidth onClick={() => handleProcess('reverse')} disabled={isProcessing || parentLoading || !!pendingResult} icon={<RotateCcw size={12} />}>
                Destructive Reverse
              </Button>
            </div>
          </div>
          
          <div className="p-3 bg-dark-bg border border-dark-border rounded text-[9px] text-text-muted font-mono leading-tight">
            NOTE: These edits permanently modify the sample buffer. Use Normalize after Exciter to avoid clipping.
          </div>
        </div>

        {/* Pro tip */}
        <div className="md:col-span-3 pt-3 border-t border-dark-border">
          <div className="p-2 bg-dark-bg border border-dark-border rounded text-[9px] text-text-muted font-mono leading-tight">
            PRO TIP: Chain these tools! Denoise first, then AI Resurrect, then add Stereo Width.
          </div>
        </div>
      </div>
    </div>
  );
};
