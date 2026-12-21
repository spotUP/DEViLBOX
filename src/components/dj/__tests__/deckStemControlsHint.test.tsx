import { afterEach, describe, expect, it } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';
import { useDJStore } from '@/stores/useDJStore';
import { DeckStemControls } from '../DeckStemControls';

afterEach(cleanup);

describe('DeckStemControls without stems', () => {
  it('says what is missing when the deck does not play audio', () => {
    useDJStore.getState().setDeckState('A', { fileName: 'song.mod', playbackMode: 'tracker', stemsAvailable: false });
    render(<DeckStemControls deckId="A" />);
    expect(screen.getByText('Stems need an audio track on this deck')).toBeTruthy();
    expect(screen.queryByText('Separate Stems')).toBeNull();
  });

  it('says the same on an empty deck', () => {
    useDJStore.getState().setDeckState('A', { fileName: null, stemsAvailable: false });
    render(<DeckStemControls deckId="A" />);
    expect(screen.getByText('Stems need an audio track on this deck')).toBeTruthy();
  });

  it('offers separation when the deck plays audio', () => {
    useDJStore.getState().setDeckState('A', { fileName: 'track.mp3', playbackMode: 'audio', stemsAvailable: false });
    render(<DeckStemControls deckId="A" />);
    expect(screen.getByText('Separate Stems')).toBeTruthy();
  });
});
