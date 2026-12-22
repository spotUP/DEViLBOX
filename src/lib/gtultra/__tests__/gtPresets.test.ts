/** GoatTracker presets lost their pulse width and timing, and half of a preset was written when a table was full. */
import { describe, it, expect, beforeEach, vi } from 'vitest';

vi.mock('@engine/ToneEngine', () => import('@/test/mocks/silentToneEngine'));
vi.mock('@stores/useNotificationStore', () => ({ notify: { warning: vi.fn(), error: vi.fn(), success: vi.fn(), info: vi.fn() } }));
import { notify } from '@stores/useNotificationStore';
import { SID_PRESETS, presetTablePrograms } from '@constants/gtultraPresets';
import { DEFAULT_GTULTRA, type InstrumentConfig } from '@typedefs/instrument';
import { buildPresetIndex } from '@/components/drumpad/utils/presetLoader';
import { useGTUltraStore, type GTInstrumentView } from '@/stores/useGTUltraStore';
import { applyGTPreset, gtPresetBank } from '../gtPresets';
import { createSid303, getSid303, DEFAULT_SID303 } from '../sid303';
import { SID303_PRESETS, matchSid303Preset } from '../sid303Presets';

const empty = (): GTInstrumentView => ({ ad: 0, sr: 0, vibdelay: 0, gatetimer: 0, firstwave: 0, name: '', wavePtr: 0, pulsePtr: 0, filterPtr: 0, speedPtr: 0 });
const table = () => ({ left: new Uint8Array(255), right: new Uint8Array(255) });
const inst = (n: number) => useGTUltraStore.getState().instrumentData[n];
const snapshot = () => { const { instrumentData, tableData } = useGTUltraStore.getState(); return JSON.stringify([instrumentData, tableData]); };
/** Every engine call is a spy, made on first use. */
const engine = () => new Proxy<Record<string, ReturnType<typeof vi.fn>>>({}, { get: (calls, key) => (calls[String(key)] ??= vi.fn()) });
let fake: ReturnType<typeof engine>;

beforeEach(() => {
  vi.clearAllMocks();
  fake = engine();
  useGTUltraStore.setState({
    engine: fake as unknown as ReturnType<typeof useGTUltraStore.getState>['engine'], sidModel: 1, sidCount: 1, currentInstrument: 1,
    instrumentData: Array.from({ length: 64 }, empty), tableData: { wave: table(), pulse: table(), filter: table(), speed: table() }, patternData: new Map(),
  });
});

