import { describe, expect, it } from 'vitest';
import {
  DUB_SCHOOL_LESSONS,
  barBeatLabel,
  nextDubSchoolStep,
  phraseSeconds,
  scoreDubSchoolTake,
  takeSince,
} from '../dubSchool';
import { getPersona } from '@/engine/dub/AutoDubPersonas';
import type { JournalEntry } from '../performanceJournal';

function entry(id: string, moveId: string, timeSec: number, origin: JournalEntry['origin'], channelId?: number): JournalEntry {
  return { invocationId: id, moveId, channelId, row: 999, timeSec, origin };
}

describe('dub school lesson loop', () => {
  it('walks watch -> try -> compare, retry goes back to try', () => {
    let s = nextDubSchoolStep('idle', 'start');
    expect(s).toBe('watch');
    expect(nextDubSchoolStep(s, 'tryDone')).toBe('watch');
    s = nextDubSchoolStep(s, 'watchDone');
    expect(s).toBe('try');
    s = nextDubSchoolStep(s, 'tryDone');
    expect(s).toBe('compare');
    expect(nextDubSchoolStep(s, 'retry')).toBe('try');
    expect(nextDubSchoolStep(s, 'start')).toBe('watch');
    expect(nextDubSchoolStep(s, 'reset')).toBe('idle');
  });

  it('has one lesson per named persona', () => {
    const ids = DUB_SCHOOL_LESSONS.map(l => l.personaId).sort();
    expect(ids).toEqual(['jammy', 'madProfessor', 'perry', 'scientist', 'tubby']);
    for (const l of DUB_SCHOOL_LESSONS) expect(getPersona(l.personaId).id).toBe(l.personaId);
  });

  it('phrase length follows tempo', () => {
    expect(phraseSeconds(4, 120)).toBe(8);
    expect(barBeatLabel(0)).toBe('1.1');
    expect(barBeatLabel(5.4)).toBe('2.2');
  });
});

describe('dub school detection of the user take', () => {
  const journal = {
    version: 1,
    entries: [
      entry('old', 'echoThrow', 1, 'ai', 1),
      entry('a1', 'echoThrow', 10, 'ai', 1),
      entry('u1', 'echoThrow', 20, 'user', 1),
    ],
  };

  it('keeps only new entries of the asked origin', () => {
    expect(takeSince(journal, new Set(['old']), 'ai').map(e => e.invocationId)).toEqual(['a1']);
    expect(takeSince(journal, new Set(['old']), 'user').map(e => e.invocationId)).toEqual(['u1']);
  });

  it('scores matched, early/late, missed and extra by beat, not by row', () => {
    // 120 BPM: one beat = 0.5 s. Reference starts at 100 s, user take at 200 s.
    const reference = {
      startSec: 100,
      entries: [
        entry('r1', 'echoThrow', 100.5, 'ai', 1), // beat 1
        entry('r2', 'channelMute', 102, 'ai', 2), // beat 4
        entry('r3', 'springSlam', 104, 'ai'), // beat 8
      ],
    };
    const user = {
      startSec: 200,
      entries: [
        entry('x1', 'echoThrow', 200.6, 'user', 1), // beat 1.2: on time
        entry('x2', 'channelMute', 203, 'user', 2), // beat 6: late
        entry('x3', 'sonarPing', 201, 'user'), // extra
      ],
    };
    const report = scoreDubSchoolTake(reference, user, 120);
    expect(report.matched).toBe(1);
    expect(report.misplaced.map(m => [m.entry.moveId, m.firedRow])).toEqual([['channelMute', 6]]);
    expect(report.missing.map(e => e.moveId)).toEqual(['springSlam']);
    expect(report.unexplained.map(f => f.moveId)).toEqual(['sonarPing']);
    expect(report.reproduces).toBe(false);
  });

  it('a perfect answer reproduces', () => {
    const reference = { startSec: 0, entries: [entry('r', 'echoThrow', 1, 'ai', 0)] };
    const user = { startSec: 50, entries: [entry('u', 'echoThrow', 51.1, 'user', 0)] };
    expect(scoreDubSchoolTake(reference, user, 120).reproduces).toBe(true);
  });
});

describe('dub school is reachable', () => {
  it('Auto Dub settings carry a Dub School button that opens the panel', async () => {
    const { readFileSync } = await import('fs');
    const { resolve } = await import('path');
    const src = readFileSync(resolve(__dirname, '../../../components/dub/AutoDubPanel.tsx'), 'utf8');
    expect(src).toMatch(/onClick=\{\(\) => \{ setSchoolOpen\(true\)[^}]*\}\}>Dub School<\/Button>/);
    expect(src).toMatch(/schoolOpen \? <DubSchoolPanel/);
    // Both render paths (DJ view self-contained, deck strip controlled) include it.
    expect(src.match(/\{school\}/g)?.length).toBe(2);
  });
});
