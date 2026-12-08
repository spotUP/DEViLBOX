/**
 * DeckTrackOverview - Horizontal track overview bar showing song position
 *
 * Canvas rendering runs on a background thread via OffscreenCanvas.
 * Click-to-seek interaction stays on the main thread.
 */

import React, { useRef, useEffect, useCallback } from 'react';
import { useDJStore } from '@/stores/useDJStore';
import { useThemeStore } from '@stores';
import { markSeek } from './seekGuard';
import { seekDeckAudio, cueDeck } from '@/engine/dj/DJActions';
import { OffscreenBridge } from '@engine/renderer/OffscreenBridge';
import OverviewWorkerFactory from '@/workers/dj-overview.worker.ts?worker';

interface DeckTrackOverviewProps {
  deckId: 'A' | 'B' | 'C';
}

import { deckAccent } from '@lib/deckIdentity';
import type { OverviewMsg, OverviewScalars, OverviewState, DeckColors } from '@engine/renderer/worker-types';

const BAR_HEIGHT = 24;

function snapshotColors(el: HTMLElement, deckId: string): DeckColors {
  const cs = getComputedStyle(el);
  return {
    bg:          cs.getPropertyValue('--color-bg').trim()           || '#6e1418',
    bgSecondary: cs.getPropertyValue('--color-bg-secondary').trim() || '#7c1a1e',
    bgTertiary:  cs.getPropertyValue('--color-bg-tertiary').trim()  || '#8c2028',
    border:      cs.getPropertyValue('--color-border').trim()       || '#581014',
    deckAccent:  deckAccent(deckId),
  };
}

type DeckState = ReturnType<typeof useDJStore.getState>['decks']['A'];

function snapshotScalars(d: DeckState): OverviewScalars {
  return {
    playbackMode:     d.playbackMode,
    songPos:          d.songPos,
    totalPositions:   d.totalPositions,
    cuePoint:         d.cuePoint,
    loopActive:       d.loopActive,
    patternLoopStart: d.patternLoopStart,
    patternLoopEnd:   d.patternLoopEnd,
    anchor:           d.positionAnchor,
    durationMs:       d.durationMs,
  };
}

function snapshotDeck(d: DeckState): OverviewState {
  return {
    ...snapshotScalars(d),
    // Convert Float32Array → plain number[] for structured clone
    waveformPeaks:    d.waveformPeaks ? Array.from(d.waveformPeaks) : null,
    frequencyPeaks:   d.frequencyPeaks
      ? d.frequencyPeaks.map(band => Array.from(band))
      : null,
  };
}

