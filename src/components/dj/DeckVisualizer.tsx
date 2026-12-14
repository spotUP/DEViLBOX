/**
 * DeckVisualizer — Audio visualizer with always-on pattern overlay for DJ decks.
 *
 * The pattern display is always composited on top of the active visualizer
 * (like the tracker view), and pointer events pass through to the pattern
 * display for scratch interaction.
 *
 * Navigation buttons (prev / next / random / slideshow) are shown in the
 * top-right corner on hover, replacing the old click-to-cycle behavior.
 */

import React, { useRef, useEffect, useCallback, useState } from 'react';
import { canvasPixelRatio } from '@/lib/canvasPixelRatio';
import {
  Maximize2, Minimize2, ChevronLeft, ChevronRight, Shuffle, Play, Pause,
} from 'lucide-react';
import { DeckPatternDisplay } from './DeckPatternDisplay';
import { useDeckVisualizationData } from '@/hooks/dj/useDeckVisualizationData';
import { useDJStore } from '@/stores/useDJStore';
import { beatCrossed } from '@/engine/dj/DJAutoSync';
import { useVisualizationAnimation } from '@hooks/useVisualizationAnimation';
import {
  VISUALIZER_MODES,
  MODE_LABELS,
  AM_PRESET_MAP,
  isAudioMotionMode,
  createVisualizerState,
  type WebGLVisualizerMode,
  type AudioData,
} from './visualizers/types';
import { AudioMotionVisualizer } from '@/components/visualization/AudioMotionVisualizer';
import {
  createRendererCache,
  destroyRendererCache,
  RENDERERS,
  type RendererCache,
} from './visualizers/renderers';

/**
 * Visualizer-only modes (pattern is always an overlay, not a standalone mode).
 * Filters out 'pattern'. 'none' = blank background (default).
 */
const VIZ_MODES = VISUALIZER_MODES.filter(m => m !== 'pattern');
const SLIDESHOW_INTERVAL_MS = 15_000; // 15s per mode in slideshow

interface DeckVisualizerProps {
  deckId: 'A' | 'B' | 'C';
  resetKey?: number;
}

