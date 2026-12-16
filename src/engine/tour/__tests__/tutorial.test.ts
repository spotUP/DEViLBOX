/**
 * Format tutorial: action gate rules, "?" button mapping, and the GT Ultra checks.
 * Pure modules only: no stores, no audio.
 */
import { describe, it, expect } from 'vitest';
import { gateState, resolveHelpStep, flattenTutorial, stepDone } from '../tutorial';
import { GT_ULTRA_TUTORIAL, GT_TUTORIAL_BASS, countNotes, type GTTutorialSnapshot } from '../tutorials/gtUltraTutorial';

const blank = { ad: 0, sr: 0, firstwave: 0, gatetimer: 2, wavePtr: 0, pulsePtr: 0, filterPtr: 0, speedPtr: 0 };

function snap(patch: Partial<GTTutorialSnapshot> = {}): GTTutorialSnapshot {
  return {
    editorMode: 'goattracker', viewMode: 'pro', recordMode: false, playing: false,
    currentInstrument: 1, activeTable: 0,
    instruments: [blank, blank, blank],
    tables: { wave: { left: [0, 0, 0, 0], right: [0, 0, 0, 0] } },
    orders: [[0, 0xFF], [1, 0xFF], [2, 0xFF]],
    patterns: new Map([[0, { length: 8, data: new Array(32).fill(0) }], [1, { length: 8, data: new Array(32).fill(0) }]]),
    ...patch,
  };
}

/** Pattern with `count` notes on rows 0..count-1, all with one instrument. */
function pattern(count: number, instrument: number) {
  const data = new Array(32).fill(0);
  for (let i = 0; i < count; i++) { data[i * 4] = 0x60 + i; data[i * 4 + 1] = instrument; }
  return { length: 8, data };
}

const flat = flattenTutorial(GT_ULTRA_TUTORIAL);
const step = (id: string) => {
  const f = flat.find((x) => x.step.id === id);
  if (!f) throw new Error(`no step ${id}`);
  return f.step;
};
const helpId = (panel: string, s: GTTutorialSnapshot) => flat[resolveHelpStep(GT_ULTRA_TUTORIAL, panel, s)]?.step.id;

describe('gateState', () => {
  it('blocks Next until the action is done', () => {
    expect(gateState(false, false, false)).toEqual({ advance: false, blocked: true });
  });
  it('advances when the gate turns true while on the step', () => {
    expect(gateState(true, false, false)).toEqual({ advance: true, blocked: false });
  });
  it('does not advance a step that was already done on entry', () => {
    expect(gateState(true, true, false)).toEqual({ advance: false, blocked: false });
  });
  it('never blocks or advances a text-only step or context help', () => {
    expect(gateState(null, null, false)).toEqual({ advance: false, blocked: false });
    expect(gateState(false, false, true)).toEqual({ advance: false, blocked: false });
    expect(gateState(true, false, true)).toEqual({ advance: false, blocked: false });
  });
});

describe('GT Ultra tutorial data', () => {
  it('has unique step ids, so narration can be keyed by id', () => {
    const ids = flat.map((f) => f.step.id);
    expect(new Set(ids).size).toBe(ids.length);
  });
  it('gives every gated step a goal line and a Show Me', () => {
    for (const { step: s } of flat) {
      if (!s.done) continue;
      expect(s.goal, s.id).toBeTruthy();
      expect(s.showMe, s.id).toBeTruthy();
    }
  });
  it('wires chapters 1 and 2 and has a step for every panel', () => {
    expect(GT_ULTRA_TUTORIAL.chapters[0].steps.every((s) => s.done)).toBe(true);
    expect(GT_ULTRA_TUTORIAL.chapters[1].steps.filter((s) => s.done).length).toBeGreaterThanOrEqual(6);
    for (const panel of ['pattern', 'orders', 'instrument', 'tables', 'song']) {
      expect(resolveHelpStep(GT_ULTRA_TUTORIAL, panel, snap()), panel).toBeGreaterThanOrEqual(0);
    }
    expect(resolveHelpStep(GT_ULTRA_TUTORIAL, 'no-such-panel', snap())).toBe(-1);
  });
});

