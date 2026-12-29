/**
 * MobileTransportBar — Combined header + transport for the tablet tracker (a phone has UprightTrackerBar or SidewaysTrackerBar).
 * Record, Play, tempo, pattern and instrument; every target 44 px or more. The channel is stepped
 * in the grid's own header. One row when the phone is held sideways; the instrument wraps to a
 * second row when held upright.
 */

import React, { useCallback } from 'react';
import { ChevronUp, Circle, Play, Square } from 'lucide-react';
import * as Tone from 'tone';
import { useTransportStore, useTrackerStore, useEditorStore, useInstrumentStore } from '@stores';
import { useHoldRepeat } from '@hooks/useHoldRepeat';
import { haptics } from '@/utils/haptics';
import { useShallow } from 'zustand/react/shallow';
import { CustomSelect } from '@components/common/CustomSelect';
import { instrumentDisplayName } from '@/lib/instruments/instrumentDisplayName';
import { useResponsiveSafe } from '@/contexts/ResponsiveContext';
import { useMobilePanelStore } from '@stores/useMobilePanelStore';
import { PHONE_INSTRUMENT_SHEET } from '@components/instruments/mobile/phoneInstrumentSheetId';
import { Button } from '../../ui/Button';

interface MobileTransportBarProps {
  /** Format label (e.g. "furnace") when in custom format mode */
  formatLabel?: string;
}

/** A touch target: 44 px each way. */
const TARGET = 'w-11 h-11 !p-0 flex-shrink-0';

/** Stepper: label, [−] value [+] */
const MiniStepper: React.FC<{
  label: string;
  value: string | number;
  /** Step by one; the right mouse button passes big=true. */
  onStep: (dir: 1 | -1, big: boolean) => void;
  disabled?: { min?: boolean; max?: boolean };
}> = ({ label, value, onStep, disabled }) => {
  const hold = useHoldRepeat((dir, big) => { haptics.selection(); onStep(dir, big); });
  return (
  <div className="flex items-center flex-shrink-0">
    <Button variant="default" size="sm"
      {...hold(-1)}
      disabled={disabled?.min}
      aria-label={`${label} down`}
      className={`${TARGET} rounded-r-none`}
    >
      −
    </Button>
    <span className="min-w-[40px] h-11 px-1 flex flex-col items-center justify-center bg-dark-bg">
      <span className="text-[10px] text-text-muted leading-none">{label}</span>
      <span className="text-[11px] font-mono text-accent-primary leading-tight">{value}</span>
    </span>
    <Button variant="default" size="sm"
      {...hold(1)}
      disabled={disabled?.max}
      aria-label={`${label} up`}
      className={`${TARGET} rounded-l-none`}
    >
      +
    </Button>
  </div>
  );
};

export const MobileTransportBar: React.FC<MobileTransportBarProps> = ({ formatLabel }) => {
  const isPlaying = useTransportStore((s) => s.isPlaying);
  const bpm = useTransportStore((s) => s.bpm);
  const togglePlayPause = useTransportStore((s) => s.togglePlayPause);
  const setBPM = useTransportStore((s) => s.setBPM);

  const currentPatternIndex = useTrackerStore((s) => s.currentPatternIndex);
  const patternCount = useTrackerStore((s) => s.patterns.length);
  const setCurrentPattern = useTrackerStore((s) => s.setCurrentPattern);

  const recordMode = useEditorStore((s) => s.recordMode);
  const toggleRecordMode = useEditorStore((s) => s.toggleRecordMode);

  const { instruments, currentInstrumentId, setCurrentInstrument } = useInstrumentStore(useShallow((s) => ({
    instruments: s.instruments,
    currentInstrumentId: s.currentInstrumentId,
    setCurrentInstrument: s.setCurrentInstrument,
  })));

  const { isPhone } = useResponsiveSafe();
  const current = instruments.find((i) => i.id === currentInstrumentId);

  const handlePlay = useCallback(() => {
    Tone.start();
    // Pattern loop is the store's default; Play here plays the song, as Play Song does on the desktop.
    const transport = useTransportStore.getState();
    if (!transport.isPlaying) transport.setIsLooping(false);
    togglePlayPause().catch(console.error);
  }, [togglePlayPause]);

  const handleRecord = useCallback(() => {
    haptics.heavy();
    toggleRecordMode();
  }, [toggleRecordMode]);

  return (
    <div className={`flex-shrink-0 flex flex-wrap items-center gap-1 px-1.5 py-1 border-b safe-area-top ${
      recordMode ? 'bg-accent-error/10 border-accent-error/30' : 'bg-dark-bgSecondary border-dark-border'
    }`}>
      {/* Record */}
      <Button variant="danger" size="sm"
        onClick={handleRecord}
        aria-label="Record"
        aria-pressed={recordMode}
        className={`${TARGET} ${recordMode ? '' : 'bg-dark-bgTertiary text-text-muted'}`}
      >
        <Circle size={16} fill={recordMode ? 'currentColor' : 'none'} />
      </Button>

      {/* Play/Stop */}
      <Button variant="primary" size="sm"
        onClick={handlePlay}
        aria-label={isPlaying ? 'Stop' : 'Play Song'}
        className={TARGET}
      >
        {isPlaying ? <Square size={16} /> : <Play size={16} />}
      </Button>

      {/* Format label */}
      {formatLabel && (
        <span className="text-[11px] text-accent-primary flex-shrink-0">{formatLabel}</span>
      )}

      {/* BPM */}
        <MiniStepper
          label="BPM"
          value={Number(bpm.toFixed(2))}
          onStep={(dir, big) => setBPM(Math.max(20, Math.min(999, useTransportStore.getState().bpm + dir * (big ? 10 : 1))))}
          disabled={{ min: bpm <= 20, max: bpm >= 999 }}
        />

      {/* Pattern */}
        <MiniStepper
          label="Pattern"
          value={currentPatternIndex.toString().padStart(2, '0')}
          onStep={(dir, big) => {
            const s = useTrackerStore.getState();
            setCurrentPattern(Math.max(0, Math.min(s.patterns.length - 1, s.currentPatternIndex + dir * (big ? 10 : 1))));
          }}
          disabled={{ min: currentPatternIndex <= 0, max: currentPatternIndex >= patternCount - 1 }}
        />

      {/* Instrument: on a phone the name opens the full list, on a tablet (list at the side) it is a short menu */}
      {isPhone ? (
        <Button variant="default" size="sm"
          onClick={() => { haptics.selection(); useMobilePanelStore.getState().openPanel(PHONE_INSTRUMENT_SHEET); }}
          aria-label="Instruments"
          title="Open the instrument list"
          className="h-11 px-2 flex-1 min-w-[56px] !justify-between text-[11px]"
        >
          <span className="truncate">
            {current && <span className="font-mono text-text-muted mr-1.5">{String(current.id).padStart(2, '0')}</span>}
            {current ? instrumentDisplayName(current) : 'No instrument'}
          </span>
          <ChevronUp size={14} className="flex-shrink-0" />
        </Button>
      ) : (
        <CustomSelect
          value={String(currentInstrumentId ?? 1)}
          onChange={(v) => { haptics.selection(); setCurrentInstrument(parseInt(v, 10)); }}
          options={instruments.map((inst) => ({
            value: String(inst.id),
            label: instrumentDisplayName(inst),
          }))}
          title="Instrument"
          className="text-[11px] bg-dark-bgTertiary border border-dark-borderLight rounded h-11 px-2 text-text-primary truncate flex-1 min-w-[56px]"
        />
      )}
    </div>
  );
};

export default MobileTransportBar;
