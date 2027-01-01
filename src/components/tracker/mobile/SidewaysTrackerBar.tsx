/**
 * The one row of tools above the grid on a phone held sideways (owner 2026-12-29, "A: piano keys below"): Record, Play,
 * tempo, pattern, instrument, octave, note off, clear, edit actions and panels. A value or a group opens a small box under
 * its button, so the row needs no steppers and the grid keeps the height.
 *
 * SidewaysPlayButtons is what is left of it while the song plays: the keys and this row fold away for the pattern.
 */
import React, { useState } from 'react';
import { Circle, Delete, Play, Square } from 'lucide-react';
import * as Tone from 'tone';
import { useShallow } from 'zustand/react/shallow';
import { useCursorStore, useEditorStore, useInstrumentStore, useTrackerStore, useTransportStore } from '@stores';
import { useUIStore } from '@stores/useUIStore';
import { useMixerStore } from '@stores/useMixerStore';
import { useMobilePanelStore, type MobilePanelEntry } from '@stores/useMobilePanelStore';
import { PHONE_INSTRUMENT_SHEET } from '@components/instruments/mobile/phoneInstrumentSheetId';
import { useHoldRepeat } from '@hooks/useHoldRepeat';
import { useSongCapabilities } from '@/hooks/useSongCapabilities';
import { instrumentDisplayName } from '@/lib/instruments/instrumentDisplayName';
import { TYPING_OCTAVE_HIGHEST, TYPING_OCTAVE_LOWEST } from '@/lib/tracker/noteValue';
import { haptics } from '@/utils/haptics';
import { Button } from '../../ui/Button';
import { cellEditActions, type CellClipboard } from './cellEditActions';

export const TARGET = 'h-11 min-w-[44px] !px-1 shrink-0 text-[11px]';
type Box = 'BPM' | 'Pattern' | 'Octave' | 'Edit' | 'Panels';

export const playSong = () => {
  void Tone.start();
  const transport = useTransportStore.getState();
  // Pattern loop is the store's default; Play here plays the song, as in MobileTransportBar.
  if (!transport.isPlaying) transport.setIsLooping(false);
  transport.togglePlayPause().catch(console.error);
};

/** A small label over its value, the face of a button that opens a stepper. */
const Value: React.FC<{ label: string; value: string }> = ({ label, value }) => (
  <span className="flex flex-col items-center leading-tight">
    <span className="text-[10px] text-text-muted">{label}</span>
    <span className="font-mono text-accent-primary">{value}</span>
  </span>
);

export type StepName = 'BPM' | 'Pattern' | 'Octave';
export interface Stepping { value: string; big: number; step: (by: number) => void }

/** Tempo, pattern and octave as steppers: shared by the bar of a phone held sideways and the one of a phone held upright. */
export function useBarSteps(): Record<StepName, Stepping> {
  const bpm = useTransportStore((s) => s.bpm);
  const { patternIndex, patternCount } = useTrackerStore(useShallow((s) => ({ patternIndex: s.currentPatternIndex, patternCount: s.patterns.length })));
  const octave = useEditorStore((s) => s.currentOctave);
  return {
    BPM: { value: String(Number(bpm.toFixed(2))), big: 10, step: (by) => {
      const s = useTransportStore.getState();
      s.setBPM(Math.max(20, Math.min(999, s.bpm + by)));
    } },
    Pattern: { value: String(patternIndex).padStart(2, '0'), big: 10, step: (by) => {
      const s = useTrackerStore.getState();
      s.setCurrentPattern(Math.max(0, Math.min(patternCount - 1, s.currentPatternIndex + by)));
    } },
    // The keys show two octaves: this one and the next.
    Octave: { value: String(octave), big: 0, step: (by) => {
      const s = useEditorStore.getState();
      s.setCurrentOctave(Math.max(TYPING_OCTAVE_LOWEST, Math.min(TYPING_OCTAVE_HIGHEST, s.currentOctave + by)));
    } },
  };
}

