/**
 * The pattern view follows a scratch on every engine.
 *
 * Owner, 2026-12-08: wheel-scratching the pattern editor froze the view
 * instead of following the scratched play head. A scratch pauses the WASM
 * engines (libopenmpt, UADE, ...), so their reported position freezes; the
 * canvas checked that position before the scratch clock, so songs played by
 * a WASM engine never reached the scratch branch.
 */
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

describe('pattern view during a scratch', () => {
  it('reads the scratch clock before the WASM engine position', () => {
    const src = readFileSync(join(process.cwd(), 'src/components/tracker/PatternEditorCanvas.tsx'), 'utf8');
    const scratchAt = src.indexOf('if (scratchState) {');
    const wasmAt = src.indexOf('} else if (wasmPos.active) {');
    expect(scratchAt).toBeGreaterThan(0);
    expect(wasmAt).toBeGreaterThan(scratchAt);
    expect(src.slice(scratchAt - 300, scratchAt)).toContain('scratch.getScratchDisplayState(');
  });
});
