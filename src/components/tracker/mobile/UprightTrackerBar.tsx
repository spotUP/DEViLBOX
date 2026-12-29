/**
 * The two rows above the grid on a phone held upright (owner 2026-12-29, "A: two rows on top, 17 pattern rows"):
 * Record, Play, Pattern, BPM and Panels; then the instrument, the channel of the cursor, Mute and Solo.
 *
 * It takes the place of four rows (transport, instrument, panel strip, channel header) and of the status line. A value or
 * a group opens a box under the rows: the steppers, every channel of the song, every panel. What the status line showed
 * (row, column, mode, the state of the sound) stands in the Panels box, with Knobs and the loudness meter as buttons.
 */
import React, { useState } from 'react';
import { Circle, Play, Square } from 'lucide-react';
import { useShallow } from 'zustand/react/shallow';
import { useCursorStore, useEditorStore, useInstrumentStore, useTrackerStore, useTransportStore } from '@stores';
import { useMixerStore } from '@stores/useMixerStore';
import { useMobilePanelStore } from '@stores/useMobilePanelStore';
import { PHONE_INSTRUMENT_SHEET } from '@components/instruments/mobile/phoneInstrumentSheetId';
import { TrackerStatusContent, AudioStateBadge } from '@components/layout/StatusBar';
import { instrumentDisplayName } from '@/lib/instruments/instrumentDisplayName';
import { haptics } from '@/utils/haptics';
import { Button } from '../../ui/Button';
import { ChannelColorPicker } from '../ChannelColorPicker';
import { ChannelFxChip } from '../ChannelFxChip';
import { panelBarOrder } from '@components/layout/responsive/MobilePanelBar';
import { PanelsGrid, StepperRow, TARGET, playSong, useBarSteps } from './SidewaysTrackerBar';

type Box = 'Pattern' | 'BPM' | 'Panels' | 'Channel';
const channelLabel = (name: string | undefined, index: number) => name || `Channel ${index + 1}`;

/** Every channel of the song as a button, and the name, colour and effects of the one the cursor is on. */
const ChannelBox: React.FC<{ onPick: () => void }> = ({ onPick }) => {
  const channels = useTrackerStore(useShallow((s) => s.patterns[s.currentPatternIndex]?.channels ?? []));
  const at = useCursorStore((s) => s.cursor.channelIndex);
  const here = channels[at];
  return (
    <div className="flex flex-col gap-1">
      <div className="grid max-h-[40vh] grid-cols-4 gap-1 overflow-y-auto">
        {channels.map((channel, i) => (
          <Button variant="default" size="sm" key={i} aria-pressed={i === at} aria-label={`Go to channel ${i + 1}`}
            className={`h-11 min-w-0 !justify-start border-l-2 !px-1.5 text-[11px] ${i === at ? '!bg-dark-bgActive' : ''} ${channel.muted ? 'opacity-50' : ''}`}
            style={{ borderLeftColor: channel.color ?? undefined }}
            onClick={() => { haptics.selection(); useCursorStore.getState().moveCursorToChannelAndColumn(i, 'note'); onPick(); }}>
            <span className="truncate">{channelLabel(channel.name, i)}</span>
          </Button>
        ))}
      </div>
      <div className="flex items-center gap-1">
        <input type="text" aria-label="Channel name" value={here?.name ?? ''} placeholder={`Channel ${at + 1}`}
          className="h-11 min-w-0 flex-1 rounded border border-dark-borderLight bg-dark-bgTertiary px-2 text-xs text-text-primary outline-none focus:border-accent-primary"
          onChange={(e) => useTrackerStore.getState().updateChannelName(at, e.target.value)}
          onKeyDown={(e) => { if (e.key === 'Enter') (e.target as HTMLInputElement).blur(); }} />
        <ChannelColorPicker currentColor={here?.color ?? null} onColorSelect={(color) => useTrackerStore.getState().setChannelColor(at, color)}
          buttonClassName="!min-w-[44px] !min-h-[44px] !w-11 !h-11" />
        <ChannelFxChip channelIndex={at} />
      </div>
    </div>
  );
};

