import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { UP_ROUGH_TING_PARAMS } from '../upRoughTingParams';

describe('Up Rough Ting controls', () => {
  it('are the same list, ranges and start values in the core and in the editor', () => {
    const header = readFileSync(resolve(__dirname, '../../../../up-rough-ting/core/ur_params.h'), 'utf8');
    const core = [...header.matchAll(/^ {2}UR_PARAM\((\w+), (\w+), (-?\d+), (-?\d+), (-?\d+)\)/gm)].map((m) => m.slice(1).join(' '));
    const editor = Object.entries(UP_ROUGH_TING_PARAMS).flatMap(([block, rows]) => rows.map((r) =>
      [block.toUpperCase(), r.key.replace(/[A-Z]/g, '_$&').toUpperCase(), r.min, r.max, r.def].join(' ')));
    expect(core).toEqual(editor);
    expect(core.length).toBeGreaterThan(0);
  });
});
