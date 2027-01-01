/**
 * Owner, 1 January 2027: the knob view of a Helm instrument (the view a phone opens) lists the modulations it holds,
 * with the amount on a knob and Remove. Before, a patch's modulations were heard and nowhere to be seen.
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import type { InstrumentConfig } from '@typedefs/instrument';

vi.mock('@engine/ToneEngine', () => {
  const engine: object = new Proxy({}, { get: (_t, name) => name === 'then' ? undefined : name === 'instruments' ? new Map() : () => undefined });
  return { getToneEngine: () => engine, ToneEngine: { getInstance: () => engine } };
});

import { HelmModulationList } from '../HelmModulationList';
import { HELM_PARAM_ID, helmModulationAmounts, helmModulationLines, helmModulations } from '@lib/helmPresetLoader';
import { useHistoryStore } from '@stores/useHistoryStore';
import { useInstrumentStore } from '@stores/useInstrumentStore';
import { useTrackerStore } from '@stores/useTrackerStore';

afterEach(cleanup);

const STORED = { cutoff: 40, 'mod:fil_envelope>cutoff': 24, 'mod:mono_lfo_2>resonance': -3, 'mod:poly_lfo>osc_1_volume': 0, 'mod:nobody>cutoff': 1 };

describe('the modulations among the parameters of a Helm instrument', () => {
  it('are the known ones with an amount', () => {
    expect(helmModulations(STORED).map((m) => [m.source, m.destination, m.amount])).toEqual([['fil_envelope', 'cutoff', 24], ['mono_lfo_2', 'resonance', -3]]);
    expect(helmModulations(undefined)).toEqual([]);
  });

  it('go to the drawn editor as lines and come back as parameters, a removed one with amount 0', () => {
    expect(helmModulationLines(STORED)).toBe('fil_envelope>cutoff=24\nmono_lfo_2>resonance=-3');
    expect(helmModulationAmounts('fil_envelope>cutoff=24.000000000\nmono_lfo_2>resonance=0.000000000\nnobody>cutoff=1\nrubbish\n'))
      .toEqual({ 'mod:fil_envelope>cutoff': 24, 'mod:mono_lfo_2>resonance': 0 });
  });
});

describe('the list in the knob view', () => {
  const open = (parameters: Record<string, number>) => {
    useInstrumentStore.setState({ instruments: [{ id: 1, name: 'Mine', type: 'synth', synthType: 'Helm', effects: [], volume: 0, pan: 0, parameters } as unknown as InstrumentConfig] });
    useHistoryStore.getState().clearHistory();
    const sent: Array<[number, number]> = [];
    const now = () => useInstrumentStore.getState().instruments[0];
    const list = () => (
      <HelmModulationList
        instrument={now()}
        controlName={(name) => name === 'cutoff' ? 'Filter Cutoff' : name}
        onAmount={(key, id, amount) => {
          sent.push([id, amount]);
          useInstrumentStore.getState().updateInstrument(1, { parameters: { ...now().parameters, [key]: amount } });
        }}
      />
    );
    const page = render(list());
    return { sent, now, again: () => page.rerender(list()), page };
  };

  it('names source and control of each, and shows nothing for an instrument without any', () => {
    open(STORED);
    expect(screen.getByText('Filter envelope')).toBeTruthy();
    expect(screen.getByText('to Filter Cutoff')).toBeTruthy();
    expect(screen.getByText('Mono LFO 2')).toBeTruthy();
    expect(screen.getAllByRole('button', { name: /^Remove / })).toHaveLength(2);
    cleanup();
    const { page } = open({ cutoff: 40 });
    expect(page.container.innerHTML).toBe('');
  });

  it('Remove takes one away in the instrument and in the running synth, as one step of undo', () => {
    const { sent, now, again } = open(STORED);
    fireEvent.click(screen.getByRole('button', { name: 'Remove Filter envelope to Filter Cutoff' }));
    again();
    expect(sent).toEqual([[HELM_PARAM_ID['mod:fil_envelope>cutoff'], 0]]);
    expect((now().parameters as Record<string, number>)['mod:fil_envelope>cutoff']).toBe(0);
    expect(screen.queryByText('Filter envelope')).toBeNull();
    expect(screen.getByText('Mono LFO 2')).toBeTruthy();
    expect(useHistoryStore.getState().getUndoCount()).toBe(1);

    useTrackerStore.getState().undoEdit();
    again();
    expect((now().parameters as Record<string, number>)['mod:fil_envelope>cutoff']).toBe(24);
    expect(screen.getByText('Filter envelope')).toBeTruthy();
  });

  // Reported 1 January 2027: a turn of an amount knob in the list made no step of undo; only Remove did.
  it('a turn of an amount knob is one step of undo a gesture, whatever the number of values on its way', async () => {
    const { sent, now, again, page } = open(STORED);
    const amount = () => (now().parameters as Record<string, number>)['mod:fil_envelope>cutoff'];
    const knob = () => page.container.querySelector('.knob-body') as HTMLElement;
    const pointer = (y: number) => ({ pointerId: 1, pointerType: 'mouse', button: 0, buttons: 1, clientX: 0, clientY: y });
    const rest = () => act(() => new Promise<void>((done) => setTimeout(done, 30)));
    const drag = async (from: number, to: number) => {
      fireEvent.pointerDown(knob(), pointer(from));
      for (let i = 1; i <= 5; i++) { fireEvent.pointerMove(knob(), pointer(from + (to - from) * i / 5)); await rest(); }
      fireEvent.pointerUp(knob(), pointer(to));
      await rest();
      again();
    };

    await drag(200, 150);
    const first = amount();
    expect(first).toBeGreaterThan(24);
    expect(sent.length, 'several values on the way').toBeGreaterThan(1);
    expect(useHistoryStore.getState().getUndoCount()).toBe(1);

    await drag(200, 230);
    expect(amount()).toBeLessThan(first);
    expect(useHistoryStore.getState().getUndoCount()).toBe(2);

    // A double click sets the amount to 0, which is no modulation: a step too, and the row goes
    fireEvent.doubleClick(knob());
    await rest();
    again();
    expect(amount()).toBe(0);
    expect(useHistoryStore.getState().getUndoCount()).toBe(3);
    expect(screen.queryByText('Filter envelope')).toBeNull();

    useTrackerStore.getState().undoEdit();
    useTrackerStore.getState().undoEdit();
    again();
    expect(amount()).toBe(first);
    useTrackerStore.getState().undoEdit();
    expect(amount()).toBe(24);

    again();
    // A press without a turn is no step
    useHistoryStore.getState().clearHistory();
    fireEvent.pointerDown(knob(), pointer(200));
    fireEvent.pointerUp(knob(), pointer(200));
    await rest();
    expect(useHistoryStore.getState().getUndoCount()).toBe(0);
  });
});
