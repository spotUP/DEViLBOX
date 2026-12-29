/**
 * A deck and the mixer of a phone held sideways (owner 2026-12-29, "A: decks, mixer, cues and loop in one view"). A tap on
 * the name of the track opens the rest of the deck: pitch, nudge, key lock, pads, scratch, all cues and loops, stems.
 *
 * Held upright (`upright`, owner 2026-12-29, "A: both decks on one screen") a deck is its name, its waveform and Play, Cue,
 * Sync and Loop; UprightDeckMixer under the two decks has filter and volume as knobs and the crossfader. A tap on the
 * name opens the same sheet, with the platter in it.
 */
import React, { useMemo, useRef, useState } from 'react';
import { BottomSheet } from '@components/ui/BottomSheet';
import { Button } from '@components/ui/Button';
import { useDJStore } from '@/stores/useDJStore';
import { heardDeckBpm } from '@/engine/dj/DJAutoSync';
import { deckNumber } from '@/lib/deckIdentity';
import { DeckAudioWaveform } from './DeckAudioWaveform';
import { DeckNudge } from './DeckNudge';
import { DeckPanelTabs } from './DeckPanelTabs';
import { DeckPitchSlider } from './DeckPitchSlider';
import { DeckTrackInfo } from './DeckTrackInfo';
import { DeckTransport } from './DeckTransport';
import { DeckTurntable } from './DeckTurntable';
import { DJLayoutContext, useDJLayoutContext } from './DJLayoutContext';
import { MixerChannelStrip } from './MixerChannelStrip';
import { MixerCrossfader } from './MixerCrossfader';
import { MixerFilterKnob, MixerVolumeKnob } from './MixerEQ';
import { deckAccent } from '@/lib/deckIdentity';
import { useResponsiveSafe } from '@/contexts/ResponsiveContext';
import { toggleDeckLoop } from './autoLoop';
import { useHotCues } from './useHotCues';

type DeckId = 'A' | 'B' | 'C';
const HOLD_TO_DELETE_MS = 600;
const DECK_TEXT: Record<DeckId, string> = { A: 'text-deck-a', B: 'text-deck-b', C: 'text-deck-c' };

/** Cues 1 to 4: a tap sets or jumps, a hold deletes. */
const Cues: React.FC<{ deckId: DeckId }> = ({ deckId }) => {
  const { slots, press } = useHotCues(deckId);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const held = useRef(false);
  const letGo = () => { if (timer.current) clearTimeout(timer.current); timer.current = null; };
  return (
    <>
      {slots.slice(0, 4).map((cue, i) => (
        <Button key={i} variant="default" size="sm" className="!h-full min-h-[44px] min-w-0 !px-1 text-xs" aria-label={`Hot cue ${i + 1}`} aria-pressed={cue !== null}
          title={cue ? 'Tap to jump, hold to delete' : 'Tap to set a cue here'} data-ft-free-height
          style={cue ? { backgroundColor: `${cue.color}55`, borderColor: cue.color } : undefined}
          onPointerDown={() => { held.current = false; letGo(); timer.current = setTimeout(() => { held.current = true; press(i, true); }, HOLD_TO_DELETE_MS); }}
          onPointerUp={letGo} onPointerCancel={letGo} onPointerLeave={letGo}
          onContextMenu={(e) => e.preventDefault()}
          onClick={() => { if (!held.current) press(i); held.current = false; }}>
          <span className="truncate">{cue?.name || i + 1}</span>
        </Button>
      ))}
    </>
  );
};

const clock = (ms: number) => { const sec = Math.max(0, Math.floor(ms / 1000)); return `${Math.floor(sec / 60)}:${String(sec % 60).padStart(2, '0')}`; };

