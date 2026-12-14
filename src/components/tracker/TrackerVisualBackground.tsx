/**
 * TrackerVisualBackground — Audio-reactive visuals behind the pattern editor.
 *
 * Reuses the DJ view's 6 WebGL renderers (spectrum, radial, terrain, plasma,
 * starfield, particles) plus 2 audioMotion-analyzer presets, all rendered at
 * reduced opacity so pattern text remains readable.
 * Connects to ToneEngine analysers on mount and tears down on unmount.
 */

import React, { useRef, useEffect, useCallback } from 'react';
import { canvasPixelRatio } from '@/lib/canvasPixelRatio';
import { useCanvasPixelRatio } from '@hooks/useCanvasPixelRatio';
import { useSettingsStore } from '@stores/useSettingsStore';
import { useTransportStore } from '@stores';
import { useVisualizationAnimation } from '@hooks/useVisualizationAnimation';
import { getToneEngine } from '@engine/ToneEngine';
import {
  VISUALIZER_MODES,
  MODE_LABELS,
  createVisualizerState,
  type AudioData,
  type WebGLVisualizerMode,
} from '@/components/dj/visualizers/types';
import {
  createRendererCache,
  destroyRendererCache,
  RENDERERS,
  type RendererCache,
} from '@/components/dj/visualizers/renderers';
import { AudioMotionVisualizer } from '@/components/visualization/AudioMotionVisualizer';

// Background mode = WebGL mode name or audioMotion preset key
type BgMode =
  | { type: 'webgl'; mode: WebGLVisualizerMode }
  | { type: 'am'; preset: string; label: string };

export const BG_MODES: BgMode[] = [
  // WebGL modes (skip 'pattern' and audioMotion)
  ...VISUALIZER_MODES
    .filter((m): m is WebGLVisualizerMode =>
      m !== 'pattern' && !m.startsWith('am'))
    .map((mode) => ({ type: 'webgl' as const, mode })),
  // audioMotion presets (no radial modes)
  { type: 'am', preset: 'ledBars',         label: 'LED BARS' },
  { type: 'am', preset: 'smoothBars',      label: 'SMOOTH BARS' },
  { type: 'am', preset: 'mirrorBars',      label: 'MIRROR BARS' },
  { type: 'am', preset: 'graphLine',       label: 'GRAPH LINE' },
  { type: 'am', preset: 'dualStereo',      label: 'DUAL STEREO' },
  { type: 'am', preset: 'lumiBars',        label: 'LUMI BARS' },
  { type: 'am', preset: 'alphaBars',       label: 'GHOST BARS' },
  { type: 'am', preset: 'outlineBars',     label: 'OUTLINE' },
  { type: 'am', preset: 'dualVertical',    label: 'DUAL VERTICAL' },
  { type: 'am', preset: 'dualOverlay',     label: 'DUAL OVERLAY' },
  { type: 'am', preset: 'barkSpectrum',    label: 'BARK' },
  { type: 'am', preset: 'melGraph',        label: 'MEL GRAPH' },
  { type: 'am', preset: 'noteLabels',      label: 'NOTE LABELS' },
  { type: 'am', preset: 'mirrorReflex',    label: 'MIRROR REFLEX' },
  { type: 'am', preset: 'linearBars',      label: 'LINEAR' },
  { type: 'am', preset: 'aWeighted',       label: 'A-WEIGHTED' },
  { type: 'am', preset: 'lumiMirror',      label: 'LUMI MIRROR' },
];

export function getBgModeLabel(bg: BgMode): string {
  if (bg.type === 'am') return bg.label;
  return MODE_LABELS[bg.mode] ?? bg.mode;
}

const EMPTY_WAVE = new Float32Array(256);
const EMPTY_FFT = new Float32Array(1024);
const EMPTY_AUDIO: AudioData = {
  waveform: EMPTY_WAVE, fft: EMPTY_FFT,
  rms: 0, peak: 0, bassEnergy: 0, midEnergy: 0, highEnergy: 0,
};

/** This visualizer's hold on the master analysers (ToneEngine counts holders). */
const ANALYSER_OWNER = 'TrackerVisualBackground';

function getTrackerAudioData(): AudioData {
  try {
    const engine = getToneEngine();
    // Held under this module's owner token, released on unmount; other
    // visualizers hold their own (ToneEngine counts holders).
    engine.enableAnalysers(ANALYSER_OWNER);
    const waveform = engine.getWaveform();
    const fft = engine.getFFT();

    let sumSq = 0;
    let peak = 0;
    for (let i = 0; i < waveform.length; i++) {
      const v = waveform[i];
      sumSq += v * v;
      const abs = Math.abs(v);
      if (abs > peak) peak = abs;
    }
    const rms = Math.sqrt(sumSq / waveform.length);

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
  } catch {
    return EMPTY_AUDIO;
  }
}

