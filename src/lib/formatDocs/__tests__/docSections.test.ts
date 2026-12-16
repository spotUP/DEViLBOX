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
});
