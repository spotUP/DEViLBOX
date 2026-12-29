/**
 * MixerChannelStrip - Vertical volume fader for one DJ deck
 *
 * Custom div-based fader (avoids browser inconsistencies with vertical
 * range inputs). VU meters are in the separate MixerVUMeter component.
 *
 * During scratch patterns, a fader gain overlay shows the current cut state:
 * - Fader open (gain=1): normal appearance
 * - Fader closed (gain=0): track groove lights up with deck color + "CUT" label
 */

import { deckAccent } from '@lib/deckIdentity';
import React, { useCallback, useRef, useState, useEffect } from 'react';
import { useDJStore } from '@/stores/useDJStore';
import { useShallow } from 'zustand/react/shallow';
import * as DJActions from '@/engine/dj/DJActions';
import { deckNumber } from '@/lib/deckIdentity';

interface MixerChannelStripProps {
  deckId: 'A' | 'B' | 'C';
  stretch?: boolean;
  /** A cap and a track the size of a finger. */
  touch?: boolean;
}

const TRACK_HEIGHT = 80;
const THUMB = { height: 12, width: 24 };
const TOUCH_THUMB = { height: 24, width: 38 };

/** Convert linear volume (0-1) to dB display string */
function volumeToDb(volume: number): string {
  if (volume <= 0) return '-\u221E';
  const dB = 20 * Math.log10(volume);
  if (dB >= -0.5) return '0dB';
  if (dB < -60) return '-\u221EdB';
  return `${dB.toFixed(0)}dB`;
}

