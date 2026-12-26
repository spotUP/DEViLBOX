import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';

it('a synth panel taller than its window scrolls instead of hiding its lower knobs', () => {
  const rules = [...readFileSync('src/index.css', 'utf8').matchAll(/^\.synth-editor-container \{([^}]*)\}/gm)];
  expect(rules).toHaveLength(1);
  expect(rules[0][1]).toMatch(/overflow-y:\s*auto/);
  expect(rules[0][1]).not.toMatch(/overflow:\s*hidden/);
});

it('the body of every synth editor scrolls, so no editor cuts off its lower controls', () => {
  const source = readFileSync('src/components/instruments/editors/SynthTypeDispatcher.tsx', 'utf8');
  const bodies = [...source.matchAll(/className=(?:"|\{`)(synth-editor-content[^"`]*)/g)].map((m) => m[1]);
  expect(bodies.length).toBeGreaterThan(50);
  expect(bodies.filter((classes) => !/\boverflow-y-auto\b/.test(classes))).toEqual([]);
});

it('the Web Audio Module panel grows with its content instead of clipping it to the window', () => {
  const source = readFileSync('src/components/instruments/controls/WAMControls.tsx', 'utf8');
  const root = source.match(/\n {2}return \(\n {4}<div className="([^"]*)"/)?.[1];
  expect(root).toContain('min-h-full');
  expect(root).not.toMatch(/overflow-hidden|(^| )h-full/);
});

it('a column flow takes its own height, so no column leaves the window sideways, and its header stays on top', () => {
  const css = readFileSync('src/index.css', 'utf8');
  const flow = String.raw`\.synth-editor-content:not\(\.synth-editor-content--no-columns\):not\(:has\(\[class\*="column-span:all"\]\)\)`;
  // Fixed height + columns = extra columns to the right of the window (CZ-101 plain view: 37 of 38 controls).
  expect(css).toMatch(new RegExp(`^${flow} \\{\\s*flex:\\s*1 0 auto;\\s*\\}`, 'm'));
  // A lone wrapper must break across the columns, or the second column stays empty (Dubplate, Monique).
  expect(css).toMatch(new RegExp(`^${flow} > :only-child \\{\\s*break-inside:\\s*auto;\\s*\\}`, 'm'));
  const header = css.match(/^\.synth-editor-container > \.synth-editor-header \{([^}]*)\}/m)?.[1];
  expect(header).toMatch(/position:\s*sticky/);
  expect(header).toMatch(/top:\s*0/);
});

it('a column flow of controls is never capped or shrunk in height, so its columns stay inside the window (Sonix)', () => {
  const css = readFileSync('src/index.css', 'utf8');
  // Once in the @media fallback, once in the @container rule, once for touch columns.
  expect(css.match(/\.synth-controls-flow \{\s*max-height:\s*none !important;\s*flex-shrink:\s*0;\s*\}/g)).toHaveLength(3);
});
