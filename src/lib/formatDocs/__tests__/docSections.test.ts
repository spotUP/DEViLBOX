import { describe, it, expect } from 'vitest';
import { docSections } from '../convert';

describe('docSections', () => {
  it('finds underlined and markdown headings', () => {
    const t = 'Intro\n\n1. General\n----------\ntext\n\n# Pattern\nmore\n';
    expect(docSections(t).map((s) => s.title)).toEqual(['1. General', 'Pattern']);
  });
  it('returns nothing for a doc with fewer than two headings', () => {
    expect(docSections('One\n---\ntext\n')).toEqual([]);
  });
  it('ignores table rules and fenced code', () => {
    expect(docSections('a | b\n-----\n1 | 2\n\n```\n# x\n# y\n```\n')).toEqual([]);
  });
  it('finds ALL-CAPS headings between blank lines, needs three', () => {
    const t = 'x\n\nSEQUENCER\n\ntext\n\nPATTERN EDITOR\n\ntext\n\nDISK MENU\n\ntext\n';
    expect(docSections(t).map((s) => s.title)).toEqual(['SEQUENCER', 'PATTERN EDITOR', 'DISK MENU']);
    expect(docSections('x\n\nSEQUENCER\n\ntext\n\nPATTERN EDITOR\n\ntext\n')).toEqual([]);
  });
  it('finds numbered headings but not TOC lines, steps or tab tables', () => {
    const t = '3.1 Vibrato\n3.2 Tremolo\n\n3.1 Vibrato\n\ntext\n\n3.2 Tremolo\n\ntext\n\n2.  Then you write the 00\n\n6\tNot used\n\n';
    const s = docSections(t);
    expect(s.map((x) => x.line)).toEqual([3, 7]);
    expect(s[0].level).toBe(2);
  });
  it('uses dotted-leader TOC entries to find the headings later on', () => {
    const t = 'Contents\nIntroduction ........ 3\nThe Editor ........ 9\n\n\nIntroduction\n\nbla\n\nThe Editor\n\nbla\n\nIntroduction to nothing\n';
    expect(docSections(t).map((s) => s.title)).toEqual(['Introduction', 'The Editor']);
  });
});
