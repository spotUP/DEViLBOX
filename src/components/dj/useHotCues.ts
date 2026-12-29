/** The eight hot cues of a deck, the user's own before those from Serato, and what a press on one does. */
import { useCallback } from 'react';
import { useDJStore, type HotCue } from '@/stores/useDJStore';
import { getDJEngine } from '@/engine/dj/DJEngine';
import { markSeek } from './seekGuard';

// Default hot cue colors (CDJ-style: varied neon palette)
const HOT_CUE_COLORS = [
  '#E91E63', // 1: Pink
  '#FF9800', // 2: Orange
  '#2196F3', // 3: Blue
  '#4CAF50', // 4: Green
  '#9C27B0', // 5: Purple
  '#00BCD4', // 6: Cyan
  '#FFEB3B', // 7: Yellow
  '#F44336', // 8: Red
];

export function useHotCues(deckId: 'A' | 'B' | 'C') {
  const hotCues = useDJStore((s) => s.decks[deckId].hotCues);
  const seratoCues = useDJStore((s) => s.decks[deckId].seratoCuePoints);

  /** Jumps to a set cue, sets an empty one here; `remove` deletes a set one. */
  const press = useCallback((index: number, remove = false) => {
    try {
      const engine = getDJEngine();
      const deck = engine.getDeck(deckId);
      const store = useDJStore.getState();
      const cue = store.decks[deckId].hotCues[index];

      if (remove) {
        if (cue) store.deleteHotCue(deckId, index);
        return;
      }

      if (cue) {
        // Jump to cue position (clamped to track duration)
        const maxMs = store.decks[deckId].durationMs;
        const clampedMs = maxMs > 0 ? Math.max(0, Math.min(cue.position, maxMs - 10)) : cue.position;
        const seconds = clampedMs / 1000;
        if (deck.playbackMode === 'audio') {
          markSeek(deckId);
          deck.audioPlayer.seek(seconds);
          store.setDeckState(deckId, {
            audioPosition: seconds,
            elapsedMs: clampedMs,
          });
        } else {
          // Tracker mode: compute song position from ms
          const state = store.decks[deckId];
          if (state.durationMs > 0 && state.totalPositions > 0) {
            const pos = Math.floor((cue.position / state.durationMs) * state.totalPositions);
            deck.cue(Math.max(0, Math.min(pos, state.totalPositions - 1)), 0);
          }
        }
      } else {
        // Set new hot cue at current position
        let positionMs = 0;
        const state = store.decks[deckId];
        if (deck.playbackMode === 'audio') {
          positionMs = deck.audioPlayer.getPosition() * 1000;
        } else {
          positionMs = state.elapsedMs;
        }

        const newCue: HotCue = {
          position: positionMs,
          color: HOT_CUE_COLORS[index],
          name: '',
        };
        store.setHotCue(deckId, index, newCue);
      }
    } catch {
      // Engine not ready
    }
  }, [deckId]);

  // Merge: native hotCues take precedence; fill empty slots with Serato cues
  const slots = hotCues.map((native, i) => {
    if (native) return { position: native.position, color: native.color, name: native.name, isNative: true };
    const serato = seratoCues.find(c => c.index === i);
    if (serato) return { position: serato.position, color: serato.color, name: serato.name, isNative: false };
    return null;
  });

  return { slots, press };
}
