/**
 * Lemus TR-909: the table is the wasm's, every control is heard, and the rendered hits sound as the live circuits do, alone, at
 * every velocity, struck again, choked, muted and in a whole rhythm, on both sides. The sample voices play noise made here.
 * Inventory: thoughts/shared/research/lemus-tr909-parameter-audit-2026-12-29.md
 */
import { describe, expect, it } from 'vitest';
import { BLOCK, checkEveryControl, checkTable, peak, rmsDb, testProgram, type Values } from '@/engine/lemus/__tests__/lemusMachineRig';
import { checkDrumPresets, checkHitsEqualLive, checkPlanControls, checkRhythm, costOfKit } from '../../lemus-shared/__tests__/drumChecks';
import { drumRig, residualDb, type Strike } from '../../lemus-shared/__tests__/drumRig';
import { TR909, TR909_HITS } from '../machine';
import { TEST_SAMPLES } from './testSamples';

const BD = 36, SD = 38, CH = 42, OH = 46, CR = 49, RD = 51;
const NOTES = [36, 38, 43, 47, 50, 37, 39, 42, 46, 49, 51];
const rig = drumRig(TR909, TR909_HITS, TEST_SAMPLES);

/** Two beats of sixteenths with every voice */
const LINE: readonly Strike[] = Array.from({ length: 16 }, (_, s): Strike[] => {
  const at = s * 0.125, also = ({ 3: [37], 7: [47], 8: [CR], 11: [43], 12: [39], 13: [50], 14: [RD] } as Record<number, number[]>)[s] ?? [];
  return [
    ...(s % 4 === 0 ? [{ at, note: BD, accent: s === 0 }] : []),
    ...(s % 8 === 4 ? [{ at, note: SD }] : []),
    { at, note: s % 4 === 2 ? OH : CH, accent: s % 4 === 2 },
    ...also.map((note) => ({ at, note })),
  ];
}).flat();

