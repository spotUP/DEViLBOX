import { describe, expect, it } from 'vitest';
import { DEFAULT_SID303, sid303AccentBuildUp, sid303CutoffCurve, sid303EnvOffset8580, sid303LiveEnvelope } from '../sid303';
import { planKnobBake, type KnobBakeSong } from '../sid303KnobExport';

// Two 303 behaviours on the C64 (research 2026-12-16-sid303-c64-improve.md items 4 and 5): the 8580 decay is
// exponential (303-like), and accents in a row build up (each opens the filter further), in the live player and export.

describe('SID 303 8580 envelope shape', () => {
  const env = sid303LiveEnvelope({ ...DEFAULT_SID303, flat: true })!;
  const third = Math.round(env.decayFrames / 3);

  it('at a third of the decay the 8580 is near 12 % of depth, the 6581 keeps the LMan knee at 52 %', () => {
    const at = (model: 0 | 1) => sid303CutoffCurve(0, 100, (env.decayFrames * 1000) / 50, 50, 0, model)[third] ?? 0;
    expect(at(0)).toBe(52);
    expect(at(1)).toBeGreaterThanOrEqual(10);
    expect(at(1)).toBeLessThanOrEqual(14);
  });

  it('starts at the full peak, falls every frame to the base and ends at the base', () => {
    const c = Array.from({ length: 13 }, (_, f) => sid303EnvOffset8580(100, 12, 20, f));
    expect(c[0]).toBe(120);
    for (let f = 1; f < 12; f++) expect(c[f]).toBeLessThan(Math.max(1, c[f - 1]));
    expect(c[12]).toBe(0);
  });
});

describe('SID 303 accent build-up', () => {
  it('accent depth climbs over the 1st, 2nd and 3rd accent and holds after', () => {
    expect([0, 1, 2, 3].map((l) => sid303AccentBuildUp(16, l))).toEqual([16, 24, 32, 32]);
  });

  // One flat set at slot 1 (slots 1 normal, 2 accent, 3 normal held, 4 accent held) on channel 0.
  // Rows: accent, accent, accent, normal, accent.
  const song = (): KnobBakeSong => {
    const inst = [2, 2, 2, 1, 2];
    const data = new Uint8Array(inst.length * 4 + 4);
    inst.forEach((ins, r) => data.set([0x60, ins, 0, 0], r * 4));
    data[inst.length * 4] = 0xff;
    const empty = new Uint8Array(inst.length * 4 + 4); empty[inst.length * 4] = 0xff;
    const filterPtrs = new Array<number>(64).fill(0);
    [1, 2, 3, 4].forEach((s) => { filterPtrs[s] = s; });
    return {
      orders: [Uint8Array.of(0, 0xff, 0), Uint8Array.of(1, 0xff, 0), Uint8Array.of(1, 0xff, 0)],
      patterns: new Map([[0, { length: inst.length, data }], [1, { length: inst.length, data: empty }]]),
      filterLeft: new Uint8Array(255), filterRight: new Uint8Array(255), filterPtrs,
      flatSets: [{ slot: 1, cfg: { ...DEFAULT_SID303, flat: true }, voice: 0 }], model: 1,
    };
  };

  it('the export gives the 2nd and 3rd accent in a row a brighter program; a normal note resets the chain', () => {
    const plan = planKnobBake(song());
    const peak = (index: number) => {
      const p = plan.programs[index];
      return Math.max(...p.right.filter((_, i) => p.left[i] === 0x00));
    };
    const byRow = new Map(plan.cells.map((c) => [c.row, c]));
    // 1st accent and the normal note keep the set's own program; accents 2 and 3 point at baked build-up programs.
    expect(byRow.has(0)).toBe(false);
    expect(byRow.has(3)).toBe(false);
    expect(byRow.has(4)).toBe(false);
    const p2 = peak(byRow.get(1)!.data), p3 = peak(byRow.get(2)!.data);
    expect(byRow.get(1)!.command).toBe(0x0a);
    expect(p3).toBeGreaterThan(p2);
    expect(plan.programs.length).toBe(2); // one extra program per build-up level
    expect(plan.conflicts).toBe(0);
  });
});
