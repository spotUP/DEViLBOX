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

const keysOf = (synthType: SynthType): string[] =>
  (getInstrumentLayout({ synthType } as InstrumentConfig)?.tabs ?? [])
    .flatMap((t) => t.sections).flatMap((s) => s.controls.map((c) => c.key)).filter((k) => !k.startsWith('~'));

const config = (synthType: SynthType, parameters: Record<string, unknown>) =>
  ({ id: 1, name: 'x', type: 'synth', synthType, volume: -12, pan: 0, effects: [], parameters }) as unknown as InstrumentConfig;

beforeEach(() => { sent.length = 0; invalidated.length = 0; });

const PANELS = [['MAMETR707', 13], ['CZ101', 11], ['D50', 9]] as const;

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
    const keys = keysOf('MAMETR707');
    keys.forEach((key, i) => synth.setParam(key, 0.01 * (i + 1)));
    await synth.initialize();
    base.mockRestore();
    expect(chip.size).toBe(13);
    expect([...chip.values()].sort()).toEqual(keys.map((_, i) => 0.01 * (i + 1)).sort());
    expect(chip.get(TR707Param.VOLUME)).toBe(0.01 * (keys.indexOf('volume') + 1));
  });
});
