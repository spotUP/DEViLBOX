/**
 * Lemus TR-808: the shipped build of its own JUCE panel (public/lemus-ui/tr808) has a place for every row of the table on the
 * front, the rear or the service view; its step keys play notes until the CPU's ROM is there; the panel in the app writes
 * instrument.lemus; the editor holds every row of the table and says what the ROM is for.
 * Inventory: thoughts/shared/research/lemus-tr808-parameter-audit-2026-12-29.md
 */
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, waitFor } from '@testing-library/react';
import { useInstrumentStore } from '@stores/useInstrumentStore';
import type { InstrumentConfig } from '@typedefs/instrument';
import { HardwareUIWrapper } from '@components/instruments/hardware/HardwareUIWrapper';
import { preloadPackagePanels } from '@components/instruments/hardware/__tests__/preloadPackagePanels';
import { setVibeView } from '@components/instruments/hardware/vibeView';
import { checkEveryPlaceMoves, checkPanelTakesTable, loadPanel, openPanel, page, placeOf, type View } from '../../lemus-shared/__tests__/panelRig';
import { lemusValues, type LemusConfig } from '../../lemus-shared/machine';
import { DEVILBOX_SOURCE_URL, LEMUS_SOURCE_URL } from '../../lemus-shared/source';
import { Tr808Controls } from '../Controls';
import { TR808 } from '../machine';

const played = vi.hoisted(() => [] as string[]);
vi.mock('@engine/ToneEngine', async (original) => ({
  ...(await original<typeof import('@engine/ToneEngine')>()),
  getToneEngine: () => ({
    ensureInstrumentReady: async () => undefined,
    triggerNoteAttack: (_id: number, note: string) => played.push(`on ${note}`),
    triggerNoteRelease: (_id: number, note: string) => played.push(`off ${note}`),
  }),
}));

beforeAll(preloadPackagePanels, 120_000);
afterEach(() => { cleanup(); setVibeView('editor'); vi.restoreAllMocks(); vi.unstubAllGlobals(); delete page._lemusUIParamCallback; delete page._lemusUIMidiCallback; });

const FACTORY = 'createLemusTr808UI';
const at = (key: string): number => TR808.params.findIndex((p) => p.key === key);
const TRIMS = ['tm_int', 'tm_tempo', 'tm_cp', 'tm_noise', 'tm_cb1', 'tm_cb2'];

describe('the TR-808 panel build', () => {
  it('takes every row of the table as it is and reports none of them back', async () => {
    checkPanelTakesTable(TR808, await openPanel(TR808, FACTORY));
  }, 60_000);

  it('moves every control of the table from its own place, front, rear and service', async () => {
    checkEveryPlaceMoves(TR808, await openPanel(TR808, FACTORY), ['rear', 'service'], TRIMS);
  }, 300_000);

  it('turns the trimmers to the unit that is chosen, as the editor does', async () => {
    const { m, moved, place, click, settle } = await openPanel(TR808, FACTORY);
    click(...place('service'));
    settle();
    click(...place(`value:${at('revision')}`));
    expect(m._lemus_ui_get_param(at('revision'))).toBe(0);
    for (const [key, value] of Object.entries(TR808.alongWith!.revision[0])) expect(m._lemus_ui_get_param(at(key)), key).toBeCloseTo(value, 3);
    expect(moved.length).toBeGreaterThan(0);
  }, 60_000);

  it('lights its lamps', async () => {
    const { m, settle } = await openPanel(TR808, FACTORY);
    expect(m._lemus_ui_tick(), 'at rest').toBe(0);
    m._lemus_ui_set_lamps(1);
    let drawn = 0;
    for (let i = 0; i < 20; i++) { drawn += m._lemus_ui_tick() ? 1 : 0; await new Promise((done) => setTimeout(done, 5)); }
    expect(drawn, 'step 1').toBeGreaterThan(0);
    settle();
  }, 60_000);
});

