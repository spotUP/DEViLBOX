import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';

it('a synth panel taller than its window scrolls instead of hiding its lower knobs', () => {
  const rules = [...readFileSync('src/index.css', 'utf8').matchAll(/^\.synth-editor-container \{([^}]*)\}/gm)];
  expect(rules).toHaveLength(1);
  expect(rules[0][1]).toMatch(/overflow-y:\s*auto/);
  expect(rules[0][1]).not.toMatch(/overflow:\s*hidden/);
});
