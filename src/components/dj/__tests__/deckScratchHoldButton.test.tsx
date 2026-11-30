/**
 * Push to scratch (owner 2026-11-28, gig): "Hold to Scratch" scratches while held and stops at once on
 * release (stopDeckPattern), unlike the pads, which let the cycle finish (finishDeckPatternCycle).
 * Drives the real DeckScratch -> fireDjFx/releaseDjFx registry path; only DJActions is mocked.
 */
import { describe, it, expect, afterEach, vi } from 'vitest';
import { render, cleanup, fireEvent, screen } from '@testing-library/react';

const a = vi.hoisted(() => ({ play: vi.fn(), finish: vi.fn(), stop: vi.fn() }));
vi.mock('@/engine/dj/DJActions', () => ({
  playDeckPattern: a.play, finishDeckPatternCycle: a.finish, stopDeckPattern: a.stop,
  startDeckFaderLFO: () => {}, stopDeckFaderLFO: () => {},
}));

import { DeckScratch } from '../DeckScratch';

afterEach(cleanup);

describe('Hold to Scratch', () => {
  it('press starts Baby Scratch, release stops it at once', () => {
    HTMLElement.prototype.setPointerCapture = () => {};
    render(<DeckScratch deckId="A" />);
    const btn = screen.getByText('Hold to Scratch');
    fireEvent.pointerDown(btn, { pointerId: 1 });
    expect(a.play).toHaveBeenCalledTimes(1);
    expect(a.play.mock.calls[0][0]).toBe('A');
    expect(a.play.mock.calls[0][1]).toBe('Baby Scratch');
    fireEvent.pointerUp(btn, { pointerId: 1 });
    expect(a.stop).toHaveBeenCalledWith('A');
    expect(a.finish).not.toHaveBeenCalled();
  });
});
