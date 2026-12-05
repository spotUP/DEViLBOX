import { describe, expect, it } from 'vitest';
import { planChordProgression, type PlanInput, type PatternSnapshot, type CellLike } from '../planner';
import type { Progression, Rhythm } from '../theory';

const C_I_IV: Progression = {
  keyRoot: 0, scale: 'major',
  slots: [{ degree: 1, chordType: 'Major', rows: 4 }, { degree: 4, chordType: 'Major', rows: 4 }],
};

function snapshot(over: Partial<PatternSnapshot['facts']> = {}, channels = 4): PatternSnapshot {
  return {
    rows: 16,
    channels: Array.from({ length: channels }, () => ({ rows: Array.from({ length: 16 }, (): CellLike => ({ note: 0 })) })),
    facts: { noteColumns: true, arpeggioEffect: true, instrumentIsSample: false, ...over },
  };
}

function input(over: Partial<PlanInput> = {}): PlanInput {
  const rhythm: Rhythm = { kind: 'sustained' };
  return { progression: C_I_IV, rhythm, startRow: 0, startChannel: 0, instrument: 3, snapshot: snapshot(), ...over };
}

const at = (plan: ReturnType<typeof planChordProgression>, ch: number, row: number) =>
  plan.available ? plan.writes.find((w) => w.channel === ch && w.row === row) : undefined;

