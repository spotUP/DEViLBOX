import { describe, expect, it } from 'vitest';
import { runPersonaTake, chooseMove } from '@/engine/dub/AutoDub';
import { getPersona } from '@/engine/dub/AutoDubPersonas';
import { DUB_SCHOOL_LESSONS, scoreDubSchoolTake } from '@/lib/dub/dubSchool';

describe('runPersonaTake and choice candidates', () => {
  it('same seed gives the same take; candidates are ranked and include the winner', () => {
    const a = runPersonaTake('scientist', 7, 8);
    expect(a.entries.length).toBeGreaterThan(0);
    expect(runPersonaTake('scientist', 7, 8)).toEqual(a);
    expect(runPersonaTake('scientist', 8, 8)).not.toEqual(a);

    const choice = chooseMove({
      bar: 3, barPos: 0, isNewBar: true, intensity: 1, persona: getPersona('scientist'),
      blacklist: new Set(), movesFiredThisBar: 0, wetFiredThisBar: 0, nextWetAllowedMs: -Infinity,
      moveLastFiredBar: new Map(), channelCount: 8, roles: [], transientChannels: [],
      currentPattern: null, currentRow: 0, channelNames: [], densityByRole: new Map(),
      phraseIntensityMult: 1, lastGlobalFireBar: -99, eqSnapshot: null, inRiddimSection: false,
    }, () => 0);
    const c = choice?.candidates ?? [];
    expect(c.length).toBeGreaterThan(0);
    for (let i = 1; i < c.length; i++) expect(c[i - 1].weight).toBeGreaterThanOrEqual(c[i].weight);
    // rng() = 0 picks the first eligible rule, which must be among the ranked candidates.
    expect(c.map(x => x.moveId)).toContain(choice?.moveId);
  });
});

describe('gate-restricted reference take per lesson', () => {
  it('each lesson take uses only its gate moves, repeats per seed and passes its own score', () => {
    const gates = DUB_SCHOOL_LESSONS.map(l => l.gate).sort();
    expect(gates).toEqual(['consequence', 'energy', 'phraseArc', 'repetition', 'surprise']);
    for (const lesson of DUB_SCHOOL_LESSONS) {
      for (const seed of [1, 2, 3]) {
        const take = runPersonaTake(lesson.personaId, seed, lesson.bars, { moves: lesson.moves });
        expect(take.entries.length, `${lesson.id} seed ${seed}`).toBeGreaterThan(0);
        for (const e of take.entries) expect(lesson.moves, lesson.id).toContain(e.moveId);
        expect(runPersonaTake(lesson.personaId, seed, lesson.bars, { moves: lesson.moves })).toEqual(take);
        const ref = { entries: take.entries, startSec: 0 };
        expect(scoreDubSchoolTake(ref, ref, 120).reproduces, lesson.id).toBe(true);
      }
    }
  });
});
