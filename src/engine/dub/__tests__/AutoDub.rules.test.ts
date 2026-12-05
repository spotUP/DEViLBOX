/**
 * AutoDub rule-engine tests.
 *
 * Pure coverage of `chooseMove(ctx, rng)` — the decision step that runs
 * every 250 ms tick. Deterministic via seeded RNG. No DubBus mocking
 * required because chooseMove never touches the router.
 */

import { describe, it, expect } from 'vitest';
import { readFileSync } from 'fs';
import { fileURLToPath } from 'url';
import { dirname, resolve } from 'path';
import {
  chooseMove, detectTransients, hasTransientForRole,
  channelHasNoteInWindow, computeDensityByRole, shouldSuppressAutoDubSparseDrop,
  shouldSuppressAutoDubStartupMove,
  getPhraseIntensityMult, AUTO_DUB_RULE_MOVES, gateBlacklist,
  type AutoDubTickCtx,
} from '../AutoDub';
import { seededRng as simulatorRng } from '@/lib/dub/simulator';
import { DUB_SCHOOL_WATCH_MAX_BARS } from '@/lib/dub/dubSchool';
import { getPersona } from '../AutoDubPersonas';
import type { ChannelRole } from '@/bridge/analysis/MusicAnalysis';
import type { Pattern, ChannelData, TrackerCell } from '@/types/tracker';

const AUTODUB_SRC = readFileSync(
  resolve(dirname(fileURLToPath(import.meta.url)), '../AutoDub.ts'),
  'utf8',
);

const AUTOEQ_DRIVER_SRC = readFileSync(
  resolve(dirname(fileURLToPath(import.meta.url)), '../AutoEQDriver.ts'),
  'utf8',
);

/** Deterministic linear-congruential RNG. xorshift would be nicer but this
 *  is plenty for "roll the same sequence twice in a test." */
function seededRng(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 0x100000000;
  };
}

function baseCtx(overrides: Partial<AutoDubTickCtx> = {}): AutoDubTickCtx {
  return {
    bar: 3,                // bar 3 of 4 — several rules are eligible here
    barPos: 0.0,
    isNewBar: true,
    intensity: 0.8,
    persona: getPersona('custom'),
    blacklist: new Set(),
    movesFiredThisBar: 0,
    wetFiredThisBar: 0,
    nextWetAllowedMs: -Infinity,
    moveLastFiredBar: new Map(),
    channelCount: 8,
    roles: [],
    transientChannels: [],
    // Defaults for the look-ahead / density / rename-boost fields added
    // 2026-04-21 — `null` pattern disables look-ahead, empty density map
    // disables bias, empty name array disables boost. Existing tests thus
    // exercise the Phase-1 behaviour by default.
    currentPattern: null,
    currentRow: 0,
    channelNames: [],
    densityByRole: new Map(),
    phraseIntensityMult: 1.0,
    lastGlobalFireBar: -99,
    eqSnapshot: null,
    inRiddimSection: false,
    ...overrides,
  };
}

