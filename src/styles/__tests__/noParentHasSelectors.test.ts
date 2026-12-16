import { readFileSync, readdirSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

// A `:has()` whose subject is any element ("X :has(> child)") makes Blink recalculate the style of
// the whole tracker view on every child-list mutation: measured 70 ms per song-time tick (once a
// second) on a DUB-1 song, which froze the smooth pattern scroll. Mark the host in markup instead.
describe('look stylesheets: no :has() with a universal subject', () => {
  const dir = 'src/styles';
  const sheets = readdirSync(dir).filter((f) => f.endsWith('.css'));

  it('has no descendant-combinator or leading :has()', () => {
    const hits: string[] = [];
    for (const file of sheets) {
      const css = readFileSync(`${dir}/${file}`, 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
      for (const m of css.matchAll(/:has\(/g)) {
        const at = m.index;
        // Innermost open "(" before this :has(), to learn which pseudo-class holds it.
        let depth = 0;
        let open = at - 1;
        for (; open >= 0 && css[open] !== '{' && css[open] !== '}'; open--) {
          if (css[open] === ')') depth++;
          else if (css[open] === '(' && depth-- === 0) break;
        }
        const insideNot = css[open] === '(' && css.slice(open - 4, open) === ':not';
        // Universal subject: nothing but a combinator, comma or "(" stands before :has().
        const universal = at === 0 || /[\s>+~,(]/.test(css[at - 1]);
        if (universal && !insideNot) hits.push(`${file}: ${css.slice(at, at + 60)}`);
      }
    }
    expect(hits).toEqual([]);
  });

  it('marks the hosts the look rules target in markup', () => {
    expect(readFileSync('src/components/tracker/TrackerView.tsx', 'utf8')).toContain('data-order-host=');
    expect(readFileSync('src/components/arrangement/PatternOrderSidebar.tsx', 'utf8')).toContain('data-order-rows');
    expect(readFileSync('src/components/transport/DJPitchSlider.tsx', 'utf8')).toContain('data-ui="pitch-handle-box"');
    expect(readFileSync('src/styles/device-look.css', 'utf8')).toContain('[data-format-device] [data-order-host] {');
  });
});