interface TrackerVisualBackgroundProps {
  width: number;
  height: number;
}

export const TrackerVisualBackground: React.FC<TrackerVisualBackgroundProps> = React.memo(({ width, height }) => {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const glRef = useRef<WebGL2RenderingContext | null>(null);
  const cacheRef = useRef<RendererCache | null>(null);
  const stateRef = useRef(createVisualizerState());
  const startTimeRef = useRef(performance.now() / 1000);

  const modeIndex = useSettingsStore((s) => s.trackerVisualMode);
  const isPlaying = useTransportStore((s) => s.isPlaying);

  const currentBg = BG_MODES[modeIndex % BG_MODES.length];
  const isAMMode = currentBg.type === 'am';

  // Use ref so RAF loop always reads current mode without restarting the effect
  const modeRef = useRef(currentBg);
  modeRef.current = currentBg;

  // WebGL init + canvas sizing — restarts only when canvas size changes.
  // The animation loop itself is driven by the shared gated hook below so it
  // fully stops (0 CPU) when playback is stopped or the tab is hidden.
  const pixelRatio = useCanvasPixelRatio(); // re-size on a look switch
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || width === 0 || height === 0) return;

    // Init WebGL context (reuse across mode changes)
    if (!glRef.current) {
      const gl = canvas.getContext('webgl2', {
        alpha: true,
        antialias: false,
        depth: false,
        stencil: false,
        powerPreference: 'high-performance',
        premultipliedAlpha: false,
      });
      if (!gl) return;
      gl.getExtension('EXT_color_buffer_float');
      glRef.current = gl;
      cacheRef.current = createRendererCache(gl);
    }

    const dpr = Math.min(canvasPixelRatio(), 2);
    const drawW = Math.round(width * dpr);
    const drawH = Math.round(height * dpr);

    // Set canvas size once (only changes when width/height props change)
    if (canvas.width !== drawW || canvas.height !== drawH) {
      canvas.width = drawW;
      canvas.height = drawH;
    }

    return () => {
      // Disconnect analysers when size effect re-runs / unmounts
      try { getToneEngine().disableAnalysers(ANALYSER_OWNER); } catch { /* ignore */ }
    };
  }, [width, height, pixelRatio]);

  // Render one WebGL frame. Returns true when there was audio activity so the
  // hook can drop to half-rate while idle. AudioMotion modes render via the
  // <AudioMotionVisualizer> overlay, so this no-ops for them.
  const onFrame = useCallback((): boolean => {
    const gl = glRef.current;
    const cache = cacheRef.current;
    if (!gl || !cache) return false;

    const bg = modeRef.current;
    if (bg.type !== 'webgl') return false;

    const dpr = Math.min(canvasPixelRatio(), 2);
    const drawW = Math.round(width * dpr);
    const drawH = Math.round(height * dpr);
    gl.viewport(0, 0, drawW, drawH);

    const audio = getTrackerAudioData();
    const time = performance.now() / 1000 - startTimeRef.current;

    const renderer = RENDERERS[bg.mode];
    if (renderer) {
      renderer(cache, audio, stateRef.current, time, drawW, drawH);
    }
    return audio.rms > 0.0001;
  }, [width, height]);

  useVisualizationAnimation({
    onFrame,
    enabled: isPlaying && !isAMMode && width > 0 && height > 0,
    fps: 60,
    follows: 'time',
  });

  // Cleanup WebGL on unmount
  useEffect(() => {
    return () => {
      if (cacheRef.current) {
        destroyRendererCache(cacheRef.current);
        cacheRef.current = null;
        glRef.current = null;
      }
    };
  }, []);

  return (
    <>
      {/* WebGL canvas — hidden when audioMotion mode is active */}
      <canvas
        ref={canvasRef}
        style={{
          position: 'absolute',
          inset: 0,
          width,
          height,
          zIndex: 0,
          pointerEvents: 'none',
          opacity: 0.45,
          display: isAMMode ? 'none' : 'block',
        }}
      />
      {/* audioMotion overlay — shown only for AM modes */}
      {isAMMode && (
        <div
          style={{
            position: 'absolute',
            inset: 0,
            width,
            height,
            zIndex: 0,
            pointerEvents: 'none',
            opacity: 0.45,
          }}
        >
          <AudioMotionVisualizer
            preset={currentBg.type === 'am' ? currentBg.preset : 'ledBars'}
            audioSource="master"
          />
        </div>
      )}
    </>
  );
});

TrackerVisualBackground.displayName = 'TrackerVisualBackground';