export const DeckVisualizer: React.FC<DeckVisualizerProps> = ({ deckId, resetKey = 0 }) => {
  const viz = useDeckVisualizationData(deckId);
  // Gate both animation loops on deck playback: 0 CPU when the deck is stopped.
  // Visualizers freeze on the last frame while stopped (acceptable) and the
  // shared hook also fully pauses them when the tab is hidden.
  const isPlaying = useDJStore((s) => s.decks[deckId]?.isPlaying ?? false);

  const [vizIndex, setVizIndex] = useState(0); // index into VIZ_MODES
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [isHovered, setIsHovered] = useState(false);
  const [slideshowActive, setSlideshowActive] = useState(false);

  const containerRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const glRef = useRef<WebGL2RenderingContext | null>(null);
  const cacheRef = useRef<RendererCache | null>(null);
  const stateRef = useRef(createVisualizerState());
  const startTimeRef = useRef(performance.now() / 1000);
  const slideshowTimerRef = useRef<ReturnType<typeof setInterval> | null>(null);

  const mode = VIZ_MODES[vizIndex % VIZ_MODES.length];
  const isAMMode = isAudioMotionMode(mode);
  // Ref so the render loop reads the current mode without restarting the hook.
  const modeRef = useRef(mode);
  modeRef.current = mode;

  // Beat flash state — border glow on each beat. Decay persists across frames
  // in a ref so the gated hook can drive it without a self-restarting effect.
  const [beatFlashOpacity, setBeatFlashOpacity] = useState(0);
  const flashDecayRef = useRef(0);
  const prevBeatIdxRef = useRef<number | null>(null);

  const beatFlashFrame = useCallback((): boolean => {
    const phase = viz.getBeatPhase();
    if (phase) {
      // Flash when the heard position crosses a beat (the beat in progress changed)
      if (beatCrossed(prevBeatIdxRef.current, phase.beatIdx)) {
        flashDecayRef.current = 1.0; // trigger flash
      }
      prevBeatIdxRef.current = phase.beatIdx;
    }
    // Decay the flash
    if (flashDecayRef.current > 0.01) {
      flashDecayRef.current *= 0.88; // exponential decay (~200ms to invisible)
      setBeatFlashOpacity(flashDecayRef.current);
      return true;
    } else if (flashDecayRef.current > 0) {
      flashDecayRef.current = 0;
      setBeatFlashOpacity(0);
    }
    // Idle (no active flash) — still polls for the next beat at reduced rate.
    return false;
  }, [viz]);

  // Beat-flash loop runs only while the deck plays. Clear any lingering glow
  // and reset beat tracking when playback stops.
  useVisualizationAnimation({ onFrame: beatFlashFrame, enabled: isPlaying, fps: 60, follows: 'time' });
  useEffect(() => {
    if (!isPlaying) {
      flashDecayRef.current = 0;
      prevBeatIdxRef.current = null;
      setBeatFlashOpacity(0);
    }
  }, [isPlaying]);

  const beatFlashColor = deckId === 'A' ? '59,130,246' : '249,115,22'; // blue / orange

  // Reset to first viz mode when a new song is dropped
  const prevResetKeyRef = useRef(resetKey);
  useEffect(() => {
    if (resetKey !== prevResetKeyRef.current) {
      prevResetKeyRef.current = resetKey;
      setVizIndex(0);
    }
  }, [resetKey]);

  // ── Navigation callbacks ─────────────────────────────────────────────────

  const goNext = useCallback((e?: React.MouseEvent) => {
    e?.stopPropagation();
    setVizIndex((prev) => (prev + 1) % VIZ_MODES.length);
  }, []);

  const goPrev = useCallback((e?: React.MouseEvent) => {
    e?.stopPropagation();
    setVizIndex((prev) => (prev - 1 + VIZ_MODES.length) % VIZ_MODES.length);
  }, []);

  const goRandom = useCallback((e?: React.MouseEvent) => {
    e?.stopPropagation();
    setVizIndex((prev) => {
      let next: number;
      do { next = Math.floor(Math.random() * VIZ_MODES.length); } while (next === prev && VIZ_MODES.length > 1);
      return next;
    });
  }, []);

  const toggleSlideshow = useCallback((e?: React.MouseEvent) => {
    e?.stopPropagation();
    setSlideshowActive((prev) => !prev);
  }, []);

  // Slideshow timer
  useEffect(() => {
    if (slideshowActive) {
      slideshowTimerRef.current = setInterval(() => {
        setVizIndex((prev) => {
          let next: number;
          do { next = Math.floor(Math.random() * VIZ_MODES.length); } while (next === prev && VIZ_MODES.length > 1);
          return next;
        });
      }, SLIDESHOW_INTERVAL_MS);
    }
    return () => {
      if (slideshowTimerRef.current) {
        clearInterval(slideshowTimerRef.current);
        slideshowTimerRef.current = null;
      }
    };
  }, [slideshowActive]);

  // Fullscreen toggle
  const toggleFullscreen = useCallback(async (e: React.MouseEvent) => {
    e.stopPropagation();
    if (!containerRef.current) return;
    if (document.fullscreenElement) {
      await document.exitFullscreen();
    } else {
      await containerRef.current.requestFullscreen();
    }
  }, []);

  useEffect(() => {
    const onFSChange = () => setIsFullscreen(!!document.fullscreenElement);
    document.addEventListener('fullscreenchange', onFSChange);
    return () => document.removeEventListener('fullscreenchange', onFSChange);
  }, []);

  // ── WebGL render loop ────────────────────────────────────────────────────

  // Init the WebGL context once (reused across mode changes). The animation
  // loop itself is driven by the shared gated hook below so it fully stops
  // (0 CPU) when the deck is stopped or the tab is hidden.
  useEffect(() => {
    if (isAMMode) return;
    const canvas = canvasRef.current;
    if (!canvas) return;
    if (!glRef.current) {
      const gl = canvas.getContext('webgl2', {
        alpha: false,
        antialias: false,
        depth: false,
        stencil: false,
        powerPreference: 'high-performance',
      });
      if (!gl) {
        console.warn('[DeckVisualizer] WebGL2 not available');
        return;
      }
      gl.getExtension('EXT_color_buffer_float');
      glRef.current = gl;
      cacheRef.current = createRendererCache(gl);
    }
  }, [isAMMode]);

  // Render one WebGL frame. Returns true when there was audio activity so the
  // hook can drop to half-rate while idle. AudioMotion modes render via the
  // <AudioMotionVisualizer> overlay, so this no-ops for them.
  const renderFrame = useCallback((): boolean => {
    if (isAMMode) return false;
    const canvas = canvasRef.current;
    const gl = glRef.current;
    const cache = cacheRef.current;
    const container = containerRef.current;
    if (!canvas || !gl || !cache || !container) return false;

    const dpr = Math.min(canvasPixelRatio(), 2);
    const w = container.clientWidth;
    const h = container.clientHeight;
    const drawW = Math.round(w * dpr);
    const drawH = Math.round(h * dpr);
    if (canvas.width !== drawW || canvas.height !== drawH) {
      canvas.width = drawW;
      canvas.height = drawH;
      canvas.style.width = `${w}px`;
      canvas.style.height = `${h}px`;
    }
    gl.viewport(0, 0, drawW, drawH);
    const audio = buildAudioData(viz.getWaveform, viz.getFFT);
    const time = performance.now() / 1000 - startTimeRef.current;
    const renderer = RENDERERS[modeRef.current as WebGLVisualizerMode];
    if (renderer) {
      renderer(cache, audio, stateRef.current, time, drawW, drawH);
    } else {
      gl.clearColor(0, 0, 0, 1);
      gl.clear(gl.COLOR_BUFFER_BIT);
    }
    return audio.rms > 0.0001;
  }, [isAMMode, viz]);

  // Static render: repaint once when the mode changes while stopped so the
  // frozen background reflects the current visualizer choice.
  useEffect(() => { renderFrame(); }, [renderFrame, mode]);

  useVisualizationAnimation({ onFrame: renderFrame, enabled: isPlaying && !isAMMode, fps: 60 });

  // Cleanup WebGL on unmount
  useEffect(() => {
    return () => {
      if (cacheRef.current) {
        destroyRendererCache(cacheRef.current);
        cacheRef.current = null;
      }
      glRef.current = null;
    };
  }, []);

  const modeLabel = MODE_LABELS[mode];

  return (
    <div
      ref={containerRef}
      className="relative w-full h-full bg-dark-bg border border-dark-border rounded-sm overflow-hidden select-none"
      onMouseEnter={() => setIsHovered(true)}
      onMouseLeave={() => setIsHovered(false)}
    >
      {/* audioMotion analyzer */}
      {isAMMode && (
        <div className="absolute inset-0 w-full h-full">
          <AudioMotionVisualizer
            preset={AM_PRESET_MAP[mode] ?? 'ledBars'}
            audioSource={deckId === 'A' ? 'deckA' : 'deckB'}
          />
        </div>
      )}

      {/* WebGL canvas */}
      <canvas
        ref={canvasRef}
        className="absolute inset-0 w-full h-full"
        style={{ display: isAMMode ? 'none' : 'block' }}
      />

      {/* Pattern overlay — always visible, semi-transparent over the visualizer */}
      <div className="absolute inset-0" style={{ opacity: 0.55 }}>
        <DeckPatternDisplay deckId={deckId} />
      </div>

      {/* Beat flash border glow */}
      {beatFlashOpacity > 0.01 && (
        <div
          className="absolute inset-0 pointer-events-none rounded-sm"
          style={{
            boxShadow: `inset 0 0 12px 2px rgba(${beatFlashColor},${beatFlashOpacity * 0.6})`,
            border: `1px solid rgba(${beatFlashColor},${beatFlashOpacity * 0.4})`,
          }}
        />
      )}

      {/* Mode label — bottom-right */}
      <div
        className="absolute bottom-1 right-1 text-[9px] font-mono uppercase tracking-wider pointer-events-none"
        style={{ opacity: isFullscreen ? 0.7 : 0.4, color: 'var(--color-text-muted)' }}
      >
        {modeLabel}
        {slideshowActive && ' (slideshow)'}
      </div>

      {/* Navigation buttons — top-right, visible on hover */}
      {(isHovered || isFullscreen) && (
        <div className="absolute top-1 right-1 flex gap-0.5 z-10">
          <button data-ui="button"
            className="p-0.5 rounded bg-dark-bg/50 hover:bg-dark-bg/80 text-text-secondary hover:text-text-primary/90 transition-colors"
            onClick={goPrev}
            title="Previous visualizer"
          >
            <ChevronLeft size={12} />
          </button>
          <button data-ui="button"
            className="p-0.5 rounded bg-dark-bg/50 hover:bg-dark-bg/80 text-text-secondary hover:text-text-primary/90 transition-colors"
            onClick={goNext}
            title="Next visualizer"
          >
            <ChevronRight size={12} />
          </button>
          <button data-ui="button"
            className="p-0.5 rounded bg-dark-bg/50 hover:bg-dark-bg/80 text-text-secondary hover:text-text-primary/90 transition-colors"
            onClick={goRandom}
            title="Random visualizer"
          >
            <Shuffle size={12} />
          </button>
          <button data-ui="button" aria-pressed={slideshowActive}
            className={`p-0.5 rounded transition-colors ${
              slideshowActive
                ? 'bg-accent-primary/20 text-accent-primary hover:bg-accent-primary/30'
                : 'bg-dark-bg/50 hover:bg-dark-bg/80 text-text-secondary hover:text-text-primary/90'
            }`}
            onClick={toggleSlideshow}
            title={slideshowActive ? 'Stop slideshow' : 'Random slideshow (15s)'}
          >
            {slideshowActive ? <Pause size={12} /> : <Play size={12} />}
          </button>
          <button data-ui="button"
            className="p-0.5 rounded bg-dark-bg/50 hover:bg-dark-bg/80 text-text-secondary hover:text-text-primary/90 transition-colors"
            onClick={toggleFullscreen}
            title={isFullscreen ? 'Exit fullscreen' : 'Fullscreen'}
          >
            {isFullscreen ? <Minimize2 size={12} /> : <Maximize2 size={12} />}
          </button>
        </div>
      )}
    </div>
  );
};

