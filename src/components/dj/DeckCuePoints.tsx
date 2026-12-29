/**
 * DeckCuePoints - Hot cue button strip (8 slots)
 *
 * Supports both native (user-created) and Serato-imported cue points.
 * - Empty slot + click: set hot cue at current position
 * - Filled slot + click: jump to cue position
 * - Filled slot + Shift+click: delete hot cue
 *
 * Works in both tracker and audio playback modes.
 */

import React from 'react';
import { useDJStore } from '@/stores/useDJStore';
import { useHotCues } from './useHotCues';

interface DeckCuePointsProps {
  deckId: 'A' | 'B' | 'C';
}

export const DeckCuePoints: React.FC<DeckCuePointsProps> = ({ deckId }) => {
  const playbackMode = useDJStore((s) => s.decks[deckId].playbackMode);

  const { slots: mergedSlots, press } = useHotCues(deckId);

  // Show cue strip for audio mode always, for tracker mode if any cues exist
  const hasAnyCues = mergedSlots.some(s => s !== null);
  if (playbackMode !== 'audio' && !hasAnyCues) return null;

  return (
    <div className="flex gap-1">
      {mergedSlots.map((cue, i) => (
        <button
          key={i}
          onClick={(e) => press(i, e.shiftKey)}
          data-ui="key"
          data-led=""
          data-lit=""
          aria-pressed={cue !== null}
          className="flex-1 h-6 rounded text-[9px] font-mono font-bold transition-all border border-transparent"
          style={cue ? {
            backgroundColor: `${cue.color}30`,
            borderColor: `${cue.color}80`,
            color: cue.color,
          } : {
            backgroundColor: 'rgba(255,255,255,0.03)',
            color: 'rgba(255,255,255,0.15)',
          }}
          title={
            cue
              ? `${cue.name || `Cue ${i + 1}`} — ${formatCueTime(cue.position)}${cue.isNative ? '' : ' (Serato)'}${'\n'}Shift+click to delete`
              : `Cue ${i + 1} — click to set at current position`
          }
        >
          {cue ? (cue.name || (i + 1)) : (i + 1)}
        </button>
      ))}
    </div>
  );
};

function formatCueTime(ms: number): string {
  const sec = Math.floor(ms / 1000);
  const min = Math.floor(sec / 60);
  const s = sec % 60;
  const frac = Math.floor((ms % 1000) / 10);
  return `${min}:${String(s).padStart(2, '0')}.${String(frac).padStart(2, '0')}`;
}
