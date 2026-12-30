/**
 * The checks of both views of a drum machine: the shipped build of its own JUCE panel has a place for every row of the table;
 * its step keys play notes until the CPU's ROM is there; the panel in the app writes instrument.lemus; the editor holds every row
 * and says what the ROMs are for.
 */
import type { FC } from 'react';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, waitFor } from '@testing-library/react';
import { useInstrumentStore } from '@stores/useInstrumentStore';
import type { InstrumentConfig, SynthType } from '@typedefs/instrument';
import type { PackageControlsProps } from '@engine/registry/SynthDescriptor';
import { HardwareUIWrapper } from '@components/instruments/hardware/HardwareUIWrapper';
import { preloadPackagePanels } from '@components/instruments/hardware/__tests__/preloadPackagePanels';
import { setVibeView } from '@components/instruments/hardware/vibeView';
import { checkEveryPlaceMoves, checkPanelTakesTable, loadPanel, openPanel, page, placeOf, type View } from './panelRig';
import { lemusValues, type LemusConfig, type LemusMachine } from '../machine';
import { DEVILBOX_SOURCE_URL, LEMUS_SOURCE_URL } from '../source';

const played = vi.hoisted(() => [] as string[]);
vi.mock('@engine/ToneEngine', async (original) => ({
  ...(await original<typeof import('@engine/ToneEngine')>()),
  getToneEngine: () => ({
    ensureInstrumentReady: async () => undefined,
    triggerNoteAttack: (_id: number, note: string) => played.push(`on ${note}`),
    triggerNoteRelease: (_id: number, note: string) => played.push(`off ${note}`),
  }),
}));

export interface DrumViews {
  machine: LemusMachine;
  /** The name on the panel, 'TR-606' */
  name: string;
  synthType: SynthType;
  /** The panel module's factory */
  factory: string;
  /** Width of the panel in its own pixels */
  width: number;
  Controls: FC<PackageControlsProps>;
  /** Views behind the front that hold controls too */
  behind: readonly string[];
  /** Two knobs of the front: one is dragged, the other set from the store */
  knobs: readonly [string, string];
  /** A step key and the note it plays while the CPU's program is not there */
  key: readonly [string, string];
  /** A switch of the editor */
  toggle: string;
  /** Tells the panel that a lamp is lit */
  light: (m: View) => void;
  /** What the panel has to be told before every control moves */
  ready?: (m: View) => void;
  /** Words of the ROM note */
  romNote: string;
}

