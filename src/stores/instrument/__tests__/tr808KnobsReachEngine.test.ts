/**
 * Every TR-808 panel knob must be heard on the next hit.
 *
 * The panel writes per-drum keys (`kick_tone`, `snare_level`) into `config.parameters`; the
 * engine used to read only the bare `tone`/`decay` keys, once, so every voice knob was dead.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import type { InstrumentConfig } from '@typedefs/instrument';

const triggers: Array<{ drum: string; params: Record<string, number>; out: { value: number } }> = [];
vi.mock('tone', async (importOriginal) => {
  class Node { connect() { return this; } disconnect() { return this; } dispose() { return this; } }
  class Gain extends Node {
    gain: { value: number };
    input: unknown;
    constructor(value: number) { super(); this.gain = { value }; this.input = this; }
  }
  class Volume extends Node { volume = { value: 0 }; }
  return { ...(await importOriginal<object>()), Gain, Volume, getContext: () => ({ rawContext: {} }), now: () => 0 };
});
vi.mock('@engine/io808/IO808Synth', () => ({
  IO808Synth: class {
    out: { gain: { value: number } };
    constructor(_ctx: unknown, out: { gain: { value: number } }) { this.out = out; }
    trigger(drum: string, _t: number, params: Record<string, number>) { triggers.push({ drum, params, out: this.out.gain }); }
  },
}));

type Inst = {
  triggerAttack(n: string, t?: number, v?: number, accent?: boolean): void;
  applyConfig(c: unknown): void;
};
const live = new Map<number, Inst>();
const invalidated: number[] = [];
vi.mock('@engine/ToneEngine', () => ({
  getToneEngine: () => new Proxy({
    updateComplexSynthParameters: (id: number, config: unknown) => { live.get(id)?.applyConfig(config); },
    invalidateInstrument: (id: number) => { invalidated.push(id); },
  }, { get: (t, k) => (k in t ? (t as Record<string | symbol, unknown>)[k] : () => undefined) }),
}));

import { useInstrumentStore } from '@/stores';
import { createIO808Instrument } from '@engine/io808/createIO808Instrument';
import { TR808_LAYOUT, tr808DrumLayout } from '@/constants/synthLayouts/tr808';
import { getInstrumentLayout } from '@/constants/synthLayouts';

/** The kit note that plays each panel column, and the drum its selector switch swaps in. */
const COLUMNS: Record<string, { note: string; drum: string; alternate?: string }> = {
  kick: { note: 'C4', drum: 'kick' },
  snare: { note: 'C#4', drum: 'snare' },
  ch: { note: 'D4', drum: 'closedHat' },
  oh: { note: 'D#4', drum: 'openHat' },
  clap: { note: 'E4', drum: 'clap', alternate: 'maracas' },
  rimshot: { note: 'F4', drum: 'rimshot', alternate: 'clave' },
  cowbell: { note: 'G4', drum: 'cowbell' },
  cymbal: { note: 'G#4', drum: 'cymbal' },
  low_tom: { note: 'A#3', drum: 'tomMid', alternate: 'congaMid' },
  mid_tom: { note: 'A#4', drum: 'tomMid', alternate: 'congaMid' },
  hi_tom: { note: 'A#5', drum: 'tomMid', alternate: 'congaMid' },
};

const layoutKeys = (TR808_LAYOUT.tabs ?? []).flatMap((t) => t.sections).flatMap((s) => s.controls.map((c) => c.key));
const voiceKeys = layoutKeys.filter((key) => Object.keys(COLUMNS).some((c) => key.startsWith(`${c}_`)));

function load(parameters: Record<string, unknown>): void {
  const cfg = { id: 1, name: '808', type: 'synth', synthType: 'TR808', volume: -12, pan: 0, parameters } as unknown as InstrumentConfig;
  useInstrumentStore.setState({ instruments: [cfg] });
  live.set(1, createIO808Instrument(cfg) as unknown as Inst);
}
const turn = (parameters: Record<string, unknown>) =>
  useInstrumentStore.getState().updateInstrumentRealtime(1, { parameters: parameters as InstrumentConfig['parameters'] });
const hit = (note: string, velocity = 1, accent = false) => {
  live.get(1)!.triggerAttack(note, 0, velocity, accent);
  return triggers.at(-1)!;
};

beforeEach(() => {
  triggers.length = 0; invalidated.length = 0; live.clear();
  load({});
});

describe('808 knobs reach the running engine', () => {
  it('the panel has voice knobs for all eleven columns', () => {
    for (const column of Object.keys(COLUMNS)) expect(voiceKeys).toContain(`${column}_level`);
    expect(voiceKeys.length).toBeGreaterThan(11);
  });

  it.each(voiceKeys)('%s is heard on the next hit, and in a loaded song', (key) => {
    const column = Object.keys(COLUMNS).find((c) => key.startsWith(`${c}_`))!;
    const name = key.slice(column.length + 1);
    const { note, drum } = COLUMNS[column];

    turn({ [key]: 17 });
    expect(hit(note)).toMatchObject({ drum, params: { [name]: 17 } });
    expect(invalidated).toEqual([]);

    load({ [key]: 23 });
    expect(hit(note)).toMatchObject({ drum, params: { [name]: 23 } });
  });

  it('a knob moves its own column only', () => {
    turn({ kick_level: 10, low_tom_level: 20, hi_tom_level: 30 });
    expect(hit('C#4').params.level).toBe(100);
    expect(hit('A#4').params.level).toBe(100);
  });

  it('velocity still scales the level knob', () => {
    turn({ kick_level: 50 });
    expect(hit('C4', 0.5).params.level).toBe(25);
  });

  it('the selector switches play the second drum of the column', () => {
    for (const [column, { note, drum, alternate }] of Object.entries(COLUMNS)) {
      if (!alternate) continue;
      turn({ [`${column}_selector`]: 0 });
      expect(hit(note).drum).toBe(alternate);
      turn({ [`${column}_selector`]: 1 });
      expect(hit(note).drum).toBe(drum);
    }
  });

  it('accent level acts on accented hits only', () => {
    turn({ accent_level: 100 });
    expect(hit('C4', 1, true).out.value).toBeCloseTo(1.35);
    expect(hit('C4', 1, false).out.value).toBe(1);
    turn({ accent_level: 0 });
    expect(hit('C4', 1, true).out.value).toBe(1);
  });

  it('master volume changes the output gain', () => {
    turn({ master_volume: 0 });
    expect(hit('C4').out.value).toBe(0);
    turn({ master_volume: 75 });
    expect(hit('C4').out.value).toBe(1);
  });

  it('a single-drum instrument uses its own column and shows only that column', () => {
    load({ io808Type: 'cowbell' });
    turn({ io808Type: 'cowbell', cowbell_level: 40 });
    expect(hit('C4')).toMatchObject({ drum: 'cowbell', params: { level: 40 } });

    const layout = getInstrumentLayout({ synthType: 'TR808', parameters: { io808Type: 'cowbell' } } as unknown as InstrumentConfig);
    expect(layout).toBe(tr808DrumLayout('cowbell'));
    expect(layout?.sections?.map((s) => s.label)).toEqual(['AMP', 'COWBELL']);
    expect(getInstrumentLayout({ synthType: 'TR808' } as InstrumentConfig)).toBe(TR808_LAYOUT);
  });
});
