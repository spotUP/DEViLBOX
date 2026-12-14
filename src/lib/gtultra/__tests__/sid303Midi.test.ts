import { describe, it, expect, beforeEach, afterAll, vi } from 'vitest';

vi.mock('@/engine/ToneEngine', () => {
  const engine = new Proxy({}, { get: () => () => Promise.resolve() });
  return { getToneEngine: () => engine };
});
import { useGTUltraStore, type GTInstrumentView } from '@/stores/useGTUltraStore';
import { routeParameterToEngine } from '@/midi/performance/parameterRouter';
import { createSid303, getSid303, setSid303Knob, DEFAULT_SID303 } from '../sid303';

const empty = (): GTInstrumentView => ({ ad: 0, sr: 0, vibdelay: 0, gatetimer: 0, firstwave: 0, name: '', wavePtr: 0, pulsePtr: 0, filterPtr: 0, speedPtr: 0 });
const table = () => ({ left: new Uint8Array(255), right: new Uint8Array(255) });

function freshSong(): number {
  useGTUltraStore.setState({
    engine: null, sidModel: 1, instrumentData: Array.from({ length: 64 }, empty),
    tableData: { wave: table(), pulse: table(), filter: table(), speed: table() }, patternData: new Map(),
  });
  const made = createSid303(DEFAULT_SID303, 1)!;
  useGTUltraStore.getState().setCurrentInstrument(made.slot);
  return made.slot;
}

const snapshot = () => {
  const s = useGTUltraStore.getState();
  return JSON.stringify({
    inst: s.instrumentData,
    tables: Object.fromEntries(Object.entries(s.tableData).map(([k, t]) => [k, [Array.from(t.left), Array.from(t.right)]])),
  });
};

describe('SID 303 knobs are MIDI drivable', () => {
  beforeEach(freshSong);
  // parameterRouter starts loading the DJ engine graph at import; let it finish so a cold worker
  // does not close with module fetches pending (unhandled rejections fail the run).
  afterAll(() => Promise.all([import('@/engine/dj/DJEngine'), import('@/engine/dj/DJActions')]).then(() => undefined), 60_000);

  it('a routed sid303.cutoff writes the same GT instruments and tables as the panel knob', async () => {
    const slot = useGTUltraStore.getState().currentInstrument;
    setSid303Knob(slot, 'cutoff', 0.8); // the panel's onChange
    const viaPanel = snapshot();

    freshSong();
    routeParameterToEngine('sid303.cutoff', 0.8);
    await vi.waitFor(() => expect(getSid303(slot)?.cfg.cutoff).toBeCloseTo(0.8, 2));
    expect(snapshot()).toBe(viaPanel);
    expect(getSid303(slot)?.voice).toBe(1);
    expect(useGTUltraStore.getState().instrumentData[slot].name).toMatch(/^303L CC/);
  });

  it('unknown sid303 keys and non-SID-303 instruments change nothing', async () => {
    const before = snapshot();
    routeParameterToEngine('sid303.waveform', 1);
    useGTUltraStore.getState().setCurrentInstrument(20);
    routeParameterToEngine('sid303.cutoff', 0.1);
    await new Promise((r) => setTimeout(r, 50));
    expect(snapshot()).toBe(before);
  });
});
