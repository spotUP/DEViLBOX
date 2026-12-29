/**
 * ChannelVUMeters - Canvas-based LED-style segmented VU meters
 * Bars extend UP from edit bar with sectioned segments
 * Green → Yellow → Red gradient from bottom to top
 *
 * PERFORMANCE: Single <canvas> element replaces 104+ DOM nodes.
 * All rendering is done via Canvas 2D — zero per-frame DOM mutations,
 * no forced reflows, no style recalculations.
 */

import { resolveColor } from '@components/ui/controlColor';
import { canvasPixelRatio } from '@/lib/canvasPixelRatio';
import { useCanvasPixelRatio } from '@hooks/useCanvasPixelRatio';
import React, { useCallback, useEffect, useLayoutEffect, useRef, memo } from 'react';
import { useVisualizationAnimation } from '@hooks/useVisualizationAnimation';
import { useTrackerStore, useSettingsStore } from '@stores';
import { useShallow } from 'zustand/react/shallow';
import { getToneEngine } from '@engine/ToneEngine';
import { useTransportStore } from '@stores/useTransportStore';
import { useThemeStore } from '@stores/useThemeStore';
import { vuMeterLookScale } from '@stores/formatTheme';
import { liveScopeFrame } from '@stores/useOscilloscopeStore';
import { channelMeterTarget, meterKilledByStop } from './waveformVuLevel';

// VU meter timing constants - ProTracker style
const DECAY_RATE = 0.92;       // per-frame decay at 60fps reference rate
const REFERENCE_FRAME_MS = 1000 / 60; // 16.667ms — normalizes decay across frame rates
const SWING_RANGE = 50;        // wider horizontal travel
const SWING_FREQ = 0.0025;     // radians per ms (~2.5s full cycle)
const SWING_PHASE_STEP = 0.45; // radians between adjacent channels
const NUM_SEGMENTS = 26;
const SEGMENT_GAP = 4;
const SEGMENT_HEIGHT = 4;
const METER_WIDTH = 28;
const LINE_NUMBER_WIDTH = 40;

// Segment colors
const COLOR_GREEN = 'var(--color-success)';
const COLOR_YELLOW = 'var(--color-warning)';
const COLOR_RED = 'var(--color-error)';

/** Parse a CSS color string to [r,g,b]. Supports #hex, rgb(), rgba(). */
function parseColor(s: string): [number, number, number] {
  const m = s.match(/^rgba?\(\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)/);
  if (m) return [+m[1], +m[2], +m[3]];
  const hex = s.replace('#', '');
  if (hex.length >= 6) return [parseInt(hex.slice(0, 2), 16), parseInt(hex.slice(2, 4), 16), parseInt(hex.slice(4, 6), 16)];
  return [34, 197, 94]; // fallback green
}

/**
 * The strip of the overlay the meters can reach, in CSS px of the overlay: the canvas is only that large, so each frame
 * clears and hands the compositor the meters' band instead of the whole pattern area (a third of each frame's
 * compositing on a machine that draws on the CPU). Null: the whole area ('fill' style reaches the top edge).
 */
export function vuMeterBand(
  editRow: { top: number; bottom: number },
  meterScale: number,
  mirror: boolean,
  style: string,
): { top: number; height: number } | null {
  if (style === 'fill') return null;
  const reach = ((NUM_SEGMENTS - 1) * (SEGMENT_HEIGHT + SEGMENT_GAP) + SEGMENT_HEIGHT) * meterScale;
  // Whole px, one spare each side: the segments are drawn at rounded positions, which must not move.
  const top = Math.max(0, Math.floor(editRow.top - reach) - 1);
  const bottom = Math.ceil(mirror ? editRow.bottom + reach : editRow.top) + 1;
  return { top, height: Math.max(1, bottom - top) };
}

interface MeterState {
  level: number;
}

/**
 * A meter source other than the tracker's engine: each channel's waveform
 * (-1..1) at the time the listener hears it, and whether the source plays.
 * A DJ deck feeds its channel scopes (DeckEngine.getChannelWaveforms: the
 * rendered scope track of a rendered module, the replayer's analysers live).
 */
