/**
 * Format tutorial: action gate rules, "?" button mapping, and the GT Ultra checks.
 * Pure modules only: no stores, no audio.
 */
import { describe, it, expect } from 'vitest';
import { gateState, resolveHelpStep, flattenTutorial, stepDone } from '../tutorial';
import {
  GT_ULTRA_TUTORIAL, GT_TUTORIAL_BASS, GT_TUTORIAL_LEAD, GT_TUTORIAL_SNARE, GT_TUTORIAL_CHORD,
  countNotes, highestOrderPattern, type GTTutorialInstrument, type GTTutorialSnapshot,
} from '../tutorials/gtUltraTutorial';

const blank = { ad: 0, sr: 0, firstwave: 0, gatetimer: 2, vibdelay: 0, wavePtr: 0, pulsePtr: 0, filterPtr: 0, speedPtr: 0 };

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
  it('highlights the control of every gated step', () => {
    // The new-song step runs through the hamburger menu and a multi-screen wizard outside GT Ultra.
    const noControl = new Set(['gt-1-new-song']);
    for (const { step: s } of flat) {
      if (!s.done || noControl.has(s.id)) continue;
      expect(s.spotlight?.length ?? 0, s.id).toBeGreaterThan(0);
      for (const sel of s.spotlight ?? []) expect(sel, s.id).toMatch(/^\[data-tutorial-target="gt-[\w -]+"\]$/);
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
  it('reading steps have no gate', () => {
    for (const id of ['gt-3-plan', 'gt-3-share', 'gt-4-wavetable', 'gt-6-table', 'gt-6-model', 'gt-9-levels', 'gt-9-space', 'gt-10-save', 'gt-10-player']) {
      expect(stepDone(step(id), snap()), id).toBeNull();
    }
  });
});

/** Five instrument slots, one of them patched. */
function withInstrument(slot: number, patch: Partial<GTTutorialInstrument>, extra: Partial<GTTutorialSnapshot> = {}) {
  const instruments = [blank, blank, blank, blank, blank].map((b, n) => (n === slot ? { ...b, ...patch } : b));
  return snap({ instruments, ...extra });
}
const table = (left: number[], right: number[]) => ({ left, right });
/** Pattern 0 with one command on row 0. */
const commandPattern = (command: number, data: number) => {
  const d = new Array(32).fill(0); d[2] = command; d[3] = data;
  return new Map([[0, { length: 8, data: d }]]);
};

// Each "after" state holds the bytes the step's Show Me writes (gtUltraTutorialRuntime.ts).
describe('GT Ultra chapters 4 to 8: gate false before, true after Show Me', () => {
  it('snare: instrument 3 wave program starts with noise on an absolute note', () => {
    expect(stepDone(step('gt-4-snare'), withInstrument(GT_TUTORIAL_SNARE, {}))).toBe(false);
    // Noise on a relative note is not a drum yet.
    expect(stepDone(step('gt-4-snare'), withInstrument(GT_TUTORIAL_SNARE, { wavePtr: 1 }, {
      tables: { wave: table([0x81, 0xFF], [0x00, 0x00]) },
    }))).toBe(false);
    expect(stepDone(step('gt-4-snare'), withInstrument(GT_TUTORIAL_SNARE, { wavePtr: 1 }, {
      tables: { wave: table([0x81, 0x41, 0x41, 0x80, 0x80, 0xFF], [0xD0, 0xAA, 0xA4, 0xD4, 0xD1, 0x00]) },
    }))).toBe(true);
  });
  it('arpeggio: instrument 4 wave program has three different notes', () => {
    expect(stepDone(step('gt-5-arpeggio'), withInstrument(GT_TUTORIAL_CHORD, { wavePtr: 1 }, {
      tables: { wave: table([0x41, 0xFF], [0x00, 0x00]) },
    }))).toBe(false);
    expect(stepDone(step('gt-5-arpeggio'), withInstrument(GT_TUTORIAL_CHORD, { wavePtr: 1 }, {
      tables: { wave: table([0x41, 0x00, 0x00, 0x00, 0x00, 0xFF], [0x00, 0x04, 0x07, 0x0C, 0x00, 0x02]) },
    }))).toBe(true);
  });
  it('vibrato: instrument 1 needs a speed pointer and a vibrato delay', () => {
    expect(stepDone(step('gt-5-vibrato'), withInstrument(GT_TUTORIAL_LEAD, {}))).toBe(false);
    expect(stepDone(step('gt-5-vibrato'), withInstrument(GT_TUTORIAL_LEAD, { speedPtr: 1 }))).toBe(false);
    expect(stepDone(step('gt-5-vibrato'), withInstrument(GT_TUTORIAL_LEAD, { speedPtr: 1, vibdelay: 0x10 }))).toBe(true);
  });
  it('filter: the bass has a filter program', () => {
    expect(stepDone(step('gt-6-shared'), withInstrument(GT_TUTORIAL_BASS, {}))).toBe(false);
    expect(stepDone(step('gt-6-shared'), withInstrument(GT_TUTORIAL_BASS, { filterPtr: 1 }))).toBe(true);
  });
  it('orders: a channel plays two patterns', () => {
    const s = snap();
    expect(stepDone(step('gt-7-orders'), s)).toBe(false);
    expect(highestOrderPattern(s)).toBe(2);
    expect(stepDone(step('gt-7-orders'), snap({ orders: [[0, 3, 0xFF], [1, 0xFF], [2, 0xFF]] }))).toBe(true);
  });
  it('reuse: an order list holds a transpose or a repeat before its end mark', () => {
    expect(stepDone(step('gt-7-reuse'), snap())).toBe(false);
    // The restart byte after the end mark is not an entry.
    expect(stepDone(step('gt-7-reuse'), snap({ orders: [[0, 0xFF, 0xF5]] }))).toBe(false);
    expect(stepDone(step('gt-7-reuse'), snap({ orders: [[0, 0xFF], [0xF0, 1, 0xF5, 1, 0xFF], [2, 0xFF]] }))).toBe(true);
  });
  it('tempo: a pattern sets a tempo of 3 or more with command F', () => {
    expect(stepDone(step('gt-8-tempo'), snap())).toBe(false);
    // F00 and F01 restart funk tempo, they do not set one.
    expect(stepDone(step('gt-8-tempo'), snap({ patterns: commandPattern(0x0F, 0x01) }))).toBe(false);
    expect(stepDone(step('gt-8-tempo'), snap({ patterns: commandPattern(0x0F, 0x06) }))).toBe(true);
    expect(stepDone(step('gt-8-tempo'), snap({ patterns: commandPattern(0x0F, 0x86) }))).toBe(true);
  });
  it('funk tempo: command E points at a filled speed table row', () => {
    const speed = (left: number[]) => ({ wave: table([0], [0]), speed: table(left, [0x06, 0]) });
    expect(stepDone(step('gt-8-funk'), snap({ patterns: commandPattern(0x0E, 0x01), tables: speed([0, 0]) }))).toBe(false);
    expect(stepDone(step('gt-8-funk'), snap({ patterns: commandPattern(0x0E, 0x01), tables: speed([0x09, 0]) }))).toBe(true);
  });
});
