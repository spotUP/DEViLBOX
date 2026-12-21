/**
 * MixerMaster - Master volume knob + stereo VU meter + limiter controls
 *
 * Single knob controlling the master output volume (0 to 1.5),
 * with a dual L/R LED-style VU meter and a toggleable limiter.
 */

import React, { useCallback, useRef, useState } from 'react';
import { Knob } from '@components/controls/Knob';
import { useDJStore } from '@/stores/useDJStore';
import { useAudioStore } from '@/stores/useAudioStore';
import { getDJEngine } from '@/engine/dj/DJEngine';
import * as DJActions from '@/engine/dj/DJActions';
import { useVisualizationAnimation } from '@hooks/useVisualizationAnimation';
import { useDJLayoutContext } from '@/components/dj/DJLayoutContext';

const VU_SEGMENTS = 12;

/** Map a dB level to 0-VU_SEGMENTS segment count */
function levelToSegments(dBLevel: number): number {
  if (dBLevel <= -60) return 0;
  if (dBLevel >= 0) return VU_SEGMENTS;
  const normalized = (dBLevel + 60) / 60;
  return Math.round(normalized * VU_SEGMENTS);
}

/** Get LED color for a given segment index (0=bottom, 11=top) */
function getSegmentColor(index: number, lit: boolean): string {
  if (!lit) return 'var(--color-bg-tertiary)';
  if (index >= 10) return 'var(--color-error)';
  if (index >= 7) return 'var(--color-warning)';
  return 'var(--color-success)';
}

