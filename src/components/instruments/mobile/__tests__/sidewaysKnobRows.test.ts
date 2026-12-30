/**
 * A phone held sideways lays a row of knobs out six to a row (index.css, data-sideways-sections). The rule took
 * every div whose children are knobs, also a grid cell that holds ONE knob: Vital's cell became a six-column grid
 * of its own inside its 70 px, the knob stood in the first column and lay 9 px over the list at its left
 * ("Oversampling" over Volume, the oscillator's "None" over Spectral Morph, "Mono" over Filter Spread).
 * A row is two knobs or more. happy-dom has no layout, so the rule's selector is held here; the overlap itself was
 * measured in a browser (0 controls overlap on the seven tabs of Vital, sideways and upright).
 */
import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

const css = readFileSync(join(process.cwd(), 'src/index.css'), 'utf-8');
const rule = /(\[data-sideways-sections\] div:has\([^{]*?)\s*\{\s*display: grid !important;\s*grid-template-columns: repeat\(6, minmax\(0, 1fr\)\);/.exec(css);

describe('the six-to-a-row rule of a phone held sideways', () => {
  it('is there', () => expect(rule).not.toBeNull());

  it('takes a row of knobs, and not a cell that holds one knob: it asks for a second knob beside the first', () => {
    // happy-dom does not work out a sibling inside :has(), so the selector is held as text.
    expect(rule![1]).toBe('[data-sideways-sections] div:has(> .knob-container ~ .knob-container):not(:has(> :not(.knob-container, .toggle-container)))');
  });

  it('centres the knobs of such a row with the same selector', () => {
    expect(css).toContain(`${rule![1]} > * { justify-self: center; }`);
  });
});
