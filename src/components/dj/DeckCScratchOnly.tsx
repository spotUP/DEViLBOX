/**
 * DeckCScratchOnly - Deck C while it is the scratch deck (no track loaded on it): label, BPM readout, platter,
 * the strokes' Scratch Fader and Slip lanes, a WAV phrase drop hint and the scratch pads on the selected crate
 * record. Every control that acts on DeckEngine('C') (transport, pitch, loops, EQ, stems, FX, dub) is not
 * rendered: the scratch bus does not pass through them (census thoughts/shared/research/2026-10-14_deck-c-controls.md).
 * Tempo is not editable here: useDJStore.followSetTempo writes decks.C.effectiveBPM from the master deck.
 */

import React, { useEffect, useRef, useState } from 'react';
import { useDJStore } from '@/stores/useDJStore';
import { DeckTurntable } from './DeckTurntable';
import { DeckCssTurntable } from './DeckCssTurntable';
import { DeckCScratchLanes } from './DeckCScratchLanes';
import { DeckScratch } from './DeckScratch';
import { useDJLayoutContext } from './DJLayoutContext';

interface DeckCScratchOnlyProps {
  deckNum: string;
  deckColor: string;
}

export const DeckCScratchOnly: React.FC<DeckCScratchOnlyProps> = ({ deckNum, deckColor }) => {
  const bpm = useDJStore((s) => s.decks.C.effectiveBPM);
  const deckViewMode = useDJStore((s) => s.deckViewMode);
  const layout = useDJLayoutContext();
  // The platter fills the free height of the column: its edge is the largest square that fits the growing box,
  // never smaller than the layout's platter edge (which the deck-height budget reserves for it).
  const platterBoxRef = useRef<HTMLDivElement>(null);
  const [fit, setFit] = useState(0);
  useEffect(() => {
    const box = platterBoxRef.current;
    if (!box) return;
    const observer = new ResizeObserver(([entry]) => {
      if (entry) setFit(Math.floor(Math.min(entry.contentRect.width, entry.contentRect.height)));
    });
    observer.observe(box);
    return () => observer.disconnect();
  }, [deckViewMode]);
  const platterSize = Math.max(layout.deck.platter, fit);

  return (
    <div className="flex flex-col min-w-0 flex-1 min-h-0" style={{ gap: layout.deck.gap }} data-deck-c-scratch-only>
      <div className="flex items-start gap-2" data-dj-band="header" data-dj-budget={layout.budgets.scratchHeader}>
        <div className="flex-1 min-w-0">
          <div className={`text-xs font-mono font-bold tracking-[0.3em] uppercase ${deckColor} opacity-60 mb-1`}>
            Deck {deckNum}
          </div>
          <div className="flex items-baseline gap-2">
            <span className="font-mono text-2xl font-bold tabular-nums text-text-primary">
              {bpm > 0 ? bpm.toFixed(1) : '---.-'}
            </span>
            <span className="text-xs text-text-muted uppercase tracking-wider">BPM</span>
          </div>
          <div className="text-[10px] font-mono text-text-muted mt-1 truncate" title="Drop a WAV file here to use it as a scratch phrase">Drop a WAV file here to use it as a scratch phrase</div>
        </div>
      </div>
      {deckViewMode === 'visualizer' && (
        <div ref={platterBoxRef} className="flex-1 min-h-0 flex items-center justify-center overflow-hidden"
          style={{ minHeight: layout.deck.platter }} data-deck-c-platter>
          <DeckTurntable deckId="C" size={platterSize} />
        </div>
      )}
      {deckViewMode === 'vinyl' && (
        <div className="flex-1 min-h-0 flex items-center justify-center">
          <DeckCssTurntable deckId="C" />
        </div>
      )}
      <div data-dj-band="lanes" data-dj-budget={layout.budgets.lanes}>
        <DeckCScratchLanes />
      </div>
      {/* The pad grid takes its own height (scrolling inside when short of room) so the platter above grows into
          the rest of the column; the deck column itself never scrolls. */}
      <div className="shrink min-h-0 overflow-y-auto" data-dj-scrolls>
        <DeckScratch deckId="C" />
      </div>
    </div>
  );
};