/** The rest of a deck: pitch, nudge, key lock, pads, scratch, all cues and loops, stems; upright also the platter. */
const DeckSheet: React.FC<{ deckId: DeckId; open: boolean; onClose: () => void; upright?: boolean }> = ({ deckId, open, onClose, upright = false }) => {
  const layout = useDJLayoutContext();
  // In the sheet the tabs of the deck stand open.
  const sheetLayout = useMemo(() => ({ ...layout, deck: { ...layout.deck, panel: 'docked' as const, panelBodyHeight: 300, transportButton: 44 } }), [layout]);
  return (
    <BottomSheet isOpen={open} onClose={onClose} title={`Deck ${deckNumber(deckId)}`} snapPoints={[0.96]}>
      <DJLayoutContext.Provider value={sheetLayout}>
        {upright ? (
          <div data-deck-sheet className="flex flex-col gap-2 p-2 [&_[data-deck-loop-controls]]:basis-full [&_[data-deck-loop-controls]]:flex-wrap [&_[data-deck-loop-controls]>div]:flex-wrap [&_button:not(.toggle-switch)]:min-h-[44px] [&_button:not(.toggle-switch)]:min-w-[44px]">
            <div className="flex h-[176px] items-stretch justify-between gap-3">
              <div className="shrink-0"><DeckPitchSlider deckId={deckId} /></div>
              <div className="flex min-w-0 flex-1 items-center justify-center">{open && <DeckTurntable deckId={deckId} size={160} />}</div>
              <div className="grid shrink-0 grid-cols-2 content-center gap-1"><Cues deckId={deckId} /></div>
            </div>
            {/* The clock goes under the tempo where the two do not fit side by side. */}
            <div className="min-w-0 [&_.gap-3]:flex-wrap [&_.gap-3]:gap-y-1"><DeckTrackInfo deckId={deckId} /></div>
            <div className="flex flex-wrap gap-2"><DeckTransport deckId={deckId} /><DeckNudge deckId={deckId} /></div>
            <DeckPanelTabs deckId={deckId} />
          </div>
        ) : (
        <div data-deck-sheet className="flex gap-3 p-2 [&_button:not(.toggle-switch)]:min-h-[44px] [&_button:not(.toggle-switch)]:min-w-[44px]">
          <div className="shrink-0"><DeckPitchSlider deckId={deckId} /></div>
          <div className="flex min-w-0 flex-1 flex-col gap-2">
            <DeckTrackInfo deckId={deckId} />
            <div className="flex gap-2"><DeckTransport deckId={deckId} /><DeckNudge deckId={deckId} /></div>
            <DeckPanelTabs deckId={deckId} />
          </div>
        </div>
        )}
      </DJLayoutContext.Provider>
    </BottomSheet>
  );
};

/** The height of everything but the two waveforms: the row of four, two decks without waveform, the knobs, the crossfader and the tab bar. */
const UPRIGHT_FIXED_HEIGHT = 478;

const UprightDeck: React.FC<{ deckId: DeckId; onSwapDeck?: () => void }> = ({ deckId, onSwapDeck }) => {
  const layout = useDJLayoutContext();
  const name = useDJStore((s) => s.decks[deckId].trackName);
  const bpm = useDJStore((s) => Math.round(heardDeckBpm(s.decks[deckId]) * 10) / 10);
  const loopOn = useDJStore((s) => s.decks[deckId].loopActive);
  // Whole seconds: the clock of a playing deck must not redraw the deck at every frame.
  const time = useDJStore((s) => {
    const d = s.decks[deckId];
    if (!d.trackName) return '';
    return d.playbackMode === 'audio' && d.durationMs > 0 ? `${clock(d.durationMs - d.elapsedMs)} left` : clock(d.elapsedMs);
  });
  const [open, setOpen] = useState(false);
  const num = deckNumber(deckId);
  const { height: screenHeight } = useResponsiveSafe();
  const wave = Math.round(Math.max(44, Math.min(140, (screenHeight - UPRIGHT_FIXED_HEIGHT) / 2)));
  const waveLayout = useMemo(() => ({ ...layout, waveformHeight: wave }), [layout, wave]);

  return (
    <div data-upright-deck={deckId} className="flex h-full min-w-0 flex-col gap-1 border-l-[3px] pl-1.5 pr-1" style={{ borderLeftColor: deckAccent(deckId) }}>
      <div className="flex h-11 shrink-0 items-center gap-1">
        <Button variant="ghost" size="sm" className="!h-11 min-w-0 flex-1 !justify-start !px-1 text-left" aria-label={`Deck ${num}: all controls`} onClick={() => setOpen(true)}>
          <span className="flex min-w-0 flex-col leading-tight">
            <span className="truncate text-xs text-text-primary">{name || 'No track'}</span>
            <span className="truncate text-[10px] text-text-muted">Deck {num}{time && <> · <span className="font-mono">{time}</span></>}</span>
          </span>
        </Button>
        {onSwapDeck && (
          <Button variant="default" size="sm" className={`h-11 min-w-[44px] shrink-0 !px-2 text-[11px] ${DECK_TEXT[deckId]}`} title="Show the other deck of this place" onClick={onSwapDeck}>Deck {deckNumber(deckId === 'B' ? 'C' : 'B')}</Button>
        )}
        <span className="shrink-0 pr-1 font-mono text-sm text-accent-success">{bpm > 0 ? bpm.toFixed(1) : ''}</span>
      </div>
      <div data-upright-wave className="shrink-0 overflow-hidden rounded-sm bg-dark-bgSecondary" style={{ height: wave }}>
        <DJLayoutContext.Provider value={waveLayout}><DeckAudioWaveform deckId={deckId} /></DJLayoutContext.Provider>
      </div>
      <div className="flex shrink-0 gap-1">
        <div className="flex min-w-0 flex-[4]"><DeckTransport deckId={deckId} words="left" /></div>
        <Button variant={loopOn ? 'primary' : 'default'} size="sm" className="h-[52px] min-w-[44px] flex-1 !px-1 text-xs" aria-pressed={loopOn} data-ft-free-height
          title="Four bars of a track, the chosen rows of a song" onClick={() => toggleDeckLoop(deckId)}>Loop</Button>
      </div>
      <DeckSheet deckId={deckId} open={open} onClose={() => setOpen(false)} upright />
    </div>
  );
};

