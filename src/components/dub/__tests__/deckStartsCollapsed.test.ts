import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { useDubStore } from '@stores/useDubStore';

/**
 * "it always seem to start with the dub deck expanded though it should not"
 * (2026-09-22).
 *
 * The effect that expands the deck when the bus is ARMED also ran on the
 * initial mount, where it read an already-enabled bus — which a restored
 * project and AutoDub both give you — as an arming action, and expanded the
 * deck on every boot.
 */
describe('the dub deck starts collapsed', () => {
  it('the store default is collapsed', () => {
    expect(useDubStore.getState().stripCollapsed).toBe(true);
  });

  it('the bus never moves the deck: no effect expands it, and the Bus button leaves it open', () => {
    const src = readFileSync(join(process.cwd(), 'src/components/dub/DubDeckStrip.tsx'), 'utf-8');
    // A restored project and AutoDub enable the bus after the first render; an effect on busEnabled that set the
    // collapse state expanded the deck on every boot (2026-09-22 fixed the first render only, 2026-10-15 the rest).
    expect(src).not.toMatch(/\}, \[busEnabled, setStripCollapsed\]\)/);
    expect(src).not.toContain('prevBusEnabledRef');
    // The Bus button sits in the open deck. Switching the bus off used to collapse the whole deck and
    // drop the editor out of fullscreen (owner 2026-12-17: "it still shifts"); it only switches the bus now.
    expect(src).toContain('onClick={() => setDubBusPower(!busEnabled)}');
    expect(src).not.toMatch(/setStripCollapsed\(!?busEnabled\)/);
  });
});
