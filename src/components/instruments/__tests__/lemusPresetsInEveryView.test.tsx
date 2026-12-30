/**
 * With their own panels shown, the preset menu of the lemus synths said "No Presets" and was disabled: the sets hung on a
 * select in the knob view. They come from the common source now (FACTORY_PRESETS), so every header lists them, and there is
 * one list. A preset is a sound: what only the CPU reads and a recorded sequence stay.
 */
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import type { InstrumentConfig, SynthType } from '@typedefs/instrument';

const { engine } = vi.hoisted(() => ({
  engine: new Proxy({} as Record<string, ReturnType<typeof vi.fn>>, { get: (made, key: string) => (made[key] ??= vi.fn()) }),
}));
vi.mock('@engine/ToneEngine', () => ({ getToneEngine: () => engine, ToneEngine: { getInstance: () => engine } }));

import { UnifiedInstrumentEditor } from '@/components/instruments/editors/UnifiedInstrumentEditor';
import { HardwareUIPopout } from '@/components/instruments/HardwareUIPopout';
import { InstrumentKnobPanel } from '@components/tracker/InstrumentKnobPanel';
import { useInstrumentStore } from '@stores/useInstrumentStore';
import { FACTORY_PRESETS, PRESET_CATEGORIES, getFirstPresetForSynthType } from '@constants/factoryPresets';
import { LEMUS_MACHINES } from '@engine/lemus/lemusMachines';
import { MINIMOOG } from '@/packages/lemus-minimoog/machine';
import { PRO_ONE } from '@/packages/lemus-proone/machine';
import { TR808 } from '@/packages/lemus-tr808/machine';
import { TR909 } from '@/packages/lemus-tr909/machine';
import { TR606 } from '@/packages/lemus-tr606/machine';
import { TR707 } from '@/packages/lemus-tr707/machine';
import { DRUMULATOR } from '@/packages/lemus-drumulator/machine';
import { hasHardwareUI } from '../hardware/HardwareUIWrapper';
import { setVibeView } from '../hardware/vibeView';
import type { LemusMachine } from '@/packages/lemus-shared/machine';
import { SP12 } from '@/packages/lemus-sp12/machine';
import { HR16, HR16B } from '@/packages/lemus-hr16/machine';
import { RY30 } from '@/packages/lemus-ry30/machine';
import { R100 } from '@/packages/lemus-r100/machine';
import { instrumentToSave } from '@/lib/song/snapshotSong';
import { savedSongToApply } from '@/lib/song/savedSong';

const MACHINES: Record<string, LemusMachine> = { LemusProOne: PRO_ONE, LemusMinimoog: MINIMOOG, LemusTR808: TR808, LemusTR909: TR909, LemusTR606: TR606, LemusTR707: TR707, LemusDrumulator: DRUMULATOR, LemusSP12: SP12, LemusHR16: HR16, LemusHR16B: HR16B, LemusRY30: RY30, LemusR100: R100, ...LEMUS_MACHINES };
const TYPES = Object.keys(MACHINES) as SynthType[];
const needsRom = (machine: LemusMachine, i: number) => (machine.params[i] as { needsRom?: boolean }).needsRom === true;
const now = () => useInstrumentStore.getState();
const stored = () => now().instruments[0];
/** Every setting at the far end of its range */
const touched = (machine: LemusMachine) => machine.params.map((p) => (p.def === p.max ? p.min : p.max));
const store = (synthType: SynthType, lemus?: object) => useInstrumentStore.setState({
  instruments: [{ id: 1, name: 'x', type: 'synth', synthType, volume: -10, pan: 0, effects: [], ...(lemus && { lemus }) } as InstrumentConfig], currentInstrumentId: 1,
});

function Editor({ live }: { live?: boolean }) {
  const instrument = useInstrumentStore((s) => s.instruments[0]);
  return <UnifiedInstrumentEditor instrument={instrument} onChange={(u) => (live ? now().updateInstrumentRealtime(1, u) : now().updateInstrument(1, u))} />;
}
/** The editor dialog, the phone's sheet, the popped-out editor and the studio write through updateInstrumentRealtime */
const HOSTS = { editor: () => <Editor live />, 'knob view': () => <Editor live />, strip: InstrumentKnobPanel, 'popped-out panel': HardwareUIPopout };

beforeAll(() => {
  vi.stubGlobal('ResizeObserver', class { observe() {} unobserve() {} disconnect() {} });
  vi.stubGlobal('fetch', vi.fn(async () => new Response('{}', { status: 404 })));
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(() => new Proxy({}, { get: () => () => {}, set: () => true }) as never);
});
beforeEach(() => { engine.updateComplexSynthParameters.mockClear(); engine.invalidateInstrument.mockClear(); });
afterEach(cleanup);

