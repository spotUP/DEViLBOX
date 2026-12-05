/**
 * Regression test for `setChainOrder` self-oscillation guard.
 *
 * Dub-mixer-desk handoff (2026-04-20) flagged: toggling the reverb↔delay
 * order at runtime briefly left BOTH routings (`echo→spring` AND
 * `spring→echo`) live for one audio quantum. With high echo feedback +
 * high spring Q that window was enough to spark audible self-oscillation.
 *
 * First fix: ramp `return_.gain`, `input.gain`, and `feedback.gain` to 0
 * around a deferred splice. That quiesce was itself a ~45 ms hole in the wet
 * mix on every Perry persona switch (2026-12-05). Now every order-dependent
 * edge has its own gate: old gates close on a cos curve while the new order's
 * open on a sin curve, return and input stay open, and only feedback is held
 * at 0 for the crossfade (both echo<->spring edges are half open mid-fade).
 * Source-contract test locks the invariant — happy-dom can't simulate
 * Web Audio graph state.
 */

import { describe, it, expect } from 'vitest';
import { readFileSync } from 'fs';
import { resolve, dirname } from 'path';
import { fileURLToPath } from 'url';

const DUBBUS_SRC = resolve(dirname(fileURLToPath(import.meta.url)), '../DubBus.ts');

describe('DubBus.setChainOrder — self-oscillation guard', () => {
  const src = readFileSync(DUBBUS_SRC, 'utf8');
  // Extract everything from setChainOrder to the next method at same indentation
  const startIdx = src.indexOf('setChainOrder(order:');
  const endMarker = src.indexOf('\n\n  /**', startIdx + 10);
  const body = startIdx >= 0 && endMarker >= 0 ? src.slice(startIdx, endMarker) : '';

  it('has a findable setChainOrder method body', () => {
    expect(body.length).toBeGreaterThan(100);
  });

  it('never ramps return_ or input to 0 (no gap in the wet mix)', () => {
    expect(body).not.toMatch(/return_\.gain/);
    expect(body).not.toMatch(/input\.gain/);
  });

  it('crossfades: old gates fade out on a curve, the new order fades in', () => {
    expect(body).toMatch(/const leaving = \[\.\.\.this\._coreGates\]/);
    expect(body).toMatch(/setValueCurveAtTime\(CHAIN_FADE_OUT/);
    expect(body).toMatch(/this\._applyCoreRouting\(order, CHAIN_FADE_IN\)/);
    expect(body).not.toMatch(/_disconnectCoreRouting/);
  });

  it('holds feedback at 0 through the crossfade, then restores the held gain', () => {
    expect(body).toMatch(/fb\.setValueAtTime\(0, now \+ CHAIN_XFADE_SEC\)/);
    expect(body).toMatch(/fb\.linearRampToValueAtTime\(priorFeedbackGain/);
  });

  it('drops the old gates after the fade', () => {
    expect(body).toMatch(/setTimeout\(/);
    expect(body).toMatch(/this\._dropGate\(e\)/);
  });

  it('has a race guard via routing version token', () => {
    expect(body).toMatch(/_routingVersion/);
  });

  it('documents WHY the guard exists', () => {
    expect(src).toMatch(/self-oscillation|feedback|mute|splice|quantum/i);
  });
});

describe('DubBus chain order — single source of truth', () => {
  const src = readFileSync(DUBBUS_SRC, 'utf8');

  it('uses _applyCoreRouting for all topology wiring', () => {
    // Constructor, setChainOrder, and _swapEchoEngine should all use _applyCoreRouting
    const calls = src.match(/_applyCoreRouting\(/g) ?? [];
    expect(calls.length).toBeGreaterThanOrEqual(3);
  });

  it('uses _disconnectCoreRouting before full rebuilds', () => {
    // The echo engine swap rebuilds; setChainOrder crossfades gates instead.
    const calls = src.match(/_disconnectCoreRouting\(/g) ?? [];
    expect(calls.length).toBeGreaterThanOrEqual(2);
  });

  it('does NOT use the old setReverseChainOrder method', () => {
    expect(src).not.toMatch(/setReverseChainOrder/);
  });
});
