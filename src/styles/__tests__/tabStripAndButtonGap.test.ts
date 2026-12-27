import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const look = readFileSync('src/styles/card-look.css', 'utf8');
const ruleAt = (start: string) => {
  const at = look.indexOf(start);
  return at < 0 ? '' : look.slice(at, look.indexOf('}', at));
};

describe('pixel looks: tab strip box and bare text buttons', () => {
  it('draws one bevel on a tab strip: the tabs carry it, the box around them draws none', () => {
    // the box the rule must reach, and the tabs that keep their border
    const strip = readFileSync('src/components/ui/TabStrip.tsx', 'utf8');
    expect(strip).toMatch(/role="tablist"[^>]*className=\{`[^`]*\bborder border-dark-borderLight\b/);
    const rule = ruleAt('[data-format-treatments~="bevel"][data-format-treatments~="pixelGrid"] [role="tablist"][class~="border"] {');
    expect(rule).toContain('border-width: 0');
    expect(rule).toContain('box-shadow: none');
    // looks without a bevel keep the box
    expect(look).not.toMatch(/^\[data-format-treatments~="pixelGrid"\] [^{]*\[role="tablist"\]/m);
  });

  it('gives a text button with no padding of its own a side gap, so "LUFS" does not touch its border', () => {
    const rule = ruleAt(':where([data-format-treatments~="pixelGrid"] body) button:where(');
    expect(rule).toContain('padding-left: 4px;');
    expect(rule).toContain('padding-right: 4px;');
    // any class or inline padding must still win, icon buttons and fixed-width boxes stay as they are
    expect(rule).not.toContain('!important');
    expect(rule).toContain(':has(svg)');
    expect(rule).toContain('[class*=" w-"]:not([class~="w-full"])');
    // the button of the shot really has no padding class
    const bar = readFileSync('src/components/layout/StatusBar.tsx', 'utf8');
    const lufs = bar.slice(bar.lastIndexOf('<button', bar.indexOf('>LUFS<')), bar.indexOf('>LUFS<'));
    expect(lufs).not.toMatch(/\bp[xlr]?-\d/);
  });
});
