/**
 * SongLoadMeter — "Song load 57 %" beside the FPS meter: the share of the sound
 * thread's time the playing song uses (lib/audio/songLoad.ts).
 *
 * Costs almost nothing: one read of shared memory a second, only while a song
 * plays and the page is visible; text, colour and tooltip are written straight
 * to the DOM, so nothing re-renders. Renders nothing without the profiler.
 */
import React, { useEffect, useRef, useState } from 'react';
import { useTransportStore } from '@stores';
import { readWorkletTimes, readWorkletNames } from '@engine/audio/workletProfiler';
import { workletRates, lowerRest, songLoad, songLoadTone, songLoadTitle, type WorkletTimes } from '@/lib/audio/songLoad';

const TONE_CLASS = { normal: 'text-text-secondary', warning: 'text-accent-warning', error: 'text-accent-error' } as const;
/** Readings averaged: the profiler's clock ticks in whole milliseconds, one second alone flickers. */
const WINDOW_READS = 3;

function take(): WorkletTimes | null {
  const ms = readWorkletTimes();
  return ms && { atMs: performance.now(), ms };
}

export const SongLoadMeter: React.FC = () => {
  const isPlaying = useTransportStore((s) => s.isPlaying);
  const [installed, setInstalled] = useState(() => readWorkletTimes() !== null);
  const boxRef = useRef<HTMLDivElement>(null);
  const numberRef = useRef<HTMLSpanElement>(null);
  /** Totals when the song last stopped (or the meter appeared), and the app's own cost found from them. */
  const stoppedRef = useRef<WorkletTimes | null>(null);
  const restRef = useRef<number[] | null>(null);
  const namesRef = useRef<string[]>([]);

  useEffect(() => {
    const show = (text: string, tone: keyof typeof TONE_CLASS, title: string) => {
      const box = boxRef.current;
      if (numberRef.current && numberRef.current.textContent !== text) numberRef.current.textContent = text;
      if (!box) return;
      if (box.title !== title) box.title = title;
      if (box.dataset.tone !== tone) {
        box.classList.remove(...Object.values(TONE_CLASS));
        box.classList.add(TONE_CLASS[tone]);
        box.dataset.tone = tone;
      }
    };
    const start = take();
    // The profiler loads with the sound engine, which may come after this bar.
    if (start && !installed) setInstalled(true);
    if (!isPlaying || !start) {
      stoppedRef.current ??= start;
      show('--', 'normal', songLoadTitle(null));
      return;
    }
    // The span since the song stopped says what runs anyway: the app's own cost.
    const stopped = stoppedRef.current;
    if (stopped && start.atMs - stopped.atMs >= 2000) {
      const rest = workletRates(stopped, start);
      if (rest) restRef.current = lowerRest(restRef.current, rest);
    }
    const reads: WorkletTimes[] = [start];
    const id = window.setInterval(() => {
      if (document.hidden) { reads.length = 0; return; }
      const now = take();
      if (!now) return;
      reads.push(now);
      if (reads.length > WINDOW_READS + 1) reads.shift();
      const rates = workletRates(reads[0], now);
      if (!rates) return;
      if (rates.length > namesRef.current.length) void readWorkletNames().then((n) => { if (n.length) namesRef.current = n; });
      const load = songLoad(rates, restRef.current, namesRef.current);
      show(String(load.percent), songLoadTone(load.percent), songLoadTitle(load));
    }, 1000);
    return () => {
      window.clearInterval(id);
      stoppedRef.current = take();
    };
  }, [isPlaying, installed]);

  if (!installed) return null;
  return (
    <div
      ref={boxRef}
      data-testid="song-load-meter"
      className={`flex-shrink-0 flex items-center gap-1 px-1.5 py-0.5 text-[10px] rounded border border-transparent ${TONE_CLASS.normal}`}
      title={songLoadTitle(null)}
    >
      <span className="opacity-70">Song load</span>
      {/* Fixed width: the bar must not move when the number gains a digit. */}
      <span ref={numberRef} className="font-mono tabular-nums inline-block w-[3ch] text-right">--</span>
      <span className="opacity-70">%</span>
    </div>
  );
};
