/**
 * Both views of the DMX hold every row of its table; what is turned lands in instrument.oberheimDmx, a button goes to the
 * running machine, and missing ROM files are named. Inventory: thoughts/shared/research/oberheim-dmx-parameter-audit-2026-12-29.md
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, waitFor } from '@testing-library/react';

const h = vi.hoisted(() => ({ rows: [] as Array<[number, number]>, changed: () => {}, status: { samples: true as boolean | null, firmware: true, display: 'SEQUENCE 01     ' } }));
vi.mock('@engine/ToneEngine', async (orig) => {
  const machine = {
    get status() { return h.status; },
    subscribe: (fn: () => void) => { h.changed = fn; return () => {}; },
    setRow: (index: number, value: number) => { h.rows.push([index, value]); },
  };
  const engine = new Proxy({ getInstrument: () => machine } as Record<string, unknown>, { get: (t, k) => t[k as string] ?? (() => undefined) });
  return { ...(await orig<object>()), getToneEngine: () => engine };
});

import { useInstrumentStore } from '@stores/useInstrumentStore';
import { useRomDialogStore } from '@stores/useRomDialogStore';
import type { InstrumentConfig } from '@typedefs/instrument';
import type { PackageConfig } from '@engine/registry/SynthDescriptor';
import { OberheimDmxControls } from '../Controls';
import { OberheimDmxPanel } from '../Panel';
import { PARAMS, at } from '../machine';
import { FIRMWARES, SAMPLE_FILES } from '../romFiles';

beforeEach(() => {
  h.rows = [];
  h.status = { samples: true, firmware: true, display: 'SEQUENCE 01     ' };
  useInstrumentStore.setState({ instruments: [{ id: 1, name: 'Test', synthType: 'OberheimDMX' } as InstrumentConfig] });
  useRomDialogStore.setState({ pendingRomRequest: null });
});
afterEach(() => { cleanup(); });
const stored = (key: string) => useInstrumentStore.getState().instruments[0].oberheimDmx?.params[at(key)];

describe('the front panel', () => {
  it('has one control for every row, by its full name, and shows the display', () => {
    const { container } = render(<OberheimDmxPanel instrumentId={1} />);
    const names = [...container.querySelectorAll('svg [role="slider"], svg [role="button"]')].map((e) => e.getAttribute('aria-label'));
    expect([...names].sort()).toEqual(PARAMS.map((p) => p.name).sort());
    expect(container.querySelector('[data-dmx-display]')!.textContent).toBe(h.status.display);
    expect(container.querySelector('[data-dmx-rom]')).toBeNull();
  });

  it('writes a fader, a trimmer, a switch and the clock jack', async () => {
    const { getByRole } = render(<OberheimDmxPanel instrumentId={1} />);
    fireEvent.keyDown(getByRole('slider', { name: 'Snare Volume' }), { key: 'Home' });
    fireEvent.keyDown(getByRole('slider', { name: 'Bass Tune' }), { key: 'End' });
    fireEvent.click(getByRole('button', { name: 'Memory Protect' }));
    fireEvent.click(getByRole('button', { name: 'Clock In' }));
    await waitFor(() => { expect(stored('clock_in')).toBe(1); });
    expect([stored('snare_volume'), stored('bass_tune'), stored('protect')]).toEqual([0, 100, 1]);
  });

  it.each(PARAMS.filter((p) => p.button).map((p) => [p.name, p.key]))('%s goes down and up in the machine', (name, key) => {
    const { getByRole } = render(<OberheimDmxPanel instrumentId={1} />);
    const button = getByRole('button', { name });
    fireEvent.pointerDown(button);
    expect(button.getAttribute('aria-pressed')).toBe('true');
    fireEvent.pointerUp(button);
    fireEvent.keyDown(button, { key: ' ' });
    fireEvent.keyUp(button, { key: ' ' });
    expect(h.rows).toEqual([1, 0, 1, 0].map((v) => [at(key), v]));
  });

  it('lets go of a held button when it closes', () => {
    const { getByRole, unmount } = render(<OberheimDmxPanel instrumentId={1} />);
    fireEvent.pointerDown(getByRole('button', { name: 'Record Button' }));
    unmount();
    expect(h.rows.at(-1)).toEqual([at('record'), 0]);
  });
});

describe('missing ROM files', () => {
  it.each([['editor', () => <OberheimDmxControls config={{}} onChange={() => undefined} instrumentId={1} />], ['panel', () => <OberheimDmxPanel instrumentId={1} />]] as const)('%s: names every file and opens the upload', (_view, view) => {
    h.status = { samples: false, firmware: false, display: '' };
    const { container, getByText } = render(view());
    const notice = container.querySelector('[data-dmx-rom="samples"]')!;
    expect(notice.textContent).toContain('silent until you load');
    for (const f of [...SAMPLE_FILES, ...FIRMWARES[0], ...FIRMWARES[1]]) expect(notice.textContent).toContain(f.name);
    fireEvent.click(getByText('Load ROM Files'));
    expect(useRomDialogStore.getState().pendingRomRequest?.synthType).toBe('OberheimDMX');
    act(() => { h.status = { samples: true, firmware: false, display: '' }; h.changed(); });
    expect(container.querySelector('[data-dmx-rom="firmware"]')!.textContent).toContain('dmx_f0.u18');
  });
});

it('the editor names every row and writes the whole config', () => {
  const changes: PackageConfig[] = [];
  const { container, getByLabelText, getByRole } = render(<OberheimDmxControls config={{}} onChange={(c) => changes.push(c)} instrumentId={1} />);
  for (const p of PARAMS) expect(container.textContent, p.key).toContain(p.name.replace(/ (Button|Trigger Input)$/, ''));
  expect(container.querySelectorAll('button[aria-pressed]').length).toBeGreaterThanOrEqual(PARAMS.filter((p) => p.button).length);
  expect(container.textContent).toContain('BSD-3-Clause');
  fireEvent.click(getByLabelText('Memory Protect'));
  expect(changes.at(-1)?.params.length).toBe(PARAMS.length);
  expect(changes.at(-1)?.params[at('protect')]).toBe(1);
  fireEvent.pointerDown(getByRole('button', { name: 'Tempo' }));
  expect(h.rows).toEqual([[at('tempo'), 1]]);
});
