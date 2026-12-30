/**
 * Phone tour fault F20: "HELP & DOCUMENTATION" in 24 px bold capitals over two lines, "GROOVE & SWING SETTINGS" and the
 * crate's "FILE BROWSER" in spaced bold capitals. The typography rule of CLAUDE.md: no `uppercase`, no `tracking-*`, no
 * weight above `font-medium`, sentence case, a heading no larger than `text-sm`.
 */
import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

const source = (path: string) => readFileSync(join(process.cwd(), 'src', path), 'utf-8');
/** Every heading element of a source file: its class and what is written in it. */
const headings = (text: string) => [...text.matchAll(/<h[2-4] className="([^"]*)"[^>]*>\s*([^<]*)/g)].map((m) => ({ cls: m[1], text: m[2].trim() }));

describe.each([
  ['components/help/HelpModal.tsx', 5],
  ['components/dialogs/GrooveSettingsModal.tsx', 5],
])('%s', (path, atLeast) => {
  const text = source(path);
  it('has no capitals by class, no letter spacing and nothing bolder than medium', () => {
    expect(text).not.toMatch(/\buppercase\b|\btracking-|font-bold|font-semibold|\w\.toUpperCase\(\)\}/);
  });
  it('writes its headings in sentence case, at 14 px or less', () => {
    const all = headings(text);
    expect(all.length).toBeGreaterThanOrEqual(atLeast);
    for (const h of all) {
      expect(h.cls, h.text).not.toMatch(/text-(lg|xl|2xl|3xl)/);
      // Two words in capitals in a row is a heading that shouts; one may be a name (MPC).
      expect(h.text, h.text).not.toMatch(/\b[A-Z]{2,}\b[ &:]+\b[A-Z]{2,}\b/);
    }
  });
});

it('the crate names its file list in the size and weight of a section title', () => {
  const crate = headings(source('components/dj/DJFileBrowser.tsx')).find((h) => h.text === 'File Browser');
  expect(crate?.cls).toMatch(/text-\[11px\]/);
  expect(crate?.cls).toMatch(/font-medium/);
  expect(crate?.cls).not.toMatch(/uppercase|tracking-|font-bold|font-mono/);
});
