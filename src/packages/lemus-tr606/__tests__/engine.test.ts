/**
 * Lemus TR-606: the table is the wasm's, every control is heard, and the rendered hits sound as the live circuits do, alone,
 * together, struck again, choked, muted and in a whole rhythm.
 * Inventory: thoughts/shared/research/lemus-tr606-parameter-audit-2026-12-30.md
 */
import { describe, expect, it } from 'vitest';
import { checkEveryControl, checkTable, lemusRig, peak, rmsDb, type Values } from '@/engine/lemus/__tests__/lemusMachineRig';
import { checkDrumPresets, checkHitsEqualLive, checkPlanControls, checkRhythm, costOfKit } from '../../lemus-shared/__tests__/drumChecks';
import { drumRig, residualDb, type Strike } from '../../lemus-shared/__tests__/drumRig';
import { TR606, TR606_HITS, TR606_VOICES } from '../machine';

const BD = 36, SD = 38, CH = 42, OH = 46, CY = 49;
const rig = drumRig(TR606, TR606_HITS);

/** Two beats of sixteenths with every voice */
const LINE: readonly Strike[] = Array.from({ length: 16 }, (_, s): Strike[] => {
  const at = s * 0.125, also = ({ 3: [48], 7: [41], 8: [CY], 11: [41], 13: [48] } as Record<number, number[]>)[s] ?? [];
  return [
    ...([0, 6, 10].includes(s) ? [{ at, note: BD, accent: s === 0 }] : []),
    ...(s % 8 === 4 ? [{ at, note: SD }] : []),
    { at, note: s % 8 === 6 ? OH : CH, accent: s % 4 === 2 },
    ...also.map((note) => ({ at, note })),
  ];
}).flat();

describe('lemus TR-606', () => {
  it('has the table the wasm has', () => checkTable(TR606));

  it('hears every control, and none that waits for the ROM', () => checkEveryControl(TR606, {}, (u) => {
    const notes = [36, 38, 41, 48, 49, 46, 42], parts: number[] = [];
    for (const velocity of [90, 127]) for (const note of notes) { u.on(note, 0, velocity); parts.push(...u.render(0.06)); }
    return Float32Array.from(parts);
  }), 600_000);

  it('knows for each hit the controls it hears', () => checkPlanControls(TR606, TR606_HITS), 900_000);

  it('has presets as loud as Default, each its own sound', () => checkDrumPresets(TR606, TR606_HITS, 'LemusTR606', LINE, 2.2), 600_000);

  // The kick has no noise and no oscillator that runs free
  it('plays each hit as the live engine does', () => checkHitsEqualLive(TR606, TR606_HITS, { 2: -40 }), 600_000);

  // A closed hat that cuts the open one is up to 4 dB louder live, and the cut hat's last 40 dB fall in two slopes, not one
  it('plays a rhythm as the live engine does', () => checkRhythm(TR606, TR606_HITS, LINE, 2.2, 5.5), 600_000);

  it('follows Accent Level and Volume', async () => {
    for (const values of [{ ac_level: 2 }, { volume: 3 }, { volume: 10 }] as Values[]) {
      const line = [{ at: 0, note: BD, accent: true }];
      const [a, b] = [await rig.playLive(line, 1, values), await rig.playKit(line, 1, values)];
      expect(residualDb(a, b), JSON.stringify(values)).toBeLessThan(-30);
    }
  }, 600_000);

  it('cuts the open hat with the closed one, and lets the cymbal ring', async () => {
    for (const [first, then] of [[OH, CH], [CY, BD]] as const) {
      const line = [{ at: 0, note: first }, { at: 0.1, note: then }];
      const [a, b] = [await rig.playLive(line, 1), await rig.playKit(line, 1)];
      const tail = (x: Float32Array) => rmsDb(x.slice(48000 * 0.35, 48000 * 0.45));
      console.log(`[MEASURED] ${first} then ${then}: ${tail(a).toFixed(1)} dBFS live, ${tail(b).toFixed(1)} rendered, 250 ms later`);
      if (first === OH) {
        const alone = await rig.playKit(line.slice(0, 1), 1);
        expect(tail(alone) - tail(b)).toBeGreaterThan(15);
      } else expect(Math.abs(tail(a) - tail(b))).toBeLessThan(2);
    }
  }, 600_000);

  it('is silent when switched off at the Volume knob, and plays again after', async () => {
    const u = await lemusRig(TR606)({ volume: 0 });
    u.render(0.02); // the 5 ms fade of the switch
    u.on(BD);
    expect(peak(u.render(0.2))).toBe(0);
    u.set({ volume: 7 });
    u.render(2);
    u.on(BD);
    expect(peak(u.render(0.2))).toBeGreaterThan(0.01);
  }, 60_000);

  it('plays all seven voices at once for a small part of the time a live board needs', async () => {
    const share = await costOfKit(TR606, TR606_HITS, [36, 38, 41, 48, 49, 46, 42]);
    console.log(`[MEASURED] ${TR606_VOICES.length} voices on every sixteenth: ${(share * 100).toFixed(1)} % of real time in node`);
    expect(share).toBeLessThan(0.3);
  }, 60_000);
});
