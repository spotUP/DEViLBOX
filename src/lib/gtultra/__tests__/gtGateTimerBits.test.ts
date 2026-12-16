/**
 * Regression: the sound designer's "Hard Restart" and "Gate Off Before Note" toggles must use
 * the gate timer bits the player core reads. They were swapped ($40 shown as hard restart).
 * Cross-checked against the core source, so a mismatch with gplay.c fails here.
 */
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { GT_GATETIMER_NO_GATEOFF, GT_GATETIMER_NO_HARDRESTART } from '../GTVisualMapping';

const GPLAY = readFileSync(resolve(__dirname, '../../../../gtultra-wasm/src/gplay.c'), 'utf8');

describe('GoatTracker gate timer bits', () => {
  it('match the player core: outer bit skips the gate off, inner bit skips the hard restart ADSR write', () => {
    // if (!(gatetimer & A)) { ...gate = 0xfe...; if (!(gatetimer & B)) { ...sidreg = adparam >> 8 (hard restart) } }
    const re = /!\(instr\[[^\]]+\]\.gatetimer & (0x[0-9a-f]+)\)\)\s*\{[\s\S]{0,80}?gate = 0xfe;[\s\S]{0,80}?!\(instr\[[^\]]+\]\.gatetimer & (0x[0-9a-f]+)\)\)[\s\S]{0,200}?adparam >> 8/g;
    const hits = [...GPLAY.matchAll(re)];
    expect(hits.length).toBe(2); // initnote (jam) and the pattern note path
    for (const [, gateOff, hardRestart] of hits) {
      expect(Number(gateOff)).toBe(GT_GATETIMER_NO_GATEOFF);
      expect(Number(hardRestart)).toBe(GT_GATETIMER_NO_HARDRESTART);
    }
  });
});
