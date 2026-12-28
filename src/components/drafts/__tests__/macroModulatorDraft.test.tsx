/** The macro and modulator draft: the sum on one knob, and assigning and removing in both layouts. */
import { afterEach, describe, expect, it } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import MacroModulatorDraft from '../MacroModulatorDraft';
import { DRAFT_PARAMS, INITIAL_ASSIGNMENTS, INITIAL_SETTINGS, modulation, toNorm } from '../macroModulatorDraftState';

afterEach(cleanup);

const param = (id: string) => DRAFT_PARAMS.find((p) => p.id === id)!;
const idle = () => screen.getAllByText('Not modulated').length;

describe('macro and modulator draft', () => {
  it('adds each source to the knob and stops at the ends of the knob', () => {
    const cutoff = param('cutoff'), base = toNorm(cutoff, 800);
    // The LFO swings both ways around the knob; at time 0 a sine is at its centre.
    const lfo = modulation(cutoff, 800, INITIAL_ASSIGNMENTS, INITIAL_SETTINGS, 0);
    expect([lfo.now, lfo.low, lfo.high].map((n) => +n.toFixed(4))).toEqual([base, base - 0.3, base + 0.3].map((n) => +n.toFixed(4)));
    // A macro only pushes: 40% of the travel at full, 60% of that now. The top of the knob stops it.
    const rate = param('rate'), rateBase = toNorm(rate, 4);
    const macro = modulation(rate, 4, INITIAL_ASSIGNMENTS, INITIAL_SETTINGS, 0);
    expect(macro.now).toBeCloseTo(rateBase + 0.24, 4);
    expect(macro.low).toBeCloseTo(rateBase, 4);
    expect(macro.high).toBe(1);
    // A negative amount pulls down.
    expect(modulation(param('distortion'), 30, INITIAL_ASSIGNMENTS, INITIAL_SETTINGS, 0).now).toBeCloseTo(0.3 - 0.25 * 0.6, 4);
    // No assignment: the knob's own value.
    expect(modulation(param('volume'), -12, INITIAL_ASSIGNMENTS, INITIAL_SETTINGS, 0)).toEqual({ now: 0.8, low: 0.8, high: 0.8 });
  });

  it('layout A: Add under a knob assigns the chosen source, Remove on its row takes it away', () => {
    render(<MacroModulatorDraft />);
    expect(idle()).toBe(4);
    fireEvent.click(screen.getByTitle('Let Macro 1 move Wobble Depth'));
    expect(idle()).toBe(3);
    expect(screen.getByTitle('Let Macro 1 move Wobble Depth')).toHaveProperty('disabled', true);
    fireEvent.click(screen.getByRole('button', { name: 'Remove Wobble Depth' }));
    fireEvent.click(screen.getByRole('button', { name: 'Remove Wobble Rate' }));
    expect(idle()).toBe(5);
  });

  it('layout B: the opened knob lists its sources and Remove takes one away', () => {
    render(<MacroModulatorDraft />);
    fireEvent.click(screen.getByText('B. From the knob'));
    expect(screen.getByText('Sources of Cutoff')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Remove LFO 1' }));
    expect(screen.getByText('Nothing moves this knob yet.')).toBeTruthy();
    expect(idle()).toBe(5);
  });
});