describe.each(TYPES)('%s', (type) => {
  const machine = MACHINES[type];
  /** A unit whose sounds are all in its own memory has Default alone */
  const preset = machine.presets[1] ?? machine.presets[0];
  /** What the instrument holds after the preset: its sound, and the CPU's rows as they were */
  const wanted = (before: readonly number[]) => machine.params.map((p, i) => (needsRom(machine, i) ? before[i] : preset.values[p.key] ?? p.def));

  it('has its whole set in the common source, once, and in the Presets browser', () => {
    const names = machine.presets.map((p) => p.name);
    expect(FACTORY_PRESETS.filter((p) => p.synthType === type).map((p) => p.name)).toEqual(names);
    expect((Object.values(PRESET_CATEGORIES).flat() as { name: string; synthType?: string }[]).filter((p) => p.synthType === type).map((p) => p.name)).toEqual(names);
  });

  it.each(Object.keys(HOSTS) as Array<keyof typeof HOSTS>)('the %s has one list, and a choice there keeps the rest', async (host) => {
    const before = touched(machine);
    store(type, { params: before, state: [1, 2, 3] });
    if (host === 'popped-out panel' && !hasHardwareUI(type)) return; // it has no panel, so nothing pops out
    setVibeView(host === 'knob view' ? 'editor' : 'full');
    const Host = HOSTS[host];
    const { container } = render(<Host />);
    if (host === 'knob view') {
      await waitFor(() => expect(container.querySelector('[data-lemus-editor]')).toBeTruthy(), { timeout: 30_000 });
      expect(screen.queryByText('Choose a preset')).toBeNull();
    }
    const icons = await waitFor(() => { const found = container.querySelectorAll('button .lucide-music'); expect(found).toHaveLength(1); return found; }, { timeout: 30_000 });
    expect(screen.queryByText('No Presets')).toBeNull();
    await act(async () => { fireEvent.click(icons[0].closest('button')!); });
    for (const p of machine.presets) expect(screen.getAllByText(p.name).length, p.name).toBeGreaterThan(0);
    await act(async () => { fireEvent.click(screen.getAllByText(preset.name).at(-1)!); });
    await waitFor(() => expect(stored().lemus!.params).toEqual(wanted(before)));
    expect(stored().lemus!.state).toEqual([1, 2, 3]);
    expect(stored().name).toBe(preset.name);
    expect(stored().volume).toBe(-10);
    // The voice that plays took it, and none was built again
    expect(engine.updateComplexSynthParameters).toHaveBeenLastCalledWith(1, stored().lemus);
    expect(engine.invalidateInstrument).not.toHaveBeenCalled();
  }, 60_000);

  it('a preset from the Presets browser and one of the user do the same', () => {
    const before = touched(machine);
    const given = FACTORY_PRESETS.find((p) => p.synthType === type && p.name === preset.name)!;
    store(type, { params: before, state: [1, 2, 3] });
    now().applyPreset(1, given as never);
    expect(stored().lemus).toEqual({ params: wanted(before), state: [1, 2, 3] });
    store(type, { params: before, state: [1, 2, 3] });
    now().updateInstrument(1, given as never);
    expect(stored().lemus).toEqual({ params: wanted(before), state: [1, 2, 3] });
  });

  it('survives saving and opening the song', async () => {
    store(type, { params: touched(machine), state: [1, 2, 3] });
    now().updateInstrumentRealtime(1, { lemus: (FACTORY_PRESETS.find((p) => p.synthType === type && p.name === preset.name) as unknown as InstrumentConfig).lemus });
    await waitFor(() => expect(stored().lemus!.params).toEqual(wanted(touched(machine))));
    const song = JSON.parse(JSON.stringify({ instruments: [instrumentToSave(stored())], patterns: [], sequence: [] }));
    expect(savedSongToApply(song).instruments[0].lemus).toEqual(stored().lemus);
  });

  it('a new one starts on Default, with a value in every row', () => {
    expect((getFirstPresetForSynthType(type) as unknown as InstrumentConfig).lemus!.params).toEqual(machine.params.map((p) => p.def));
  });
});

it('another machine does not take over the memory of the one before', () => {
  store('LemusProOne' as SynthType, { params: touched(PRO_ONE), state: [1, 2, 3] });
  now().updateInstrument(1, { synthType: 'LemusSH101' });
  expect(stored().lemus).toEqual({ params: LEMUS_MACHINES.LemusSH101.params.map((p) => p.def) });
});
