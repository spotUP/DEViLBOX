/**
 * DJPitchSlider - Technics SL-1200 style pitch fader
 *
 * Custom-drawn vertical fader:
 * - Thin center groove (the track)
 * - Rectangular handle showing the current value
 * - Center reference mark at 0 position
 * - Range: -16 to +16 semitones
 * - Double-click / right-click to reset
 */

import React, { useState, useCallback, useRef, useEffect } from 'react';
import { useTransportStore } from '@stores/useTransportStore';
import { Toggle } from '@components/controls/Toggle';
import { Fader } from '@components/controls/Fader';
import { SheetAction, SheetBody, SheetStepper, SheetSwitch } from '@components/tracker/mobile/sheetParts';

interface DJPitchSliderProps {
  className?: string;
  onPitchChange?: (semitones: number) => void;
}

const MIN_PITCH = -16;
const MAX_PITCH = 16;
const PITCH_RANGE = 32; // MAX - MIN
const HANDLE_H = 24;   // px — height of the fader cap
const EDGE_PAD = 4;    // px — keep handle inside housing at extremes

export const DJPitchSlider: React.FC<DJPitchSliderProps> = ({
  className = '',
  onPitchChange,
}) => {
  // Read from global store (updated by W commands)
  const globalPitch = useTransportStore((state) => state.globalPitch);
  const setGlobalPitch = useTransportStore((state) => state.setGlobalPitch);

  const trackerKeyLock = useTransportStore((state) => state.trackerKeyLock);

  const [pitch, setPitch] = useState(globalPitch);
  const [isDragging, setIsDragging] = useState(false);

  // Sync local pitch with global store when it changes externally (from W commands)
  useEffect(() => {
    if (!isDragging) {
      setPitch(globalPitch);
    }
  }, [globalPitch, isDragging]);

  const trackRef = useRef<HTMLDivElement>(null);
  const dragRef  = useRef({ startY: 0, startPitch: 0 });

  // Use ref for pitch to prevent stale closures in drag callbacks (TB-303 pattern)
  const pitchRef = useRef(0);
  useEffect(() => {
    pitchRef.current = pitch;
  }, [pitch]);

  // ── Audio ──────────────────────────────────────────────────────────
  const applyPitch = useCallback((raw: number) => {
    const clamped = Math.max(MIN_PITCH, Math.min(MAX_PITCH, raw));
    setPitch(clamped);

    // The store is the one path to the sound: installPitchStateSync applies it
    // to the engines (during playback and when stopped)
    setGlobalPitch(clamped);

    onPitchChange?.(clamped);
  }, [onPitchChange, setGlobalPitch]);

  // Key Lock: re-apply the current slider position with the new tempo/pitch split
  const handleKeyLock = useCallback((enabled: boolean) => {
    useTransportStore.getState().setTrackerKeyLock(enabled);
  }, []);

  const resetPitch = useCallback(() => {
    setPitch(0);

    // Update global pitch in store (applied to the engines by installPitchStateSync)
    setGlobalPitch(0);

    onPitchChange?.(0);
  }, [onPitchChange, setGlobalPitch]);

  // ── Drag ───────────────────────────────────────────────────────────
  // Pointer events, not mouse events: a pitch fader that ignores a finger is
  // the most visible touch failure in the app. `Fader.tsx` is the reference
  // shape — capture the pointer so the drag follows it off the track, and
  // treat `pointercancel` as a release so a stolen pointer cannot leave the
  // deck detuned.
  const activePointerRef = useRef<number | null>(null);

  const handlePointerDown = useCallback((e: React.PointerEvent) => {
    if (activePointerRef.current !== null) return; // second finger: ignore
    e.preventDefault();
    try {
      (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    } catch {
      /* no pointer capture in this environment */
    }
    activePointerRef.current = e.pointerId;
    dragRef.current = { startY: e.clientY, startPitch: pitchRef.current };
    setIsDragging(true);
  }, []); // Remove pitch dependency - use pitchRef.current instead

  const handlePointerMove = useCallback((e: React.PointerEvent) => {
    if (activePointerRef.current !== e.pointerId) return;
    e.preventDefault();
    const h = trackRef.current?.clientHeight ?? 1;
    const usable = h - HANDLE_H - EDGE_PAD * 2;
    const dy = e.clientY - dragRef.current.startY;
    applyPitch(dragRef.current.startPitch - (dy / usable) * PITCH_RANGE);
  }, [applyPitch]);

  const handlePointerUp = useCallback((e: React.PointerEvent) => {
    if (activePointerRef.current !== e.pointerId) return;
    try {
      (e.currentTarget as HTMLElement).releasePointerCapture(e.pointerId);
    } catch {
      /* already released */
    }
    activePointerRef.current = null;
    setIsDragging(false);
  }, []);

  /**
   * A pointer can be taken away without ever sending `pointerup` — the browser
   * steals it for a system gesture, or the captured element is re-created by a
   * render. `lostpointercapture` is the only event that always arrives, so it
   * ends the drag too. Without it the "one pointer at a time" guard below
   * latches and the control is dead until remount — "the sliders stopped
   * working after some pulls" (2026-09-22).
   */
  const handleLostPointerCapture = useCallback((e: React.PointerEvent) => {
    if (activePointerRef.current !== e.pointerId) return;
    activePointerRef.current = null;
    setIsDragging(false);
  }, []);

  // ── Layout ─────────────────────────────────────────────────────────
  // 0 = top of track (+12 st), 1 = bottom (-12 st)
  const frac = (MAX_PITCH - pitch) / PITCH_RANGE;
  const handleTop = `calc(${EDGE_PAD}px + ${frac} * (100% - ${HANDLE_H + EDGE_PAD * 2}px))`;

  const displayValue = pitch > 0 ? `+${pitch.toFixed(1)}` : pitch.toFixed(1);
  const atCenter = Math.abs(pitch) < 0.05;

  return (
    <div
      data-ui="pitch-slider"
      className={`flex flex-col items-center py-2 gap-1 select-none ${className}`}
      style={{ width: 52 }}
    >
      {/* Label */}
      <span data-ui="pitch-label" className="text-[9px] font-mono text-text-muted uppercase tracking-wider flex-shrink-0">
        Pitch
      </span>

      {/* ── Scale + Housing ─────────────────────────────────────────── */}
      <div className="relative flex-1 min-h-0 w-full">

      {/* Scale marks — overlaps housing, ticks point at groove */}
      <div data-ui="pitch-scale" className="absolute inset-y-0 z-10 pointer-events-none flex flex-col justify-between py-[4px]" style={{ left: 0, width: 18 }}>
        {['+16','','+8','','+4','','0','','-4','','-8','','-16'].map((label, i) => {
          const isMajor = label !== '';
          return (
            <div key={i} className="flex items-center justify-end gap-0" style={{ flex: 1 }}>
              <div className={`h-px flex-shrink-0 ${isMajor ? 'w-1.5' : 'w-1'} ${label === '0' ? 'bg-accent-warning/40' : 'bg-text-muted/30'}`} />
            </div>
          );
        })}
      </div>

      {/* Housing — full width, sits behind scale */}
      <div className="absolute inset-0">



        {/* Track groove — thin vertical line down the center */}
        <div
          data-ui="pitch-groove"
          className="absolute top-2 bottom-2 left-1/2 w-[3px] -translate-x-px pointer-events-none bg-dark-border"
        />

        {/* Draggable area */}
        <div
          ref={trackRef}
          className="absolute inset-0 cursor-ns-resize"
          style={{ touchAction: 'none' }}
          onPointerDown={handlePointerDown}
          onPointerMove={handlePointerMove}
          onPointerUp={handlePointerUp}
          onPointerCancel={handlePointerUp}
          onLostPointerCapture={handleLostPointerCapture}
          onDoubleClick={resetPitch}
          onContextMenu={(e) => { e.preventDefault(); resetPitch(); }}
          title="Drag to change pitch. Double-click or right-click to reset"
        />

        {/* ── Fader handle (SL-1200 style) ─────────────────────────── */}
        <div
          data-ui="pitch-handle-box"
          className="absolute inset-x-1 pointer-events-none"
          style={{ height: HANDLE_H, top: handleTop }}
        >
          {/* Handle body */}
          <div
            data-ui="pitch-handle"
            className={`absolute inset-0 rounded-[2px] transition-colors duration-75 border ${
              isDragging ? 'border-accent-warning/50' : 'border-dark-border'
            }`}
            style={{
              background: isDragging
                ? 'linear-gradient(to bottom, #2a2010 0%, var(--color-bg) 50%, #221a0a 100%)'
                : 'linear-gradient(to bottom, var(--color-bg-tertiary) 0%, var(--color-bg) 50%, var(--color-bg-secondary) 100%)',
              boxShadow: isDragging
                ? 'inset 0 1px 0 rgba(251,191,36,0.15)'
                : 'inset 0 1px 0 rgba(255,255,255,0.08)',
            }}
          >
            {/* Value readout inside the cap: the side scale had no room for numbers */}
            <span
              data-ui="pitch-value"
              className={`absolute inset-0 flex items-center justify-center text-[10px] font-mono leading-none ${
                atCenter ? 'text-text-muted' : 'text-accent-warning'
              }`}
            >
              {displayValue}
            </span>
          </div>
        </div>
      </div>{/* Housing */}
      </div>{/* Scale + Housing */}

      <div className="flex-shrink-0">
        <Toggle
          label="Key Lock"
          size="sm"
          value={trackerKeyLock}
          onChange={handleKeyLock}
          title={trackerKeyLock ? 'Key Lock ON — pitch slider changes tempo only' : 'Key Lock OFF — pitch and tempo coupled'}
        />
      </div>
    </div>
  );
};

/**
 * The Pitch sheet of a phone held upright: one wide slider, steps of a semitone, Reset and Key Lock as large buttons.
 * The store is the one path to the sound, as for the fader above.
 */
export const PhonePitchSheet: React.FC = () => {
  const pitch = useTransportStore((state) => state.globalPitch);
  const setGlobalPitch = useTransportStore((state) => state.setGlobalPitch);
  const keyLock = useTransportStore((state) => state.trackerKeyLock);
  const set = (raw: number) => setGlobalPitch(Math.max(MIN_PITCH, Math.min(MAX_PITCH, Math.round(raw * 10) / 10)));
  const shown = `${pitch > 0 ? '+' : ''}${pitch.toFixed(1)}`;
  return (
    <SheetBody name="pitch">
      <div className="flex items-center gap-2">
        <span className="w-6 text-right font-mono text-[10px] text-text-muted">{MIN_PITCH}</span>
        <div className="min-w-0 flex-1">
          <Fader orientation="horizontal" size="touch" fillWidth min={MIN_PITCH} max={MAX_PITCH} value={pitch} onChange={set} doubleClickValue={0}
            color="accent-warning" title={`Pitch ${shown} semitones`} />
        </div>
        <span className="w-6 font-mono text-[10px] text-text-muted">+{MAX_PITCH}</span>
      </div>
      <div className="grid grid-cols-3 items-end gap-2 max-[359px]:grid-cols-1">
        <SheetStepper name="Semitones" value={shown} canDown={pitch > MIN_PITCH} canUp={pitch < MAX_PITCH}
          onStep={(dir) => set(Math.round(useTransportStore.getState().globalPitch) + dir)} />
        <SheetAction disabled={pitch === 0} onClick={() => setGlobalPitch(0)}>Reset to 0</SheetAction>
        <SheetSwitch on={keyLock} onClick={() => useTransportStore.getState().setTrackerKeyLock(!keyLock)}
          title={keyLock ? 'Key Lock on: the slider changes the tempo only' : 'Key Lock off: pitch and tempo move together'}>Key Lock</SheetSwitch>
      </div>
    </SheetBody>
  );
};

/**
 * Compact horizontal version for tight spaces
 */
export const DJPitchSliderHorizontal: React.FC<DJPitchSliderProps> = ({
  className = '',
  onPitchChange,
}) => {
  // Read from global store (updated by W commands)
  const globalPitch = useTransportStore((state) => state.globalPitch);
  const setGlobalPitch = useTransportStore((state) => state.setGlobalPitch);

  const [pitchSemitones, setPitchSemitones] = useState(globalPitch);

  // Sync local pitch with global store when it changes externally (from W commands)
  useEffect(() => {
    setPitchSemitones(globalPitch);
  }, [globalPitch]);

  const handlePitchChange = useCallback((e: React.ChangeEvent<HTMLInputElement>) => {
    const newValue = parseFloat(e.target.value);
    setPitchSemitones(newValue);

    // Update global pitch in store (applied to the engines by installPitchStateSync)
    setGlobalPitch(newValue);

    onPitchChange?.(newValue);
  }, [onPitchChange, setGlobalPitch]);

  const handleDoubleClick = useCallback(() => {
    setPitchSemitones(0);

    // Update global pitch in store (applied to the engines by installPitchStateSync)
    setGlobalPitch(0);

    onPitchChange?.(0);
  }, [onPitchChange, setGlobalPitch]);

  const displayValue = pitchSemitones > 0
    ? `+${pitchSemitones.toFixed(1)}`
    : pitchSemitones.toFixed(1);

  return (
    <div className={`flex items-center gap-2 ${className}`}>
      <div className="text-[9px] font-mono text-text-muted uppercase">Pitch</div>
      <div className="text-[8px] font-mono text-text-muted/50">-12</div>
      <input
        type="range"
        min="-12"
        max="12"
        step="0.1"
        value={pitchSemitones}
        onChange={handlePitchChange}
        onDoubleClick={handleDoubleClick}
        className="flex-1 min-w-[100px] max-w-[150px] accent-amber-500"
        style={{ cursor: 'ew-resize' }}
      />
      <div className="text-[8px] font-mono text-text-muted/50">+12</div>
      <div
        className="text-[11px] font-mono font-bold text-accent-warning min-w-[35px] text-center cursor-pointer select-none"
        onDoubleClick={handleDoubleClick}
        title="Double-click to reset"
      >
        {displayValue}
      </div>
    </div>
  );
};