export const SidewaysDeck: React.FC<{ deckId: DeckId; onSwapDeck?: () => void; upright?: boolean }> = (props) =>
  (props.upright ? <UprightDeck deckId={props.deckId} onSwapDeck={props.onSwapDeck} /> : <SidewaysDeckBody {...props} />);

const SidewaysDeckBody: React.FC<{ deckId: DeckId; onSwapDeck?: () => void }> = ({ deckId, onSwapDeck }) => {
  const layout = useDJLayoutContext();
  const name = useDJStore((s) => s.decks[deckId].trackName);
  const bpm = useDJStore((s) => Math.round(heardDeckBpm(s.decks[deckId]) * 10) / 10);
  const loopOn = useDJStore((s) => s.decks[deckId].loopActive);
  const rows = useDJStore((s) => (s.decks[deckId].playbackMode === 'audio' ? null : s.decks[deckId].lineLoopSize));
  const [open, setOpen] = useState(false);
  const right = deckId !== 'A';
  const num = deckNumber(deckId);
  const platter = Math.round(Math.max(96, Math.min(layout.input.height - 198, (layout.input.width - 146) * 0.2)));
  // The waveform beside the platter is as high as in the picture.
  const waveLayout = useMemo(() => ({ ...layout, waveformHeight: 44 }), [layout]);

  return (
    <div data-sideways-deck={deckId} className="flex h-full min-w-0 flex-col gap-1">
      <div className="flex h-9 shrink-0 items-center gap-1">
        {onSwapDeck && (
          <Button variant="ghost" size="sm" className={`-mt-2 h-11 !pb-0 !pt-2 min-w-[44px] !px-1 text-xs ${DECK_TEXT[deckId]}`} title="Show the other deck of this side" onClick={onSwapDeck}>Deck {num}</Button>
        )}
        <Button variant="ghost" size="sm" className="-mt-2 h-11 !pb-0 !pt-2 min-w-0 flex-1 !justify-start !px-1 text-xs" aria-label={`Deck ${num}: all controls`} onClick={() => setOpen(true)}>
          {!onSwapDeck && <span className={`mr-1.5 ${DECK_TEXT[deckId]}`}>{num}</span>}
          <span className="truncate">{name || 'No track'}</span>
        </Button>
        <span className="shrink-0 pr-1 font-mono text-xs text-accent-success">{bpm > 0 ? bpm.toFixed(1) : ''}</span>
      </div>
      <div className="h-11 shrink-0 rounded-sm bg-dark-bgSecondary">
        <DJLayoutContext.Provider value={waveLayout}><DeckAudioWaveform deckId={deckId} /></DJLayoutContext.Provider>
      </div>
      <div className={`flex min-h-0 flex-1 items-center gap-2 ${right ? 'flex-row-reverse' : ''}`}>
        <DeckTurntable deckId={deckId} size={platter} />
        <div className="grid h-full max-h-[180px] min-w-0 flex-1 grid-cols-2 grid-rows-3 gap-1">
          <Cues deckId={deckId} />
          <Button variant={loopOn ? 'primary' : 'default'} size="sm" className="col-span-2 !h-full min-h-[44px] text-xs" aria-pressed={loopOn} data-ft-free-height
            onClick={() => toggleDeckLoop(deckId)}>{rows === null ? 'Loop 4 bars' : `Loop ${rows} rows`}</Button>
        </div>
      </div>
      <div className="flex shrink-0"><DeckTransport deckId={deckId} words={right ? 'right' : 'left'} /></div>
      <DeckSheet deckId={deckId} open={open} onClose={() => setOpen(false)} />
    </div>
  );
};

