/**
 * SongLoadMeter — "Sound load 57 %" beside the FPS meter: the share of its time
 * the whole sound thread is busy (lib/audio/songLoad.ts), song playing or not,
 * so it agrees with the overload warning (engine/audio/audioHealthMonitor.ts).
 *
 * Costs almost nothing: one read of shared memory a second, only while the page
 * is visible; text, colour and tooltip are written straight to the DOM, so
 * nothing re-renders. Renders nothing without the profiler.
 */
import React, { useEffect, useRef, useState } from 'react';
import { readWorkletTimes, readWorkletNames, readThreadTimes } from '@engine/audio/workletProfiler';
import {
  workletRates, threadLoad, threadLoadMeasurable, songLoad, songLoadTone, songLoadTitle, type ThreadTimes, type WorkletTimes,
} from '@/lib/audio/songLoad';

const TONE_CLASS = { normal: 'text-text-secondary', warning: 'text-accent-warning', error: 'text-accent-error' } as const;
/** Readings averaged: the profiler's clock ticks in whole milliseconds, one second alone flickers. */
const WINDOW_READS = 3;

interface Reading { worklets: WorkletTimes; thread: ThreadTimes }

function take(): Reading | null {
  const ms = readWorkletTimes();
  const thread = ms && readThreadTimes();
  return ms && thread && { worklets: { atMs: thread.atMs, ms }, thread };
}

export const SongLoadMeter: React.FC = () => {
  const [installed, setInstalled] = useState(() => readWorkletTimes() !== null);
  const boxRef = useRef<HTMLDivElement>(null);
  const numberRef = useRef<HTMLSpanElement>(null);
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
    const reads: Reading[] = start ? [start] : [];
    const id = window.setInterval(() => {
      if (document.hidden) { reads.length = 0; return; }
      const now = take();
      // The profiler loads with the sound engine, which may come after this bar.
      if (!now) return;
      setInstalled(true);
      // Another output device: its gaps do not compare with the old ones.
      if (reads[0]?.thread.callbackFrames !== now.thread.callbackFrames) reads.length = 0;
      reads.push(now);
      if (reads.length < 2) return;
      if (reads.length > WINDOW_READS + 1) reads.shift();
      const percent = threadLoad(reads[0].thread, now.thread);
      const rates = workletRates(reads[0].worklets, now.worklets);
      if (percent === null || !rates) {
        show('--', 'normal', songLoadTitle(null, threadLoadMeasurable(now.thread)));
        return;
      }
      if (rates.length > namesRef.current.length) void readWorkletNames().then((n) => { if (n.length) namesRef.current = n; });
      const load = songLoad(percent, rates, namesRef.current);
      show(String(load.percent), songLoadTone(load.percent), songLoadTitle(load));
    }, 1000);
    return () => window.clearInterval(id);
  }, []);

  if (!installed) return null;
  return (
    <div
      ref={boxRef}
      data-testid="song-load-meter"
      className={`flex-shrink-0 flex items-center gap-1 px-1.5 py-0.5 text-[10px] rounded border border-transparent ${TONE_CLASS.normal}`}
      title={songLoadTitle(null)}
    >
      <span className="opacity-70">Sound load</span>
      {/* Fixed width: the bar must not move when the number gains a digit. */}
      <span ref={numberRef} className="font-mono tabular-nums inline-block w-[3ch] text-right">--</span>
      <span className="opacity-70">%</span>
    </div>
  );
};