export const MixerChannelStrip: React.FC<MixerChannelStripProps> = ({ deckId, stretch, touch = false }) => {
  const { height: thumbHeight, width: thumbWidth } = touch ? TOUCH_THUMB : THUMB;
  const { volume, trimGain, scratchFaderGain, activePatternName, faderLFOActive } = useDJStore(
    useShallow((s) => ({
      volume: s.decks[deckId].volume,
      trimGain: s.decks[deckId].trimGain,
      // Perf: quantize to 1% — scratch-pattern writes land every 50 ms; sub-
      // percent changes are invisible on the fader thumb.
      scratchFaderGain: Math.round(s.decks[deckId].scratchFaderGain * 100) / 100,
      activePatternName: s.decks[deckId].activePatternName,
      faderLFOActive: s.decks[deckId].faderLFOActive,
    }))
  );
  const [dragging, setDragging] = useState(false);
  const trackRef = useRef<HTMLDivElement>(null);

  // Sync trim gain to engine whenever it changes (auto-gain or manual trim)
  useEffect(() => {
    DJActions.setDeckTrimGain(deckId, trimGain);
  }, [deckId, trimGain]);

  const setVolume = useCallback((value: number) => {
    DJActions.setDeckVolume(deckId, value);
  }, [deckId]);

  const getVolumeFromY = useCallback((clientY: number) => {
    const track = trackRef.current;
    if (!track) return volume;
    const rect = track.getBoundingClientRect();
    const y = clientY - rect.top - thumbHeight / 2;
    // Top = 1 (max volume), bottom = 0 (min volume).
    // Use usable height (track minus thumb) so the mapping matches the
    // thumb rendering and fader travels the full 0–1 range.
    const usable = rect.height - thumbHeight;
    return 1 - Math.max(0, Math.min(1, y / usable));
  }, [volume, thumbHeight]);

  const handlePointerDown = useCallback((e: React.PointerEvent) => {
    e.preventDefault();
    setDragging(true);
    (e.target as HTMLElement).setPointerCapture(e.pointerId);
    setVolume(getVolumeFromY(e.clientY));
  }, [getVolumeFromY, setVolume]);

  const handlePointerMove = useCallback((e: React.PointerEvent) => {
    if (!dragging) return;
    setVolume(getVolumeFromY(e.clientY));
  }, [dragging, getVolumeFromY, setVolume]);

  const handlePointerUp = useCallback(() => {
    setDragging(false);
  }, []);

  const deckNum = deckNumber(deckId);
  const isB = deckId === 'B';

  // Thumb Y position: top of track = volume 1, bottom = volume 0.
  // When stretch=true the track grows beyond TRACK_HEIGHT, so we must
  // measure the actual rendered height to keep thumb and drag in sync.
  const [trackHeight, setTrackHeight] = useState(TRACK_HEIGHT);
  useEffect(() => {
    const el = trackRef.current;
    if (!el) return;
    const ro = new ResizeObserver(([entry]) => {
      setTrackHeight(entry.contentRect.height);
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  const usableHeight = trackHeight - thumbHeight;
  const thumbTop = (1 - volume) * usableHeight;

  // Scratch fader state: show cut indicator when fader is closed during scratch
  const isFaderActive = activePatternName !== null || faderLFOActive;
  const isCut = isFaderActive && scratchFaderGain < 0.5;
  const cutColor = isB ? 'rgba(248, 113, 113, 0.6)' : 'rgba(96, 165, 250, 0.6)';

  return (
    <div className={`flex flex-col items-center gap-1${stretch ? ' self-stretch' : ''}`} title={`Deck ${deckNum} channel fader`}>
      {/* Deck label */}
      <div className="text-text-muted text-[10px] font-mono tracking-wider">
        {deckNum}
      </div>

      {/* Fader track */}
      <div
        ref={trackRef}
        className={`relative cursor-pointer select-none${stretch ? ' flex-1' : ''}`}
        style={{ touchAction: 'none', width: thumbWidth + (touch ? 6 : 4), ...(!stretch ? { height: TRACK_HEIGHT } : { minHeight: TRACK_HEIGHT }) }}
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerUp}
        onPointerCancel={handlePointerUp}
        onContextMenu={(e) => { e.preventDefault(); setVolume(1); }}
        onDoubleClick={() => setVolume(1)}
      >
        {/* Track groove */}
        <div
          data-ui="fader-slot"
          data-cut={isCut || undefined}
          className={`absolute rounded-full ${
            isCut
              ? 'border'
              : 'bg-dark-bgTertiary border border-dark-border'
          }`}
          style={{
            left: '50%',
            transform: 'translateX(-50%)',
            width: 6,
            top: 0,
            bottom: 0,
            ...(isCut ? { backgroundColor: cutColor, borderColor: cutColor } : {}),
          }}
        />

        {/* Filled portion — shows fader gain level during scratch */}
        {isFaderActive && (
          <div
            data-ui="fader-level"
            className="absolute rounded-full"
            style={{
              left: '50%',
              transform: 'translateX(-50%)',
              width: 6,
              bottom: 0,
              height: `${scratchFaderGain * 100}%`,
              backgroundColor: isB ? 'rgba(248, 113, 113, 0.4)' : 'rgba(96, 165, 250, 0.4)',
              transition: 'height 20ms linear',
            }}
          />
        )}

        {/* Thumb */}
        <div
          data-ui="fader-cap"
          className={`absolute rounded-sm border ${
            dragging
              ? 'bg-text-muted border-text-secondary'
              : isCut
                ? 'border-dark-border'
                : 'bg-dark-borderLight border-dark-border hover:bg-text-muted'
          }`}
          style={{
            width: thumbWidth,
            height: thumbHeight,
            left: '50%',
            transform: 'translateX(-50%)',
            top: thumbTop,
            transition: dragging ? 'none' : 'top 0.05s ease-out',
            backgroundColor: isCut ? cutColor : undefined,
          }}
        />

        {/* CUT label overlay */}
        {isCut && (
          <div
            className="absolute inset-0 flex items-center justify-center pointer-events-none"
          >
            <span
              data-ui="badge"
              className="text-[8px] font-mono font-bold tracking-wider"
              style={{ color: deckAccent(isB ? 'B' : 'A') }}
            >
              CUT
            </span>
          </div>
        )}
      </div>

      {/* dB readout */}
      <div className="text-text-muted text-[9px] font-mono">
        {volumeToDb(volume)}
      </div>

      {/* Trim/auto-gain indicator */}
      {trimGain !== 0 && (
        <div className="text-[8px] font-mono text-accent-primary opacity-70" title={`Auto-gain trim: ${trimGain > 0 ? '+' : ''}${trimGain.toFixed(1)}dB`}>
          AG {trimGain > 0 ? '+' : ''}{trimGain.toFixed(0)}
        </div>
      )}
    </div>
  );
};
