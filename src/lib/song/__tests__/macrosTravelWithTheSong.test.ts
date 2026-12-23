/** Macros, modulators and routes are part of the instrument: a saved song brings them back, and a song without them gains nothing. */
import { expect, it, vi } from 'vitest';

vi.mock('@/engine/ToneEngine', () => {
  const engine = new Proxy({}, { get: (_t, name) => (name === 'instancesOf' ? () => [] : () => Promise.resolve()) });
  return { getToneEngine: () => engine };
});
vi.mock('@stores/useInstrumentTypeStore', () => ({
  useInstrumentTypeStore: { getState: () => ({ resetClassified: () => {}, classifyInstruments: () => {} }) },
}));
vi.mock('@/stores/useNotificationStore', () => ({ notify: { success: vi.fn(), error: vi.fn(), warning: vi.fn(), info: vi.fn() } }));

it('saves and loads macros with the song', async () => {
  const { snapshotSong } = await import('../snapshotSong');
  const { savedSongToApply } = await import('../savedSong');
  const { applySong } = await import('../applySong');
  const { useInstrumentStore } = await import('@stores/useInstrumentStore');
  const { addModulator, setMacroValue, setModulationRoute } = await import('@stores/instrumentModulators');

  const id = useInstrumentStore.getState().createInstrument({ name: 'Bass', type: 'synth', synthType: 'WobbleBass' });
  const plain = JSON.stringify(snapshotSong());
  expect(plain).not.toContain('modulators');
  // Without macros: a loaded song saves, loads and saves the same (the first load fills in the synth's default sound).
  const loadAndSave = async (song: string) => {
    await applySong(savedSongToApply(JSON.parse(song)), 'project');
    return JSON.stringify(snapshotSong());
  };
  const loaded = await loadAndSave(plain);
  expect(loaded).not.toContain('modulators');
  const instrumentsOf = (song: string): unknown => JSON.parse(song).instruments;
  expect(instrumentsOf(await loadAndSave(loaded))).toEqual(instrumentsOf(loaded));

  const lfo = addModulator(id, 'lfo')!;
  setModulationRoute(id, lfo, 'wobblebass.filter.cutoff', 0.3);
  setModulationRoute(id, 'macro1', 'wobblebass.distortion', -0.5);
  setMacroValue(id, 'macro1', 0.7);
  const made = useInstrumentStore.getState().instruments.find((i) => i.id === id)!.modulators;
  const file = JSON.parse(JSON.stringify(snapshotSong()));

  useInstrumentStore.setState({ instruments: [] });
  await applySong(savedSongToApply(file), 'project');
  expect(useInstrumentStore.getState().instruments.find((i) => i.id === id)!.modulators).toEqual(made);
}, 240000);
