// Aeolus had only a knob page (ledger row "Not yet asked for by name", owner 2026-12-26: "draw all of them"). Its drawn
// console carries every parameter of the engine (thoughts/shared/research/aeolus-parameter-audit-2026-12-27.md): a stop
// tab or knob lands in instrument.aeolus under the key the synth sends to the worklet, survives the song's JSON, and
// has a MIDI route. The tuning went to the engine as raw Hz where it reads 0-1 (392-494 Hz): found while drawing.
import { describe, it, expect, afterEach } from 'vitest';
import { render, cleanup, fireEvent } from '@testing-library/react';
import { ConfigHardwareUI, hasHardwareUI } from '../HardwareUIWrapper';
import { AEOLUS_DIVISIONS, AEOLUS_KNOBS, aeolusConsoleKeys } from '../AeolusHardware';
import { AEOLUS_ENGINE_PARAM, DEFAULT_AEOLUS, aeolusEngineMessage } from '@engine/aeolus/AeolusSynth';
import { AEOLUS_TEMPERAMENTS } from '@engine/aeolus/aeolusStops';
import { storedPathOfLane } from '@/midi/performance/parameterRouter';
import type { InstrumentConfig } from '@typedefs/instrument';

afterEach(cleanup);

function panel(start: Record<string, unknown> = { ...DEFAULT_AEOLUS }) {
  let config = start;
  const view = render(<ConfigHardwareUI synthType="Aeolus" config={start} instrumentId={1} onConfigChange={(next) => { config = next; }} />);
  return { ...view, stored: () => config };
}

describe('Aeolus drawn console', () => {
  it('is one drawn console with stop tabs by division and 61 keys, static paint only', () => {
    const { container, getAllByRole } = panel();
    expect(hasHardwareUI('Aeolus')).toBe(true);
    expect(container.querySelectorAll('svg[aria-label$="front panel"]').length).toBe(1);
    expect([...container.querySelectorAll('[data-division]')].map((g) => [g.getAttribute('data-division'), g.querySelectorAll('[aria-pressed]').length]))
      .toEqual([['Great', 7], ['Swell', 4], ['Pedal', 3], ['Tremulant', 1]]);
    expect(getAllByRole('button', { name: /^Key / }).length).toBe(61);
    expect(container.querySelector('filter, [filter]')).toBeNull();
  });

  it('holds every engine parameter, once: 32 of 32', () => {
    expect(Object.values(AEOLUS_ENGINE_PARAM)).toEqual(Array.from({ length: 32 }, (_, i) => i)); // NUM_PARAMS of aeolus_bridge.cpp
    expect(aeolusConsoleKeys().sort()).toEqual(Object.keys(AEOLUS_ENGINE_PARAM).sort());
    expect(panel().getAllByRole('slider').length).toBe(AEOLUS_KNOBS.flatMap((g) => g.controls).length);
  });

  it('a stop tab reaches the engine and survives save and reload', () => {
    const first = panel();
    const tab = first.getByRole('button', { name: "Great Trumpet 8'" });
    expect(tab.getAttribute('aria-pressed')).toBe('false');
    fireEvent.click(tab);
    expect(first.stored().greatStop6).toBe(1);
    expect(aeolusEngineMessage('greatStop6', first.stored().greatStop6 as number)).toEqual({ index: 6, value: 1 }); // STOP_GREAT_TRUMPET_8
    const saved = JSON.parse(JSON.stringify(first.stored())) as Record<string, unknown>;
    cleanup();
    const again = panel(saved);
    const reloaded = again.getByRole('button', { name: "Great Trumpet 8'" });
    expect(reloaded.getAttribute('aria-pressed')).toBe('true');
    fireEvent.keyDown(reloaded, { key: 'Enter' });
    expect(again.stored().greatStop6).toBe(0);
  });

  it.each(AEOLUS_DIVISIONS.flatMap((d) => d.tabs).map((t) => [t.name, t] as const))('%s: the tab turns its own stop on, drawn as the song has it', (name, tab) => {
    const { getByRole, stored } = panel({ ...DEFAULT_AEOLUS, [tab.key]: 0 });
    fireEvent.click(getByRole('button', { name }));
    expect(stored()[tab.key]).toBe(1);
    expect(tab.default).toBe((DEFAULT_AEOLUS as Record<string, number>)[tab.key]);
  });

  it.each(AEOLUS_KNOBS.flatMap((g) => g.controls).flatMap((c) => (c.kind === 'knob' ? [[c.key, c] as const] : [])))('%s: the knob stores its value over its range', (key, c) => {
    const { getByRole, stored } = panel();
    const slider = getByRole('slider', { name: c.name });
    fireEvent.keyDown(slider, { key: 'End' });
    expect(stored()[key]).toBeCloseTo(c.max, 6);
    fireEvent.keyDown(slider, { key: 'Home' });
    expect(stored()[key]).toBeCloseTo(c.min, 6);
    expect(c.default).toBe((DEFAULT_AEOLUS as Record<string, number>)[key]);
  });

  it('sends the tuning and the temperament in the engine\'s own scale, and nothing for a key the engine lacks', () => {
    expect(aeolusEngineMessage('tuning', 440)).toEqual({ index: 26, value: 48 / 102 }); // 392 + value * 102 = 440 Hz
    expect(AEOLUS_TEMPERAMENTS.map((_, i) => Math.floor(aeolusEngineMessage('temperament', i)!.value * 10.99))).toEqual([0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10]);
    expect(AEOLUS_TEMPERAMENTS[DEFAULT_AEOLUS.temperament!]).toBe('Equally Tempered');
    for (const key of ['windPressure', 'couplerSwellGreat', 'couplerGreatPedal', 'couplerSwellPedal', 'couplerSwellOctave']) expect(aeolusEngineMessage(key, 1)).toBeUndefined();
  });

  it.each(Object.keys(AEOLUS_ENGINE_PARAM))('%s: has a MIDI route to the stored value', (key) => {
    const instrument = { id: 1, name: 'Test', synthType: 'Aeolus', aeolus: {} } as unknown as InstrumentConfig;
    expect(storedPathOfLane(`aeolus.${key}`, instrument)).toBe(`aeolus.${key}`);
  });
});
