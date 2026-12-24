/**
 * Turns every knob of every page through the real router and looks at the stored instrument: a knob that only calls
 * set() on the live synth is heard and then missing from the saved song. In a file of its own, because some routes
 * finish after an import and would leave a waiting store write for the next test.
 */
import { it, expect, vi } from 'vitest';
import type { SynthType } from '@typedefs/instrument';

const live = new Map<number, Record<string, unknown>>();
vi.mock('@engine/ToneEngine', () => ({
  getToneEngine: () => new Proxy({ instruments: live }, { get: (t, k) => (k in t ? (t as Record<string | symbol, unknown>)[k] : () => undefined) }),
}));

import { useInstrumentStore } from '@/stores';
import { createDefaultInstrument } from '@/stores/instrument/presetOps';
import { applySynthTypeDefaults } from '@/stores/instrument/synthTypeDefaults';
import { SYNTH_LAYOUTS } from '@/constants/synthLayouts';
import { SYNTH_PARAMETER_MAPS } from '../synthParameterMaps';
import { routeParameterToEngine } from '../parameterRouter';
import { NKSParameterType, type NKSParameter } from '../types';

let frames: FrameRequestCallback[] = [];
vi.stubGlobal('requestAnimationFrame', (f: FrameRequestCallback) => frames.push(f));
// Some routes read their knob table from a wasm; there is no server here, and those knobs are not judged below
vi.stubGlobal('fetch', () => new Promise(() => {}));
const keyOf = (p: NKSParameter) => p.id.slice(p.id.indexOf('.') + 1);

/**
 * Known faults, by the first type that has the page: how many of its knobs only call set() on the live synth, so a turn
 * is not in the saved song (and does nothing where set() lacks the key). Lower a number when knobs get a route in
 * STANDALONE_ROUTES or PARAMETER_ROUTES; never raise one.
 */
const NOT_STORED: Record<string, number> = {
  TB303: 14, DubSiren: 15, SpaceLaser: 15, Synare: 16, V2: 24, Sam: 2, DX7: 16, OPL3: 16, Geonkick: 13, OpenWurli: 5,
  PolySynth: 1, MetalSynth: 1, Sampler: 2, DrumMachine: 8, ChipSynth: 5, PWMSynth: 1, StringMachine: 3,
  FormantSynth: 4, GranularSynth: 8, Wavetable: 8, BuzzM3: 8, BuzzDynamite6: 8, BuzzKick: 6, BuzzKickXP: 8,
  BuzzTrilok: 3, BuzzFreqBomb: 7, BuzzDTMF: 4, Furnace: 24, FurnaceNES: 4, FurnaceGB: 5, FurnaceC64: 7, BuzzM4: 8,
  Vital: 8, Odin2: 8, Surge: 8, Monique: 8, HarmonicSynth: 8, PinkTrombone: 8, DECtalk: 3, ChiptuneModule: 3,
  CalfMono: 24, RaffoSynth: 24, SynthV1: 32, TalNoizeMaker: 32, SetBfree: 24, ZynAddSubFX: 32, Sfizz: 10, MdaDX10: 16,
  Tulle: 13, Bass303: 16, MdaEPiano: 12, MdaJX10: 24, Oidos: 24, WaveSabreSynth: 16, SoundMonSynth: 8, SidMonSynth: 7,
  SidMon1Synth: 13, DigMugSynth: 6, FCSynth: 10, FredSynth: 16, TFMXSynth: 2, HippelCoSoSynth: 4, RobHubbardSynth: 4,
  SteveTurnerSynth: 15, DavidWhittakerSynth: 4, SymphonieSynth: 8, DeltaMusic1Synth: 14, DeltaMusic2Synth: 2,
  SonicArrangerSynth: 8, JamCrackerSynth: 4, FuturePlayerSynth: 14, OctaMEDSynth: 1, StartrekkerAMSynth: 12,
  GTUltraSynth: 7, HivelySynth: 8, UADESynth: 2, KlysSynth: 28, TR909: 16, D50: 15, ZxtuneSynth: 3, PreTrackerSynth: 1,
  AsapSynth: 2, PxtoneSynth: 1, OrganyaSynth: 3,
};
/** Knobs that store more than the panel of the synth can show: the store path and the reach of the knob. */
const PAST_THE_PANEL = [
  'metalsynth.envelope.decay 10..4000, panel 0..2000',
  'stringmachine.envelope.attack 0..3000, panel 10..2000',
];
const leaves = (o: unknown, pre = '', out: Record<string, unknown> = {}): Record<string, unknown> => {
  if (o && typeof o === 'object' && !ArrayBuffer.isView(o)) for (const [k, v] of Object.entries(o)) leaves(v, pre ? `${pre}.${k}` : k, out);
  else out[pre] = o;
  return out;
};

it('stores each knob of every page, within the range of the panel, except the faults listed above', () => {
  const notStored: Record<string, number> = {};
  const pastThePanel: string[] = [];
  const seen = new Set<unknown>();
  for (const [type, page] of Object.entries(SYNTH_PARAMETER_MAPS) as Array<[SynthType, NKSParameter[]]>) {
    if (!page || seen.has(page)) continue;
    seen.add(page);
    const fresh = createDefaultInstrument(1);
    applySynthTypeDefaults(fresh, type, false);
    const shown = SYNTH_LAYOUTS[type];
    const panel = new Map([...(shown?.sections ?? []), ...(shown?.tabs ?? []).flatMap((t) => t.sections)].flatMap((s) => s.controls).map((c) => [c.key, c as { min?: number; max?: number }]));
    for (const p of page) {
      const turn = (to: number) => {
        const set = vi.fn();
        live.clear();
        live.set((1 << 16) | 0xffff, { set });
        useInstrumentStore.setState({ instruments: [structuredClone(fresh)], currentInstrumentId: 1 });
        const before = leaves(useInstrumentStore.getState().instruments[0]);
        routeParameterToEngine(p.id, to, 1);
        const run = frames; frames = []; run.forEach((f) => f(0));
        const after = leaves(useInstrumentStore.getState().instruments[0]);
        return { after, changed: Object.keys(after).filter((k) => !Object.is(after[k], before[k])), set };
      };
      const [low, high] = [turn(0), turn(1)];
      const paths = [...new Set([...low.changed, ...high.changed])];
      if (!paths.length && high.set.mock.calls.length) notStored[type] = (notStored[type] ?? 0) + 1;
      for (const path of paths) {
        const [a, b] = [Number(low.after[path]), Number(high.after[path])];
        const control = panel.get(keyOf(p)) ?? panel.get(path.split('.').at(-1)!);
        // A knob that starts at 0 where the panel starts at 1 ms is not a fault
        const slack = ((control?.max ?? 0) - (control?.min ?? 0)) * 0.001;
        if (control?.max !== undefined && (b > control.max + slack || (Number.isInteger(p.min) && p.type === NKSParameterType.INT && a < control.min! - slack))) {
          pastThePanel.push(`${p.id} ${a}..${b}, panel ${control.min}..${control.max}`);
        }
      }
    }
  }
  expect(Object.entries(notStored).filter(([t, n]) => n > (NOT_STORED[t] ?? 0))).toEqual([]);
  expect(pastThePanel.sort()).toEqual(PAST_THE_PANEL);
}, 60000);