export function checkDrumViews(d: DrumViews): void {
  const { machine, name, factory } = d;
  const at = (key: string): number => machine.params.findIndex((p) => p.key === key);

  beforeAll(preloadPackagePanels, 120_000);
  afterEach(() => { cleanup(); setVibeView('editor'); vi.restoreAllMocks(); vi.unstubAllGlobals(); delete page._lemusUIParamCallback; delete page._lemusUIMidiCallback; });

  describe(`the ${name} panel build`, () => {
    it('takes every row of the table as it is and reports none of them back', async () => {
      checkPanelTakesTable(machine, await openPanel(machine, factory));
    }, 60_000);

    it('moves every control of the table from its own place', async () => {
      const panel = await openPanel(machine, factory);
      d.ready?.(panel.m);
      checkEveryPlaceMoves(machine, panel, d.behind);
    }, 300_000);

    it('lights its lamps', async () => {
      const { m, settle } = await openPanel(machine, factory);
      m._lemus_ui_set_rom(1);
      settle();
      expect(m._lemus_ui_tick(), 'at rest').toBe(0);
      d.light(m);
      let drawn = 0;
      for (let i = 0; i < 20; i++) { drawn += m._lemus_ui_tick() ? 1 : 0; await new Promise((done) => setTimeout(done, 5)); }
      expect(drawn).toBeGreaterThan(0);
      settle();
    }, 60_000);
  });

  describe(`the ${name} in the app`, () => {
    const mount = async () => {
      let m: View | undefined;
      vi.stubGlobal('ResizeObserver', class { observe() {} disconnect() {} });
      vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue({
        createImageData: (w: number, h: number) => ({ data: new Uint8ClampedArray(w * h * 4) }), putImageData: () => {},
      } as unknown as null);
      page[factory] = async () => (m = await loadPanel(machine.module ?? machine.id, factory));
      setVibeView('full');
      useInstrumentStore.setState({ instruments: [{ id: 1, name: 'Test', synthType: d.synthType } as InstrumentConfig] });
      const view = render(<HardwareUIWrapper synthType={d.synthType} parameters={{}} onParamChange={() => undefined} instrumentId={1} />);
      const canvas = view.container.querySelector('canvas') as HTMLCanvasElement;
      expect(canvas.getAttribute('aria-label')).toBe(`${name} front panel`);
      await waitFor(() => expect(canvas.style.display).toBe('block'), { timeout: 30_000 });
      // The panel takes its unit at its first picture: the HR-16:B replaces the HR-16's view there, which lets go of a held key.
      for (let i = 0; i < 2; i++) await new Promise((drawn) => requestAnimationFrame(drawn));
      canvas.getBoundingClientRect = () => ({ left: 0, top: 0, width: canvas.width, height: canvas.height }) as DOMRect;
      const scale = canvas.width / d.width;
      const send = (target: EventTarget, type: string, [x, y]: [number, number], dy: number, buttons: number) =>
        target.dispatchEvent(new MouseEvent(type, { clientX: x * scale, clientY: y * scale + dy, buttons, bubbles: true }));
      return { m: m as View, canvas, send, ...view };
    };
    const lemusOf = () => useInstrumentStore.getState().instruments.find((i) => i.id === 1)?.lemus;

    it('a knob dragged on the panel lands in instrument.lemus, and a stored value reaches the panel', async () => {
      const { m, canvas, send, container } = await mount();
      expect(container.querySelector('[data-lemus-rom="missing"]')?.textContent).toContain(d.romNote);
      const index = at(d.knobs[0]), before = lemusValues(machine, undefined)[index], knob = placeOf(m, `value:${index}`)!;
      send(canvas, 'pointerdown', knob, 0, 1); send(document, 'pointermove', knob, -20, 1); send(document, 'pointermove', knob, -40, 1); send(document, 'pointerup', knob, -40, 0);
      await waitFor(() => { expect(lemusOf()).toBeDefined(); expect(lemusOf()!.params[index]).not.toBe(before); });
      expect(lemusOf()?.params.length).toBe(machine.params.length);
      expect(lemusOf()?.params[index]).toBeCloseTo(m._lemus_ui_get_param(index), 4);
      const params = [...(lemusOf()?.params ?? [])];
      params[at(d.knobs[1])] = 9;
      useInstrumentStore.getState().updateInstrument(1, { lemus: { params } });
      await waitFor(() => expect(m._lemus_ui_get_param(at(d.knobs[1]))).toBeCloseTo(9, 3));
    }, 60_000);

    it('a step key plays its voice while the ROM is not there, and is no setting', async () => {
      const { m, canvas, send } = await mount();
      const key = placeOf(m, `value:${at(d.key[0])}`)!, before = lemusOf()?.params;
      played.length = 0;
      send(canvas, 'pointerdown', key, 0, 1);
      await waitFor(() => expect(played).toEqual([`on ${d.key[1]}`]));
      send(document, 'pointerup', key, 0, 0);
      await waitFor(() => expect(played).toEqual([`on ${d.key[1]}`, `off ${d.key[1]}`]));
      expect(lemusOf()?.params).toEqual(before);
    }, 60_000);

    it('the editor names every table row, links both sources, and writes the whole config', () => {
      const changes: LemusConfig[] = [];
      const { container, getAllByText } = render(<d.Controls config={{}} onChange={(c) => changes.push(c as LemusConfig)} />);
      for (const p of machine.params) {
        const waits = p.needsRom && p.note === undefined;
        expect(getAllByText(waits && !p.button ? `${p.name} (needs ROM)` : p.name).length, p.key).toBeGreaterThan(0);
      }
      expect(container.querySelector(`a[href="${LEMUS_SOURCE_URL}"]`)).not.toBeNull();
      expect(container.querySelector(`a[href="${DEVILBOX_SOURCE_URL}"]`)).not.toBeNull();
      expect(container.textContent).toContain('AGPL-3.0');
      expect(container.textContent).toContain('Not affiliated with');
      expect(container.textContent).toContain(d.romNote);
      const row = machine.params[at(d.toggle)];
      fireEvent.click(container.querySelector(`[aria-label="${row.needsRom ? `${row.name} (needs ROM)` : row.name}"]`) as Element);
      expect(changes.at(-1)?.params.length).toBe(machine.params.length);
      expect(changes.at(-1)?.params[at(d.toggle)]).toBe(row.def ? 0 : 1);
    });
  });
}
