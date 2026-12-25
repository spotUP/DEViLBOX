// The drawn front panel of the D-50 (ledger D50-REAL-ENGINE). The editor opens on it, and every value of the table
// (engine/d50/d50Params.ts) can be reached on its display and turned with the Value dial. The D-50 is not in
// modulePortGate.test.tsx: that list opens each synth's rack view, and the D-50 has none.
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, cleanup, fireEvent, waitFor } from '@testing-library/react';
import React, { useState } from 'react';
import { UnifiedInstrumentEditor } from '../../editors/UnifiedInstrumentEditor';
import { D50Hardware } from '../D50Hardware';
import { D50_NAMES, D50_PAGES, D50_PARAMS, D50_PLAYING, D50_USED_BYTES, d50FullName } from '@/engine/d50/d50Params';
import type { InstrumentConfig } from '@/types/instrument';

vi.mock('@/engine/ToneEngine', () => ({ getToneEngine: () => ({}) }));
class FakeResizeObserver { observe() {} unobserve() {} disconnect() {} }
beforeEach(() => { vi.stubGlobal('ResizeObserver', FakeResizeObserver); });
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

let held: Record<string, number> = {};
const Panel: React.FC<{ start?: Record<string, number> }> = ({ start = {} }) => {
  const [parameters, setParameters] = useState(start);
  held = parameters;
  return <D50Hardware parameters={parameters} onParamChange={(key, value) => setParameters((p) => ({ ...p, [key]: value }))} />;
};
const EDIT = ['Patch Edit', 'Upper Tone Edit', 'Upper Partial 1 Edit', 'Upper Partial 2 Edit', 'Lower Tone Edit', 'Lower Partial 1 Edit', 'Lower Partial 2 Edit'];

describe('drawn front panel of the Roland D-50', () => {
  it('is what the instrument editor opens on, a drawing, and writes beside what is stored', async () => {
    const written: Array<Partial<InstrumentConfig>> = [];
    const instrument = {
      id: 1, name: 'D-50', type: 'synth', synthType: 'D50', effects: [], volume: -6, pan: 0, parameters: { untouched: 5 },
    } as unknown as InstrumentConfig;
    const { container, getByRole } = render(<UnifiedInstrumentEditor instrument={instrument} onChange={(u) => written.push(u)} />);
    await waitFor(() => expect(container.querySelector('svg[aria-label="D-50 front panel"]')).toBeTruthy(), { timeout: 20000 });
    fireEvent.keyDown(getByRole('slider', { name: 'Volume' }), { key: 'End' });
    expect(written[written.length - 1].parameters).toMatchObject({ untouched: 5, volume: 1 });
    fireEvent.keyDown(getByRole('slider', { name: 'Key Mode' }), { key: 'End' });
    expect(written[written.length - 1].parameters).toMatchObject({ untouched: 5, b402: 8 });
  }, 30000);

  it('reaches every value of the table on its display, and the dial writes the range of each', () => {
    const { getByRole, getAllByRole, container } = render(<Panel />);
    const seen = new Set<string>();
    for (const edit of EDIT) {
      fireEvent.click(getByRole('button', { name: edit }));
      const pages = Number(/of (\d+)\)/.exec(container.textContent ?? '')![1]);
      for (let page = 0; page < pages; page++) {
        const count = container.querySelectorAll('[aria-pressed]').length;
        for (let i = 0; i < count; i++) {
          fireEvent.click(container.querySelectorAll('[aria-pressed]')[i]);
          const line = container.querySelectorAll('[aria-pressed]')[i].getAttribute('aria-label')!;
          const dial = getAllByRole('slider').find((s) => line.startsWith(`${s.getAttribute('aria-label')}: `))!;
          fireEvent.keyDown(dial, { key: 'Home' });
          fireEvent.keyDown(dial, { key: 'End' });
          seen.add(dial.getAttribute('aria-label')!);
        }
        fireEvent.click(getByRole('button', { name: 'Next Page' }));
      }
    }
    const names = D50_PAGES.flatMap((p) => p.sections.flatMap((s) => s.params.map((v) => d50FullName(p, v))));
    expect(names.filter((n) => !seen.has(n))).toEqual([]);
    expect(seen.size).toBe(D50_PARAMS.length + 1 + D50_NAMES.reduce((sum, n) => sum + n.length, 0));
    for (const p of D50_PARAMS) expect(held[p.key], p.id).toBe(p.max);
    for (const position of D50_USED_BYTES) expect(held).toHaveProperty(`b${position}`);
  }, 60000);

  it('has a control for each playing value', () => {
    const { getByRole } = render(<Panel />);
    for (const p of D50_PLAYING.slice(1, 4)) {
      fireEvent.keyDown(getByRole('slider', { name: p.name }), { key: 'End' });
      expect(held[p.key]).toBe(p.max);
    }
    fireEvent.click(getByRole('button', { name: 'Hold Pedal' }));
    expect(held.hold).toBe(1);
  });

  it('steps, undoes, compares, copies a partial, and finds a value by its shortcut', () => {
    const { getByRole } = render(<Panel start={{ b13: 40, b77: 10 }} />);
    const press = (name: string) => fireEvent.click(getByRole('button', { name }));
    press('Split Point');
    const before = held.b403;
    press('Decrement');
    expect(getByRole('slider', { name: 'Split Point' })).toBeTruthy();
    expect(held.b403).not.toBe(before);
    const changed = held.b403;
    press('Compare');
    expect(held.b403).toBe(changed + 1);
    press('Compare');
    expect(held.b403).toBe(changed);
    press('Undo');
    expect(held.b403).toBe(changed + 1);
    press('Upper Partial 1 Edit');
    press('Copy');
    press('Upper Partial 2 Edit');
    press('Copy');
    expect(held.b77).toBe(40);
    press('Undo');
    expect(held.b77).toBe(10);
  });
});