describe('lemus TR-909', () => {
  it('has the table the wasm has', () => checkTable(TR909));

  it('hears every control, and none that waits for the ROM', () => checkEveryControl(TR909, {}, (u) => {
    const parts: number[] = [];
    for (const note of NOTES) { u.on(note, 0, 90); parts.push(...u.render(0.08)); }
    return Float32Array.from(parts);
  }, {}, rig.live), 900_000);

  // The toms hear the decay of the ones before them at -39 dB and less
  it('knows for each hit the controls it hears', () => checkPlanControls(TR909, TR909_HITS, TEST_SAMPLES, -35), 1_200_000);

  it('has presets as loud as Default, each its own sound', () => checkDrumPresets(TR909, TR909_HITS, 'LemusTR909', LINE, 2.2, BD, TEST_SAMPLES), 900_000);

  it('plays each hit as the live engine does', () => checkHitsEqualLive(TR909, TR909_HITS, {}, 2.5, TEST_SAMPLES), 900_000);

  // The live toms and hats are up to 2 dB louder when they are struck again while they ring
  it('plays a rhythm as the live engine does, left and right', async () => {
    for (const side of [0, 1] as const) await checkRhythm(TR909, TR909_HITS, LINE, 2.2, 3, {}, TEST_SAMPLES, side, 0.8);
  }, 900_000);

  it('follows the velocity between the rendered layers', async () => {
    for (const note of NOTES) {
      const apart: string[] = [];
      for (const velocity of [10, 35, 50, 65, 92, 115, 127]) {
        const line = [{ at: 0, note, velocity }];
        const [a, b] = [rmsDb(await rig.playLive(line, 0.3)), rmsDb(await rig.playKit(line, 0.3))];
        apart.push(`${velocity}: ${(b - a).toFixed(2)}`);
        // The clap's noise makes one strike 2 dB louder than another, live too
        if (velocity >= 20) expect(Math.abs(a - b), `${note} at ${velocity}`).toBeLessThan(note === 39 ? 2.5 : 1.5);
      }
      console.log(`[MEASURED] tr909 ${note}, dB apart by velocity: ${apart.join(', ')}`);
    }
  }, 900_000);

  it('follows Master Volume and a cable', async () => {
    const line = [{ at: 0, note: BD }];
    for (const values of [{ volume: 3 }, { volume: 10 }] as Values[]) {
      const [a, b] = [await rig.playLive(line, 0.5, values), await rig.playKit(line, 0.5, values)];
      expect(residualDb(a, b), JSON.stringify(values)).toBeLessThan(-25);
    }
    expect(peak(await rig.playKit(line, 0.3, { plug_bd: 1 }))).toBe(0);
    expect(peak(await rig.playLive(line, 0.3, { plug_bd: 1 }))).toBeLessThan(1e-3);
  }, 300_000);

  it('strikes a ringing voice again as the live engine does, and cuts the open hat with the closed one', async () => {
    for (const [first, then] of [[BD, BD], [SD, SD], [43, 43], [39, 39], [37, 37], [CH, CH], [OH, CH], [CR, CR], [RD, RD], [CR, RD]] as const) {
      const line = [{ at: 0, note: first }, { at: 0.125, note: then }];
      const [a, b] = [await rig.playLive(line, 1), await rig.playKit(line, 1)];
      const tail = (x: Float32Array) => rmsDb(x.slice(48000 * 0.13, 48000 * 0.4));
      console.log(`[MEASURED] tr909 ${first} then ${then}: ${tail(a).toFixed(1)} dBFS live, ${tail(b).toFixed(1)} rendered after it; ${residualDb(a, b).toFixed(1)} dB left`);
      // The live toms gain up to 2.5 dB from the charge of the strike before
      expect(Math.abs(tail(a) - tail(b)), `${first} then ${then}`).toBeLessThan(2.7);
    }
  }, 900_000);

  it('is silent without the sample ROMs only where the unit plays samples', async () => {
    const bare = await drumRig(TR909, TR909_HITS).live();
    for (const note of NOTES) {
      bare.render(1);
      bare.on(note, 0, 100);
      const top = peak(bare.render(0.3));
      if ([CH, OH, CR, RD].includes(note)) expect(top, String(note)).toBeLessThan(2e-3); else expect(top, String(note)).toBeGreaterThan(0.01);
    }
  }, 120_000);

  it('plays the strikes of the CPU as loud as the step asks, also from rendered hits', async () => {
    // Our own program: when STEP 1 goes down it strikes the bass drum with the accent code of velocity 80
    const program: readonly [number, Uint8Array] = [0, testProgram('tr909', 8192)];
    const withCpu = drumRig(TR909, TR909_HITS, [program]);
    const byKey = await withCpu.live(), byNote = await withCpu.live();
    byKey.render(0.1); byNote.render(0.1);
    byKey.set({ key_1: 1 }); byNote.on(BD, 0, 80);
    const [a, b] = [byKey.render(0.3), byNote.render(0.3)];
    expect(peak(a)).toBeGreaterThan(0.01);
    expect(Math.abs(rmsDb(a) - rmsDb(b))).toBeLessThan(0.3);

    const m = byNote.m as unknown as { _lemus_play_hits(on: number): void; _lemus_strikes(at: number, room: number): number; _lemus_process(i: number, l: number, r: number, n: number): void; _malloc(n: number): number; HEAPU8: Uint8Array };
    const list = m._malloc(64 * 4), out = m._malloc(BLOCK * 4);
    m._lemus_play_hits(1);
    m._lemus_strikes(list, 64);
    byNote.set({ key_1: 1 });
    const strikes: Array<[number, number]> = [];
    for (let block = 0; block < 40; block++) {
      m._lemus_process(0, out, out, BLOCK);
      const count = m._lemus_strikes(list, 64);
      for (const s of new Uint32Array(m.HEAPU8.buffer, list, count)) strikes.push([s & 0xffff, s >>> 24]);
    }
    // Velocities 79 and 80 have the same accent code
    expect(strikes).toEqual([[1, 79]]);
  }, 60_000);

  it('plays all its voices at once for a small part of the time a live board needs', async () => {
    const share = await costOfKit(TR909, TR909_HITS, NOTES);
    console.log(`[MEASURED] 11 voices on every sixteenth: ${(share * 100).toFixed(1)} % of real time in node`);
    expect(share).toBeLessThan(0.3);
  }, 60_000);
});
