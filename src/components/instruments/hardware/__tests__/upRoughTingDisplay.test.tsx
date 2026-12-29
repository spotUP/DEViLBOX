/**
 * The segment display of Up Rough Ting: every mark follows its own prop and nothing else, the text is never cut,
 * and every group mark carries its name.
 */
import { afterEach, describe, expect, it } from 'vitest';
import { cleanup, render } from '@testing-library/react';
import { TING_GROUP_NAMES } from '@/engine/upRoughTing/upRoughTingKit';
import { fitTingText, TING_DISPLAY, TING_READOUTS, UpRoughTingDisplay, type UpRoughTingDisplayProps } from '../up-rough-ting/UpRoughTingDisplay';

afterEach(cleanup);

const MODES = ['Sound', 'Edit', 'Main', 'Commit', 'Tempo', 'Loop', 'Sample', 'Chop', 'Timing', 'Correct', 'Effect', 'Output', 'Erase', 'System'];
const props = (over: Partial<UpRoughTingDisplayProps> = {}): UpRoughTingDisplayProps => ({
  group: 0, groupLevels: [0, 0, 0, 0], groupSounding: [false, false, false, false], modes: MODES, mode: 'Sound', readout: '', readoutKind: 'Sound',
  page: 0, pages: 1, litPads: [], chosenPad: 0, recording: false, playing: false, keys: false, fine: false, choosingTarget: false, loaded: false, noSoundYet: false,
  lines: [], ...over,
});
const draw = (over: Partial<UpRoughTingDisplayProps> = {}): HTMLElement => render(<UpRoughTingDisplay {...props(over)} />).container;
/** The values of `name` on every element that is lit. */
const lit = (container: HTMLElement, name: string): string[] =>
  [...container.querySelectorAll(`[data-${name}][data-lit="true"]`)].map((e) => e.getAttribute(`data-${name}`)!);
const rowsOf = (container: HTMLElement): string[] => [...container.querySelectorAll('[data-text-row]')].map((e) => e.textContent ?? '');
const words = (text: string): string => text.split(/\s+/).filter(Boolean).join(' ');