// ── Audio data extraction ────────────────────────────────────────────────────

const EMPTY_WAVE = new Float32Array(256);
const EMPTY_FFT = new Float32Array(1024);
const EMPTY_AUDIO: AudioData = {
  waveform: EMPTY_WAVE,
  fft: EMPTY_FFT,
  rms: 0,
  peak: 0,
  bassEnergy: 0,
  midEnergy: 0,
  highEnergy: 0,
};

function buildAudioData(
  getWaveform: () => Float32Array | null,
  getFFT: () => Float32Array | null,
): AudioData {
  const waveform = getWaveform();
  const fft = getFFT();
  if (!waveform || !fft) return EMPTY_AUDIO;

  // RMS from waveform
  let sumSq = 0;
  let peak = 0;
  for (let i = 0; i < waveform.length; i++) {
    const v = waveform[i];
    sumSq += v * v;
    const abs = Math.abs(v);
    if (abs > peak) peak = abs;
  }
  const rms = Math.sqrt(sumSq / waveform.length);

  // Energy bands from FFT (normalized from dB)
  const normalize = (db: number) => Math.max(0, (db + 100) / 100);
  let bassSum = 0, midSum = 0, highSum = 0;
  const bassEnd = 10;
  const midEnd = 100;
  for (let i = 0; i < fft.length; i++) {
    const v = normalize(fft[i]);
    if (i < bassEnd) bassSum += v;
    else if (i < midEnd) midSum += v;
    else highSum += v;
  }

  return {
    waveform,
    fft,
    rms,
    peak,
    bassEnergy: bassSum / bassEnd,
    midEnergy: midSum / (midEnd - bassEnd),
    highEnergy: highSum / (fft.length - midEnd),
  };
}
