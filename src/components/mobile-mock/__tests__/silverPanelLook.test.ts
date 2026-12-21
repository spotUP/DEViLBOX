import { describe, expect, it } from 'vitest';
import { silverCaseLayoutCss, silverPanelCss } from '../silverPanelLook';

/** Every selector of every rule in a CSS string (comments dropped, lists split at top-level commas). */
function selectors(css: string): string[] {
  const out: string[] = [];
  for (const rule of css.replace(/\/\*[\s\S]*?\*\//g, '').split('}')) {
    const head = rule.split('{')[0].trim();
    if (!head) continue;
    let depth = 0;
    let from = 0;
    for (let i = 0; i <= head.length; i++) {
      const ch = head[i];
      if (ch === '(') depth++;
      else if (ch === ')') depth--;
      else if (ch === undefined || (ch === ',' && depth === 0)) {
        out.push(head.slice(from, i).trim());
        from = i + 1;
      }
    }
  }
  return out;
}

describe('silver panel edges', () => {
  for (const night of [false, true]) {
    const light = night ? 'night' : 'day';
    const css = silverPanelCss(night);

    it(`${light}: every rule is scoped to the silver look`, () => {
      const all = selectors(css);
      expect(all.length).toBeGreaterThan(10);
      for (const selector of all) expect(selector.startsWith('html[data-silver-look] ')).toBe(true);
    });

    const properties = (sheet: string): Set<string> => new Set([...sheet.matchAll(/[{;]\s*([a-z-]+)\s*:/g)].map((m) => m[1]));
    const layout = silverCaseLayoutCss(night);

    it(`${light}: the edge rules only paint edges, so no layout moves and nothing costly runs`, () => {
      expect(css.endsWith(layout)).toBe(true);
      for (const property of properties(css.slice(0, -layout.length))) expect(property).toMatch(/^(box-shadow|background-color|border(-(top|bottom|left|right))?-color|border(-(top|bottom)-(left|right))?-radius)$/);
    });

    it(`${light}: a synth editor section is raised although its line colour is an inline style`, () => {
      const rule = css.split('\n').find((l) => l.includes('.synth-controls-flow,.tb303-knob-panel) :is(.rounded') && !l.includes('.overflow-hidden{'));
      expect(rule).toMatch(/border-color:[^;]+!important;border-radius:4px!important;box-shadow:[^;]+!important;/);
    });

    it(`${light}: a token-bordered plate in a synth editor gets the same lower side as a section, a nested one does not`, () => {
      const lowerSide = (rule: string | undefined): string | undefined => /0 4px 0 1px #[0-9a-f]+/.exec(rule ?? '')?.[0];
      const plate = css.split('\n').find((l) => l.includes('.border:is([class*="border-dark-border"]') && l.includes(':not(:is(.rounded,.rounded-md,.rounded-lg).border'));
      const section = css.split('\n').find((l) => l.includes(':is(.border,.backdrop-blur-sm)') && !l.includes('.overflow-hidden{'));
      expect(plate).toMatch(/^html\[data-silver-look\] :is\(\.synth-editor-container,\.synth-controls-flow,\.tb303-knob-panel\) /);
      expect(plate).toContain('border-radius:4px');
      expect(lowerSide(plate)).toBeDefined();
      expect(lowerSide(plate)).toBe(lowerSide(section));
      expect(plate).toContain(' *,.db303-editor *,');
    });

    it(`${light}: a section has a lit lip${night ? ', lamp spill from both sides and a glow, so it stands out of the black' : ''}`, () => {
      const section = css.split('\n').find((l) => l.includes(':is(.border,.backdrop-blur-sm)') && !l.includes('.overflow-hidden{')) ?? '';
      expect(section).toMatch(/box-shadow:inset 1px 1px 0 /);
      if (night) {
        expect(section).toMatch(/inset 16px 0 16px -12px rgb\(var\(--hwl-wash-rgb\)/);
        expect(section).toMatch(/inset -16px 0 16px -12px rgb\(var\(--hwl-fill-rgb\)/);
        expect(section).toMatch(/0 0 8px 1px rgb\(var\(--hwl-wash-rgb\)/);
      }
    });

    it(`${light}: the case layout only adds gaps, corners, the desk and edges`, () => {
      for (const property of properties(layout)) expect(property).toMatch(/^(box-shadow|background(-color)?|border-color|border(-(top|bottom)-(left|right))?-radius|margin(-(right|bottom))?|padding(-bottom)?|overflow)$/);
      expect(layout).not.toMatch(/filter|position|width|height|transform/);
      for (const area of ['[data-navbar]', '[data-tracker-case]', '[data-tracker-editor]', '[data-status-bar]', '[data-dj-view]']) expect(layout).toContain(area);
    });

    it(`${light}: controls, tabs and the LCD windows are left out`, () => {
      expect(css).toContain(':not(button,input,textarea,select,canvas');
      expect(css).toContain('[data-pattern-editor]');
    });
  }

  it('day and night are different sheets, and only night uses the lamp wash', () => {
    expect(silverPanelCss(true)).not.toBe(silverPanelCss(false));
    expect(silverPanelCss(true)).toContain('--hwl-wash-rgb');
    expect(silverPanelCss(false)).not.toContain('--hwl-');
  });
});