export type ChannelMeterFeed = () => { playing: boolean; waveforms: ArrayLike<number>[] };

interface ChannelVUMetersProps {
  channelOffsets?: number[];
  channelWidths?: number[];
  /** Meter centre per channel in px from the channel's left edge (format editors: a glyph-free span); default the channel's middle. */
  meterCenters?: number[];
  scrollLeft?: number;
  /** Edit bar edges in CSS px of this overlay (editRowBand): meters rise from `top`, the mirror falls from `bottom`. */
  editRowBand?: { top: number; bottom: number };
  /** Channels drawn. A format editor (GoatTracker) owns its channels; the tracker pattern is a blank. */
  channelCount?: number;
  /** Meter this source instead of the tracker's engine (a DJ deck). */
  feed?: ChannelMeterFeed;
  /**
   * Engine channel of this overlay's first column. A view that draws one
   * canvas per channel (MusicLine) passes the column's channel, so each
   * meter reads its own engine channel instead of channel 0.
   */
  channelIndexOffset?: number;
  /**
   * Scale the pattern text is drawn at (fit all channels). The offsets and
   * widths are already in px at that scale; the row-number gutter they start
   * after and the meter's own size shrink with it.
   */
  scale?: number;
  /**
   * Row-number gutter in px at the drawn scale, as the canvas draws it (it widens with the theme's
   * row-number digits). Defaults to the 3-digit gutter at `scale`.
   */
  gutter?: number;
  /** Per local column: the channel's colour (effectiveChannelColor); a coloured channel's meter is drawn in it, the rest keep the theme look. */
  channelColors?: (string | undefined)[];
}