describe('GT Ultra "?" mapping', () => {
  it('pattern editor: record step while Record is off, note entry while it is on', () => {
    expect(helpId('pattern', snap())).toBe('gt-1-record');
    expect(helpId('pattern', snap({ recordMode: true }))).toBe('gt-1-notes');
  });
  it('tables: the step of the open table tab', () => {
    expect(helpId('tables', snap({ activeTable: 0 }))).toBe('gt-4-wavetable');
    expect(helpId('tables', snap({ activeTable: 1 }))).toBe('gt-2-pulse-bytes');
    expect(helpId('tables', snap({ activeTable: 2 }))).toBe('gt-6-table');
    expect(helpId('tables', snap({ activeTable: 3 }))).toBe('gt-5-vibrato');
  });
  it('instrument editor: follows what the selected instrument still lacks', () => {
    expect(helpId('instrument', snap())).toBe('gt-2-wave');
    const withWave = { ...blank, wavePtr: 1 };
    expect(helpId('instrument', snap({ instruments: [blank, withWave] }))).toBe('gt-2-pulse');
    expect(helpId('instrument', snap({ instruments: [blank, { ...withWave, pulsePtr: 1 }] }))).toBe('gt-2-timing');
  });
});

describe('GT Ultra action checks', () => {
  it('counts notes of the first pattern of a channel, optionally by instrument', () => {
    const s = snap({ patterns: new Map([[0, pattern(4, 1)], [1, pattern(5, GT_TUTORIAL_BASS)]]) });
    expect(countNotes(s, 0)).toBe(4);
    expect(countNotes(s, 1, GT_TUTORIAL_BASS)).toBe(5);
    expect(countNotes(s, 1, 1)).toBe(0);
    // Rest (0xBD) and key off (0xBE) are not notes; an order command is not a pattern.
    const rests = { length: 8, data: new Array(32).fill(0xBD) };
    expect(countNotes(snap({ patterns: new Map([[0, rests]]) }), 0)).toBe(0);
    expect(countNotes(snap({ orders: [[0xD1, 0]] }), 0)).toBe(0);
  });
  it('note steps need four notes', () => {
    expect(stepDone(step('gt-1-notes'), snap({ patterns: new Map([[0, pattern(3, 1)]]) }))).toBe(false);
    expect(stepDone(step('gt-1-notes'), snap({ patterns: new Map([[0, pattern(4, 1)]]) }))).toBe(true);
    expect(stepDone(step('gt-2-bassline'), snap({ patterns: new Map([[1, pattern(4, 1)]]) }))).toBe(false);
    expect(stepDone(step('gt-2-bassline'), snap({ patterns: new Map([[1, pattern(4, GT_TUTORIAL_BASS)]]) }))).toBe(true);
  });
  it('bass envelope: fast attack and sustain of 8 or more on instrument 2', () => {
    const inst = (ad: number, sr: number) => snap({ instruments: [blank, blank, { ...blank, ad, sr }] });
    expect(stepDone(step('gt-2-envelope'), inst(0x08, 0xA4))).toBe(true);
    expect(stepDone(step('gt-2-envelope'), inst(0x08, 0x74))).toBe(false);
    expect(stepDone(step('gt-2-envelope'), inst(0x58, 0xA4))).toBe(false);
  });
  it('bass wave: wave pointer set and its first row has the pulse bit', () => {
    const at = (left: number) => snap({
      instruments: [blank, blank, { ...blank, wavePtr: 2 }],
      tables: { wave: { left: [0x21, left, 0xFF], right: [0, 0, 0] } },
    });
    expect(stepDone(step('gt-2-wave'), snap())).toBe(false);
    expect(stepDone(step('gt-2-wave'), at(0x21))).toBe(false);
    expect(stepDone(step('gt-2-wave'), at(0x41))).toBe(true);
  });
  it('text-only steps have no gate', () => {
    expect(stepDone(step('gt-3-plan'), snap())).toBeNull();
  });
});
