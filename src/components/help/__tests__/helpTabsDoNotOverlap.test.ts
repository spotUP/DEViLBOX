/**
 * Phone, 30 December 2026: the five tabs of Help stood in one row of 74 px each and their names ran over each other
 * ("Man Keyb Standard Chip effects Tutori"). The phone's dialog rule (index.css) gives a button whose only element is
 * an icon a minimum width of 44 px; CSS cannot see the text beside the icon, so these tabs lost their automatic
 * minimum and never wrapped. Each tab now has a minimum of its own.
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

describe('Help on a phone', () => {
  const source = readFileSync(join(__dirname, '..', 'HelpModal.tsx'), 'utf8');
  const nav = source.slice(source.indexOf('{/* Tab Navigation'), source.indexOf('{/* Content */}'));

  it('the tab row wraps', () => {
    expect(nav).toMatch(/className="[^"]*\bflex flex-wrap\b/);
  });

  it('every tab keeps at least the width of its name', () => {
    const tabs = [...nav.matchAll(/<button[\s\S]*?className=\{`([\s\S]*?)`\}/g)].map((m) => m[1]);
    expect(tabs).toHaveLength(5);
    for (const classes of tabs) expect(classes).toMatch(/\bmin-w-fit\b/);
  });
});
