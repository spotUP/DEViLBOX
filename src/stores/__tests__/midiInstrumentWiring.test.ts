/**
 * S2: useMIDIStore and useInstrumentStore no longer touch each other while
 * their modules load. The knob auto-sync to the selected instrument is wired
 * at app init (src/midi/instrumentSelectionWiring.ts).
 */
import { describe, it, expect, vi } from 'vitest';

describe('useMIDIStore does not need the instrument store at module load', { timeout: 60000 }, () => {
  it('importing useMIDIStore subscribes to nothing and raises nothing; the subscription exists only after init', async () => {
    const unhandled: unknown[] = [];
    const onUnhandled = (e: unknown) => unhandled.push(e);
    process.on('unhandledRejection', onUnhandled);
    process.on('uncaughtException', onUnhandled);
    const { useInstrumentStore } = await import('@/stores/useInstrumentStore');
    const subscribe = vi.spyOn(useInstrumentStore, 'subscribe');
    const { useMIDIStore } = await import('@/stores/useMIDIStore');
    expect(typeof useMIDIStore.getState).toBe('function');
    await new Promise((r) => setTimeout(r, 20));
    process.off('unhandledRejection', onUnhandled);
    process.off('uncaughtException', onUnhandled);
    expect(unhandled).toEqual([]);
    expect(subscribe).not.toHaveBeenCalled();
    const { setupInstrumentSelectionSync } = await import('@/midi/instrumentSelectionWiring');
    setupInstrumentSelectionSync()();
    expect(subscribe).toHaveBeenCalledTimes(1);
    subscribe.mockRestore();
  });

  it('after init, selecting an instrument syncs the knob bank to its synth', async () => {
    const { setupInstrumentSelectionSync } = await import('@/midi/instrumentSelectionWiring');
    const { useInstrumentStore } = await import('@/stores/useInstrumentStore');
    const { useMIDIStore } = await import('@/stores/useMIDIStore');
    const sync = vi.spyOn(useMIDIStore.getState(), 'syncKnobsToSynth');
    const stop = setupInstrumentSelectionSync();
    expect(setupInstrumentSelectionSync()).toBe(stop);
    const state = useInstrumentStore.getState();
    const id = state.createInstrument({ synthType: 'TB303' } as never);
    state.setCurrentInstrument(id);
    await new Promise((r) => setTimeout(r, 0));
    expect(useMIDIStore.getState().nksActiveSynthType).toBe('TB303');
    stop();
    sync.mockRestore();
  });

  // KNOB-BANK-NOT-SHOWN-ON-LOAD (owner 2026-12-24): after loading a 303 song the knob row stood on another page than 303 Main.
  it('a loaded 303 song, a selected 303 and app start all show 303 Main; an edit keeps the picked page', async () => {
    const { setupInstrumentSelectionSync } = await import('@/midi/instrumentSelectionWiring');
    const { useInstrumentStore } = await import('@/stores/useInstrumentStore');
    const { useMIDIStore } = await import('@/stores/useMIDIStore');
    const { ToneEngine } = await import('@/engine/ToneEngine');
    vi.spyOn(ToneEngine, 'getInstance').mockReturnValue(new Proxy({}, { get: () => () => undefined }) as never);
    const settle = () => new Promise((r) => setTimeout(r, 0));
    const shown = () => { const s = useMIDIStore.getState(); return [s.nksActiveSynthType, s.nksKnobPage, s.knobBank]; };
    const song = (...types: string[]) => useInstrumentStore.getState().loadInstruments(
      types.map((synthType, i) => ({ id: i + 1, name: `${synthType} ${i}`, type: 'synth', synthType, effects: [], volume: -12, pan: 0 })) as never, { skipPreload: true });
    const main = ['TB303', 0, '303'];

    song('TB303', 'TB303');
    await settle();
    useMIDIStore.setState({ knobBank: 'FX', nksActiveSynthType: null, nksKnobPage: 0 });
    const stop = setupInstrumentSelectionSync(); // app start, the 303 is current already
    await settle();
    expect(shown()).toEqual(main);

    useMIDIStore.getState().setKnobPage(2);
    useInstrumentStore.getState().updateInstrument(1, { name: 'renamed' });
    await settle();
    expect(shown()).toEqual(['TB303', 2, '303']);

    song('TB303'); // the new song's 303 has the same id
    await settle();
    expect(shown()).toEqual(main);

    song('TB303', 'TB303');
    await settle();
    useMIDIStore.getState().setKnobPage(1);
    useInstrumentStore.getState().setCurrentInstrument(2);
    await settle();
    expect(shown()).toEqual(main);

    song('DubSiren');
    await settle();
    expect(shown()).toEqual(['DubSiren', 0, 'Siren']);
    useInstrumentStore.getState().updateInstrument(1, { synthType: 'TB303' });
    await settle();
    expect(shown()).toEqual(main);
    stop();
  });
});
