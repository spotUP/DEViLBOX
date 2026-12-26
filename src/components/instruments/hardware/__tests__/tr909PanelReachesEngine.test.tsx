// The TR-909 had only a knob page (ledger PANEL-TR909, owner 2026-12-26). Its drawn panel must carry every control of
// the engine: each knob of the page (the rows of thoughts/shared/research/tr909-parameter-audit-2026-12-26.md) is a
// knob on the panel, a turn lands in instrument.tr909 (the block the engine reads on each hit), it has a MIDI route,
// and each of the eleven drums has a key that plays it.
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, cleanup, fireEvent } from '@testing-library/react';

const played: Array<{ note: string; velocity: number }> = [];
vi.mock('@engine/ToneEngine', () => ({
  getToneEngine: () => new Proxy({
    ensureInstrumentReady: () => Promise.resolve(),
    triggerNoteAttack: (_id: number, note: string, _time: number, velocity: number) => { played.push({ note, velocity }); },
  }, { get: (t, k) => (k in t ? (t as Record<string | symbol, unknown>)[k] : () => undefined) }),
}));

import { HardwareUIWrapper, hasHardwareUI } from '../HardwareUIWrapper';
import { TR909_SECTIONS } from '../TR909Hardware';
import { TR909_LAYOUT } from '@/constants/synthLayouts/tr909';
import { TR909_KIT, resolveTR909Note } from '@engine/drumNoteMap';
import { useInstrumentStore } from '@stores/useInstrumentStore';
import { storedPathOfLane } from '@/midi/performance/parameterRouter';
import type { InstrumentConfig } from '@typedefs/instrument';

const PAGE_KNOBS = TR909_LAYOUT.tabs!.flatMap((t) => t.sections).flatMap((s) => s.controls).flatMap((c) => (c.type === 'knob' ? [c] : []));
const PANEL_KNOBS = TR909_SECTIONS.flatMap((s) => s.knobs.map(([drum, param, , , print, name]) => ({
  key: `tr909.${drum}.${param}`, drum, param, label: name ?? `${s.title} ${print}`,
})));

// The store writes a knob move on the next animation frame.
const frame = () => new Promise<void>((done) => requestAnimationFrame(() => done()));
const stored = () => useInstrumentStore.getState().instruments[0];
const panel = () => render(<HardwareUIWrapper synthType="TR909" parameters={{}} onParamChange={() => undefined} instrumentId={1} />);

beforeEach(() => {
  played.length = 0;
  useInstrumentStore.setState({ instruments: [{ id: 1, name: '909', type: 'synth', synthType: 'TR909', volume: -12, pan: 0 } as unknown as InstrumentConfig] });
});
afterEach(cleanup);

describe('TR-909 drawn panel', () => {
  it('is one drawn front panel, offered beside the knob page', () => {
    const { container } = panel();
    expect(container.querySelectorAll('svg[aria-label$="front panel"]').length).toBe(1);
    expect(container.querySelector('svg[aria-label="TR-909 front panel"]')).toBeTruthy();
    expect(hasHardwareUI('TR909')).toBe(true);
    expect(TR909_LAYOUT.hardwareEditsStore).toBe(true);
  });

  it('has a knob for every knob of the page, and no other', () => {
    expect(PAGE_KNOBS.length).toBe(27);
    expect(PANEL_KNOBS.map((k) => k.key).sort()).toEqual(PAGE_KNOBS.map((k) => k.key).sort());
    expect(panel().getAllByRole('slider').length).toBe(27);
  });

  it.each(PANEL_KNOBS)('$label: a turn is stored at $key, where the engine reads it, and has a MIDI route', async ({ key, drum, param, label }) => {
    const knob = panel().getByRole('slider', { name: label });
    fireEvent.keyDown(knob, { key: 'End' });
    await frame();
    expect(stored().tr909?.[drum]?.[param]).toBe(100);
    fireEvent.keyDown(knob, { key: 'Home' });
    await frame();
    expect(stored().tr909?.[drum]?.[param]).toBe(0);
    expect(storedPathOfLane(key, stored())).toBe(key);
  });

  it('a knob opens on the default of the page and a second knob in the same frame keeps the first', async () => {
    const { getByRole } = panel();
    for (const { key, label } of PANEL_KNOBS) {
      const def = PAGE_KNOBS.find((k) => k.key === key)!;
      expect(Number(getByRole('slider', { name: label }).getAttribute('aria-valuenow')), key).toBe(def.defaultValue! / 100);
    }
    fireEvent.keyDown(getByRole('slider', { name: 'Bass Drum Tune' }), { key: 'End' });
    fireEvent.keyDown(getByRole('slider', { name: 'Bass Drum Decay' }), { key: 'Home' });
    fireEvent.keyDown(getByRole('slider', { name: 'Snare Drum Snappy' }), { key: 'Home' });
    await frame();
    expect(stored().tr909).toEqual({ kick: { tune: 100, decay: 0 }, snare: { snappy: 0 } });
  });

  it('sixteen keys, and every drum of the engine plays from one', async () => {
    const { getAllByRole } = panel();
    const keys = getAllByRole('button');
    expect(keys.length).toBe(16);
    for (const key of keys) fireEvent.pointerDown(key);
    await Promise.resolve();
    expect(played.length).toBe(16);
    const drums = played.map((p) => resolveTR909Note(p.note, 'kit', 'kick').drumType);
    expect(new Set(drums)).toEqual(new Set(TR909_KIT));
    expect(played.every((p) => resolveTR909Note(p.note, 'kit', 'kick').pitchMultiplier === 1)).toBe(true);
    expect(played.slice(0, 2)).toEqual([{ note: 'C4', velocity: 0.5 }, { note: 'C4', velocity: 1 }]);
  });
});