/** The inside of a stepper box: ten down, one down (held: repeats), the value, one up, ten up. */
export const StepperRow: React.FC<{ name: StepName; stepping: Stepping; wide?: boolean }> = ({ name, stepping, wide }) => {
  const hold = useHoldRepeat((dir) => { haptics.selection(); stepping.step(dir); });
  const one = wide ? 'flex-1' : 'w-14';
  return (
    <div className="flex items-center gap-1">
      {stepping.big > 0 && <Button variant="default" size="sm" className={`${TARGET} ${wide ? 'w-14' : ''}`} aria-label={`${name} down ${stepping.big}`} onClick={() => stepping.step(-stepping.big)}>−{stepping.big}</Button>}
      <Button variant="default" size="sm" className={`${TARGET} ${one}`} aria-label={`${name} down`} {...hold(-1)}>−</Button>
      <span className="w-14 text-center font-mono text-sm text-accent-primary">{stepping.value}</span>
      <Button variant="default" size="sm" className={`${TARGET} ${one}`} aria-label={`${name} up`} {...hold(1)}>+</Button>
      {stepping.big > 0 && <Button variant="default" size="sm" className={`${TARGET} ${wide ? 'w-14' : ''}`} aria-label={`${name} up ${stepping.big}`} onClick={() => stepping.step(stepping.big)}>+{stepping.big}</Button>}
    </div>
  );
};

/** One button per panel a phone keeps in a sheet, and what the status line held (Knobs, Loudness meter). */
export const PanelsGrid: React.FC<{ onPick: () => void; sort?: (panels: MobilePanelEntry[]) => MobilePanelEntry[] }> = ({ onPick, sort }) => {
  const registered = useMobilePanelStore((s) => s.panels);
  // A second tap on the button of the panel that is open closes it.
  const openPanelId = useMobilePanelStore((s) => s.openPanelId);
  const panels = sort ? sort(registered) : registered;
  return (
    <div className="grid grid-cols-3 gap-1">
      {panels.map((panel) => (
        <Button variant={openPanelId === panel.id ? 'primary' : 'default'} size="sm" key={panel.id} className="h-11 !px-3 text-[11px]"
          aria-pressed={openPanelId === panel.id}
          onClick={() => { onPick(); if (panel.onPress) panel.onPress(); else useMobilePanelStore.getState().togglePanel(panel.id); }}>{panel.title}</Button>
      ))}
    </div>
  );
};

interface SidewaysTrackerBarProps extends CellClipboard {
  onNoteOff: () => void;
  onDelete: () => void;
}

