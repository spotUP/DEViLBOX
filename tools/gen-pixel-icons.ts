/**
 * Pixel versions of the lucide icons DEViLBOX renders, for the ProTracker 2.3 look
 * (owner 2026-12-07: "create pixeled versions of our icons that fit the protracker theme,
 * dont overdo it just pixel the icons we use in devilbox").
 *
 * Output: src/styles/pt23-icons.css. One rule per icon under PIXEL_ICON_GATE (the ProTracker 2.3
 * look, and since 2026-12-13 the pixel-grid looks of the C64 and Amiga editors): the lucide <svg> hides its strokes and shows a 16x16
 * one-bit SVG as a mask filled with currentColor. There is no icon wrapper in the app
 * (268 direct lucide imports), and every lucide icon carries a `lucide-<name>` class, so
 * the class is the one swap point: no call site changes, dynamic lookups are covered too.
 *
 * Each icon is the lucide drawing sampled on a 16x16 grid (rsvg-convert + magick), shifted by
 * up to half a cell so its strokes fall on whole cells. A hand-drawn replacement goes in
 * tools/pixel-icons/<lucide-name>.txt: 16 lines of 16 characters, `#` = ink.
 *
 * Run: npx tsx tools/gen-pixel-icons.ts [review-dir]   (review-dir gets icons.txt + preview.html)
 */
