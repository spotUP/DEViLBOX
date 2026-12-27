// The MDA JX10 had only a knob page (ledger row "Not yet asked for by name", owner 2026-12-26: "draw all of them").
// Its drawn panel carries every parameter of the engine (thoughts/shared/research/mda-jx10-parameter-audit-2026-12-27.md):
// each is a control on the panel, a turn lands in instrument.mdaJX10 under the key the engine sends to the worklet
// (CONFIG_KEYS, index = parameter number), and it has a MIDI route. The plots sit behind the glass of the unit.
import { describe, it, expect, afterEach } from 'vitest';
import { render, cleanup, fireEvent } from '@testing-library/react';
import { ConfigHardwareUI, hasHardwareUI } from '../HardwareUIWrapper';
import { JX10_GROUPS } from '../JX10Hardware';
import { CONFIG_KEYS, DEFAULT_MDA_JX10, JX10Param, JX10_PARAM_NAMES } from '@engine/mda-jx10/MdaJX10Synth';
import { JX10_GLIDE_MODES, MDA_JX10_LAYOUT, jx10EngineMode, jx10GlideMode } from '@constants/synthLayouts/mdaJX10';
import { storedPathOfLane } from '@/midi/performance/parameterRouter';
import type { InstrumentConfig } from '@typedefs/instrument';

afterEach(cleanup);

const CONTROLS = JX10_GROUPS.flatMap((g) => g.controls);

function panel(start: Record<string, unknown> = {}) {
  let config = start;
  const view = render(<ConfigHardwareUI synthType="MdaJX10" config={start} instrumentId={1} onConfigChange={(next) => { config = next; }} />);
  return { ...view, stored: () => config };
}

describe('MDA JX10 drawn panel', () => {
  it('is one drawn front panel with its keys, static paint only', () => {
    const { container, getAllByRole } = panel();
    expect(hasHardwareUI('MdaJX10')).toBe(true);
    expect(container.querySelectorAll('svg[aria-label$="front panel"]').length).toBe(1);
    expect(container.querySelector('svg[aria-label="Polyphonic Synthesizer front panel"] [data-key-bed]')).toBeTruthy();
    expect(getAllByRole('button', { name: /^Key / }).length).toBe(61);
    expect(container.querySelector('filter, [filter]')).toBeNull();
  });

  it('holds every engine parameter, once: 24 of 24', () => {
    expect(Object.keys(JX10_PARAM_NAMES).length).toBe(24);
    expect(CONFIG_KEYS.length).toBe(24);
    expect(Object.keys(DEFAULT_MDA_JX10)).toEqual(CONFIG_KEYS); // the order the worklet's parameter numbers follow
    expect(CONFIG_KEYS.indexOf('glide')).toBe(JX10Param.GLIDE);
    expect(CONFIG_KEYS.indexOf('tuning')).toBe(JX10Param.TUNING);
    expect(CONTROLS.map((c) => c.key).sort()).toEqual([...CONFIG_KEYS].sort());
    const { getAllByRole } = panel();
    expect(getAllByRole('slider').length).toBe(23);
  });

  it('shows the six plots of the knob page inside the drawn unit', () => {
    const { container } = panel();
    const svg = container.querySelector('svg[aria-label$="front panel"]')!;
    expect(svg.querySelectorAll('foreignObject canvas').length).toBe(6);
    expect(container.querySelectorAll('canvas').length).toBe(6);
  });

  it.each(CONTROLS.flatMap((c) => (c.kind === 'knob' ? [[c.key, c] as const] : [])))('%s: the knob stores its value', (key, c) => {
    const { getByRole, stored } = panel();
    const slider = getByRole('slider', { name: c.name });
    fireEvent.keyDown(slider, { key: 'End' });
    expect(stored()[key]).toBeCloseTo(1, 6);
    fireEvent.keyDown(slider, { key: 'Home' });
    expect(stored()[key]).toBeCloseTo(0, 6);
  });

  // The engine reads mode = (int)(7.9 * value): 0-1 Poly, 2 Poly Legato, 3 Poly Glide, 4-5 Mono, 6 Mono Legato,
  // 7 Mono Glide (third-party/mda-lv2/src/mdaJX10.cpp). The knob page stored Poly Legato as 0.2 = engine mode 1 = Poly.
  it.each(JX10_GLIDE_MODES.map((m, i) => [m.label, i, [[0, 1], [2], [3], [4, 5], [6], [7]][i]] as const))(
    'Glide Mode %s: its button stores a value the engine plays as that mode', (label, i, engineModes) => {
      const { getByRole, stored } = panel();
      fireEvent.click(getByRole('button', { name: `Glide Mode: ${label}` }));
      const value = stored().glide as number;
      expect(engineModes).toContain(jx10EngineMode(value));
      expect(jx10GlideMode(value)).toBe(i);
    });

  it('the knob page offers the same six stored values', () => {
    const select = MDA_JX10_LAYOUT.sections!.flatMap((s) => s.controls).find((c) => c.type === 'select' && c.key === 'glide');
    const values = select && 'options' in select ? select.options.map((o) => Number(o.value)) : [];
    expect(values.map(jx10GlideMode)).toEqual([0, 1, 2, 3, 4, 5]);
  });

  it.each(CONTROLS.map((c) => c.key))('%s: has a MIDI route to the stored value', (key) => {
    const instrument = { id: 1, name: 'Test', synthType: 'MdaJX10', mdaJX10: {} } as unknown as InstrumentConfig;
    expect(storedPathOfLane(`mdaJX10.${key}`, instrument)).toBe(`mdaJX10.${key}`);
  });
});
