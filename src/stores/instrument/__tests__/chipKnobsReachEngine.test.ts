/**
 * TR-707, CZ-101 and D-50: a panel knob must be heard on the next note, and a saved
 * knob must still be in force after the song is loaded.
 *
 * The panels write `config.parameters`. A knob that only reached the store rebuilt or
 * missed the running chip, the TR-707 overwrote every saved level once its ROM was in,
 * and the D-50 ignored its saved volume.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import type { InstrumentConfig } from '@typedefs/instrument';

const { sent, invalidated, recorder } = vi.hoisted(() => {
  const sent: Array<[string, number]> = [];
  const invalidated: number[] = [];
  const recorder = () => class {
    init() { return Promise.resolve(); }
    setParam(key: string, value: number) { sent.push([key, value]); }
    applyParameters(p: Record<string, unknown>) {
      for (const [k, v] of Object.entries(p)) if (typeof v === 'number') this.setParam(k, v);
    }
  };
  return { sent, invalidated, recorder };
});
vi.mock('@engine/d50/D50Synth', () => ({ D50Synth: recorder() }));
vi.mock('@engine/cz101/CZ101Synth', () => ({ CZ101Synth: recorder() }));
vi.mock('@engine/cem3394/CEM3394Synth', () => ({ CEM3394Synth: recorder() }));
vi.mock('@engine/scsp/SCSPSynth', () => ({ SCSPSynth: recorder() }));
vi.mock('@engine/es5503/ES5503Synth', () => ({ ES5503Synth: class extends recorder() { output = { gain: { value: 0 } }; } }));
vi.mock('@engine/vfx/VFXSynth', () => ({ VFXSynth: recorder() }));
vi.mock('@engine/mame/MAMEROMLoader', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  loadTR707ROMs: async () => new Uint8Array(0x20000),
}));
vi.mock('@engine/ToneEngine', () => ({
  getToneEngine: () => new Proxy({
    updateMAMEChipParam: (_id: number, key: string, value: number) => { sent.push([key, value]); },
    invalidateInstrument: (id: number) => { invalidated.push(id); },
  }, { get: (t, k) => (k in t ? (t as Record<string | symbol, unknown>)[k] : () => undefined) }),
}));

import { useInstrumentStore } from '@/stores';
import { SynthRegistry } from '@engine/registry/SynthRegistry';
import '@engine/registry/sdk/misc';
import { MAMEBaseSynth } from '@engine/mame/MAMEBaseSynth';
import { TR707Synth, TR707Param } from '@engine/tr707/TR707Synth';
import { getInstrumentLayout } from '@/constants/synthLayouts';
import type { SynthType } from '@typedefs/instrument';
import { CHIP_SYNTH_DEFS } from '@/constants/chipParameters';
import { FACTORY_PRESETS } from '@constants/factoryPresets';
import { d50Values } from '@components/instruments/controls/useD50Patches';

const keysOf = (synthType: SynthType): string[] =>
  (getInstrumentLayout({ synthType } as InstrumentConfig)?.tabs ?? [])
    .flatMap((t) => t.sections).flatMap((s) => s.controls.map((c) => c.key)).filter((k) => !k.startsWith('~'));

const config = (synthType: SynthType, parameters: Record<string, unknown>) =>
  ({ id: 1, name: 'x', type: 'synth', synthType, volume: -12, pan: 0, effects: [], parameters }) as unknown as InstrumentConfig;

beforeEach(() => { sent.length = 0; invalidated.length = 0; });

const PANELS = [['MAMETR707', 14], ['CZ101', 10], ['D50', 321]] as const;

describe.each(PANELS)('%s panel', (synthType, count) => {
  it(`has the ${count} knobs this test covers`, () => {
    expect(new Set(keysOf(synthType)).size).toBe(count);
  });

  it.each(['updateInstrument', 'updateInstrumentRealtime'] as const)('every knob reaches the running chip through %s', (update) => {
    for (const key of keysOf(synthType)) {
      useInstrumentStore.setState({ instruments: [config(synthType, { untouched: 5 })] });
      sent.length = 0;
      useInstrumentStore.getState()[update](1, { parameters: { untouched: 5, [key]: 0.25 } } as Partial<InstrumentConfig>);
      expect(sent, key).toEqual([[key, 0.25]]);
    }
    expect(invalidated).toEqual([]);
  });
});

describe('saved knobs after a load', () => {
  it.each(['CZ101', 'CEM3394', 'SCSP', 'VFX', 'MAMEVFX', 'D50'] as const)('%s starts with its saved volume', (synthType) => {
    SynthRegistry.get(synthType)!.create(config(synthType, { volume: 0.125 }));
    expect(new Map(sent).get('volume')).toBe(0.125);
  });

  it('MAMEDOC starts with the knobs the song stored, and only those', () => {
    SynthRegistry.get('MAMEDOC')!.create(config('MAMEDOC', { waveform: 3, volume: 0.125 }));
    expect(sent).toEqual([['waveform', 3], ['volume', 0.125]]);
  });

  it('TR-707 keeps every saved knob once its ROM is in', async () => {
    const chip = new Map<number, number>();
    const base = vi.spyOn(MAMEBaseSynth.prototype as unknown as { initialize(): Promise<void> }, 'initialize')
      .mockImplementation(async function (this: unknown) {
        // The worklet side of the real one: a port, then the calls that waited for it.
        const self = this as { workletNode: unknown; _isReady: boolean; _pendingCalls: Array<{ args: [string, number] }>; setParam(k: string, v: number): void };
        self.workletNode = { port: { postMessage: (m: { type: string; paramId: number; value: number }) => { if (m.type === 'setParameter') chip.set(m.paramId, m.value); } } };
        self._isReady = true;
        self._pendingCalls.forEach((c) => self.setParam(...c.args));
      });
    const synth = Object.assign(Object.create(TR707Synth.prototype) as object, { _pendingCalls: [], _isReady: false, _disposed: false }) as unknown as {
      setParam(k: string, v: number): void; initialize(): Promise<void>;
    };
    // Sound Bank is ROM data, not a chip parameter: tr707SoundBanks.test.ts
    const keys = keysOf('MAMETR707').filter((key) => key !== 'sound_bank');
    keys.forEach((key, i) => synth.setParam(key, 0.01 * (i + 1)));
    await synth.initialize();
    base.mockRestore();
    expect(chip.size).toBe(13);
    expect([...chip.values()].sort()).toEqual(keys.map((_, i) => 0.01 * (i + 1)).sort());
    expect(chip.get(TR707Param.VOLUME)).toBe(0.01 * (keys.indexOf('volume') + 1));
  });
});

describe('chip knob routes', () => {
  // Knobs that still send nothing to the chip: ledger row CHIP-KNOBS-WITHOUT-ROUTE. Take a knob out when it gets its route.
  const WITHOUT_ROUTE: string[] = [];
  // No class in the engine plays these two chips, so their panels cannot be heard (mameChipWiring.test.ts pins them too)
  const WITHOUT_SYNTH = ['MAMEAICA', 'MAMEMultiPCM'];
  const CLASS_NAMES: Record<string, string> = { MAMEFZPCM: 'FZ', MAMEVASynth: 'VASynth', MAMERSA: 'RdPiano', MAMESWP30: 'MU2000' };
  const CLASS_FILES = import.meta.glob<Record<string, { prototype: object }>>('/src/engine/*/*Synth.ts');
  // CZ-101 keeps its knobs in a patch, tested above
  const chips = Object.keys(CHIP_SYNTH_DEFS).filter((id) => id !== 'CZ101').map((id) => {
    const name = `${CLASS_NAMES[id] ?? id.replace(/^MAME/, '')}Synth`;
    return { id, name, file: Object.keys(CLASS_FILES).find((f) => f.endsWith(`/${name}.ts`)) };
  });

  it('every chip panel belongs to a synth, but for the known two', () => {
    expect(chips.filter((c) => !c.file).map((c) => c.id).sort()).toEqual(WITHOUT_SYNTH);
  });

  it('every knob of every chip panel reaches its synth', async () => {
    const missing: string[] = [];
    for (const { id, name, file } of chips) {
      if (!file) continue;
      const proto = (await vi.importActual<Record<string, { prototype: object }>>(file))[name].prototype;
      for (const p of CHIP_SYNTH_DEFS[id].parameters) {
        if (p.type === 'text' || p.type === 'vowelEditor') continue;
        // A route is a message to the chip, or a field the synth keeps (Sing Mode, Use ROM Words)
        let reached = false;
        const port = { postMessage: () => { reached = true; } };
        const synth = new Proxy(Object.assign(Object.create(proto) as object, {
          _isReady: true, _disposed: false, _pendingCalls: [], _speechKIndices: [],
          workletNode: { port },
          ...(name === 'RdPianoSynth' && { isInitialized: true, config: {}, loadedRomSets: new Set([0, 1, 2]), _worklet: { port } }),
          ...(name === 'MU2000Synth' && { level: { gain: { set value(_: number) { reached = true; } } } }),
        }), { set: (t, k, v) => { reached = true; return Reflect.set(t, k, v); } }) as unknown as { setParam?(k: string, v: number): void };
        synth.setParam?.(p.key, p.default ?? p.min ?? 0);
        if (!reached) missing.push(`${id}.${p.key}`);
      }
    }
    expect(missing.sort()).toEqual(WITHOUT_ROUTE);
  }, 60_000);

  it('CEM3394 plays its default volume at the level it had before the knob worked', () => {
    const volume = CHIP_SYNTH_DEFS.CEM3394.parameters.find((p) => p.key === 'volume')!;
    expect(SynthRegistry.get('CEM3394')!.volumeOffsetDb! + 20 * Math.log10(volume.default!)).toBeCloseTo(19, 2);
  });
});