export const UprightTrackerBar: React.FC<{ formatLabel?: string }> = ({ formatLabel }) => {
  const isPlaying = useTransportStore((s) => s.isPlaying);
  const recordMode = useEditorStore((s) => s.recordMode);
  const instrument = useInstrumentStore((s) => s.instruments.find((i) => i.id === s.currentInstrumentId));
  const channelIndex = useCursorStore((s) => s.cursor.channelIndex);
  const channel = useTrackerStore(useShallow((s) => {
    const c = s.patterns[s.currentPatternIndex]?.channels[channelIndex];
    return { name: c?.name, color: c?.color };
  }));
  // The mixer is the one place that knows mute and solo.
  const { muted, solo } = useMixerStore(useShallow((s) => ({ muted: !!s.channels[channelIndex]?.muted, solo: !!s.channels[channelIndex]?.soloed })));
  // The instrument button beside it already reads that name: a channel named after it shows its number (as the grid header did).
  const channelName = channel.name && (!instrument || channel.name !== instrumentDisplayName(instrument)) ? channel.name : undefined;
  const steps = useBarSteps();
  const [open, setOpen] = useState<Box | null>(null);
  const close = () => setOpen(null);
  const opener = (box: Box, face: React.ReactNode, className: string, style?: React.CSSProperties) => (
    <Button variant="default" size="sm" className={`h-11 min-w-0 !px-1 text-[11px] ${className} ${open === box ? '!bg-dark-bgActive' : ''}`} aria-label={box} style={style}
      aria-expanded={open === box} onClick={() => { haptics.selection(); setOpen(open === box ? null : box); }}>{face}</Button>
  );
  const value = (label: string, digits: string, digitsFirst = false) => (
    <span className="flex items-baseline gap-1 whitespace-nowrap">
      {digitsFirst && <span className="font-mono text-accent-primary">{digits}</span>}
      <span>{label}</span>
      {!digitsFirst && <span className="font-mono text-accent-primary">{digits}</span>}
    </span>
  );

  return (
    <div data-upright-bar className={`relative z-40 shrink-0 flex flex-col gap-1 px-1 py-1 border-b safe-area-top ${
      recordMode ? 'bg-accent-error/10 border-accent-error/30' : 'bg-dark-bgSecondary border-dark-border'}`}>
      <div className="flex items-center gap-1">
        <Button variant="danger" size="sm" className={`${TARGET} w-11 ${recordMode ? '' : 'bg-dark-bgTertiary text-text-muted'}`} aria-label="Record" aria-pressed={recordMode}
          onClick={() => { haptics.heavy(); useEditorStore.getState().toggleRecordMode(); }}>
          <Circle size={16} fill={recordMode ? 'currentColor' : 'none'} />
        </Button>
        <Button variant="primary" size="sm" className={`${TARGET} w-11`} aria-label={isPlaying ? 'Stop' : 'Play Song'} onClick={playSong}>
          {isPlaying ? <Square size={16} /> : <Play size={16} />}
        </Button>
        {opener('Pattern', value('Pattern', steps.Pattern.value), 'flex-1')}
        {opener('BPM', value('BPM', steps.BPM.value, true), 'flex-1')}
        {opener('Panels', 'Panels', 'flex-1')}
      </div>
      <div className="flex items-center gap-1">
        <Button variant="default" size="sm" className="h-11 min-w-0 flex-1 !justify-start !px-2 text-[11px]" aria-label="Instruments" title="Open the instrument list"
          onClick={() => { haptics.selection(); useMobilePanelStore.getState().openPanel(PHONE_INSTRUMENT_SHEET); }}>
          <span className="truncate">
            {instrument && <span className="mr-1.5 font-mono text-text-muted">{String(instrument.id).padStart(2, '0')}</span>}
            {instrument ? instrumentDisplayName(instrument) : 'No instrument'}
          </span>
        </Button>
        {opener('Channel', <span className="truncate">{channelLabel(channelName, channelIndex)}</span>, 'w-[28%] shrink-0', { color: channel.color || 'var(--color-accent)' })}
        <Button variant={muted ? 'danger' : 'default'} size="sm" className={`${TARGET} w-11`} aria-label="Mute" aria-pressed={muted}
          onClick={() => { haptics.medium(); useTrackerStore.getState().toggleChannelMute(channelIndex); }}>M</Button>
        <Button variant={solo ? 'primary' : 'default'} size="sm" className={`${TARGET} w-11`} aria-label="Solo" aria-pressed={solo}
          onClick={() => { haptics.medium(); useTrackerStore.getState().toggleChannelSolo(channelIndex); }}>S</Button>
      </div>

      {open && (
        <>
          <div data-box-backdrop className="fixed inset-0 z-40" onPointerDown={close} />
          <div role="group" aria-label={open} data-upright-box={open}
            className="absolute left-1 right-1 top-full z-50 mt-1 rounded border border-dark-borderLight bg-dark-bgSecondary p-1 shadow-xl">
            {(open === 'Pattern' || open === 'BPM') && <StepperRow name={open} stepping={steps[open]} wide />}
            {open === 'Channel' && <ChannelBox onPick={close} />}
            {open === 'Panels' && (
              <>
                <PanelsGrid onPick={close} sort={panelBarOrder} />
                <div data-status-info className="mt-1 flex flex-wrap items-center justify-between gap-x-3 gap-y-1 border-t border-dark-border px-1 pt-1.5 pb-0.5 font-mono text-[11px]">
                  <TrackerStatusContent />
                  <span className="flex items-center gap-3">
                    {formatLabel && <span className="text-accent-primary">{formatLabel}</span>}
                    <AudioStateBadge />
                  </span>
                </div>
              </>
            )}
          </div>
        </>
      )}
    </div>
  );
};