export const DeckTrackOverview: React.FC<DeckTrackOverviewProps> = ({ deckId }) => {
  const analysisState = useDJStore((s) => s.decks[deckId].analysisState);
  const analysisProgress = useDJStore((s) => s.decks[deckId].analysisProgress);
  
  const canvasRef    = useRef<HTMLCanvasElement | null>(null);
  const containerRef = useRef<HTMLDivElement>(null);
  const bridgeRef    = useRef<OffscreenBridge<OverviewMsg, { type: string }> | null>(null);

  // ── Bridge init ────────────────────────────────────────────────────────────
  // Canvas created imperatively — prevents StrictMode double-transferControlToOffscreen error.

  useEffect(() => {
    const container = containerRef.current;
    if (!container || !('transferControlToOffscreen' in HTMLCanvasElement.prototype)) return;

    const canvas = document.createElement('canvas');
    canvas.className = 'block rounded-sm';
    canvas.style.cssText = `display:block;width:100%;height:${BAR_HEIGHT}px;border-radius:2px;`;
    container.appendChild(canvas);
    canvasRef.current = canvas;

    const dpr    = window.devicePixelRatio || 1;
    const w      = Math.max(1, container.clientWidth);
    const colors = snapshotColors(container, deckId);
    const deck   = useDJStore.getState().decks[deckId];
    const offscreen = canvas.transferControlToOffscreen();

    const bridge = new OffscreenBridge<OverviewMsg, { type: string }>(
      OverviewWorkerFactory, { onReady: () => {} },
    );
    bridgeRef.current = bridge;

    bridge.post({
      type: 'init', canvas: offscreen, dpr,
      width: w, height: BAR_HEIGHT, colors,
      ...snapshotDeck(deck),
    }, [offscreen]);

    // Position-only subscription (fires ~20Hz during playback — cheap post, no array copies)
    const unsubPos = useDJStore.subscribe(
      (s) => {
        const d = s.decks[deckId];
        return { anchor: d.positionAnchor, songPos: d.songPos, totalPositions: d.totalPositions };
      },
      () => {
        const d = useDJStore.getState().decks[deckId];
        bridgeRef.current?.post({ type: 'position', ...snapshotScalars(d) });
      },
      { equalityFn: (a, b) => a.anchor === b.anchor && a.songPos === b.songPos && a.totalPositions === b.totalPositions },
    );

    // Structural state subscription (fires on track load, cue, loop changes — rare)
    const unsubStructure = useDJStore.subscribe(
      (s) => {
        const d = s.decks[deckId];
        return {
          playbackMode: d.playbackMode, cuePoint: d.cuePoint,
          loopActive: d.loopActive, patternLoopStart: d.patternLoopStart,
          patternLoopEnd: d.patternLoopEnd, durationMs: d.durationMs,
          waveformPeaks: d.waveformPeaks, frequencyPeaks: d.frequencyPeaks,
        };
      },
      () => {
        const d = useDJStore.getState().decks[deckId];
        bridgeRef.current?.post({ type: 'state', ...snapshotDeck(d) });
      },
      { equalityFn: (a, b) => a.playbackMode === b.playbackMode && a.cuePoint === b.cuePoint &&
          a.loopActive === b.loopActive && a.patternLoopStart === b.patternLoopStart &&
          a.patternLoopEnd === b.patternLoopEnd && a.durationMs === b.durationMs &&
          a.waveformPeaks === b.waveformPeaks && a.frequencyPeaks === b.frequencyPeaks },
    );

    // Theme subscription
    const unsubTheme = useThemeStore.subscribe(() => {
      if (containerRef.current) {
        bridgeRef.current?.post({ type: 'colors', colors: snapshotColors(containerRef.current, deckId) });
      }
    });

    // Resize observer
    const observer = new ResizeObserver((entries) => {
      const entry = entries[0];
      if (!entry) return;
      const w = Math.floor(entry.contentRect.width);
      if (w > 0) {
        bridgeRef.current?.post({ type: 'resize', w, h: BAR_HEIGHT, dpr: window.devicePixelRatio || 1 });
      }
    });
    observer.observe(container);

    return () => {
      unsubPos();
      unsubStructure();
      unsubTheme();
      observer.disconnect();
      bridge.dispose();
      bridgeRef.current = null;
      canvas.remove();
      canvasRef.current = null;
    };
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [deckId]);

  // ── Click / drag to seek (scrub) ─────────────────────────────────────────

  /** Perform an actual audio seek to a fraction of the song */
  const seekToFraction = useCallback((fraction: number) => {
    const f = Math.max(0, Math.min(1, fraction));
    const state = useDJStore.getState().decks[deckId];
    if (state.playbackMode === 'audio') {
      const seekSec = f * (state.durationMs / 1000);
      markSeek(deckId);
      seekDeckAudio(deckId, seekSec);
      useDJStore.getState().setDeckState(deckId, { audioPosition: seekSec, elapsedMs: seekSec * 1000 });
    } else {
      const total = Math.max(state.totalPositions, 1);
      const targetPos = Math.min(Math.floor(f * total), total - 1);
      cueDeck(deckId, targetPos, 0);
      useDJStore.getState().setDeckPosition(deckId, targetPos, 0);
    }
  }, [deckId]);

  /** Update only the visual position marker (no audio seek — prevents noise during drag) */
  const _pendingPreviewRef = useRef<number | null>(null);
  const _previewRafRef = useRef(0);
  const previewPosition = useCallback((fraction: number) => {
    const f = Math.max(0, Math.min(1, fraction));
    _pendingPreviewRef.current = f;
    if (!_previewRafRef.current) {
      _previewRafRef.current = requestAnimationFrame(() => {
        _previewRafRef.current = 0;
        const pf = _pendingPreviewRef.current;
        if (pf === null) return;
        _pendingPreviewRef.current = null;
        try {
          const state = useDJStore.getState().decks[deckId];
          if (state.playbackMode === 'audio') {
            const seekSec = pf * (state.durationMs / 1000);
            useDJStore.getState().setDeckState(deckId, { audioPosition: seekSec, elapsedMs: seekSec * 1000 });
          } else {
            const total = Math.max(state.totalPositions, 1);
            const targetPos = Math.min(Math.floor(pf * total), total - 1);
            useDJStore.getState().setDeckPosition(deckId, targetPos, 0);
          }
        } catch { /* Engine not ready */ }
      });
    }
  }, [deckId]);

  const isDraggingRef = useRef(false);
  const lastFractionRef = useRef(0);

  const handlePointerDown = useCallback((e: React.PointerEvent) => {
    e.preventDefault();
    isDraggingRef.current = true;
    const container = containerRef.current;
    if (!container) return;
    const rect = container.getBoundingClientRect();
    const fraction = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
    lastFractionRef.current = fraction;
    // Initial click: do the actual seek
    seekToFraction(fraction);

    const onPointerMove = (ev: PointerEvent) => {
      if (!isDraggingRef.current || !container) return;
      const r = container.getBoundingClientRect();
      const f = Math.max(0, Math.min(1, (ev.clientX - r.left) / r.width));
      lastFractionRef.current = f;
      // During drag: only update visual position (no audio seek → no noise)
      previewPosition(f);
    };

    const onPointerUp = () => {
      isDraggingRef.current = false;
      // Final position: do the actual seek
      seekToFraction(lastFractionRef.current);
      document.removeEventListener('pointermove', onPointerMove);
      document.removeEventListener('pointerup', onPointerUp);
      document.removeEventListener('pointercancel', onPointerUp);
    };

    document.addEventListener('pointermove', onPointerMove);
    document.addEventListener('pointerup', onPointerUp);
    document.addEventListener('pointercancel', onPointerUp);
  }, [seekToFraction, previewPosition]);

  return (
    <div
      ref={containerRef}
      className="w-full cursor-pointer relative"
      style={{ height: BAR_HEIGHT, touchAction: 'none' }}
      onPointerDown={handlePointerDown}
    >
      {(analysisState === 'rendering' || analysisState === 'analyzing') && (
        <div 
          className="absolute inset-0 pointer-events-none z-10 overflow-hidden rounded-sm"
          style={{ backgroundColor: 'rgba(0,0,0,0.3)' }}
        >
          <div 
            className={`h-full transition-all duration-500 ease-out ${analysisState === 'rendering' ? 'bg-accent-primary/20' : 'bg-dark-bgTertiary/40'}`}
            style={{ width: `${analysisProgress}%` }}
          />
          <div className="absolute inset-0 flex items-center justify-center">
            <span className="text-[10px] font-bold text-text-secondary tracking-tighter uppercase">
              {analysisState} {analysisProgress}%
            </span>
          </div>
        </div>
      )}
    </div>
  );
};
