/**
 * 2026-12-25: WasmParamEditorWrapper posts setInstrumentParam with `instrument`, but the Music Assembler and Art of Noise
 * worklets read only `inst`, so an edit of any instrument changed the first one.
 */
import { describe, it, expect } from 'vitest';
import { globSync, readFileSync } from 'node:fs';

/** Worklets whose edit names the parameter by text, as the wrapper posts it. */
const WORKLETS = globSync('public/*/*.worklet.js').map((f) => {
  const start = readFileSync(f, 'utf8').split("case 'setInstrumentParam'")[1] ?? '';
  return { f, body: start.split(/\bcase '/)[0] };
}).filter(({ body }) => /data\.param\b/.test(body) && /data\.inst\b/.test(body));

describe('an instrument edit reaches the instrument that is edited', () => {
  it('finds the worklets', () => expect(WORKLETS.map((w) => w.f)).toEqual(expect.arrayContaining(['public/ma/Ma.worklet.js', 'public/artofnoise/ArtOfNoise.worklet.js'])));
  it.each(WORKLETS)('$f', ({ body }) => expect(body).toMatch(/data\.instrument\b/));
});
