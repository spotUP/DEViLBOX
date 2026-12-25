// Flat SID 303 sets (303F): one-row filter programs, the knob envelope handed to the player, and the bake for export.
import { describe, expect, it } from 'vitest';
import { compileSid303, DEFAULT_SID303, sid303CutoffCurve, sid303BaseRegister, sid303DecayMs, sid303DepthRegisters, sid303LiveEnvelope, sid303Names, type Sid303Config } from '../sid303';
import { devilFishName, parseDevilFishName } from '../sid303DevilFish';
import { knobProgram } from '../sid303KnobExport';

const FLAT: Sid303Config = { ...DEFAULT_SID303, flat: true };

describe('flat SID 303 set', () => {
  it('compiles one flat row per slot: routing + low pass, base cutoff, end', () => {
    const p = compileSid303(FLAT, 1, 1);
    const base = sid303BaseRegister(FLAT.cutoff);
    for (const v of p.voices) {
      expect(v.filter?.left).toEqual([0x90, 0x00, 0xff]);
      expect(v.filter?.right[1]).toBe(base);
    }
    // normal and accent slots stay separate programs, so command A has a distinct accent pointer
    expect(p.voices[1].filter).not.toBe(p.voices[0].filter);
  });

  it('hands the player the knob envelope; accent adds its depth, Devil Fish adds decay, sweep and FM', () => {
    const live = sid303LiveEnvelope(FLAT)!;
    expect(live.depth).toBe(sid303DepthRegisters(FLAT.envMod));
    expect(live.accentDepth).toBe(sid303DepthRegisters(FLAT.accent));
    expect(live.decayFrames).toBe(Math.round((sid303DecayMs(FLAT.decay) * 50) / 1000));
    const df = sid303LiveEnvelope({ ...FLAT, devilFish: { accentDecay: 0.2, accentSweep: 0.25, sweepSpeed: 'normal', softAttack: 0, filterFm: 0.5 } })!;
    expect(df.accentDepth).toBe(sid303DepthRegisters(FLAT.accent) + sid303DepthRegisters(0.25));
    expect(df.accentDecayFrames).toBe(Math.max(1, Math.round((sid303DecayMs(0.2) * 50) / 1000)));
    expect(df.fm).toBe(16);
  });

  it('hands over a chosen Sweep Speed and leaves a stored set that never chose one as it was', () => {
    const fish = { accentDecay: 0.5, accentSweep: 0.25, sweepSpeed: 'slow' as const, softAttack: 0, filterFm: 0 };
    const chosen = sid303LiveEnvelope({ ...FLAT, devilFish: { ...fish, sweepRise: true } })!;
    expect([chosen.sweepDepth, chosen.sweepFrames]).toEqual([sid303DepthRegisters(0.25), 8]);
    expect(sid303LiveEnvelope({ ...FLAT, devilFish: { ...fish, sweepSpeed: 'fast', sweepRise: true } })!.sweepFrames).toBe(1);
    expect(sid303LiveEnvelope({ ...FLAT, devilFish: fish })).toEqual({ ...chosen, sweepDepth: 0, sweepFrames: 0 });
    // The song keeps the choice in the instrument name; names saved before read back without it.
    expect(parseDevilFishName(devilFishName({ ...fish, sweepRise: true }))).toMatchObject({ sweepSpeed: 'slow', sweepRise: true });
    expect(devilFishName(fish)).toMatch(/2$/);
    expect(parseDevilFishName(devilFishName(fish))!.sweepRise).toBeUndefined();
  });

  it('writes the rise into the program an exported knob command gets', () => {
    const k = [16, 15, 20, 60, 20, 20, 0, 0x10, 1];
    const plain = knobProgram(k, true, 1), slow = knobProgram(k, true, 1, { sweepDepth: 40, sweepFrames: 8 });
    expect(plain.right[1]).toBe(16 + 20 + 60);
    expect(slow.right[1]).toBe(16 + 20 + 20);
    expect(knobProgram(k, false, 1, { sweepDepth: 40, sweepFrames: 8 })).toEqual(knobProgram(k, false, 1));
  });

  it('stays baked where the player law has no shape: not flat, DevilSID, acid rise', () => {
    expect(sid303LiveEnvelope(DEFAULT_SID303)).toBeNull();
    expect(sid303LiveEnvelope(FLAT, 50, 2)).toBeNull();
    expect(sid303LiveEnvelope({ ...FLAT, acid: { passBand: 'low', envelope: 'rise', rise: 0.5, pulseWidth: 0, tailResonance: 0, accentResonance: 0, sawPulse: false, accentOnly: false } })).toBeNull();
  });

  it('marks the set 303F in name 1 and the export bake (flat off) is the old baked program', () => {
    expect(sid303Names(FLAT, 0)[0]).toMatch(/^303F /);
    expect(sid303Names(DEFAULT_SID303, 0)[0]).toMatch(/^303L /);
    const baked = compileSid303({ ...FLAT, flat: false }, 1, 1);
    expect(baked).toEqual(compileSid303(DEFAULT_SID303, 1, 1));
    // the baked accent program carries the accent peak the player adds live
    const base = sid303BaseRegister(FLAT.cutoff), depth = sid303DepthRegisters(FLAT.envMod);
    const curve = sid303CutoffCurve(base, depth, sid303DecayMs(FLAT.decay), 50, sid303DepthRegisters(FLAT.accent));
    expect(baked.voices[1].filter?.right[1]).toBe(curve[0]);
  });
});