export const MixerMaster: React.FC = () => {
  const layout = useDJLayoutContext();
  const compact = layout.mixer.compact;
  const masterVolume = useDJStore((s) => s.masterVolume);
  const limiterEnabled = useAudioStore((s) => s.masterLimiterEnabled);
  const limiterThreshold = useAudioStore((s) => s.masterLimiterThreshold);
  const setLimiterEnabled = useAudioStore((s) => s.setMasterLimiterEnabled);
  const setLimiterThreshold = useAudioStore((s) => s.setMasterLimiterThreshold);
  const [levelL, setLevelL] = useState(-Infinity);
  const [levelR, setLevelR] = useState(-Infinity);
  const [limiterActive, setLimiterActive] = useState(false);

  const handleVolumeChange = useCallback((value: number) => {
    DJActions.setMasterVolume(value);
  }, []);

  // Animate the stereo VU meter.
  // Perf: this loop used to setState L/R/limiter EVERY frame (60fps) even when
  // the tab was hidden or the level hadn't changed — forcing a full re-render of
  // the master strip 60×/s. Now it (a) pauses when the tab is hidden, (b) polls
  // at ~30fps (plenty for a VU meter), and (c) only setState when a value
  // actually changed enough to move a segment — so a silent/steady master costs
  // zero re-renders.
  const lastLRef = useRef(-Infinity);
  const lastRRef = useRef(-Infinity);
  const lastLimRef = useRef(false);
  // The shared gated loop (useFrameGate): 60 fps while the app sounds and
  // the DJ view is on screen; silent, one reading of the fallen level, then
  // no analyser read at all.
  const readMeter = useCallback((): boolean => {
    const EPSILON_DB = 0.25;      // ignore sub-segment jitter (below visible resolution)

      try {
        const raw = getDJEngine().mixer.getMasterLevel();
        let l: number, r: number;
        if (Array.isArray(raw) && raw.length >= 2) {
          l = raw[0]; r = raw[1];
        } else {
          l = r = typeof raw === 'number' ? raw : -Infinity;
        }
        const lim = l > -1 || r > -1;

        if (Math.abs(l - lastLRef.current) >= EPSILON_DB) { lastLRef.current = l; setLevelL(l); }
        if (Math.abs(r - lastRRef.current) >= EPSILON_DB) { lastRRef.current = r; setLevelR(r); }
        if (lim !== lastLimRef.current) { lastLimRef.current = lim; setLimiterActive(lim); }
      } catch {
        // Engine not ready yet
      }
    return true;
  }, []);
  useVisualizationAnimation({ onFrame: readMeter, fps: 60 });


  const segmentsL = levelToSegments(levelL);
  const segmentsR = levelToSegments(levelR);

  const formatMaster = useCallback((val: number) => {
    if (val <= 0) return '-\u221E';
    const dB = 20 * Math.log10(val);
    return `${dB >= -0.5 ? '0' : dB.toFixed(0)}`;
  }, []);

  return (
    <div
      className={compact ? 'grid grid-cols-[auto_auto_auto] items-center justify-items-center gap-x-1 gap-y-0.5' : 'flex flex-col items-center gap-0.5'}
      title="Master output"
    >
      <div className="order-1">
      <Knob
        value={masterVolume}
        min={0}
        max={2.0}
        onChange={handleVolumeChange}
        label="MST"
        size={layout.mixer.knob}
        tone="neutral"
        defaultValue={2.0}
        formatValue={formatMaster}
        hideValue
        title="Master volume — controls overall output level"
        paramKey="dj.masterVolume"
      />
      </div>

      {/* Stereo VU meter (compact) */}
      <div className="flex gap-[2px] order-2" title="Master stereo level meter (L/R)">
        {/* L channel */}
        <div className="flex flex-col items-center">
          <span className="text-text-muted text-[7px] font-mono leading-none mb-0.5">L</span>
          <div data-ui="meter" className="flex flex-col-reverse gap-[1px]">
            {Array.from({ length: 8 }, (_, i) => (
              <div
                key={i}
                className="rounded-[1px]"
                style={{
                  width: 5,
                  height: 4,
                  backgroundColor: getSegmentColor(Math.round(i * 12 / 8), i < Math.round(segmentsL * 8 / 12)),
                  transition: 'background-color 0.05s',
                }}
              />
            ))}
          </div>
        </div>

        {/* R channel */}
        <div className="flex flex-col items-center">
          <span className="text-text-muted text-[7px] font-mono leading-none mb-0.5">R</span>
          <div data-ui="meter" className="flex flex-col-reverse gap-[1px]">
            {Array.from({ length: 8 }, (_, i) => (
              <div
                key={i}
                className="rounded-[1px]"
                style={{
                  width: 5,
                  height: 4,
                  backgroundColor: getSegmentColor(Math.round(i * 12 / 8), i < Math.round(segmentsR * 8 / 12)),
                  transition: 'background-color 0.05s',
                }}
              />
            ))}
          </div>
        </div>
      </div>

      {/* Limiter controls */}
      <button
        className={`flex items-center gap-0.5 cursor-pointer hover:opacity-80 ${compact ? 'order-4 col-span-3' : ''}`}
        title={limiterEnabled
          ? `Limiter active (threshold: ${limiterThreshold} dB) — click to disable`
          : 'Limiter disabled — click to enable'}
        onClick={() => setLimiterEnabled(!limiterEnabled)}
      >
        <div
          data-ui="lamp"
          data-on={limiterEnabled ? (limiterActive ? 'peak' : 'on') : undefined}
          className="rounded-full"
          style={{
            width: 5,
            height: 5,
            backgroundColor: !limiterEnabled
              ? 'var(--color-bg-tertiary)'
              : limiterActive
                ? 'var(--color-error)'
                : 'var(--color-success)',
            transition: 'background-color 0.1s',
          }}
        />
        <span className={`text-[8px] font-mono ${limiterEnabled ? 'text-text-primary' : 'text-text-muted'}`}>
          Limiter
        </span>
      </button>
      {limiterEnabled && (
        <div className="order-3">
        <Knob
          value={limiterThreshold}
          min={-24}
          max={0}
          onChange={setLimiterThreshold}
          label="Threshold"
          size={layout.mixer.knob}
          tone="neutral"
          defaultValue={-1}
          formatValue={(v) => `${v.toFixed(0)} dB`}
          title="Limiter threshold — higher values allow more headroom before limiting kicks in"
        />
        </div>
      )}
    </div>
  );
};