describe('applyGTPreset', () => {
  it('writes every field and every table row of every preset', () => {
    for (const p of SID_PRESETS) {
      expect(applyGTPreset(p, 3), p.name).toBe(true);
      expect(inst(3), p.name).toMatchObject({
        ad: p.ad, sr: p.sr, firstwave: p.waveform, name: p.name.slice(0, 15), speedPtr: 0,
        gatetimer: p.gatetimer ?? DEFAULT_GTULTRA.gatetimer, vibdelay: p.vibdelay ?? DEFAULT_GTULTRA.vibdelay,
      });
      const programs = presetTablePrograms(p);
      for (const [kind, field] of [['wave', 'wavePtr'], ['pulse', 'pulsePtr'], ['filter', 'filterPtr']] as const) {
        const program = programs.find((x) => x.kind === kind);
        const ptr = inst(3)[field];
        expect(ptr > 0, `${p.name} ${kind}`).toBe(!!program);
        if (!program) continue;
        const t = useGTUltraStore.getState().tableData[kind];
        // The last row is the jump or stop, whose target depends on where the rows landed.
        const rows = program.left.length - 1;
        expect([...t.left.slice(ptr - 1, ptr - 1 + rows)], p.name).toEqual([...program.left].slice(0, rows));
        expect([...t.right.slice(ptr - 1, ptr - 1 + rows)], p.name).toEqual([...program.right].slice(0, rows));
      }
    }
  });

  it('sets the pulse width of a pulse sound, so none of them is silent', () => {
    for (const p of SID_PRESETS.filter((x) => x.waveform & 0x40)) {
      const pulse = presetTablePrograms(p).find((x) => x.kind === 'pulse');
      expect(pulse, p.name).toBeDefined();
      if (p.pulseWidth !== undefined) expect([pulse!.left[0], pulse!.right[0]], p.name).toEqual([0x80 | (p.pulseWidth >> 8), p.pulseWidth & 0xff]);
    }
  });

  it('changes nothing and says so when a table is full', () => {
    const full = { left: new Uint8Array(255).fill(1), right: new Uint8Array(255).fill(1) };
    const instrumentData = Array.from({ length: 64 }, empty);
    instrumentData[2] = { ...empty(), ad: 9, name: 'Other', pulsePtr: 1 };
    useGTUltraStore.setState({ instrumentData, tableData: { wave: table(), pulse: full, filter: table(), speed: table() } });
    const before = snapshot();
    const p = SID_PRESETS.find((x) => x.suggestedWaveTable?.length && x.pulseWidth !== undefined)!;
    // The wave table has room and is written first, so a late check would leave half a preset.
    expect(presetTablePrograms(p).map((x) => x.kind).slice(0, 2)).toEqual(['wave', 'pulse']);
    expect(applyGTPreset(p, 3)).toBe(false);
    expect(snapshot()).toBe(before);
    expect(fake.setInstrumentAD).not.toHaveBeenCalled();
    expect(fake.setTableEntry).not.toHaveBeenCalled();
    expect(notify.warning).toHaveBeenCalledWith(expect.stringContaining('pulse table is full'));
  });

  it('leaves an instrument that is part of a SID 303 alone', () => {
    createSid303(DEFAULT_SID303, 0);
    const before = snapshot();
    expect(applyGTPreset(SID_PRESETS[0], 2)).toBe(false);
    expect(snapshot()).toBe(before);
    expect(notify.warning).toHaveBeenCalledTimes(1);
  });
});

describe('gtPresetBank', () => {
  it('lists the GoatTracker presets for a GoatTracker instrument and the SID 303 presets for a SID 303', () => {
    expect(gtPresetBank(3).presets.map((p) => p.name)).toEqual(SID_PRESETS.map((p) => p.name));
    createSid303(DEFAULT_SID303, 0);
    expect(gtPresetBank(1).presets.map((p) => p.name)).toEqual(SID303_PRESETS.map((p) => p.name));
  });

  it('shows a loaded preset whose name is longer than the instrument name field', () => {
    const long = SID_PRESETS.find((p) => p.name.length > 15)!;
    applyGTPreset(long, 3);
    expect(gtPresetBank(3).current).toBe(long.name);
  });

  it('loads a SID 303 preset on a standalone SID 303: its set, its knobs and its name', () => {
    createSid303(DEFAULT_SID303, 0);
    const own = { id: 1, name: 'SID 303', synthType: 'GTUltraSynth', gtUltra: { ...DEFAULT_GTULTRA, sid303: DEFAULT_SID303 } } as unknown as InstrumentConfig;
    const onChange = vi.fn();
    const p = SID303_PRESETS[4];
    expect(gtPresetBank(1, own, onChange).onSelect(p.name)).toBe(true);
    expect(matchSid303Preset(getSid303(1)!.cfg)).toBe(p.name);
    expect(onChange).toHaveBeenLastCalledWith({ name: p.name });

    useGTUltraStore.setState({ instrumentData: Array.from({ length: 64 }, empty) }); // set not installed yet
    gtPresetBank(1, own, onChange).onSelect(p.name);
    expect(matchSid303Preset(onChange.mock.lastCall![0].gtUltra.sid303)).toBe(p.name);
  });
});

it('the drum pads get the same list as a playable GoatTracker instrument', () => {
  const chips = JSON.stringify(buildPresetIndex());
  expect(chips).toContain('"synthType":"GTUltraSynth"');
  for (const p of SID_PRESETS) expect(chips).toContain(JSON.stringify(p.name));
});