import { execFileSync } from 'node:child_process';
import { existsSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { createElement, type ComponentType } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import * as Lucide from 'lucide-react';

export const PIXEL_ICON_GRID = 16;
export const PIXEL_ICON_CSS = 'src/styles/pt23-icons.css';
/** ProTracker 2.3 (`panelBevel`) and the pixel-grid looks (`pixelGrid`: C64 and Amiga editors, sized to 16 screen pixels in card-look.css). */
export const PIXEL_ICON_GATE = ':is([data-format-treatments~="panelBevel"],[data-format-treatments~="pixelGrid"])';
const OVERRIDES = 'tools/pixel-icons';

const lucide = Lucide as unknown as Record<string, unknown>;
const NOT_ICONS = new Set(['Icon', 'icons', 'createLucideIcon']);
const isIcon = (name: string): boolean =>
  !NOT_ICONS.has(name) && typeof lucide[name] === 'object' && lucide[name] !== null && '$$typeof' in (lucide[name] as object);

/**
 * Every lucide export name the app can render, sorted: named imports (an `X as Y` counts as X),
 * members read off a namespace import, and `icon: 'Name'` strings (the synth tables, looked
 * up by name through the namespace import).
 */
export function usedLucideIcons(root = 'src'): string[] {
  const names = new Set<string>();
  for (const file of readdirSync(root, { recursive: true, encoding: 'utf8' })) {
    if (!/\.tsx?$/.test(file) || file.endsWith('.d.ts')) continue;
    const text = readFileSync(join(root, file), 'utf8');
    for (const m of text.matchAll(/\bicon:\s*'([A-Z][A-Za-z0-9]*)'/g)) names.add(m[1]);
    if (!text.includes('lucide-react')) continue;
    for (const m of text.matchAll(/import\s+(?:type\s+)?\{([^}]*)\}\s*from\s*['"]lucide-react['"]/g)) {
      for (const part of m[1].split(',')) names.add(part.trim().replace(/^type\s+/, '').split(/\s+as\s+/)[0]);
    }
    for (const m of text.matchAll(/import\s+\*\s+as\s+(\w+)\s+from\s*['"]lucide-react['"]/g)) {
      for (const use of text.matchAll(new RegExp(`\\b${m[1]}\\.(\\w+)`, 'g'))) names.add(use[1]);
    }
  }
  return [...names].filter(isIcon).sort();
}

/** The icon as lucide renders it; `cssClass` is the `lucide-<name>` class its <svg> carries. */
export function lucideMarkup(name: string): { svg: string; cssClass: string } {
  const svg = renderToStaticMarkup(createElement(lucide[name] as ComponentType));
  const classes = /class="([^"]*)"/.exec(svg)?.[1].split(' ') ?? [];
  return { svg, cssClass: classes[classes.length - 1] };
}

const SUB = 8; // samples per cell and axis
const PAD = SUB; // one cell of margin so the drawing can shift half a cell either way
const SIDE = PIXEL_ICON_GRID * SUB + 2 * PAD;

/** Lucide drawing -> 16 rows of 16 booleans. */
function rasterise(svg: string): boolean[][] {
  const margin = (24 / PIXEL_ICON_GRID) * (PAD / SUB);
  const padded = svg.replace('viewBox="0 0 24 24"', `viewBox="${-margin} ${-margin} ${24 + 2 * margin} ${24 + 2 * margin}"`);
  const png = execFileSync('rsvg-convert', ['-w', String(SIDE), '-h', String(SIDE)], { input: padded });
  const alpha = execFileSync('magick', ['png:-', '-alpha', 'extract', '-depth', '8', 'gray:-'], { input: png });
  const sum = (x0: number, y0: number, w: number, h: number): number => {
    let s = 0;
    for (let y = Math.max(0, y0); y < Math.min(SIDE, y0 + h); y++) for (let x = Math.max(0, x0); x < Math.min(SIDE, x0 + w); x++) s += alpha[y * SIDE + x];
    return s / 255;
  };
  const total = sum(0, 0, SIDE, SIDE);
  const cells = (ox: number, oy: number): number[][] =>
    Array.from({ length: PIXEL_ICON_GRID }, (_, y) => Array.from({ length: PIXEL_ICON_GRID }, (_, x) => sum(ox + x * SUB, oy + y * SUB, SUB, SUB) / (SUB * SUB)));
  // Best shift: cells far from half covered (strokes on whole cells), nothing pushed off the grid.
  let best: number[][] = [];
  let bestScore = -Infinity;
  const shifts = [0, -1, 1, -2, 2, -3, 3, -4]; // nearest first, so a tie keeps the drawing in place
  for (const dy of shifts) for (const dx of shifts) {
    const c = cells(PAD + dx, PAD + dy);
    const inside = c.flat().reduce((a, v) => a + v, 0);
    const score = c.flat().reduce((a, v) => a + Math.abs(v - 0.5), 0) - 8 * (total / (SUB * SUB) - inside);
    if (score > bestScore + 1e-6) { bestScore = score; best = c; }
  }
  return best.map((row) => row.map((v) => v >= 0.5));
}

function override(cssClass: string): boolean[][] | null {
  const file = join(OVERRIDES, `${cssClass.replace(/^lucide-/, '')}.txt`);
  if (!existsSync(file)) return null;
  const rows = readFileSync(file, 'utf8').split('\n').filter((l) => l.length > 0);
  if (rows.length !== PIXEL_ICON_GRID || rows.some((r) => r.length !== PIXEL_ICON_GRID)) throw new Error(`${file}: need ${PIXEL_ICON_GRID} rows of ${PIXEL_ICON_GRID}`);
  return rows.map((r) => [...r].map((ch) => ch === '#'));
}

/** One rectangle per horizontal run of ink. */
function pathOf(bits: boolean[][]): string {
  let d = '';
  bits.forEach((row, y) => {
    for (let x = 0; x < row.length; x++) {
      if (!row[x]) continue;
      let n = 1;
      while (row[x + n]) n++;
      d += `M${x} ${y}h${n}v1h-${n}z`;
      x += n;
    }
  });
  return d;
}

export function pixelSvg(d: string, attrs = ''): string {
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${PIXEL_ICON_GRID} ${PIXEL_ICON_GRID}" shape-rendering="crispEdges" fill="currentColor"${attrs}><path d="${d}"/></svg>`;
}

function main(reviewDir?: string): void {
  const names = usedLucideIcons();
  const byClass = new Map<string, { names: string[]; svg: string; d: string }>();
  for (const name of names) {
    const { svg, cssClass } = lucideMarkup(name);
    const seen = byClass.get(cssClass);
    if (seen) { seen.names.push(name); continue; } // an alias export of the same drawing
    byClass.set(cssClass, { names: [name], svg, d: pathOf(override(cssClass) ?? rasterise(svg)) });
  }
  const empty = [...byClass].filter(([, v]) => !v.d).map(([k]) => k);
  if (empty.length) throw new Error(`no ink: ${empty.join(', ')}`);

  const classes = [...byClass.keys()];
  const all = `${PIXEL_ICON_GATE} svg.lucide:is(${classes.map((c) => `.${c}`).join(',')})`;
  const css = [
    '/* GENERATED by tools/gen-pixel-icons.ts: do not edit. ProTracker 2.3 and pixel-grid looks: the lucide icons',
    `   the app renders, redrawn on a ${PIXEL_ICON_GRID}x${PIXEL_ICON_GRID} pixel grid. Hand-drawn replacements: tools/pixel-icons/<name>.txt. */`,
    ...classes.map((c) => `${PIXEL_ICON_GATE} svg.${c}{--pixel-icon:url("data:image/svg+xml,${pixelSvg(byClass.get(c)!.d).replace(/"/g, "'").replace(/</g, '%3C').replace(/>/g, '%3E').replace(/#/g, '%23')}")}`),
    `${all}{background-color:currentColor;-webkit-mask:var(--pixel-icon) center/100% 100% no-repeat;mask:var(--pixel-icon) center/100% 100% no-repeat}`,
    `${all}>*{display:none}`,
    '',
  ].join('\n');
  writeFileSync(PIXEL_ICON_CSS, css);
  console.log(`${names.length} icon names, ${classes.length} drawings -> ${PIXEL_ICON_CSS} (${css.length} bytes)`);

  if (!reviewDir) return;
  writeFileSync(join(reviewDir, 'icons.txt'), names.join('\n') + '\n');
  const cell = ([c, v]: [string, { names: string[]; svg: string; d: string }]): string =>
    `<figure>${v.svg}${pixelSvg(v.d, ' width="16" height="16"')}${pixelSvg(v.d, ' width="32" height="32"')}<figcaption>${v.names.join(' / ')}<br>${c}</figcaption></figure>`;
  writeFileSync(join(reviewDir, 'preview.html'), `<!doctype html><meta charset="utf-8"><title>DEViLBOX pixel icons (ProTracker 2.3 look)</title>
<style>body{background:#888;color:#000;font:12px sans-serif;margin:16px}main{display:grid;grid-template-columns:repeat(auto-fill,minmax(150px,1fr));gap:8px}
figure{margin:0;padding:8px;border:1px solid #555}figure svg{margin-right:8px;vertical-align:middle}figcaption{margin-top:6px}</style>
<h1>DEViLBOX pixel icons, ${PIXEL_ICON_GRID}x${PIXEL_ICON_GRID}: ${classes.length} drawings for ${names.length} lucide names</h1>
<p>Each box: lucide original (24px), pixel version at 16px and at 32px, the lucide export names, the CSS class.</p>
<main>${[...byClass].map(cell).join('\n')}</main>`);
}

if (process.argv[1]?.endsWith('gen-pixel-icons.ts')) main(process.argv[2]);