describe('planChordProgression', () => {
  // Owner 2026-12-05: "the chords never decay". The last chord had no note-off, so a sustained
  // instrument rang on after the progression.
  it('ends the last chord with a note-off on the row after the progression, never over a note', () => {
    const snap = snapshot();
    (snap.channels[1].rows as CellLike[])[8] = { note: 30, instrument: 1, effTyp: 0xf, eff: 6 };
    const plan = planChordProgression('channels', input({ snapshot: snap }));
    expect([0, 2].map((ch) => at(plan, ch, 8)?.cell.note)).toEqual([97, 97]);
    expect(at(plan, 1, 8)?.cell).toMatchObject({ note: 30, instrument: 1, effTyp: 0xf, eff: 6 });
    const cols = planChordProgression('noteColumns', input());
    expect(at(cols, 0, 8)?.cell).toMatchObject({ note: 97, extraNotes: [{ note: 97 }, { note: 97 }] });
    expect(at(planChordProgression('bakedSample', input()), 0, 8)?.cell.note).toBe(97);
    expect(at(planChordProgression('channels', input({ startRow: 8 })), 0, 16)).toBeUndefined(); // pattern ends
  });

  // Owner 2026-12-05 again: the default spreads the chords over the whole pattern, so the row after
  // the progression is past the pattern end and the last chord was never stopped.
  it('a progression that fills the pattern ends every voice on its last row', () => {
    const full: Progression = { ...C_I_IV, slots: C_I_IV.slots.map((s) => ({ ...s, rows: 8 })) };
    const plan = planChordProgression('channels', input({ progression: full }));
    expect([0, 1, 2].map((ch) => at(plan, ch, 15)?.cell.note)).toEqual([97, 97, 97]);
    expect([0, 1, 2].every((ch) => (at(plan, ch, 8)?.cell.note ?? 0) > 0 && at(plan, ch, 8)?.cell.note !== 97)).toBe(true); // last chord still starts
    expect(at(planChordProgression('noteColumns', input({ progression: full })), 0, 15)?.cell)
      .toMatchObject({ note: 97, extraNotes: [{ note: 97 }, { note: 97 }] });
    const arpFx = at(planChordProgression('arpeggioEffect', input({ progression: full })), 0, 15)?.cell;
    expect(arpFx).toMatchObject({ note: 97, effTyp: 0 });
    // A note starting on the last row is never overwritten.
    const everyRow: Rhythm = { kind: 'retrigger', everyRows: 1 };
    expect(at(planChordProgression('channels', input({ progression: full, rhythm: everyRow })), 0, 15)?.cell.note).toBe(at(plan, 0, 8)?.cell.note);
  });

  it('channels: a chord with fewer notes frees the channels it drops', () => {
    const shrinking: Progression = { ...C_I_IV, slots: [{ degree: 5, chordType: 'Dom 7th', rows: 4 }, { degree: 1, chordType: 'Major', rows: 4 }] };
    const plan = planChordProgression('channels', input({ progression: shrinking }));
    expect(plan.available && plan.channels).toEqual([0, 1, 2, 3]);
    expect(at(plan, 3, 0)?.cell.note).toBeGreaterThan(0);
    expect(at(plan, 3, 4)?.cell.note).toBe(97);
    expect([0, 1, 2].map((ch) => at(plan, ch, 4)?.cell.note)).not.toContain(97);
  });

  it('channels: one chord note per channel, reasons when it cannot fit', () => {
    const snap = snapshot();
    (snap.channels[1].rows as CellLike[])[2] = { note: 30, instrument: 1 };
    const plan = planChordProgression('channels', input({ snapshot: snap }));
    expect(plan.available).toBe(true);
    if (!plan.available) return;
    expect(plan.channels).toEqual([0, 1, 2]);
    expect([0, 1, 2].map((ch) => at(plan, ch, 0)?.cell.note)).toEqual([49, 53, 56]);
    expect(at(plan, 0, 0)?.cell.instrument).toBe(3);
    expect(plan.replacedCount).toBe(1);
    expect(at(plan, 1, 2)?.cell.note).toBe(0); // overwritten region is cleared
    expect(planChordProgression('channels', input({ startChannel: 2 }))).toEqual({
      available: false, mode: 'channels', reason: 'Needs 3 channels, 2 free',
    });
    expect(planChordProgression('channels', input({ startRow: 12 }))).toMatchObject({
      available: false, reason: 'Progression needs 8 rows, 4 left from row 12',
    });
    const retrig = planChordProgression('channels', input({ rhythm: { kind: 'retrigger', everyRows: 2 } }));
    expect(at(retrig, 0, 2)?.cell.note).toBe(49);
    const arp = planChordProgression('channels', input({ rhythm: { kind: 'arpeggio', direction: 'down', stepRows: 1 } }));
    expect(arp.available && arp.channels).toEqual([0]);
    expect([0, 1, 2].map((r) => at(arp, 0, r)?.cell.note)).toEqual([56, 53, 49]);
  });

  it('bakedSample: one C-4 per chord with a bake request per distinct voicing', () => {
    const plan = planChordProgression('bakedSample', input());
    expect(plan.available).toBe(true);
    if (!plan.available) return;
    expect(plan.channels).toEqual([0]);
    expect(plan.bakes).toHaveLength(2);
    expect(plan.bakes[0]).toMatchObject({ notes: [49, 53, 56], chordShort: 'Maj', rootNote: 49 });
    expect(at(plan, 0, 0)).toMatchObject({ cell: { note: 49 }, bakeIndex: 0 });
    expect(at(plan, 0, 4)?.bakeIndex).toBe(1);
    expect(planChordProgression('bakedSample', input({ snapshot: snapshot({ instrumentIsSample: true }) })).available).toBe(false);
    expect(planChordProgression('bakedSample', input({ rhythm: { kind: 'arpeggio', direction: 'up', stepRows: 1 } })).available).toBe(false);
  });

  it('arpeggioEffect: root note plus 0xy on every row of the chord', () => {
    const plan = planChordProgression('arpeggioEffect', input());
    expect(plan.available).toBe(true);
    if (!plan.available) return;
    expect(at(plan, 0, 0)?.cell).toMatchObject({ note: 49, instrument: 3, effTyp: 0, eff: 0x47 });
    expect(at(plan, 0, 3)?.cell).toMatchObject({ note: 0, eff: 0x47 });
    const seventh: Progression = { ...C_I_IV, slots: [{ degree: 5, chordType: 'Dom 7th', rows: 4 }] };
    expect(planChordProgression('arpeggioEffect', input({ progression: seventh }))).toMatchObject({
      available: false, reason: 'The arpeggio effect plays at most 3 notes, G7 has 4',
    });
    expect(planChordProgression('arpeggioEffect', input({ snapshot: snapshot({ arpeggioEffect: false }) }))).toMatchObject({
      available: false, reason: 'This format has no 0xy arpeggio effect',
    });
  });

  it('noteColumns: chord in one cell, note off for columns the next chord drops', () => {
    const plan = planChordProgression('noteColumns', input());
    expect(plan.available).toBe(true);
    if (!plan.available) return;
    expect(plan.noteColumnsNeeded).toBe(3);
    expect(at(plan, 0, 0)?.cell).toMatchObject({ note: 49, instrument: 3, extraNotes: [{ note: 53, instrument: 3 }, { note: 56, instrument: 3 }] });
    const shrinking: Progression = { ...C_I_IV, slots: [{ degree: 5, chordType: 'Dom 7th', rows: 4 }, { degree: 1, chordType: 'Major', rows: 4 }] };
    const p2 = planChordProgression('noteColumns', input({ progression: shrinking }));
    expect(p2.available && p2.noteColumnsNeeded).toBe(4);
    expect(at(p2, 0, 4)?.cell.extraNotes?.[2]).toEqual({ note: 97 });
    expect(planChordProgression('noteColumns', input({ snapshot: snapshot({ noteColumns: false }) }))).toMatchObject({
      available: false, reason: 'This format has no note columns',
    });
  });
});
