/**
 * Regression: AutoDub stopped firing moves after the song restarted.
 *
 * The bar clock follows the transport row, so a restart at row 53-60 drops
 * it from e.g. bar 20 back to bar 3. The move gates compared the new bar to
 * the bar of the last fire (`bar - lastGlobalFireBar`, per-move cooldown),
 * went negative, and kept every move shut while rides (whose gate is cleared
 * on stop) carried on. Reported 2026-11-28 on a reggae MOD.
 */

import { describe, it, expect } from 'vitest';
import { readFileSync } from 'fs';
import { fileURLToPath } from 'url';
import { dirname, resolve } from 'path';
import { chooseMove, rebaseAutoDubBarHistory, type AutoDubTickCtx } from '../AutoDub';
import { getPersona } from '../AutoDubPersonas';

function seededRng(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 0x100000000;
  };
}

function ctx(overrides: Partial<AutoDubTickCtx>): AutoDubTickCtx {
  return {
    bar: 3, barPos: 0, isNewBar: true, intensity: 1,
    persona: getPersona('custom'), blacklist: new Set(),
    movesFiredThisBar: 0, wetFiredThisBar: 0, nextWetAllowedMs: -Infinity,
    moveLastFiredBar: new Map(), channelCount: 4, roles: [], transientChannels: [],
    currentPattern: null, currentRow: 0, channelNames: [], densityByRole: new Map(),
    phraseIntensityMult: 1, lastGlobalFireBar: -99, eqSnapshot: null, inRiddimSection: false,
    ...overrides,
  };
}

/** How many of `ticks` seeded ticks pick a move. */
function fires(c: () => AutoDubTickCtx, ticks = 400): number {
  const rng = seededRng(7);
  let n = 0;
  for (let i = 0; i < ticks; i++) if (chooseMove(c(), rng)) n++;
  return n;
}

describe('AutoDub after a transport restart', () => {
  const firedAt = 20;
  const history = () => new Map([['backwardReverb', firedAt - 1], ['skankEchoThrow', firedAt]]);

  it('without a rebase the stale fire bar holds every move shut (the stall)', () => {
    expect(fires(() => ctx({ bar: 3, lastGlobalFireBar: firedAt, moveLastFiredBar: history() }))).toBe(0);
  });

  it('rebased history lets moves fire again once the spacing has been played', () => {
    // Restart: clock went from bar 21 back to bar 3, then 4 bars play.
    const map = history();
    const { lastGlobalFireBar } = rebaseAutoDubBarHistory(map, firedAt, 21, 3);
    expect(lastGlobalFireBar).toBe(2);
    expect(map.get('skankEchoThrow')).toBe(2);
    expect(fires(() => ctx({ bar: 7, lastGlobalFireBar, moveLastFiredBar: new Map(map) }))).toBeGreaterThan(0);
  });

  it('keeps the breathing gap right after the restart', () => {
    const map = history();
    const { lastGlobalFireBar } = rebaseAutoDubBarHistory(map, firedAt, firedAt, 3);
    // Fired on the very bar the restart left: zero bars played since.
    expect(lastGlobalFireBar).toBe(3);
    expect(fires(() => ctx({ bar: 3, lastGlobalFireBar, moveLastFiredBar: new Map(map) }))).toBe(0);
  });

  it('a forward move of the clock leaves history untouched', () => {
    const map = history();
    expect(rebaseAutoDubBarHistory(map, firedAt, 21, 30).lastGlobalFireBar).toBe(firedAt);
    expect(map.get('skankEchoThrow')).toBe(firedAt);
  });

  it('the tick rebases on a backward bar jump', () => {
    const src = readFileSync(resolve(dirname(fileURLToPath(import.meta.url)), '../AutoDub.ts'), 'utf8');
    const tick = src.slice(src.indexOf('function tickImpl'), src.indexOf('const isNewBar = bar !== _lastBar'));
    expect(tick).toMatch(/bar < _lastBar[\s\S]*rebaseAutoDubBarHistory\(_moveLastFiredBar, _lastGlobalFireBar/);
  });
});
