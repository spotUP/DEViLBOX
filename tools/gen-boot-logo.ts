/**
 * The boot screen logo (index.html, public/logo-stacked.svg), drawn by the app's own
 * DevilboxLogo with its CSS motion inside the file (owner 2026-12-21: "the cube should grow
 * bounce in the eyes shut then open the eyes and blink etc we already have anims for that").
 * An <img> runs CSS animations held inside the SVG, so the boot screen needs no script.
 *
 * Run after a change to DevilboxLogo.tsx or DevilboxLogo.css: npx tsx tools/gen-boot-logo.ts
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { registerHooks } from 'node:module';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';

// The component imports its CSS for Vite; here the CSS goes into the SVG instead.
registerHooks({
  load: (url, context, next) => (url.endsWith('.css') ? { format: 'module', source: '', shortCircuit: true } : next(url, context)),
});
const { DevilboxLogo } = await import('../src/components/ui/DevilboxLogo');

const OUT = 'public/logo-stacked.svg';
const css = readFileSync('src/components/ui/DevilboxLogo.css', 'utf8');
const svg = renderToStaticMarkup(createElement(DevilboxLogo, { variant: 'stacked', tone: 'dark', pixel: false, drawing: 512 }));
// An <img> clips at the viewBox, so give the cube's hop (translateY -22%) and boing room above.
const TOP_ROOM = 40;
const padded = svg.replace(/viewBox="(\S+) (\S+) (\S+) (\S+)"/, (_m, x, y, w, h) =>
  `viewBox="${x} ${Number(y) - TOP_ROOM} ${w} ${(Number(h) + TOP_ROOM).toFixed(1)}"`);
if (padded === svg) throw new Error('no viewBox in DevilboxLogo output');
const out = padded.replace(/^(<svg[^>]*>)/, `$1<style>${css}</style>`);
if (out === svg) throw new Error('no <svg> root in DevilboxLogo output');
writeFileSync(OUT, out + '\n');
console.log(`[OK] ${OUT} ${out.length} bytes`);
