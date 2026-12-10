/**
 * SongTimeReadout — play time and song length in the pattern editor header, next to the FPS meter ("0:37 / 1:42";
 * play time alone when the length is not known). The numbers come from songClock;
 * while playing a rAF loop writes the text straight to the span, no re-render per frame.
 */
import React, { useEffect, useRef } from 'react';
import { useTrackerStore, useTransportStore } from '@stores';
import { useFormatStore } from '@stores/useFormatStore';
import { songRowTimeline, EMPTY_ROW_TIMELINE, type SongRowTimeline } from '@/engine/dj/songRowTimeline';
import { playheadStateNow } from '@/engine/playheadRow';
import { liveTrackerSong } from '@/lib/song/liveSong';
import { nativeGridHasNotes } from '@/lib/import/uadeScanQuality';
import { songLengthMs, songElapsedMs, songTimeLabel } from '@/lib/song/songClock';

export const SongTimeReadout: React.FC<{ className?: string }> = ({ className }) => {
  const patterns = useTrackerStore((s) => s.patterns);
  const patternOrder = useTrackerStore((s) => s.patternOrder);
  const songDBMs = useFormatStore((s) => s.songDBInfo?.duration_ms);
  const isPlaying = useTransportStore((s) => s.isPlaying);
  const textRef = useRef<HTMLSpanElement>(null);
  const timelineRef = useRef<SongRowTimeline>(EMPTY_ROW_TIMELINE);
  const totalRef = useRef<number | undefined>(undefined);

  // The walk is rebuilt after edits settle, not per keystroke. A placeholder grid (UADE / SID players) has no walk.
  useEffect(() => {
    const id = window.setTimeout(() => {
      timelineRef.current = nativeGridHasNotes({ patterns }) ? songRowTimeline(liveTrackerSong()) : EMPTY_ROW_TIMELINE;
      totalRef.current = songLengthMs(timelineRef.current, songDBMs);
      if (!useTransportStore.getState().isPlaying && textRef.current) textRef.current.textContent = songTimeLabel(0, totalRef.current);
    }, 200);
    return () => window.clearTimeout(id);
  }, [patterns, patternOrder, songDBMs]);

  useEffect(() => {
    if (!isPlaying) {
      if (textRef.current) textRef.current.textContent = songTimeLabel(0, totalRef.current);
      return;
    }
    let startTime: number | null = null;
    let raf = 0;
    const frame = () => {
      const { state, audioTime } = playheadStateNow();
      if (startTime === null && state) startTime = state.time;
      const text = songTimeLabel(songElapsedMs(timelineRef.current, state, audioTime, startTime), totalRef.current);
      if (textRef.current && textRef.current.textContent !== text) textRef.current.textContent = text;
      raf = requestAnimationFrame(frame);
    };
    raf = requestAnimationFrame(frame);
    return () => cancelAnimationFrame(raf);
  }, [isPlaying]);

  return (
    <span className={`text-[10px] font-mono text-text-primary tabular-nums flex items-center gap-1 ${className ?? ''}`} title="Play time / song length">
      <span className="text-text-muted">Time</span>
      <span ref={textRef}>0:00</span>
    </span>
  );
};