// Strips (channelMute, riddimSection, versionDrop, masterDrop) open only in
// phrase bar 0 and tape stops only in the phrase's last bar (DUB-MOMENT-TIMING),
// so tests that want them pin barInPhrase while bar keeps the rule's bar clock.
describe('AutoDub chooseMove', () => {
  it('keeps drops on 4-channel songs; only the bus-mute tape stop stays suppressed', () => {
    expect(shouldSuppressAutoDubSparseDrop('masterDrop', 4)).toBe(false);
    expect(shouldSuppressAutoDubSparseDrop('versionDrop', 4)).toBe(false);
    expect(shouldSuppressAutoDubSparseDrop('tapeStop', 4)).toBe(true);
    expect(shouldSuppressAutoDubSparseDrop('filterDrop', 4)).toBe(false);
    expect(shouldSuppressAutoDubSparseDrop('tapeStop', 5)).toBe(false);
  });

  it('suppresses startup-disruptive moves on AutoDub bar 0', () => {
    expect(shouldSuppressAutoDubStartupMove('masterDrop', 0)).toBe(true);
    expect(shouldSuppressAutoDubStartupMove('ghostReverb', 0)).toBe(true);
    expect(shouldSuppressAutoDubStartupMove('versionDrop', 0)).toBe(true);
    expect(shouldSuppressAutoDubStartupMove('tapeStop', 0)).toBe(true);
    expect(shouldSuppressAutoDubStartupMove('subHarmonic', 0)).toBe(false);
    expect(shouldSuppressAutoDubStartupMove('masterDrop', 1)).toBe(false);
    expect(shouldSuppressAutoDubStartupMove('versionDrop', 1)).toBe(false);
  });

  it('channel-count fallback prefers active engine/tracker channels before the mixer default 16', () => {
    expect(AUTODUB_SRC).toMatch(/osc\.numChannels > 0/);
    expect(AUTODUB_SRC).toMatch(/pattern\?\.channels\?\.length/);
    expect(AUTODUB_SRC).toMatch(/activeSends/);
  });

  it('reuses a single improv ramp timer when stopping repeatedly', () => {
    // Gate AE1 moved the technical-assistive EQ driver out of the performer's
    // brain. The guarantee is unchanged — one ramp timer, cleared before a new
    // one starts — only its address is.
    expect(AUTOEQ_DRIVER_SRC).toMatch(/let _improvRampTimer/);
    expect(AUTOEQ_DRIVER_SRC).toMatch(/clearInterval\(_improvRampTimer\)/);
  });

  it('keeps the spectral driver out of the performer\'s tick', () => {
    // The brain may START and STOP it and hand it a snapshot; it must not own
    // its timers or reach into its band deltas.
    expect(AUTODUB_SRC).not.toMatch(/_improvBandDeltas/);
    expect(AUTODUB_SRC).not.toMatch(/setInterval\(improvTick/);
    expect(AUTODUB_SRC).toMatch(/startAutoEqDriver\(\)/);
    expect(AUTODUB_SRC).toMatch(/setAutoEqSnapshot\(/);
  });

  it('keeps EQ GESTURES in the brain, where the decisions are', () => {
    // eqSweep and hpfRise are moves the performer chooses, not corrections.
    expect(AUTODUB_SRC).toMatch(/adaptEQParams\(/);
    expect(AUTODUB_SRC).toMatch(/'eqSweep'/);
  });

  it('returns null when intensity is 0 (per-tick roll always fails)', () => {
    const rng = seededRng(1);
    const result = chooseMove(baseCtx({ intensity: 0 }), rng);
    expect(result).toBeNull();
  });

  it('returns null when blacklist blocks every candidate', () => {
    // Blacklist every move that has a rule at bar 3 / new bar
    const blacklist = new Set([
      'echoThrow', 'tapeStop', 'filterDrop', 'radioRiser', 'snareCrack',
      'channelMute', 'springSlam', 'echoBuildUp', 'dubSiren', 'reverseEcho',
      'backwardReverb', 'crushBass', 'tubbyScream', 'sonarPing', 'subSwell',
      'stereoDoubler', 'channelThrow', 'subHarmonic',
      'springKick', 'ghostReverb', 'ringMod', 'voltageStarve', 'eqSweep',
      'delayPresetDotted', 'delayPresetTriplet',
      // skankEchoThrow (chord rule fires at bar % 4 === 3):
      'skankEchoThrow',
    ]);
    const rng = seededRng(42);
    const result = chooseMove(baseCtx({ blacklist, intensity: 1 }), rng);
    expect(result).toBeNull();
  });

  it('respects per-bar budget cap', () => {
    // Intensity 1 → budget = 1 + 3 = 4. Already at 4 → null.
    const rng = seededRng(7);
    const result = chooseMove(
      baseCtx({ intensity: 1, movesFiredThisBar: 4 }),
      rng,
    );
    expect(result).toBeNull();
  });

  it("respects persona-specific budgetCap (Jammy caps at 1)", () => {
    const rng = seededRng(7);
    const result = chooseMove(
      baseCtx({ persona: getPersona('jammy'), movesFiredThisBar: 1 }),
      rng,
    );
    expect(result).toBeNull();
  });

  it('wet-budget: skips wet rules after a wet move already fired this bar', () => {
    // With wetFiredThisBar=1 (cap is 1), every wet rule is skipped. Only
    // dry rules (tapeStop, filterDrop, channelMute, etc.) can fire.
    // Run many rolls and assert no wet-tagged move is chosen.
    const rng = seededRng(4000);
    const wetMoves = new Set([
      'echoThrow', 'snareCrack', 'springSlam', 'echoBuildUp',
      'reverseEcho', 'backwardReverb', 'tubbyScream', 'sonarPing',
      'channelThrow',
    ]);
    let drySeen = 0;
    for (let i = 0; i < 500; i++) {
      // Use bar 7 isNewBar (both wet + dry rules eligible) with wet exhausted.
      const result = chooseMove(baseCtx({
        bar: 7, barPos: 0.0, isNewBar: true, intensity: 1,
        movesFiredThisBar: 1,
        wetFiredThisBar: 1,
      }), rng);
      if (result) {
        expect(wetMoves.has(result.moveId)).toBe(false);
        drySeen += 1;
      }
    }
    expect(drySeen).toBeGreaterThan(0);
  });

  it('never fires oscBass or crushBass (the BASS/CRUSH pads are manual-only)', () => {
    // Contract — both moves are generators that stomp on the mix (self-
    // oscillating LPF drone / 3-bit quantize saw drone). They're useful as
    // manual performance pads but catastrophic when auto-fired. Walking the
    // whole rule table with a permissive ctx and asserting no pick returns
    // either moveId locks this behaviour.
    const rng = seededRng(6000);
    const forbidden = new Set(['oscBass', 'crushBass']);
    for (let i = 0; i < 2000; i++) {
      // Vary bar/barPos to hit every rule's condition window.
      const bar = i % 16;
      const barPos = (i % 32) / 32;
      const result = chooseMove(baseCtx({
        bar, barPos, isNewBar: (i % 4) === 0,
        intensity: 1, movesFiredThisBar: 0, wetFiredThisBar: 0,
      }), rng);
      if (result) expect(forbidden.has(result.moveId)).toBe(false);
    }
  });

  it('wet flag is set on choice when a wet rule wins the roulette', () => {
    const rng = seededRng(5000);
    // intensity 1 at isNewBar bar 3 → echoThrow (wet) is most likely pick.
    for (let i = 0; i < 100; i++) {
      const result = chooseMove(baseCtx({ intensity: 1 }), rng);
      if (result?.moveId === 'echoThrow') {
        expect(result.wet).toBe(true);
        return;
      }
    }
    expect.fail('echoThrow never rolled in 100 tries — adjust seed');
  });

  it('produces a well-formed choice when conditions + budget allow', () => {
    const rng = seededRng(11);
    const result = chooseMove(baseCtx({ intensity: 1 }), rng);
    expect(result).not.toBeNull();
    expect(typeof result?.moveId).toBe('string');
    expect(Array.isArray(result?.params) ? false : typeof result?.params).toBe('object');
    expect(typeof result?.holdBars).toBe('number');
  });

  it('picks a channel only for channel-targeted moves', () => {
    // At barPos 0.45 mid-bar, springSlam (no channelRole) is the cleanest hit.
    // With channelCount > 0 and channelRole undefined → channelId must be undefined.
    const rng = seededRng(5);
    for (let i = 0; i < 50; i++) {
      const result = chooseMove(baseCtx({
        bar: 0, barPos: 0.47, isNewBar: false, intensity: 1,
      }), rng);
      if (!result) continue;
      if (result.moveId === 'springSlam') {
        expect(result.channelId).toBeUndefined();
        return;
      }
    }
    // Fallback if springSlam never rolls in 50 tries with this seed — should
    // happen with seeded RNG stability, but guard anyway.
    expect.fail('springSlam was not picked in 50 seeded rolls — adjust seed/test');
  });

  it('persona paramOverrides flow through to the choice', () => {
    // Scientist persona overrides echoThrow to throwBeats: 4. Any pick of
    // echoThrow should carry that param through chooseMove's output.
    const rng = seededRng(123);
    const persona = getPersona('scientist');
    for (let i = 0; i < 80; i++) {
      const result = chooseMove(baseCtx({ persona, intensity: 1 }), rng);
      if (result?.moveId === 'echoThrow') {
        expect(result.params.throwBeats).toBe(4);
        expect(result.params.feedbackBoost).toBe(0.25);
        return;
      }
    }
    expect.fail('echoThrow not picked for Scientist in 80 rolls — adjust seed');
  });

  it('persona weight bias shifts distribution vs Custom', () => {
    // At barPos 0, isNewBar, bar=3 → many competing rules. Tubby weights
    // echoThrow at 1.5 vs Custom's 1.0, so Tubby should fire echoThrow
    // proportionally more often when it's in competition with other rules.
    function countMove(personaId: 'custom' | 'tubby', targetId: string): number {
      const persona = getPersona(personaId);
      const rng = seededRng(2024);
      let count = 0;
      for (let i = 0; i < 500; i++) {
        const result = chooseMove(baseCtx({
          persona, intensity: 1, barPos: 0.0, isNewBar: true, bar: 3,
        }), rng);
        if (result?.moveId === targetId) count += 1;
      }
      return count;
    }
    const customCount = countMove('custom', 'echoThrow');
    const tubbyCount = countMove('tubby', 'echoThrow');
    expect(tubbyCount).toBeGreaterThan(customCount);
  });

  it('cooldown decay suppresses moves fired within the last 4 bars', () => {
    // At bar=7, isNewBar, echoThrow is eligible (bar%4===3). echoThrow has a
    // 2-bar cooldown; fired at bar 6 → decay = (7-6)/2 = 0.5 → weight halved.
    // Over many rolls with a continuous RNG, echoThrow should be picked less
    // often when the cooldown is active.
    const lastFired = new Map<string, number>();
    lastFired.set('echoThrow', 6);

    const rngA = seededRng(9000);
    const rngB = seededRng(9000);
    let withCooldown = 0;
    let withoutCooldown = 0;
    for (let i = 0; i < 500; i++) {
      const a = chooseMove(baseCtx({
        bar: 7, barPos: 0.0, isNewBar: true, intensity: 1,
        moveLastFiredBar: lastFired,
      }), rngA);
      const b = chooseMove(baseCtx({
        bar: 7, barPos: 0.0, isNewBar: true, intensity: 1,
      }), rngB);
      if (a?.moveId === 'echoThrow') withCooldown += 1;
      if (b?.moveId === 'echoThrow') withoutCooldown += 1;
    }
    expect(withoutCooldown).toBeGreaterThan(withCooldown);
  });

  it('zero channelCount nulls the channelId even for channel-targeted rules', () => {
    const rng = seededRng(99);
    for (let i = 0; i < 50; i++) {
      const result = chooseMove(baseCtx({
        channelCount: 0, intensity: 1,
      }), rng);
      if (result?.moveId === 'echoThrow' || result?.moveId === 'channelMute' || result?.moveId === 'snareCrack') {
        expect(result.channelId).toBeUndefined();
        return;
      }
    }
  });

  // masterDrop and versionDrop are allowed on 4 channels since 2026-12-05: a
  // 4-channel song never got a dub drop at all. Only the tape stop stays barred.
  it('does not auto-fire tapeStop on sparse 4-channel songs', () => {
    const rng = seededRng(4242);
    const forbidden = new Set(['tapeStop']);
    const roles: ChannelRole[] = ['percussion', 'bass', 'lead', 'chord'];
    for (let i = 0; i < 3000; i++) {
      const bar = i % 32;
      const barPos = (i % 32) / 32;
      const result = chooseMove(baseCtx({
        bar,
        barPos,
        isNewBar: (i % 4) === 0,
        intensity: 1,
        channelCount: 4,
        roles,
      }), rng);
      if (result) expect(forbidden.has(result.moveId)).toBe(false);
    }
  });

  it('does not auto-fire masterDrop or ghostReverb on the first autonomous bar', () => {
    const rng = seededRng(5150);
    const seen = new Set<string>();
    for (let i = 0; i < 4000; i++) {
      const result = chooseMove(baseCtx({
        bar: 0,
        barPos: 0.0,
        isNewBar: true,
        intensity: 1,
        phraseIntensityMult: 1.2,
        lastGlobalFireBar: -99,
      }), rng);
      if (result && (result.moveId === 'masterDrop' || result.moveId === 'ghostReverb')) {
        seen.add(result.moveId);
      }
    }
    expect(seen).toEqual(new Set());
  });

  it('still allows full-mix drop moves on larger arrangements', () => {
    const rng = seededRng(5151);
    const seen = new Set<string>();
    const roles: ChannelRole[] = ['percussion', 'bass', 'lead', 'chord', 'pad', 'arpeggio'];
    for (let i = 0; i < 6000; i++) {
      const bar = i % 32;
      const barPos = (i % 32) / 32;
      const result = chooseMove(baseCtx({
        bar,
        barPos,
        isNewBar: (i % 4) === 0,
        intensity: 1,
        channelCount: roles.length,
        roles,
      }), rng);
      if (result && (result.moveId === 'masterDrop' || result.moveId === 'versionDrop' || result.moveId === 'tapeStop')) {
        seen.add(result.moveId);
      }
    }
    expect(seen.size).toBeGreaterThan(0);
  });

  // ─── Phase 2: role-aware targeting ────────────────────────────────────────

  it('channelMute only targets bass-role channels when roles available', () => {
    // ch0=perc, ch1=bass, ch2=lead, ch3=pad, ch4=empty, ch5=bass.
    // Bar 1 of 2 → channelMute is the only rule eligible (bar%2===1).
    // channelId must be 1 or 5 — never 0/2/3/4.
    const roles: ChannelRole[] = ['percussion', 'bass', 'lead', 'pad', 'empty', 'bass'];
    const rng = seededRng(2001);
    let found = 0;
    for (let i = 0; i < 400; i++) {
      const result = chooseMove(baseCtx({
        bar: 1, barInPhrase: 0, barPos: 0.0, isNewBar: true, intensity: 1,
        channelCount: roles.length, roles,
      }), rng);
      if (result?.moveId === 'channelMute') {
        expect([1, 5]).toContain(result.channelId);
        found += 1;
      }
    }
    expect(found).toBeGreaterThan(0);
  });

  it('echoThrow only targets percussion-role channels when roles available', () => {
    const roles: ChannelRole[] = ['bass', 'percussion', 'lead', 'percussion', 'empty'];
    const rng = seededRng(2002);
    let found = 0;
    for (let i = 0; i < 400; i++) {
      const result = chooseMove(baseCtx({
        bar: 3, barPos: 0.0, isNewBar: true, intensity: 1,
        channelCount: roles.length, roles,
      }), rng);
      if (result?.moveId === 'echoThrow') {
        expect([1, 3]).toContain(result.channelId);
        found += 1;
      }
    }
    expect(found).toBeGreaterThan(0);
  });

  it('falls back to any non-empty channel when no role match (rather than silently skipping)', () => {
    // Roles list has no bass. channelMute (bass) used to be skipped
    // entirely — but then on songs without a clear bass role no bass-
    // targeted rule ever fires and the pattern editor sees zero Zxx
    // cells. New behaviour: when classification returns roles but none
    // match the rule's want, pick from ANY non-empty channel.
    const roles: ChannelRole[] = ['percussion', 'percussion', 'lead', 'empty'];
    const rng = seededRng(2003);
    let sawBassTargeted = false;
    for (let i = 0; i < 500; i++) {
      const result = chooseMove(baseCtx({
        bar: 1, barInPhrase: 0, barPos: 0.0, isNewBar: true, intensity: 1,
        channelCount: roles.length, roles,
      }), rng);
      if (result?.moveId === 'channelMute') {
        sawBassTargeted = true;
        // Must have landed on a non-empty channel (0, 1, or 2 — not 3).
        expect([0, 1, 2]).toContain(result.channelId);
      }
    }
    expect(sawBassTargeted).toBe(true);
  });

  it("'any' role skips empty channels but picks from everything else", () => {
    // Roles: ch0=empty, ch1=bass, ch2=empty, ch3=lead. channelThrow
    // (role='any') should never pick ch0 or ch2.
    const roles: ChannelRole[] = ['empty', 'bass', 'empty', 'lead'];
    const rng = seededRng(2004);
    let found = 0;
    for (let i = 0; i < 400; i++) {
      const result = chooseMove(baseCtx({
        bar: 0, barPos: 0.7, isNewBar: false, intensity: 1,
        channelCount: roles.length, roles,
      }), rng);
      if (result?.moveId === 'channelThrow') {
        expect([1, 3]).toContain(result.channelId);
        found += 1;
      }
    }
    expect(found).toBeGreaterThan(0);
  });

  it('empty roles array falls back to Phase-1 random channel pick', () => {
    // No role data → any channel 0..channelCount-1 is fair game.
    const rng = seededRng(2005);
    let sawChannel = false;
    for (let i = 0; i < 50; i++) {
      const result = chooseMove(baseCtx({
        channelCount: 4, roles: [], intensity: 1,
      }), rng);
      if (result?.moveId === 'echoThrow' && result.channelId !== undefined) {
        expect(result.channelId).toBeGreaterThanOrEqual(0);
        expect(result.channelId).toBeLessThan(4);
        sawChannel = true;
      }
    }
    expect(sawChannel).toBe(true);
  });

  // rumors riddim.mod, 2026-12-05: every skankEchoThrow fired at channel 0,
  // the drum lane, while the skank plays on channel 1.
  describe('skankEchoThrow aims at the skank lane', () => {
    const onlySkankThrow = gateBlacklist(['skankEchoThrow']);
    const skankCtx = (o: Partial<AutoDubTickCtx>) => baseCtx({
      bar: 5, barPos: 0, isNewBar: true, intensity: 1,
      blacklist: onlySkankThrow, channelCount: 4, ...o,
    });
    /** Channels the skank part's throws landed on over many rolls. */
    const throwLanes = (o: Partial<AutoDubTickCtx>): Set<number> => {
      const rng = seededRng(7001);
      const lanes = new Set<number>();
      for (let i = 0; i < 200; i++) {
        const c = chooseMove(skankCtx(o), rng);
        if (c?.moveId === 'skankEchoThrow' && c.channelId !== undefined) lanes.add(c.channelId);
      }
      return lanes;
    };
    const partsOn = (skank: number[]): AutoDubTickCtx['parts'] => ({
      channels: want => (want === 'skank' ? skank : []),
      hasNote: (want, ch) => want === 'skank' && skank.includes(ch),
      inSong: want => want === 'skank',
      pinned: () => false,
    });

    it('never throws the drum or bass lane when no channel reads as skank', () => {
      // The live miss: no skank label, no part data, and the intention points
      // at the drums. The fallback used to take any non-empty lane.
      const lanes = throwLanes({ roles: ['percussion', 'lead', 'bass', 'percussion'], intentionChannel: 0 });
      expect([...lanes]).toEqual([1]);
    });

    it('throws the channel the skank part plays on, not channel 0', () => {
      const lanes = throwLanes({ roles: ['percussion', 'skank', 'bass', 'percussion'], parts: partsOn([1]), intentionChannel: 0 });
      expect([...lanes]).toEqual([1]);
    });

    it('follows the skank when it moves to another channel', () => {
      // Channel 1 keeps its skank label, but in this position the chops play
      // on channel 2: the throw goes where the part sounds.
      const lanes = throwLanes({ roles: ['percussion', 'skank', 'bass', 'percussion'], parts: partsOn([2]), intentionChannel: 0 });
      expect([...lanes]).toEqual([2]);
    });

    // rumors riddim.mod, 2026-12-05: the owner cleared every lane but channel
    // 1 and set it to skank in the dub bus override. The classifier still
    // called channel 1 harmony and channel 0 drums. Auto Dub threw echoes at
    // channel 0 and the skank throw never fired: a ~6 % roll and a 2-bar gap
    // starved its one phrase-bar tick per four bars.
    it('a pinned skank lane throws within a few bars, never at an emptied lane', () => {
      const skankRows: Record<number, number> = {};
      for (let r = 4; r < 64; r += 8) skankRows[r] = 49;
      const pattern = makePattern([
        makeChannel('drums', 64, {}), makeChannel('skank', 64, skankRows),
        makeChannel('', 64, {}), makeChannel('', 64, {}),
      ]);
      const parts: AutoDubTickCtx['parts'] = {
        channels: want => (want === 'skank' ? [1] : []),
        hasNote: (want, ch) => want === 'skank' && ch === 1,
        inSong: want => want === 'skank',
        pinned: ch => ch === 1,
      };
      const rng = seededRng(4242);
      const picks: Array<{ bar: number; moveId: string; channelId?: number }> = [];
      let lastGlobalFireBar = -99;
      for (let bar = 1; bar <= 8; bar++) {
        for (let t = 0; t < 8; t++) {
          const c = chooseMove(baseCtx({
            bar, barPos: t / 8, isNewBar: t === 0, intensity: 0.5,
            persona: getPersona('madProfessor'), channelCount: 4,
            // Mixer override already merged: channel 1 skank, channel 0 stale.
            roles: ['percussion', 'skank', 'empty', 'empty'],
            parts, currentPattern: pattern, currentRow: t * 8,
            lastGlobalFireBar, intention: 'SPACE',
          }), rng);
          if (!c) continue;
          picks.push({ bar, moveId: c.moveId, channelId: c.channelId });
          lastGlobalFireBar = bar;
        }
      }
      const skankThrows = picks.filter(p => p.moveId === 'skankEchoThrow');
      expect(skankThrows.length).toBeGreaterThanOrEqual(2);
      expect(skankThrows[0].bar).toBeLessThanOrEqual(5);
      expect(skankThrows.every(p => p.channelId === 1)).toBe(true);
      expect(picks.filter(p => p.channelId !== undefined && p.channelId !== 1)).toEqual([]);
    });

    it('an unpinned skank lane keeps the roll gate', () => {
      const ctx = skankCtx({
        roles: ['percussion', 'skank', 'empty', 'empty'], parts: partsOn([1]),
        intensity: 0.5, blacklist: new Set(),
        // The skank drop fired last bar, so it is not owed (an owed drop skips the roll by design).
        moveLastFiredBar: new Map([['channelMute:skank', 2]]),
      });
      // A roll of 0.99 fails any rollProb; with no pin nothing may fire.
      expect(chooseMove(ctx, () => 0.99)).toBeNull();
    });
  });
});

// ─── Phase 3: transient detection ────────────────────────────────────────────

function makeQuietBuffer(): Int16Array {
  // 128-sample buffer at ~200 amplitude — below TRANSIENT_MIN_PEAK (800).
  const buf = new Int16Array(128);
  for (let i = 0; i < buf.length; i++) buf[i] = (i & 1) ? 200 : -200;
  return buf;
}

function makeLoudBuffer(amp: number = 12000): Int16Array {
  const buf = new Int16Array(128);
  for (let i = 0; i < buf.length; i++) buf[i] = (i & 1) ? amp : -amp;
  return buf;
}

describe('detectTransients', () => {
  it('does not flag the very first tick (no history to compare against)', () => {
    const rolling: number[][] = [];
    const trans = detectTransients([makeLoudBuffer()], rolling);
    expect(trans).toEqual([]);
    // History should now have the first peak recorded.
    expect(rolling[0].length).toBe(1);
  });

  it('flags a channel whose peak jumps above the rolling ratio', () => {
    const rolling: number[][] = [];
    // Prime 4 quiet ticks
    for (let i = 0; i < 4; i++) detectTransients([makeQuietBuffer()], rolling);
    // Now a loud hit
    const trans = detectTransients([makeLoudBuffer()], rolling);
    expect(trans).toEqual([0]);
  });

  it('does not flag channels below TRANSIENT_MIN_PEAK even if ratio passes', () => {
    const rolling: number[][] = [];
    // Prime with very quiet — avg = near 0 (but > 0)
    const veryQuiet = new Int16Array(128);
    for (let i = 0; i < 128; i++) veryQuiet[i] = (i & 1) ? 100 : -100;
    for (let i = 0; i < 4; i++) detectTransients([veryQuiet], rolling);
    // Quiet tick — peak 200 passes ratio vs avg 100 but < MIN_PEAK (800)
    const trans = detectTransients([makeQuietBuffer()], rolling);
    expect(trans).toEqual([]);
  });

  it('handles per-channel independence (one spike, one quiet)', () => {
    const rolling: number[][] = [];
    for (let i = 0; i < 4; i++) {
      detectTransients([makeQuietBuffer(), makeQuietBuffer()], rolling);
    }
    const trans = detectTransients([makeLoudBuffer(), makeQuietBuffer()], rolling);
    expect(trans).toEqual([0]);
  });

  it('shifts out old peaks past TRANSIENT_WINDOW (8)', () => {
    const rolling: number[][] = [];
    for (let i = 0; i < 20; i++) detectTransients([makeQuietBuffer()], rolling);
    expect(rolling[0].length).toBeLessThanOrEqual(8);
  });
});

describe('hasTransientForRole', () => {
  it('returns true when any channel with the matching role has a transient', () => {
    const ctx = {
      ...({} as AutoDubTickCtx),
      roles: ['percussion', 'bass', 'lead'] as ChannelRole[],
      transientChannels: [0],
    } as AutoDubTickCtx;
    expect(hasTransientForRole(ctx, 'percussion')).toBe(true);
    expect(hasTransientForRole(ctx, 'bass')).toBe(false);
  });

  it('returns false when no transients this tick', () => {
    const ctx = {
      ...({} as AutoDubTickCtx),
      roles: ['percussion'] as ChannelRole[],
      transientChannels: [],
    } as AutoDubTickCtx;
    expect(hasTransientForRole(ctx, 'percussion')).toBe(false);
  });

  it('returns false when roles unavailable (Phase-1 fallback)', () => {
    const ctx = {
      ...({} as AutoDubTickCtx),
      roles: [] as ChannelRole[],
      transientChannels: [0, 1],
    } as AutoDubTickCtx;
    expect(hasTransientForRole(ctx, 'percussion')).toBe(false);
  });
});

describe('transient-triggered rules', () => {
  it('echoThrow fires preferentially on a percussion transient vs bar-phase only', () => {
    // Count echoThrow fires with vs without a percussion transient present,
    // with identical bar-phase conditions (bar 3 new-bar where the bar-phase
    // rule is also eligible). Transients should boost fire frequency.
    const roles: ChannelRole[] = ['percussion', 'bass', 'lead'];
    function countWithTransient(active: boolean): number {
      const rng = seededRng(3001);
      let count = 0;
      for (let i = 0; i < 5000; i++) {
        const result = chooseMove(baseCtx({
          bar: 3, barPos: 0.0, isNewBar: true, intensity: 1,
          channelCount: 3, roles,
          transientChannels: active ? [0] : [],
        }), rng);
        if (result?.moveId === 'echoThrow') count += 1;
      }
      return count;
    }
    const withTransient = countWithTransient(true);
    const without = countWithTransient(false);
    expect(withTransient).toBeGreaterThan(without);
  });
});

// ── Look-ahead / density / rename-boost helpers (2026-04-21) ────────────────

function emptyCell(): TrackerCell {
  return { note: 0, instrument: 0, volume: 0, effTyp: 0, eff: 0, effTyp2: 0, eff2: 0 };
}
function noteCell(n: number): TrackerCell {
  return { note: n, instrument: 1, volume: 0, effTyp: 0, eff: 0, effTyp2: 0, eff2: 0 };
}
function makeChannel(name: string, length: number, notes: Record<number, number>): ChannelData {
  const rows: TrackerCell[] = Array.from({ length }, () => emptyCell());
  for (const [rowStr, note] of Object.entries(notes)) {
    const row = parseInt(rowStr, 10);
    if (row >= 0 && row < length) rows[row] = noteCell(note);
  }
  return {
    id: name, name, rows, muted: false, solo: false, collapsed: false,
    volume: 100, pan: 0, instrumentId: 1, color: null,
  };
}
function makePattern(channels: ChannelData[]): Pattern {
  return { id: 'p0', name: 'p', length: channels[0]?.rows.length ?? 64, channels };
}

describe('channelHasNoteInWindow', () => {
  it('returns false for null pattern / missing channel / out-of-range index', () => {
    expect(channelHasNoteInWindow(null, 0, 0, 16)).toBe(false);
    const p = makePattern([makeChannel('ch0', 64, { 0: 24 })]);
    expect(channelHasNoteInWindow(p, 0, 99, 16)).toBe(false);
  });
  it('returns true when any note lands inside the window', () => {
    const p = makePattern([makeChannel('ch0', 64, { 5: 24 })]);
    expect(channelHasNoteInWindow(p, 0, 0, 16)).toBe(true);
    // Exact window boundary: note at row 15 included when windowRows=16.
    const p2 = makePattern([makeChannel('ch0', 64, { 15: 24 })]);
    expect(channelHasNoteInWindow(p2, 0, 0, 16)).toBe(true);
    // Past window: note at row 16 NOT included.
    const p3 = makePattern([makeChannel('ch0', 64, { 16: 24 })]);
    expect(channelHasNoteInWindow(p3, 0, 0, 16)).toBe(false);
  });
  it('returns false for a silent window (no notes in range)', () => {
    const p = makePattern([makeChannel('ch0', 64, { 40: 24 })]);
    expect(channelHasNoteInWindow(p, 0, 0, 16)).toBe(false);
  });
});

describe('computeDensityByRole', () => {
  it('returns an empty map when pattern is null or roles empty', () => {
    expect(computeDensityByRole(null, 0, ['percussion'], 16).size).toBe(0);
    const p = makePattern([makeChannel('ch0', 64, { 0: 24 })]);
    expect(computeDensityByRole(p, 0, [], 16).size).toBe(0);
  });
  it('reports higher density for a busier role', () => {
    // Percussion fires every row; bass only twice.
    const drums = makeChannel('d', 64, Object.fromEntries(
      Array.from({ length: 16 }, (_, i) => [i, 24]),
    ));
    const bass = makeChannel('b', 64, { 0: 13, 8: 13 });
    const p = makePattern([drums, bass]);
    const d = computeDensityByRole(p, 0, ['percussion', 'bass'], 16);
    const perc = d.get('percussion') ?? 0;
    const bassDen = d.get('bass') ?? 0;
    expect(perc).toBeGreaterThan(bassDen);
    // Percussion should be nearly saturated (close to 1.0).
    expect(perc).toBeGreaterThan(0.8);
    expect(bassDen).toBeLessThan(0.3);
  });
  it('respects the look-ahead window — only notes inside range count', () => {
    const drums = makeChannel('d', 64, { 0: 24, 32: 24, 48: 24 });
    const p = makePattern([drums]);
    // Window covers rows 0..15 → sees only the row-0 note.
    const d1 = computeDensityByRole(p, 0, ['percussion'], 16);
    // Window covers rows 30..45 → sees the row-32 note.
    const d2 = computeDensityByRole(p, 30, ['percussion'], 16);
    expect(d1.get('percussion')).toBeGreaterThan(0);
    expect(d2.get('percussion')).toBeGreaterThan(0);
    // Window covers rows 16..31 → no notes in range.
    const d3 = computeDensityByRole(p, 16, ['percussion'], 16);
    expect(d3.get('percussion')).toBeCloseTo(0, 5);
  });
});

describe('chooseMove — look-ahead skips silent target channels', () => {
  it('does not fire per-channel move on a silent channel when look-ahead is possible', () => {
    // Channel 0 = percussion, silent for the next 16 rows. Channel 1 =
    // percussion, notes every 2 rows. Fire should pick ch 1, never ch 0.
    const silent = makeChannel('ch0', 64, { 60: 24 }); // note only at tail
    const busy = makeChannel('ch1', 64, Object.fromEntries(
      Array.from({ length: 8 }, (_, i) => [i * 2, 24]),
    ));
    const pattern = makePattern([silent, busy]);
    const rng = seededRng(7070);
    let pickedSilent = 0;
    let pickedBusy = 0;
    for (let i = 0; i < 200; i++) {
      const result = chooseMove(baseCtx({
        bar: 3, barPos: 0.0, isNewBar: true, intensity: 1,
        channelCount: 2, roles: ['percussion', 'percussion'],
        currentPattern: pattern, currentRow: 0,
      }), rng);
      if (result?.channelId === 0) pickedSilent += 1;
      if (result?.channelId === 1) pickedBusy += 1;
    }
    expect(pickedSilent).toBe(0);
    expect(pickedBusy).toBeGreaterThan(0);
  });
  it('falls through to Phase-1 (all candidates) when currentPattern is null', () => {
    // No pattern → look-ahead disabled → both channels eligible.
    const rng = seededRng(8080);
    let pickedSilent = 0;
    let pickedBusy = 0;
    for (let i = 0; i < 200; i++) {
      const result = chooseMove(baseCtx({
        bar: 3, barPos: 0.0, isNewBar: true, intensity: 1,
        channelCount: 2, roles: ['percussion', 'percussion'],
        currentPattern: null,
      }), rng);
      if (result?.channelId === 0) pickedSilent += 1;
      if (result?.channelId === 1) pickedBusy += 1;
    }
    expect(pickedSilent + pickedBusy).toBeGreaterThan(0);
    expect(pickedSilent).toBeGreaterThan(0); // no longer skipped
  });
});

describe('chooseMove — user-rename target boost', () => {
  it('prefers a channel with a user-edited name over an auto-named sibling', () => {
    // Two percussion channels, same look-ahead status. Channel 0 = generic
    // name "Channel 1", channel 1 = user-edited "Snare Solo". Expect
    // roughly ~60% pick rate on ch 1 (1.5 / 2.5 ≈ 0.6) vs ~40% on ch 0.
    const busy = makeChannel('busy', 64, Object.fromEntries(
      Array.from({ length: 16 }, (_, i) => [i, 24]),
    ));
    const pattern = makePattern([
      { ...busy, id: 'ch0', name: 'Channel 1' },
      { ...busy, id: 'ch1', name: 'Snare Solo' },
    ]);
    const rng = seededRng(9090);
    let pickedGeneric = 0;
    let pickedUser = 0;
    for (let i = 0; i < 300; i++) {
      const result = chooseMove(baseCtx({
        bar: 3, barPos: 0.0, isNewBar: true, intensity: 1,
        channelCount: 2, roles: ['percussion', 'percussion'],
        currentPattern: pattern, currentRow: 0,
        channelNames: ['Channel 1', 'Snare Solo'],
      }), rng);
      if (result?.channelId === 0) pickedGeneric += 1;
      if (result?.channelId === 1) pickedUser += 1;
    }
    expect(pickedUser).toBeGreaterThan(pickedGeneric);
  });
});

describe('chooseMove — density bias', () => {
  it('Scientist persona (+density) fires more during dense passages', () => {
    // Build two fixtures: one dense, one sparse. Count firings of a global
    // rule (e.g. echoBuildUp, which is Scientist's signature) across 500
    // ticks with each.
    const denseDrums = makeChannel('d', 64, Object.fromEntries(
      Array.from({ length: 16 }, (_, i) => [i, 24]),
    ));
    const sparseDrums = makeChannel('d', 64, { 0: 24, 8: 24 });
    const densePattern = makePattern([denseDrums]);
    const sparsePattern = makePattern([sparseDrums]);
    function countFires(pattern: Pattern): number {
      const rng = seededRng(1234);
      let n = 0;
      for (let i = 0; i < 500; i++) {
        // bar 2 of 4 → echoBuildUp is eligible. Scientist weights it 1.8×.
        const density = computeDensityByRole(pattern, 0, ['percussion'], 16);
        const result = chooseMove(baseCtx({
          bar: 2, barPos: 0.0, isNewBar: true, intensity: 0.8,
          persona: getPersona('scientist'),
          channelCount: 1, roles: ['percussion'],
          currentPattern: pattern, currentRow: 0,
          densityByRole: density,
        }), rng);
        if (result?.moveId === 'echoBuildUp') n += 1;
      }
      return n;
    }
    const denseFires = countFires(densePattern);
    const sparseFires = countFires(sparsePattern);
    // Density bias of +0.5 scales rule weight ~1-1.75× for dense vs
    // ~0.25-1× for sparse. Allow a small margin for rule competition.
    expect(denseFires).toBeGreaterThan(sparseFires);
  });
  it('Jammy persona (-density) fires more during sparse passages', () => {
    const denseDrums = makeChannel('d', 64, Object.fromEntries(
      Array.from({ length: 16 }, (_, i) => [i, 24]),
    ));
    const sparseDrums = makeChannel('d', 64, { 0: 24, 8: 24 });
    const bass = makeChannel('b', 64, {});
    const lead = makeChannel('l', 64, {});
    const chord = makeChannel('c', 64, {});
    const pad = makeChannel('p', 64, {});
    const densePattern = makePattern([denseDrums, bass, lead, chord, pad]);
    const sparsePattern = makePattern([sparseDrums, bass, lead, chord, pad]);
    const roles: ChannelRole[] = ['percussion', 'bass', 'lead', 'chord', 'pad'];
    function countFires(pattern: Pattern): number {
      const rng = seededRng(2222);
      let n = 0;
      for (let i = 0; i < 500; i++) {
        // bar 8 of 8 → tapeStop eligible; Jammy's signature move. Use a
        // 5-channel arrangement so sparse-song drop suppression does not
        // mask the persona's negative density bias.
        const density = computeDensityByRole(pattern, 0, roles, 16);
        const result = chooseMove(baseCtx({
          bar: 7, barInPhrase: 15, barPos: 0.0, isNewBar: true, intensity: 0.8,
          persona: getPersona('jammy'),
          channelCount: roles.length, roles,
          currentPattern: pattern, currentRow: 0,
          densityByRole: density,
        }), rng);
        if (result?.moveId === 'tapeStop') n += 1;
      }
      return n;
    }
    const denseFires = countFires(densePattern);
    const sparseFires = countFires(sparsePattern);
    expect(sparseFires).toBeGreaterThan(denseFires);
  });
  it('neutral persona (densityBias=0) is unaffected by density', () => {
    // Tubby has no densityBias — dense vs sparse should produce similar
    // fire counts (allow ±20% variance for RNG).
    const denseDrums = makeChannel('d', 64, Object.fromEntries(
      Array.from({ length: 16 }, (_, i) => [i, 24]),
    ));
    const sparseDrums = makeChannel('d', 64, { 0: 24, 8: 24 });
    const densePattern = makePattern([denseDrums]);
    const sparsePattern = makePattern([sparseDrums]);
    function countFires(pattern: Pattern): number {
      const rng = seededRng(333);
      let n = 0;
      for (let i = 0; i < 300; i++) {
        const density = computeDensityByRole(pattern, 0, ['percussion'], 16);
        const result = chooseMove(baseCtx({
          bar: 3, barPos: 0.0, isNewBar: true, intensity: 0.8,
          persona: getPersona('tubby'),
          channelCount: 1, roles: ['percussion'],
          currentPattern: pattern, currentRow: 0,
          densityByRole: density,
        }), rng);
        if (result?.moveId === 'echoThrow') n += 1;
      }
      return n;
    }
    const denseFires = countFires(densePattern);
    const sparseFires = countFires(sparsePattern);
    const ratio = denseFires > sparseFires
      ? sparseFires / Math.max(1, denseFires)
      : denseFires / Math.max(1, sparseFires);
    expect(ratio).toBeGreaterThan(0.6); // within ~40% of each other
  });
});

// Regression: role-targeted moves (channelMute / echoThrow / snareCrack)
// were silently blocked when the look-ahead pattern was the sparse intro
// (pattern 0 in libopenmpt MOD songs). getCurrentPatternBundle() used
// transport.currentPatternIndex which libopenmpt never updates → always
// pattern 0 → channelHasNoteInWindow returned false → every role-targeted
// rule was skipped. Fix: use the richest pattern (max total notes) for the
// look-ahead so MOD songs with sparse intros still fire role-targeted moves.
describe('role-targeted rules — sparse vs rich look-ahead pattern', () => {
  const bassOnlyAtTail = makeChannel('bass', 64, { 60: 36 }); // note at row 60, outside 16-row window
  const bassActive     = makeChannel('bass', 64, Object.fromEntries(
    Array.from({ length: 32 }, (_, i) => [i * 2, 36]),
  ));

  function countChannelMute(pattern: Pattern, nTrials = 400): number {
    const rng = seededRng(7777);
    let n = 0;
    for (let i = 0; i < nTrials; i++) {
      const result = chooseMove(baseCtx({
        bar: 1, barInPhrase: 0, barPos: 0.0, isNewBar: true, intensity: 1.0,
        persona: getPersona('tubby'),
        channelCount: 1,
        roles: ['bass' as ChannelRole],
        currentPattern: pattern,
        currentRow: 0,
        densityByRole: new Map([['bass', 0.5]] as [ChannelRole, number][]),
      }), rng);
      if (result?.moveId === 'channelMute') n++;
    }
    return n;
  }

  it('channelMute fires when look-ahead pattern has active bass notes', () => {
    const richPat = makePattern([bassActive]);
    expect(countChannelMute(richPat)).toBeGreaterThan(5);
  });

  it('channelMute is blocked when look-ahead window has no notes (sparse intro)', () => {
    const sparsePat = makePattern([bassOnlyAtTail]);
    expect(countChannelMute(sparsePat)).toBe(0);
  });

  it('the song channel identity uses the richest pattern — regression guard', () => {
    // The fix ensures that when multiple patterns exist, the richest one
    // is used for look-ahead, not pattern 0 (which libopenmpt leaves stale).
    // This is a source-level contract check: the implementation must select
    // the pattern with the max note count.
    const src = require('fs').readFileSync(
      require('path').join(__dirname, '../songChannelIdentity.ts'),
      'utf8',
    ) as string;
    // Moved out of AutoDub so the moves read the same identity (2026-10-02).
    expect(src).toContain('richestTotal');
    expect(src).toContain('richestPattern');
    expect(src).not.toContain('patterns[transport.currentPatternIndex');
  });
});

// ── Gate E: intention gates the rule engine ────────────────────────────────

describe('chooseMove — intention decides before the move', () => {
  it('only offers moves that can express the intention', () => {
    // SPACE is about taking something away. Over many rolls, nothing that
    // only adds (snareCrack, springKick, echoBuildUp) may be chosen.
    const chosen = new Set<string>();
    for (let seed = 1; seed <= 200; seed++) {
      const result = chooseMove(
        baseCtx({ intensity: 1, intention: 'SPACE', roles: [], barInPhrase: 0 }),
        seededRng(seed),
      );
      if (result) chosen.add(result.moveId);
    }
    expect(chosen.size).toBeGreaterThan(0);
    for (const moveId of chosen) {
      expect(['ghostReverb', 'sonarPing', 'channelMute', 'riddimSection']).toContain(moveId);
    }
  });

  it('offers accent moves for ACCENT and not for SPACE', () => {
    const accents = new Set<string>();
    for (let seed = 1; seed <= 200; seed++) {
      const result = chooseMove(baseCtx({ intensity: 1, intention: 'ACCENT' }), seededRng(seed));
      if (result) accents.add(result.moveId);
    }
    expect(accents.size).toBeGreaterThan(0);
    expect([...accents].some(id => ['echoThrow', 'snareCrack', 'springKick', 'channelThrow'].includes(id)))
      .toBe(true);
    expect(accents.has('ghostReverb')).toBe(false);
  });

  it('leaves the pre-Gate-E behaviour untouched when no intention is given', () => {
    const withoutIntention = chooseMove(baseCtx({ intensity: 1 }), seededRng(7));
    expect(withoutIntention).not.toBeNull();
  });

  it('aims a role-targeted move at the channel the intention named', () => {
    const roles: ChannelRole[] = ['percussion', 'bass', 'percussion', 'lead'];
    let sawNamedChannel = false;
    for (let seed = 1; seed <= 100; seed++) {
      const result = chooseMove(
        baseCtx({ intensity: 1, intention: 'ACCENT', roles, intentionChannel: 2 }),
        seededRng(seed),
      );
      if (result?.channelId !== undefined) {
        // Percussion-targeted rules must land on 2, never on the other
        // percussion channel (0), because the intention named 2.
        if (roles[result.channelId] === 'percussion') {
          expect(result.channelId).toBe(2);
          sawNamedChannel = true;
        }
      }
    }
    expect(sawNamedChannel).toBe(true);
  });

  it('ignores an intention channel a rule\'s own role filter rejects', () => {
    const roles: ChannelRole[] = ['percussion', 'bass', 'pad', 'lead'];
    for (let seed = 1; seed <= 100; seed++) {
      const result = chooseMove(
        baseCtx({ intensity: 1, intention: 'ACCENT', roles, intentionChannel: 2 }),
        seededRng(seed),
      );
      // Channel 2 is a pad; a percussion rule must not be pointed at it.
      if (result?.channelId === 2) {
        expect(roles[2]).not.toBe('percussion');
      }
    }
  });
});

// ── Gate G: energy accounting gates layering ───────────────────────────────

describe('chooseMove — energy accounting', () => {
  it('skips moves the energy ledger refuses', () => {
    const refused = new Set<string>();
    const result = chooseMove(
      baseCtx({
        intensity: 1,
        admitsMove: (moveId: string) => {
          // Refuse every throw; anything else is fine.
          if (moveId.toLowerCase().includes('throw')) { refused.add(moveId); return false; }
          return true;
        },
      }),
      seededRng(3),
    );
    if (result) expect(result.moveId.toLowerCase()).not.toContain('throw');
  });

  it('fires nothing when the ledger refuses everything', () => {
    for (let seed = 1; seed <= 50; seed++) {
      const result = chooseMove(
        baseCtx({ intensity: 1, admitsMove: () => false }),
        seededRng(seed),
      );
      expect(result).toBeNull();
    }
  });

  it('leaves the pre-Gate-G behaviour untouched when no ledger is supplied', () => {
    expect(chooseMove(baseCtx({ intensity: 1 }), seededRng(11))).not.toBeNull();
  });
});

// ── Gate L2: phrase arcs follow the clock, not bar % 16 ────────────────────

describe('getPhraseIntensityMult — normalized phrase position', () => {
  it('takes a 0..1 position through the phrase', () => {
    const start = getPhraseIntensityMult(0, 'standard');
    const middle = getPhraseIntensityMult(0.5, 'standard');
    const end = getPhraseIntensityMult(0.99, 'standard');
    expect(middle).toBeGreaterThan(start);
    expect(middle).toBeGreaterThan(end);
  });

  it('keeps each persona arc its own shape', () => {
    // Flat stays flat; inverted starts high and falls.
    expect(getPhraseIntensityMult(0.1, 'flat')).toBeCloseTo(getPhraseIntensityMult(0.9, 'flat'), 6);
    expect(getPhraseIntensityMult(0.05, 'inverted'))
      .toBeGreaterThan(getPhraseIntensityMult(0.95, 'inverted'));
  });

  it('still accepts a legacy bar index rather than pinning the arc at its start', () => {
    // 8 of 16 bars is halfway through the phrase — same as 0.5.
    expect(getPhraseIntensityMult(8, 'standard')).toBeCloseTo(
      getPhraseIntensityMult(0.5, 'standard'), 6,
    );
  });

  it('survives nonsense input', () => {
    expect(Number.isFinite(getPhraseIntensityMult(NaN, 'standard'))).toBe(true);
    expect(Number.isFinite(getPhraseIntensityMult(-5, 'sharp'))).toBe(true);
  });

  // Floors are each arc's documented end value (getPhraseIntensityMult in AutoDub.ts).
  it('never falls below its floor anywhere in the phrase', () => {
    const floors = { standard: 0.30, sharp: 0.20, flat: 1.00, inverted: 0.10, slow: 0.20 } as const;
    for (const [arc, floor] of Object.entries(floors)) {
      for (let i = 0; i <= 1000; i++) {
        const m = getPhraseIntensityMult(i / 1000, arc as keyof typeof floors);
        expect(m, `${arc} at ${i / 1000}`).toBeGreaterThanOrEqual(floor - 1e-9);
        expect(m, `${arc} at ${i / 1000}`).toBeLessThanOrEqual(1.2 + 1e-9);
      }
    }
    // Jammy's fall starts at 1.0 right after the opening burst, not below it.
    expect(getPhraseIntensityMult(0.1, 'inverted')).toBeCloseTo(1.0, 6);
    expect(getPhraseIntensityMult(1, 'inverted')).toBeCloseTo(0.1, 6);
  });

  // Jammy is "one move every 3+ bars" (AutoDubPersonas.ts jammy.minBarsBetweenFires)
  // at his peak, and "falls silent" at the phrase end (arc floor 0.10). At the
  // floor, intensity 0.5, the measured density mult 0.85 and the 250 ms tick at
  // 125 BPM, 3 bars hold only ~0.3 expected roll passes, so the honest bound is
  // N = 5 bars: every 5-bar window of the phrase expects at least one pass.
  // Before the arc fix the worst window held ~0.80 (arc ran to 0); now ~1.29.
  it('lets jammy at intensity 0.5 pass the roll at least once per 5 bars anywhere in the phrase', () => {
    const ticksPerBar = (60 / 125) * 4 / 0.25;
    const phraseTicks = 16 * ticksPerBar;
    const window = Math.round(5 * ticksPerBar);
    let worst = Infinity;
    for (let start = 0; start + window <= phraseTicks; start++) {
      let expected = 0;
      for (let i = start; i < start + window; i++) {
        expected += 0.5 * 0.3 * 0.85 * getPhraseIntensityMult(i / phraseTicks, 'inverted');
      }
      worst = Math.min(worst, expected);
    }
    expect(worst).toBeGreaterThanOrEqual(1);
  });
});

describe('chooseMove — reject reporting', () => {
  it('names the roll gate with its deciding values when the roll fails', () => {
    const seen: Array<{ gate: string; detail: Record<string, number | string> }> = [];
    const choice = chooseMove(baseCtx({ onReject: (gate, detail) => seen.push({ gate, detail }) }), () => 0.999);
    expect(choice).toBeNull();
    expect(seen).toHaveLength(1);
    expect(seen[0].gate).toBe('roll');
    expect(seen[0].detail.roll).toBe(0.999);
    expect(typeof seen[0].detail.rollProb).toBe('number');
  });

  it('counts per-rule skips under noEligibleRule when every rule is blacklisted', () => {
    const seen: Array<{ gate: string; detail: Record<string, number | string> }> = [];
    const blacklist = new Set(AUTO_DUB_RULE_MOVES);
    const choice = chooseMove(baseCtx({ blacklist, onReject: (gate, detail) => seen.push({ gate, detail }) }), () => 0);
    expect(choice).toBeNull();
    expect(seen.map((r) => r.gate)).toEqual(['noEligibleRule']);
    expect(Number(seen[0].detail.blacklist)).toBeGreaterThan(0);
  });

  it('reports nothing when a move is chosen', () => {
    const seen: string[] = [];
    const choice = chooseMove(baseCtx({ onReject: (gate) => seen.push(gate) }), () => 0);
    expect(choice).not.toBeNull();
    expect(seen).toEqual([]);
  });
});

describe('roll pass waits for a rule slot (Dub School Watch)', () => {
  // A lesson gate leaves bar-slot moves only: Jammy's subHarmonic fits one tick
  // in four bars (isNewBar, bar % 4 === 0). The roll used to be thrown away on
  // every tick between slots, so a Watch at intensity 0.5 had ~48% odds of no
  // move at all in 16 bars. A passed roll now stays armed until a rule fits.
  it('fires the lesson move at least once in every watched phrase, every seed', () => {
    const ticksPerBar = 8;
    for (let seed = 1; seed <= 20; seed++) {
      const rng = simulatorRng(seed);
      let rollArmed = false;
      let lastGlobalFireBar = -99;
      let fires = 0;
      for (let bar = 0; bar < DUB_SCHOOL_WATCH_MAX_BARS; bar++) {
        let movesFiredThisBar = 0;
        for (let t = 0; t < ticksPerBar; t++) {
          const choice = chooseMove({
            bar, barPos: t / ticksPerBar, isNewBar: t === 0, intensity: 0.5,
            persona: getPersona('jammy'), blacklist: gateBlacklist(['subHarmonic']),
            intention: 'BUILD',
            movesFiredThisBar, wetFiredThisBar: 0, nextWetAllowedMs: -Infinity,
            moveLastFiredBar: new Map(), channelCount: 8, roles: [], transientChannels: [],
            currentPattern: null, currentRow: 0, channelNames: [], densityByRole: new Map(),
            phraseIntensityMult: getPhraseIntensityMult((bar + t / ticksPerBar) / 16, 'inverted'),
            lastGlobalFireBar, eqSnapshot: null, inRiddimSection: false,
            rollArmed,
            onReject: gate => { if (gate === 'noEligibleRule') rollArmed = true; },
          }, rng);
          if (!choice) continue;
          expect(choice.moveId).toBe('subHarmonic');
          rollArmed = false;
          movesFiredThisBar++;
          lastGlobalFireBar = bar;
          fires++;
        }
      }
      expect(fires, `seed ${seed}`).toBeGreaterThan(0);
    }
  });
});
