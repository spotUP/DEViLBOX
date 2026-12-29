/** Loops from the nearest beat before the playhead, for a number of bars. */
import { useDJStore } from '@/stores/useDJStore';
import { getDJEngine } from '@/engine/dj/DJEngine';
import { clearDeckAudioLoop, setDeckAudioLoop } from '@/engine/dj/DJActions';

type DeckId = 'A' | 'B' | 'C';

export function startAutoLoop(deckId: DeckId, bars: number): boolean {
  try {
    const engine = getDJEngine();
    const deck = engine.getDeck(deckId);
    const state = useDJStore.getState().decks[deckId];
    const bpm = state.beatGrid?.bpm || state.detectedBPM || state.effectiveBPM || 120;
    const beatSec = 60 / bpm;
    const loopDuration = bars * 4 * beatSec;
    const rawPos = deck.audioPlayer.getPosition();

    // Snap start to nearest beat if beat grid available
    const grid = state.beatGrid;
    let inPos = rawPos;
    if (grid && grid.beats && grid.beats.length > 0) {
      // Snap DOWN to nearest beat boundary (quantize start)
      const beats = grid.beats;
      let lo = 0, hi = beats.length - 1;
      while (lo < hi) {
        const mid = (lo + hi + 1) >>> 1;
        if (beats[mid] <= rawPos) lo = mid;
        else hi = mid - 1;
      }
      inPos = beats[lo];
    }
    const outPos = inPos + loopDuration;

    const store = useDJStore.getState();
    setDeckAudioLoop(deckId, inPos, outPos);
    store.setDeckLoop(deckId, 'line', true);
    return true;
  } catch { return false; /* engine not ready */ }
}

/** The one loop button of a small deck: four bars of a rendered track, the chosen rows of a song that plays as a song. */
export function toggleDeckLoop(deckId: DeckId, bars = 4): void {
  const store = useDJStore.getState();
  const { loopActive, playbackMode, lineLoopSize } = store.decks[deckId];
  if (playbackMode === 'audio') {
    if (!loopActive) { startAutoLoop(deckId, bars); return; }
    clearDeckAudioLoop(deckId);
    store.setDeckLoop(deckId, 'off', false);
    return;
  }
  try {
    const deck = getDJEngine().getDeck(deckId);
    if (loopActive) deck.clearLineLoop(); else deck.setLineLoop(lineLoopSize);
    store.setDeckLoop(deckId, loopActive ? 'off' : 'line', !loopActive);
  } catch { /* engine not ready */ }
}