describe('Up Rough Ting display', () => {
  it('is the size of the window and draws every mark when nothing is lit', () => {
    const container = draw();
    const svg = container.querySelector('svg')!;
    expect([svg.getAttribute('width'), svg.getAttribute('height')]).toEqual([String(TING_DISPLAY.width), String(TING_DISPLAY.height)]);
    expect(container.querySelectorAll('[data-mark]')).toHaveLength(15);
    expect(container.querySelectorAll('[data-mark][data-lit="true"]')).toHaveLength(0);
    expect(container.querySelectorAll('[data-digit] polygon')).toHaveLength(4 * 7);
    expect(container.querySelectorAll('[data-pad]')).toHaveLength(12);
    expect(container.querySelectorAll('[data-page]')).toHaveLength(6);
    expect(container.querySelectorAll('[data-mode]')).toHaveLength(MODES.length);
    expect(lit(container, 'page')).toEqual([]);
  });

  it('names every group mark and lights the chosen one', () => {
    TING_GROUP_NAMES.forEach((name, i) => {
      const container = draw({ group: i });
      expect(lit(container, 'group')).toEqual([name]);
      for (const [g, other] of TING_GROUP_NAMES.entries()) {
        expect(words(container.querySelector(`[data-group="${other}"]`)!.textContent ?? '')).toBe(`${'ABCD'[g]}${other}`);
      }
      cleanup();
    });
  });

  it('lights each mark from its own prop only', () => {
    for (const name of ['recording', 'playing', 'keys', 'fine', 'choosingTarget', 'loaded', 'noSoundYet', 'emptyPattern', 'undo', 'compressor', 'synthPad', 'loop', 'stretch'] as const) {
      expect(lit(draw({ [name]: true }), 'mark')).toEqual([name]);
      cleanup();
    }
  });

  it('lights one ring for a mono sound, both for a stereo sound, and none without a sample', () => {
    expect(lit(draw({ channels: 1 }), 'mark')).toEqual(['channelOne']);
    cleanup();
    expect(lit(draw({ channels: 2 }), 'mark')).toEqual(['channelOne', 'channelTwo']);
    cleanup();
    expect(lit(draw({ channels: 0 }), 'mark')).toEqual([]);
  });

  it('gives every mark its own place inside the window, above the text, except the two channel rings, which share one', () => {
    const places = [...draw().querySelectorAll('[data-mark]')].map((e) => /translate\(([\d.]+) ([\d.]+)\) scale\(([\d.]+)\)/.exec(e.getAttribute('transform') ?? '')!.slice(1).map(Number));
    expect(new Set(places.map(([x, y]) => `${x} ${y}`)).size).toBe(14);
    for (const [x, y, scale] of places) {
      expect(x + 20 * scale).toBeLessThanOrEqual(432); // the Level word begins there
      expect(y + 20 * scale).toBeLessThanOrEqual(60); // the text field begins there
    }
  });

  it('lights the mode word, the readout word and the page mark that are given', () => {
    for (const mode of MODES) { expect(lit(draw({ mode }), 'mode')).toEqual([mode]); cleanup(); }
    for (const kind of TING_READOUTS) { expect(lit(draw({ readoutKind: kind }), 'readout')).toEqual([kind]); cleanup(); }
    expect(lit(draw({ page: 2, pages: 6 }), 'page')).toEqual(['2']);
  });

  it('shows the pads that sound and the chosen pad', () => {
    const container = draw({ litPads: [3, 10], chosenPad: 7 });
    expect(lit(container, 'pad')).toEqual(['3', '10']);
    expect([...container.querySelectorAll('[data-pad][data-chosen="true"]')].map((e) => e.getAttribute('data-pad'))).toEqual(['7']);
  });

  it('draws the level of each group in steps and the lamp of each group that sounds', () => {
    const container = draw({ groupLevels: [0, 0.5, 1, 2], groupSounding: [false, true, false, true] });
    expect([...container.querySelectorAll('[data-level]')].map((e) => e.getAttribute('data-steps'))).toEqual(['0', '3', '6', '6']);
    expect(lit(container, 'sounding')).toEqual(['Bass', 'Shots']);
    expect(container.querySelectorAll('[data-level="Bass"] rect[data-lit="true"]')).toHaveLength(3);
  });

  it('writes the readout in segments, from the right, a point with its digit', () => {
    const segments = (container: HTMLElement): number[] =>
      [...container.querySelectorAll('[data-digit]')].map((d) => d.querySelectorAll('polygon[data-lit="true"]').length);
    expect(segments(draw({ readout: '120.0' }))).toEqual([2, 5, 6, 6]);
    expect([...document.querySelectorAll('[data-digit] rect')].map((r) => r.getAttribute('data-lit'))).toEqual(['false', 'false', 'true', 'false']);
    cleanup();
    expect(segments(draw({ readout: '8' }))).toEqual([0, 0, 0, 7]);
    cleanup();
    // a sound number above 9999 keeps its first digit: a fifth cell, all five narrower
    expect(segments(draw({ readout: '12345' }))).toEqual([2, 5, 5, 4, 5]);
    cleanup();
    expect(segments(draw({ readout: '--' }))).toEqual([0, 0, 1, 1]);
  });

  it('never cuts a long name or a long message, and keeps the two spaces between pad and sound', () => {
    const name = 'Drums 5  471 a very long name of a sound that somebody recorded in a yard in the hills above the town, take 12, final, louder.wav';
    const message = 'Kingston Night Shift: 37 pads read, 4 synth pads with our own sounds. Patterns, scenes, pad pitch: not read';
    const lines = [name, 'Edit 3 of 6  Keys has no function yet', message, 'Fader Effect Send 90 (no sound yet)'];
    const rows = rowsOf(draw({ lines }));
    expect(words(rows.join(' '))).toBe(words(lines.join(' ')));
    expect(rows[0].startsWith('Drums 5  471 ')).toBe(true);
    // a real name stays on one row at the largest size
    expect(fitTingText(['Drums 5  5 tone 05.wav', 'Sound', 'X Level 255  Y Pitch 0  Sound again: list', 'Fader Level 255'])).toMatchObject({
      size: 11, rows: ['Drums 5  5 tone 05.wav', 'Sound', 'X Level 255  Y Pitch 0  Sound again: list', 'Fader Level 255'],
    });
    // a word longer than a row is split, not dropped
    const long = 'x'.repeat(300);
    expect(fitTingText([long]).rows.join('')).toBe(long);
  });

  it('gives screen readers the text lines and hides the drawing from them', () => {
    const container = draw({ lines: ['Bass 1  112 sub bass long.wav', 'Sound'] });
    const read = [...container.querySelectorAll('svg > text')].map((e) => e.textContent);
    expect(read).toEqual(['Bass 1  112 sub bass long.wav', 'Sound']);
    expect(container.querySelector('svg > g')!.getAttribute('aria-hidden')).toBe('true');
    expect(container.querySelectorAll('svg > g')).toHaveLength(1);
  });
});