export const SidewaysTrackerBar: React.FC<SidewaysTrackerBarProps> = ({ onNoteOff, onDelete, ...clipboard }) => {
  const isPlaying = useTransportStore((s) => s.isPlaying);
  const recordMode = useEditorStore((s) => s.recordMode);
  const instrument = useInstrumentStore((s) => s.instruments.find((i) => i.id === s.currentInstrumentId));
  const hasNoteOff = useSongCapabilities().has('note-off');
  const onNote = useCursorStore((s) => s.cursor.columnType === 'note');
  const [open, setOpen] = useState<Box | null>(null);
  const steps = useBarSteps();
  const stepping = open === 'BPM' || open === 'Pattern' || open === 'Octave' ? steps[open] : null;
  const opener = (box: Box, face: React.ReactNode, className = '') => (
    <Button variant="default" size="sm" className={`${TARGET} ${className} ${open === box ? '!bg-dark-bgActive' : ''}`} aria-label={box}
      aria-expanded={open === box} onClick={() => { haptics.selection(); setOpen(open === box ? null : box); }}>{face}</Button>
  );

  return (
    <div data-sideways-bar className={`relative z-40 shrink-0 flex items-center gap-1 px-1 py-0.5 border-b ${
      recordMode ? 'bg-accent-error/10 border-accent-error/30' : 'bg-dark-bgSecondary border-dark-border'}`}>
      <Button variant="danger" size="sm" className={`${TARGET} w-11 ${recordMode ? '' : 'bg-dark-bgTertiary text-text-muted'}`} aria-label="Record" aria-pressed={recordMode}
        onClick={() => { haptics.heavy(); useEditorStore.getState().toggleRecordMode(); }}>
        <Circle size={16} fill={recordMode ? 'currentColor' : 'none'} />
      </Button>
      <Button variant="primary" size="sm" className={`${TARGET} w-11`} aria-label={isPlaying ? 'Stop' : 'Play Song'} onClick={playSong}>
        {isPlaying ? <Square size={16} /> : <Play size={16} />}
      </Button>
      {/* At least their old width, and as wide as the name: in the bitmap fonts "Pattern" and "Octave" were wider than a fixed box. */}
      {opener('BPM', <Value label="BPM" value={steps.BPM.value} />, '!min-w-14')}
      {opener('Pattern', <Value label="Pattern" value={steps.Pattern.value} />, '!min-w-14')}
      <Button variant="default" size="sm" className="h-11 min-w-0 flex-1 !px-2 text-[11px]" aria-label="Instruments" title="Open the instrument list"
        onClick={() => { haptics.selection(); useMobilePanelStore.getState().openPanel(PHONE_INSTRUMENT_SHEET); }}>
        <span className="truncate">
          {instrument && <span className="mr-1.5 font-mono text-text-muted">{String(instrument.id).padStart(2, '0')}</span>}
          {instrument ? instrumentDisplayName(instrument) : 'No instrument'}
        </span>
      </Button>
      {opener('Octave', <Value label="Octave" value={steps.Octave.value} />, '!min-w-12')}
      {hasNoteOff && onNote && (
        <Button variant="default" size="sm" className={`${TARGET} !px-2`} onClick={() => { haptics.medium(); onNoteOff(); }}>Note off</Button>
      )}
      <Button variant="default" size="sm" className={`${TARGET} w-11`} aria-label="Clear cell" onClick={() => { haptics.medium(); onDelete(); }}><Delete size={18} /></Button>
      {opener('Edit', 'Edit')}
      {opener('Panels', 'Panels', '!px-2')}

      {open && (
        <>
          <div data-box-backdrop className="fixed inset-0 z-40" onPointerDown={() => setOpen(null)} />
          <div role="group" aria-label={open} data-sideways-box={open}
            className={`absolute top-full z-50 mt-1 rounded border border-dark-borderLight bg-dark-bgSecondary p-1 shadow-xl ${stepping && open !== 'Octave' ? 'left-24' : 'right-1'}`}>
            {stepping && <StepperRow name={open as StepName} stepping={stepping} />}
            {open === 'Edit' && (
              <div className="grid grid-cols-4 gap-1">
                {cellEditActions(clipboard).map(({ label, run }) => (
                  <Button variant="default" size="sm" key={label} className="h-11 !px-2 text-[11px]" onClick={() => { haptics.success(); run(); }}>{label}</Button>
                ))}
              </div>
            )}
            {open === 'Panels' && <PanelsGrid onPick={() => setOpen(null)} />}
          </div>
        </>
      )}
    </div>
  );
};

/** While the song plays: mute the cursor's channel, the knob bank, the keys back, stop. In the corner of the right thumb. */
export const SidewaysPlayButtons: React.FC<{ onShowKeys: () => void }> = ({ onShowKeys }) => {
  const channel = useCursorStore((s) => s.cursor.channelIndex);
  const muted = useMixerStore((s) => !!s.channels[channel]?.muted);
  const target = 'h-11 min-w-[52px] !px-2 text-[11px] shadow-lg';
  return (
    <div data-sideways-play className="absolute bottom-2 right-2 z-30 flex gap-1.5 safe-area-bottom">
      <Button variant={muted ? 'danger' : 'default'} size="sm" className={target} aria-pressed={muted}
        onClick={() => { haptics.medium(); useTrackerStore.getState().toggleChannelMute(channel); }}>Mute</Button>
      <Button variant="default" size="sm" className={target} onClick={() => useUIStore.getState().toggleBottomPanel('knobs')}>Knobs</Button>
      <Button variant="default" size="sm" className={target} onClick={onShowKeys}>Keys</Button>
      <Button variant="primary" size="sm" className={`${target} w-16`} aria-label="Stop" onClick={playSong}><Square size={16} /></Button>
    </div>
  );
};