export const ChannelVUMeters: React.FC<ChannelVUMetersProps> = memo(({ channelOffsets = [], channelWidths = [], meterCenters, scrollLeft: scrollLeftProp = 0, editRowBand: editRowBandProp, channelCount, feed, scale: scaleProp = 1, gutter: gutterProp, channelIndexOffset = 0, channelColors }) => {
  const { patterns, currentPatternIndex } = useTrackerStore(useShallow(s => ({
    patterns: s.patterns,
    currentPatternIndex: s.currentPatternIndex
  })));
  const pattern = patterns[currentPatternIndex];
  const numChannels = channelCount || pattern?.channels.length || 4;

  const canvasRef = useRef<HTMLCanvasElement>(null);
  const meterStates = useRef<MeterState[]>([]);
  const lastTickRef = useRef(0);
  const lastGensRef = useRef<number[]>([]);
  const prevSourceRef = useRef<number[]>([]);
  const wasPlayingRef = useRef(false);

  // Refs for values needed inside the animation loop
  const numChannelsRef = useRef(numChannels);
  const scrollLeftRef = useRef(scrollLeftProp);
  const channelOffsetsRef = useRef(channelOffsets);
  const channelWidthsRef = useRef(channelWidths);
  const meterCentersRef = useRef(meterCenters);
  const editRowBandRef = useRef(editRowBandProp ?? { top: 0, bottom: 0 });
  const scaleRef = useRef(scaleProp);
  useEffect(() => { scaleRef.current = scaleProp; }, [scaleProp]);
  const gutterRef = useRef(gutterProp);
  useEffect(() => { gutterRef.current = gutterProp; }, [gutterProp]);
  const feedRef = useRef(feed);
  const channelIndexOffsetRef = useRef(channelIndexOffset);
  useEffect(() => { channelIndexOffsetRef.current = channelIndexOffset; }, [channelIndexOffset]);
  useEffect(() => { feedRef.current = feed; }, [feed]);
  const channelColorsRef = useRef(channelColors);
  useEffect(() => { channelColorsRef.current = channelColors; }, [channelColors]);
  useEffect(() => { numChannelsRef.current = numChannels; }, [numChannels]);
  useEffect(() => { scrollLeftRef.current = scrollLeftProp; }, [scrollLeftProp]);
  useEffect(() => { channelOffsetsRef.current = channelOffsets; }, [channelOffsets]);
  useEffect(() => { channelWidthsRef.current = channelWidths; }, [channelWidths]);
  useEffect(() => { meterCentersRef.current = meterCenters; }, [meterCenters]);
  useEffect(() => { editRowBandRef.current = editRowBandProp ?? { top: 0, bottom: 0 }; }, [editRowBandProp]);

  // The canvas covers the meters' band only. What sets the band is read here, so a change re-renders and moves the canvas.
  const mirror = useSettingsStore((s) => s.vuMeterMirror);
  const style = useSettingsStore((s) => s.vuMeterStyle);
  const lookScale = useThemeStore((s) => vuMeterLookScale(s.getCurrentTheme().layers?.font));
  const band = vuMeterBand(editRowBandProp ?? { top: 0, bottom: 0 }, scaleProp * lookScale, mirror, style);
  const bandTop = band?.top ?? 0;
  const bandTopRef = useRef(bandTop);
  useLayoutEffect(() => { bandTopRef.current = bandTop; }, [bandTop]); // with the canvas move, before the next frame

  // Initialize meter states
  useEffect(() => {
    meterStates.current = Array.from({ length: numChannels }, () => ({
      level: 0,
    }));
  }, [numChannels]);

  // Canvas resize via ResizeObserver — no clientHeight read/write loop. The backing
  // store follows the canvas in device pixels: the draw loop reads the current
  // devicePixelRatio, so a ratio cached at mount drew the meters scaled and shifted
  // right after a browser zoom or a move to another display. Observing the
  // device-pixel box also fires when only the ratio changes.
  const pixelRatio = useCanvasPixelRatio(); // re-size on a look switch
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;

    const observer = new ResizeObserver((entries) => {
      const entry = entries[0];
      if (!entry) return;
      const dpr = canvasPixelRatio();
      // Device-pixel box is exact at the device ratio only; a retro look sizes at 1 canvas px per layout px.
      const device = dpr === window.devicePixelRatio ? entry.devicePixelContentBoxSize?.[0] : undefined;
      const bw = device ? device.inlineSize : Math.round(entry.contentRect.width * dpr);
      const bh = device ? device.blockSize : Math.round(entry.contentRect.height * dpr);
      if (canvas.width !== bw || canvas.height !== bh) {
        canvas.width = bw;
        canvas.height = bh;
      }
    });
    try {
      observer.observe(canvas, { box: 'device-pixel-content-box' });
    } catch {
      observer.observe(canvas);
    }
    return () => observer.disconnect();
  }, [pixelRatio]);

  // Meters move only with sound: the shared gated loop (useFrameGate) runs
  // while the app sounds, through the ~2 s fall-off after it stops.
  const drawFrame = useCallback((): boolean => {

      const canvas = canvasRef.current;
      if (!canvas) {
        return false;
      }

      const ctx = canvas.getContext('2d');
      if (!ctx) {
        return false;
      }

      // Compute frame delta for time-based decay
      const now = performance.now();
      const dt = lastTickRef.current > 0 ? Math.min(now - lastTickRef.current, 100) : REFERENCE_FRAME_MS; // cap at 100ms to avoid huge jumps
      lastTickRef.current = now;

      const dpr = canvasPixelRatio();
      const cw = canvas.width / dpr;
      const ch = canvas.height / dpr;

      // Drawn in the overlay's coordinates: the canvas starts bandTop below the overlay's top edge.
      const bandTop = bandTopRef.current;
      ctx.setTransform(dpr, 0, 0, dpr, 0, -bandTop * dpr);
      ctx.clearRect(0, bandTop, cw, ch);

      const nc = numChannelsRef.current;
      const base = channelIndexOffsetRef.current;
      const engineCount = nc + base;
      const isRealtime = useSettingsStore.getState().vuMeterMode === 'realtime';
      // A fed meter (a DJ deck) reads its own source; the tracker reads its engine.
      const fed = feedRef.current ? feedRef.current() : null;
      let triggerLevels: number[] = [];
      let triggerGens: number[] | null = null;
      let realtimeLevels: number[] | null = null;
      let engineLevels: number[] | null = null;
      if (!fed) {
        try {
          const engine = getToneEngine();
          if (isRealtime) {
            realtimeLevels = engine.getChannelLevels(engineCount);
          }
          engineLevels = engine.getEngineChannelLevels(engineCount);
          triggerLevels = engine.getChannelTriggerLevels(engineCount);
          triggerGens = engine.getChannelTriggerGenerations(engineCount);
        } catch {
          return false;
        }
      }
      const sl = scrollLeftRef.current;
      const sc = scaleRef.current;
      const gutter = gutterRef.current ?? Math.floor(LINE_NUMBER_WIDTH * sc); // as the canvas draws the row numbers
      const currentTheme = useThemeStore.getState().getCurrentTheme();
      const msc = sc * vuMeterLookScale(currentTheme.layers?.font); // meter follows the look's row height
      const meterW = METER_WIDTH * msc;
      const segH = SEGMENT_HEIGHT * msc;
      const segGap = SEGMENT_GAP * msc;
      const offsets = channelOffsetsRef.current;
      const widths = channelWidthsRef.current;
      const isPlaying = fed ? fed.playing : useTransportStore.getState().isPlaying;
      // Per-channel waveforms: the feed's, or a direct-routed WASM engine's (Cinter, Furnace, …).
      const oscChannelData = fed ? (fed.playing ? fed.waveforms : null) : liveScopeFrame();
      // A feed's waveforms are -1..1 floats; an engine's capture is int16.
      const oscFullScale = fed ? 1 : 32768;
      const swingEnabled = useSettingsStore.getState().vuMeterSwing;
      const mirrorEnabled = useSettingsStore.getState().vuMeterMirror;
      const vuStyle = useSettingsStore.getState().vuMeterStyle;

      // Read theme accent color from store (avoids expensive getComputedStyle per frame)
      const themeColors = currentTheme.colors;
      const vuColor = themeColors.vuMeter; // set only by a format palette
      const vuRamp = themeColors.vuMeterRamp;
      const accentRaw = vuColor || themeColors.accent || '#22c55e';
      const [ar, ag, ab] = parseColor(accentRaw);

      // Time-based decay factor: identical visual result regardless of frame rate
      const decayFactor = Math.pow(DECAY_RATE, dt / REFERENCE_FRAME_MS);

      // Grow lastGens if needed
      if (lastGensRef.current.length < nc) {
        const old = lastGensRef.current;
        lastGensRef.current = new Array(nc).fill(0);
        for (let j = 0; j < old.length; j++) lastGensRef.current[j] = old[j];
      }

      const playingNow = isPlaying || !!oscChannelData;
      const killed = meterKilledByStop(playingNow, wasPlayingRef.current);
      wasPlayingRef.current = playingNow;

      for (let i = 0; i < nc; i++) {
        const meter = meterStates.current[i];
        if (!meter) continue;

        // Skip collapsed channels and hidden ones (width 0: no data in any pattern)
        if (widths[i] !== undefined && widths[i] < 20) continue;

        // When playback stops, kill meters instantly (no lingering bounce); a note sounded
        // while stopped (row preview) still moves its meter. A direct-routed WASM engine can
        // play with transport isPlaying still false, so its active oscilloscope counts as playing.
        if (killed) {
          meter.level = 0;
        } else {
          // Time-based decay — consistent across all frame rates
          meter.level *= decayFactor;
          if (meter.level < 0.01) meter.level = 0;

          // Local column i meters engine channel e (a fed meter has no offset).
          const e = fed ? i : i + base;
          let trigger: number | null = null;
          if (triggerGens && triggerGens[e] !== lastGensRef.current[i]) {
            lastGensRef.current[i] = triggerGens[e];
            trigger = triggerLevels[e] || 0;
          }
          const { target, source } = channelMeterTarget({
            mode: isRealtime ? 'realtime' : 'trigger',
            trigger,
            realtimeLevel: isRealtime && realtimeLevels ? (realtimeLevels[e] || 0) : 0,
            engineLevel: engineLevels ? (engineLevels[e] || 0) : null,
            waveform: oscChannelData ? oscChannelData[e] : null,
            fullScale: oscFullScale,
            prevSource: prevSourceRef.current[i] || 0,
          });
          prevSourceRef.current[i] = source;
          if (target > meter.level) meter.level = target;
        }

        // Calculate channel center X
        let centerX: number;
        if (offsets[i] !== undefined && widths[i]) {
          const offset = offsets[i] - gutter;
          centerX = offset + (meterCentersRef.current?.[i] ?? widths[i] / 2);
        } else {
          centerX = (i * 260 + 130) * sc;
        }

        // Get channel width for fill style
        const channelW = widths[i] || 260 * sc;
        const channelX = offsets[i] !== undefined ? offsets[i] - gutter - sl : i * 260 * sc - sl;

        // Edit bar edges: meters touch the bar's top edge, the mirror touches its bottom edge.
        const ery = editRowBandRef.current.top;
        const erb = editRowBandRef.current.bottom;

        const chColor = channelColorsRef.current?.[i];
        if (vuStyle === 'fill') {
          // Fill style: theme-colored (or channel-colored) rectangle, very subtle
          const fillHeight = Math.round(meter.level * (ery > 0 ? ery : ch / 2));
          if (fillHeight > 0) {
            const [fr, fg, fb] = chColor ? parseColor(chColor) : [ar, ag, ab];
            ctx.fillStyle = `rgba(${fr},${fg},${fb},0.12)`;
            // Upward from edit row
            ctx.fillRect(Math.round(channelX), ery - fillHeight, channelW, fillHeight);
            if (mirrorEnabled) {
              // Mirrored downward from edit row
              ctx.fillRect(Math.round(channelX), erb, channelW, fillHeight);
            }
          }
        } else {
          // Segments style: LED-style bars
          // Apply scroll and swing
          const swingPos = swingEnabled && meter.level > 0.02
            ? Math.sin(performance.now() * SWING_FREQ + i * SWING_PHASE_STEP) * SWING_RANGE * msc
            : 0;
          const meterX = centerX - meterW / 2 - sl + swingPos;

          const activeSegments = Math.min(NUM_SEGMENTS, Math.round(meter.level * NUM_SEGMENTS)); // the band ends at the top segment
          const segStep = segH + segGap;

          for (let s = 0; s < activeSegments; s++) {
            const ratio = s / (NUM_SEGMENTS - 1);

            // Determine color
            let color: string;
            if (chColor) {
              color = chColor;
            } else if (vuRamp) {
              color = vuRamp[ratio < 0.6 ? 0 : ratio < 0.85 ? 1 : 2];
            } else if (vuColor) {
              color = vuColor;
            } else if (ratio < 0.6) {
              color = resolveColor(COLOR_GREEN);
            } else if (ratio < 0.85) {
              color = resolveColor(COLOR_YELLOW);
            } else {
              color = resolveColor(COLOR_RED);
            }

            ctx.fillStyle = color;
            // Segments grow upward from edit row
            const segYUp = ery - s * segStep - segH;
            ctx.fillRect(Math.round(meterX), Math.round(segYUp), meterW, segH);

            if (mirrorEnabled) {
              // Mirrored: segments grow downward from edit row
              const segYDown = erb + s * segStep;
              ctx.fillRect(Math.round(meterX), Math.round(segYDown), meterW, segH);
            }
          }
        }
      }

      return true;
  }, []);
  useVisualizationAnimation({ onFrame: drawFrame, fps: 60 });

  return (
    <canvas
      ref={canvasRef}
      className="vu-meters-canvas"
      style={{
        position: 'absolute',
        left: 0,
        top: bandTop,
        width: '100%',
        height: band ? band.height : '100%',
        pointerEvents: 'none',
      }}
    />
  );
});

ChannelVUMeters.displayName = 'ChannelVUMeters';
