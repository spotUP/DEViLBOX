/**
 * Phone, 30 December 2026: the five tabs of Help stood in one row of 74 px each and their names ran over each other
 * ("Man Keyb Standard Chip effects Tutori"). The phone's dialog rule (index.css) gives a button whose only element is
 * an icon a minimum width of 44 px; CSS cannot see the text beside the icon, so these tabs lost their automatic
 * minimum and never wrapped. Each tab now has a minimum of its own.
 * 1 January 2027: wrapped, the row took three lines of an upright phone; it is one scrolling row now.
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

describe('Help on a phone', () => {
  const source = readFileSync(join(__dirname, '..', 'HelpModal.tsx'), 'utf8');
  const nav = source.slice(source.indexOf('{/* Tab Navigation'), source.indexOf('{/* Content */}'));

  // Owner 2027-01-01 (option B of the question picture): one row that scrolls, not three wrapped lines.
  it('the tab row is one row that scrolls sideways', () => {
    const row = nav.match(/<div ref=\{tabRow\} data-help-tabs className="([^"]*)"/)?.[1] ?? '';
    expect(row).toMatch(/\boverflow-x-auto\b/);
    expect(row).not.toMatch(/\bflex-wrap\b/);
  });

  it('the chosen tab is marked, and brought into view when the dialog opens and when it changes', () => {
    expect(nav.match(/aria-pressed=\{h\.activeTab === '[a-z-]+'\}/g)).toHaveLength(5);
    expect(source).toMatch(/tabRow\.current\?\.querySelector\('\[aria-pressed="true"\]'\)\?\.scrollIntoView\?\.\(\{ block: 'nearest', inline: 'nearest' \}\);\s*\}, \[chosenTab, isOpen\]\);/);
  });

  it('every tab keeps at least the width of its name', () => {
    const tabs = [...nav.matchAll(/<button[\s\S]*?className=\{`([\s\S]*?)`\}/g)].map((m) => m[1]);
    expect(tabs).toHaveLength(5);
    for (const classes of tabs) {
      expect(classes).toMatch(/\bmin-w-fit\b/);
      // and is not squeezed or broken into two lines in the scrolling row
      expect(classes).toMatch(/\bshrink-0\b/);
      expect(classes).toMatch(/\bwhitespace-nowrap\b/);
    }
  });
});