describe('the TR-808 in the app', () => {
  const mount = async () => {
    let m: View | undefined;
    vi.stubGlobal('ResizeObserver', class { observe() {} disconnect() {} });
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue({
      createImageData: (w: number, h: number) => ({ data: new Uint8ClampedArray(w * h * 4) }), putImageData: () => {},
    } as unknown as null);
    page[FACTORY] = async () => (m = await loadPanel('tr808', FACTORY));
    setVibeView('full');
    useInstrumentStore.setState({ instruments: [{ id: 1, name: 'Test', synthType: 'LemusTR808' } as InstrumentConfig] });
    const view = render(<HardwareUIWrapper synthType="LemusTR808" parameters={{}} onParamChange={() => undefined} instrumentId={1} />);
    const canvas = view.container.querySelector('canvas') as HTMLCanvasElement;
    expect(canvas.getAttribute('aria-label')).toBe('TR-808 front panel');
    await waitFor(() => expect(canvas.style.display).toBe('block'), { timeout: 30_000 });
    canvas.getBoundingClientRect = () => ({ left: 0, top: 0, width: canvas.width, height: canvas.height }) as DOMRect;
    const scale = canvas.width / 1220;
    const send = (target: EventTarget, type: string, [x, y]: [number, number], dy: number, buttons: number) =>
      target.dispatchEvent(new MouseEvent(type, { clientX: x * scale, clientY: y * scale + dy, buttons, bubbles: true }));
    return { m: m as View, canvas, send, ...view };
  };
  const lemusOf = () => useInstrumentStore.getState().instruments.find((i) => i.id === 1)?.lemus;

  it('a knob dragged on the panel lands in instrument.lemus, and a stored value reaches the panel', async () => {
    const { m, canvas, send, container } = await mount();
    expect(container.querySelector('[data-lemus-rom="missing"]')?.textContent).toContain('play without a ROM');
    const index = at('bd_decay'), before = lemusValues(TR808, undefined)[index], knob = placeOf(m, `value:${index}`)!;
    send(canvas, 'pointerdown', knob, 0, 1); send(document, 'pointermove', knob, -20, 1); send(document, 'pointermove', knob, -40, 1); send(document, 'pointerup', knob, -40, 0);
    await waitFor(() => expect(lemusOf()?.params[index]).not.toBe(before));
    expect(lemusOf()?.params.length).toBe(TR808.params.length);
    expect(lemusOf()?.params[index]).toBeCloseTo(m._lemus_ui_get_param(index), 4);
    const params = [...(lemusOf()?.params ?? [])];
    params[at('sd_snappy')] = 9;
    useInstrumentStore.getState().updateInstrument(1, { lemus: { params } });
    await waitFor(() => expect(m._lemus_ui_get_param(at('sd_snappy'))).toBeCloseTo(9, 3));
  }, 60_000);

  it('a step key plays its voice while the ROM is not there, and is no setting', async () => {
    const { m, canvas, send } = await mount();
    const key = placeOf(m, `value:${at('key_2')}`)!, before = lemusOf()?.params;
    played.length = 0;
    send(canvas, 'pointerdown', key, 0, 1);
    await waitFor(() => expect(played).toEqual(['on C2'])); // 36, the bass drum
    send(document, 'pointerup', key, 0, 0);
    await waitFor(() => expect(played).toEqual(['on C2', 'off C2']));
    expect(lemusOf()?.params).toEqual(before);
  }, 60_000);

  it('the editor names every table row, links both sources, writes the whole config and turns the trimmers with the circuit', () => {
    const changes: LemusConfig[] = [];
    const { container, getAllByText } = render(<Tr808Controls config={{}} onChange={(c) => changes.push(c)} />);
    for (const p of TR808.params) {
      const waits = p.needsRom && p.note === undefined;
      expect(getAllByText(waits && !p.button ? `${p.name} (needs ROM)` : p.name).length, p.key).toBeGreaterThan(0);
    }
    expect(container.querySelector(`a[href="${LEMUS_SOURCE_URL}"]`)).not.toBeNull();
    expect(container.querySelector(`a[href="${DEVILBOX_SOURCE_URL}"]`)).not.toBeNull();
    expect(container.textContent).toContain('AGPL-3.0');
    expect(container.textContent).toContain('Not affiliated with Roland');
    expect(container.textContent).toContain('play without a ROM');
    fireEvent.click(container.querySelector('[aria-label="Power"]') as Element);
    expect(changes.at(-1)?.params.length).toBe(TR808.params.length);
    expect(changes.at(-1)?.params[at('power')]).toBe(0);
  });
});
