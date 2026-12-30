/**
 * Phone, upright, 30 December 2026: the AI Assistant is a panel over the full height of the screen with a z-index
 * below the bar of the views, so its message field and "Send" lay under that bar (measured: Send at y 628 of 660,
 * the bar from 608). The panel now ends where the bar begins, by the rule the dialogs use.
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

const SRC = join(__dirname, '..', '..', '..');

describe('the AI Assistant on a phone held upright', () => {
  it('the full-height panel carries the class that keeps it above the bar', () => {
    const panel = readFileSync(join(SRC, 'components', 'ai', 'AIPanel.tsx'), 'utf8');
    const fixed = /'([^']*\bfixed right-0 top-0 bottom-0[^']*)'/.exec(panel)?.[1] ?? '';
    expect(fixed.split(' ')).toContain('above-bottom-bar');
  });

  it('the stylesheet ends that class at the top of the bar, only while the bar is shown', () => {
    const css = readFileSync(join(SRC, 'index.css'), 'utf8');
    const at = css.indexOf('html[data-bottom-bar] .above-bottom-bar {');
    expect(at).toBeGreaterThan(-1);
    expect(css.slice(at, css.indexOf('}', at))).toMatch(/bottom:\s*calc\(var\(--mobile-tab-bar-height\) \+ env\(safe-area-inset-bottom, 0px\)\)/);
  });
});
