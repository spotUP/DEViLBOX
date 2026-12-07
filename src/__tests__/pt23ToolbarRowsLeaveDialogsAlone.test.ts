/**
 * Under the ProTracker 2.3 look the load song dialog sat at the top of the window (owner
 * 2026-12-07). The dialogs of the FT2 toolbar are its direct children, and the rule holding
 * the toolbar rows to 26px also held the dialog's `fixed inset-0` overlay to 26px: the
 * overlay centred the dialog on y = 13 in place of the middle of the window.
 */
import { readFileSync } from 'node:fs';
import { describe, it, expect } from 'vitest';

const css = readFileSync('src/styles/pt23-look.css', 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');

describe('ProTracker 2.3 toolbar row height', () => {
  it('never sizes a fixed overlay that is a direct child of the toolbar', () => {
    const sized = [...css.matchAll(/([^{}]+)\{([^}]*)\}/g)]
      .filter(([, , body]) => /(^|[;\s])(min-)?height\s*:/.test(body))
      .flatMap(([, selectors]) => selectors.split(',').map((s) => s.trim()))
      .filter((s) => /\.ft2-toolbar\s*>\s*\S+$/.test(s));
    expect(sized.length).toBeGreaterThan(0); // the row rule still exists
    for (const s of sized) expect(s).toMatch(/:not\(\.fixed\)$/);
  });
});