/** Under the two decks of a phone held upright: filter and volume of each as knobs, and the crossfader. */
export const UprightDeckMixer: React.FC<{ rightDeck: 'B' | 'C'; driftMs: number | null }> = ({ rightDeck, driftMs }) => {
  const right = deckNumber(rightDeck);
  return (
    <div data-upright-dj-mixer className="flex h-full min-h-[136px] flex-col justify-center gap-1 border-t border-dark-border bg-dark-bgSecondary px-2 py-1">
      <div className="grid grid-cols-4 justify-items-center">
        <MixerFilterKnob deckId="A" touch size="md" label="Filter 1" />
        <MixerVolumeKnob deckId="A" label="Volume 1" />
        <MixerVolumeKnob deckId={rightDeck} label={`Volume ${right}`} />
        <MixerFilterKnob deckId={rightDeck} touch size="md" label={`Filter ${right}`} />
      </div>
      <div className="relative w-full shrink-0 px-2">
        <MixerCrossfader touch />
        {driftMs !== null && (
          <span className={`pointer-events-none absolute left-1/2 top-0 -translate-x-1/2 text-[10px] ${driftMs < 30 ? 'text-accent-success' : 'text-text-muted'}`}>
            {driftMs < 30 ? 'Synced' : <span className="font-mono">{driftMs} ms</span>}
          </span>
        )}
      </div>
    </div>
  );
};

interface SidewaysMixerProps {
  /** The deck at the right: B, or C while it is shown there. */
  rightDeck: 'B' | 'C';
  /** How far the decks are apart, null while they do not both play. */
  driftMs: number | null;
  crateOpen: boolean;
  moreOpen: boolean;
  onCrate: () => void;
  onMore: () => void;
}

export const SidewaysMixer: React.FC<SidewaysMixerProps> = ({ rightDeck, driftMs, crateOpen, moreOpen, onCrate, onMore }) => {
  const button = 'h-11 min-w-0 flex-1 !px-1 text-[11px]';
  return (
    <div data-sideways-mixer className="flex h-full flex-col items-center gap-1 bg-dark-bgSecondary p-1">
      <div className="flex w-full shrink-0 gap-1">
        <Button variant="default" size="sm" className={`${button} ${crateOpen ? '!bg-dark-bgActive' : ''}`} aria-pressed={crateOpen} onClick={onCrate}>Crate</Button>
        <Button variant="default" size="sm" className={`${button} ${moreOpen ? '!bg-dark-bgActive' : ''}`} aria-expanded={moreOpen} onClick={onMore}>More</Button>
      </div>
      <div className="flex w-full shrink-0 justify-around">
        <MixerFilterKnob deckId="A" touch />
        <MixerFilterKnob deckId={rightDeck} touch />
      </div>
      <div className="relative flex min-h-0 w-full flex-1 justify-around">
        <MixerChannelStrip deckId="A" stretch touch />
        <MixerChannelStrip deckId={rightDeck} stretch touch />
        {driftMs !== null && (
          <span className={`pointer-events-none absolute left-1/2 top-1/2 -translate-x-1/2 text-[10px] ${driftMs < 30 ? 'text-accent-success' : 'text-text-muted'}`}>
            {driftMs < 30 ? 'Synced' : <span className="font-mono">{driftMs} ms</span>}
          </span>
        )}
      </div>
      <div className="w-full shrink-0"><MixerCrossfader touch /></div>
    </div>
  );
};
