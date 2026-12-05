import { describe, expect, it } from 'vitest';
import {
  DUB_SCHOOL_LESSONS,
  barBeatLabel,
  nextBarStartSec,
  nextPhraseStartSec,
  schoolCueMoveId,
  dubSchoolBpm,
  nextDubSchoolStep,
  phraseSeconds,
  phrasePassTake,
  DUB_SCHOOL_WATCH_MAX_BARS,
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

describe('dub school tempo', () => {
  type DJ = Parameters<typeof dubSchoolBpm>[2];
  const deck = (isPlaying: boolean, effectiveBPM: number) => ({ isPlaying, effectiveBPM });
  const dj = { crossfaderPosition: 0.8, decks: { A: deck(true, 100), B: deck(true, 140), C: deck(false, 125) } } as unknown as DJ;

  it('DJ view scores at the master deck tempo, the tracker at the transport', () => {
    expect(dubSchoolBpm('dj', 125, dj)).toBe(140);
    expect(dubSchoolBpm('tracker', 125, dj)).toBe(125);
    const idle = { ...dj, decks: { ...dj.decks, A: deck(false, 100), B: deck(false, 140) } } as unknown as DJ;
    expect(dubSchoolBpm('dj', 125, idle)).toBe(125);
  });
});

describe('bar snap and deck cue', () => {
  it('snaps to the next bar line, staying put on one', () => {
    expect(nextBarStartSec(0, 120)).toBe(0);
    expect(nextBarStartSec(0.1, 120)).toBeCloseTo(2, 6);
    expect(nextBarStartSec(2, 120)).toBeCloseTo(2, 6);
  });

  it('cues the move due within a beat, drops it half a beat after', () => {
    const e = (moveId: string, timeSec: number) => entry(moveId, moveId, timeSec, 'ai');
    const take = { startSec: 10, entries: [e('springSlam', 11), e('filterDrop', 12)] };
    // 120 bpm: a beat is 0.5 s
    expect(schoolCueMoveId(take, 10, 120)).toBeNull();
    expect(schoolCueMoveId(take, 10.6, 120)).toBe('springSlam');
    expect(schoolCueMoveId(take, 11.2, 120)).toBe('springSlam');
    expect(schoolCueMoveId(take, 11.6, 120)).toBe('filterDrop');
  });
});

describe('phrase loop', () => {
  // 120 BPM: 2 s bars, 8 s per 4-bar phrase; loop's first pass began at 10 s.
  it('starts the next take on the next pass of the looped phrase, not the next bar', () => {
    expect(nextPhraseStartSec(9, 10, 4, 120)).toBe(10);
    expect(nextPhraseStartSec(10, 10, 4, 120)).toBeCloseTo(10, 6);
    expect(nextPhraseStartSec(12.5, 10, 4, 120)).toBeCloseTo(18, 6);
    expect(nextPhraseStartSec(18, 10, 4, 120)).toBeCloseTo(18, 6);
    expect(nextPhraseStartSec(18.01, 10, 4, 120)).toBeCloseTo(26, 6);
  });

  it('the panel loops the phrase through the existing deck and replayer loop paths and clears it', async () => {
    const { readFileSync } = await import('node:fs');
    const src = readFileSync('src/components/dub/DubSchoolPanel.tsx', 'utf8');
    expect(src).toMatch(/setDeckAudioLoop\(/);
    expect(src).toMatch(/replayer\.setLineLoop\(/);
    expect(src).toMatch(/clearPhraseLoop\(\);\s*\n\s*restoreAutoDub/);
  });
});

describe('watch waits for a pass with moves', () => {
  // 120 BPM: 8 s per 4-bar pass; Watch began at 10 s. Live: one-pass Watch on
  // "world class dub.mod" logged only REST/no-choice ticks and ended empty.
  it('cuts one phrase pass out of the journal, so a later pass can be the reference', () => {
    const entries = [
      entry('a', 'springSlam', 17.9, 'ai'),
      entry('b', 'sonarPing', 18, 'ai'),
      entry('c', 'delayTimeThrow', 25.99, 'ai'),
      entry('d', 'springSlam', 26, 'ai'),
    ];
    expect(phrasePassTake(entries, 10, 4, 120).entries.map(e => e.invocationId)).toEqual(['a']);
    const second = phrasePassTake(entries, 18, 4, 120);
    expect(second.startSec).toBe(18);
    expect(second.entries.map(e => e.invocationId)).toEqual(['b', 'c']);
    expect(phrasePassTake([], 10, 4, 120).entries).toEqual([]);
  });

  it('gives every lesson at least four passes and the panel keeps watching past an empty one', async () => {
    for (const lesson of DUB_SCHOOL_LESSONS) {
      expect(Math.floor(DUB_SCHOOL_WATCH_MAX_BARS / lesson.bars)).toBeGreaterThanOrEqual(4);
    }
    const { readFileSync } = await import('node:fs');
    const src = readFileSync('src/components/dub/DubSchoolPanel.tsx', 'utf8');
    expect(src).toMatch(/take\.entries\.length === 0 && pass \+ 1 < maxPasses\) \{ checkPass\(pass \+ 1\)/);
    expect(src).toMatch(/!transport\.isPlaying\) await transport\.play\(\)/);
  });
});