describe('D50 preset chosen while the synth runs', () => {
  const presets = FACTORY_PRESETS.filter((p) => p.synthType === 'D50');
  const parametersOf = (name: string) => presets.find((p) => p.name === name)!.parameters as Record<string, number>;

  it.each([['D50 Init', 'Slow Tide'], ['Slow Tide', 'Round Sub'], ['Round Sub', 'D50 Init']])('%s to %s: every byte that differs reaches the chip, nothing is rebuilt, the panel shows the new values', (from, to) => {
    useInstrumentStore.setState({ instruments: [config('D50', parametersOf(from))] });
    sent.length = 0;
    // What the preset list hands over (PresetDropdown): the preset without type and synthType.
    const { type: _type, synthType: _synthType, ...chosen } = presets.find((p) => p.name === to)!;
    useInstrumentStore.getState().updateInstrument(1, chosen as Partial<InstrumentConfig>);
    const differing = Object.entries(parametersOf(to)).filter(([key, value]) => parametersOf(from)[key] !== value);
    expect(differing.length).toBeGreaterThan(20);
    expect([...sent].sort()).toEqual(differing.sort());
    expect(invalidated).toEqual([]);
    const stored = useInstrumentStore.getState().instruments[0].parameters as Record<string, unknown>;
    expect(d50Values(stored)).toEqual(d50Values(parametersOf(to)));
    expect(d50Values(stored)).not.toEqual(d50Values(parametersOf(from)));
  });
});
