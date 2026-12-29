/**
 * A deck and the mixer of a phone held sideways (owner 2026-12-29, "A: decks, mixer, cues and loop in one view"). A tap on
 * the name of the track opens the rest of the deck: pitch, nudge, key lock, pads, scratch, all cues and loops, stems.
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
import { MixerFilterKnob } from './MixerEQ';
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

export const SidewaysDeck: React.FC<{ deckId: DeckId; onSwapDeck?: () => void }> = ({ deckId, onSwapDeck }) => {
  const layout = useDJLayoutContext();
  const name = useDJStore((s) => s.decks[deckId].trackName);
  const bpm = useDJStore((s) => Math.round(heardDeckBpm(s.decks[deckId]) * 10) / 10);
  const loopOn = useDJStore((s) => s.decks[deckId].loopActive);
  const rows = useDJStore((s) => (s.decks[deckId].playbackMode === 'audio' ? null : s.decks[deckId].lineLoopSize));
  const [open, setOpen] = useState(false);
  const right = deckId !== 'A';
  const num = deckNumber(deckId);
  const platter = Math.round(Math.max(96, Math.min(layout.input.height - 198, (layout.input.width - 146) * 0.2)));
  // In the sheet the tabs of the deck stand open; the waveform beside the platter is as high as in the picture.
  const sheetLayout = useMemo(() => ({ ...layout, deck: { ...layout.deck, panel: 'docked' as const, panelBodyHeight: 300, transportButton: 44 } }), [layout]);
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

      <BottomSheet isOpen={open} onClose={() => setOpen(false)} title={`Deck ${num}`} snapPoints={[0.96]}>
        <DJLayoutContext.Provider value={sheetLayout}>
          <div data-deck-sheet className="flex gap-3 p-2 [&_button:not(.toggle-switch)]:min-h-[44px] [&_button:not(.toggle-switch)]:min-w-[44px]">
            <div className="shrink-0"><DeckPitchSlider deckId={deckId} /></div>
            <div className="flex min-w-0 flex-1 flex-col gap-2">
              <DeckTrackInfo deckId={deckId} />
              <div className="flex gap-2"><DeckTransport deckId={deckId} /><DeckNudge deckId={deckId} /></div>
              <DeckPanelTabs deckId={deckId} />
            </div>
          </div>
        </DJLayoutContext.Provider>
      </BottomSheet>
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
