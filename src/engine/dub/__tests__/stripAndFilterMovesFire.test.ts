/**
 * Owner report 2026-12-05: Auto Dub never dropped the mix to bass and drums and
 * never swept a filter. Cause: the planner chooses DROP at the phrase seam and
 * BUILD late in the phrase, but the strip/filter rules carried fixed bar clocks
 * (bar % 16 === 4, bar % 8 === 7 ...) that almost never agreed with those
 * windows, so every DROP/BUILD tick fell to noEligibleRule.
 *
 * This runs the real planner (simulatePerformance) over a riddim, then hands
 * each planner fire point to the real chooser, the way the live tick does.
 */
import { describe, it, expect } from 'vitest';
import { chooseMove, getPhraseIntensityMult, type AutoDubTickCtx } from '../AutoDub';
import { AUTO_DUB_PERSONAS, getPersona } from '../AutoDubPersonas';
import type { AutoDubPersonaId } from '@/stores/useDubStore';
import { simulatePerformance, seededRng, type SimulationProject } from '@/lib/dub/simulator';
import { buildMusicalChannelProfile } from '@/lib/dub/musicalChannelProfile';
import type { ChannelRole } from '@/bridge/analysis/MusicAnalysis';

const STRIP = new Set(['channelMute', 'riddimSection', 'versionDrop', 'masterDrop']);
const FILTER = new Set(['filterDrop', 'hpfRise', 'eqSweep', 'combSweep']);
const ROLES: ChannelRole[] = ['percussion', 'percussion', 'bass', 'skank', 'chord', 'lead', 'pad', 'percussion'];
const BARS = 64;

function riddim(bars = BARS): SimulationProject {
  const rowsPerBar = 16;
  const lanes: { row: number }[][] = [[], [], [], []];
  for (let bar = 0; bar < bars; bar++) {
    const base = bar * rowsPerBar;
    lanes[0].push({ row: base }, { row: base + 8 });
    lanes[1].push({ row: base + 4 }, { row: base + 12 });
    lanes[2].push({ row: base + 2 }, { row: base + 10 });
    lanes[3].push({ row: base + 6 }, { row: base + 14 });
  }
  return {
    bpm: 140,
    ticksPerRow: 6,
    sources: lanes.map((onsets, channel) => ({ channel, onsets })),
    channelProfiles: new Map([
      [0, buildMusicalChannelProfile({ channel: 0 }, { instrumentFamily: 'drums', musicalFunction: 'groove', rhythmicRole: 'downbeat' })],
      [1, buildMusicalChannelProfile({ channel: 1 }, { instrumentFamily: 'drums', rhythmicRole: 'backbeat' })],
      [2, buildMusicalChannelProfile({ channel: 2 }, { instrumentFamily: 'bass', musicalFunction: 'foundation', register: 'sub' })],
      [3, buildMusicalChannelProfile({ channel: 3 }, { instrumentFamily: 'guitar', musicalFunction: 'harmony', rhythmicRole: 'offbeat' })],
    ]),
  };
}

interface Fire { bar: number; moveId: string; echoOut: boolean }

/** The real planner (simulator) feeding the real chooseMove; every fire, in order. */
function performFires(personaId: AutoDubPersonaId, seed: number, intensity: number, roles: ChannelRole[], bars = BARS): Fire[] {
  const persona = getPersona(personaId);
  const sim = simulatePerformance(riddim(bars), { persona: personaId, seed, bars });
  const rng = seededRng(seed + 1000);
  const moveLastFiredBar = new Map<string, number>();
  const fires: Fire[] = [];
  let riddimUntilBar = -1;
  let lastGlobalFireBar = -99;
  let rollArmed = false;
  let bar = -1;
  let movesFiredThisBar = 0;
  let wetFiredThisBar = 0;

  for (const e of sim.entries) {
    if (e.fired === null) continue; // the planner chose not to fire
    if (e.bar !== bar) { bar = e.bar; movesFiredThisBar = 0; wetFiredThisBar = 0; }
    const ctx: AutoDubTickCtx = {
      bar: e.bar,
      barPos: e.positionInBar,
      isNewBar: e.positionInBar === 0,
      intensity,
      persona,
      blacklist: new Set(),
      movesFiredThisBar,
      wetFiredThisBar,
      nextWetAllowedMs: -Infinity,
      moveLastFiredBar,
      channelCount: roles.length,
      roles,
      transientChannels: [],
      currentPattern: null,
      currentRow: e.row,
      channelNames: [],
      densityByRole: new Map(),
      phraseIntensityMult: getPhraseIntensityMult((e.barInPhrase + e.positionInBar) / 16, persona.phraseArcShape ?? 'standard'),
      lastGlobalFireBar,
      eqSnapshot: null,
      inRiddimSection: e.bar < riddimUntilBar,
      intention: e.intention,
      rollArmed,
      onReject: gate => { if (gate === 'noEligibleRule') rollArmed = true; },
    };
    const choice = chooseMove(ctx, rng);
    if (!choice) continue;
    fires.push({ bar: e.bar, moveId: choice.moveId, echoOut: (choice.params?.echoOut ?? 0) > 0 });
    if (choice.moveId === 'riddimSection') riddimUntilBar = e.bar + (persona.riddimConfig?.holdBars ?? 4);
    moveLastFiredBar.set(choice.moveId, e.bar);
    lastGlobalFireBar = e.bar;
    rollArmed = false;
    movesFiredThisBar += 1;
    if (choice.wet) wetFiredThisBar += 1;
  }
  return fires;
}

function perform(personaId: AutoDubPersonaId, seed: number, intensity: number): Record<string, number> {
  const counts: Record<string, number> = {};
  for (const f of performFires(personaId, seed, intensity, ROLES)) counts[f.moveId] = (counts[f.moveId] ?? 0) + 1;
  return counts;
}

describe('Auto Dub strips the mix and sweeps filters for every persona', () => {
  for (const personaId of Object.keys(AUTO_DUB_PERSONAS) as AutoDubPersonaId[]) {
    it(`${personaId} fires strip and filter moves at intensity 0.35`, () => {
      const total: Record<string, number> = {};
      for (const seed of [1, 2, 3, 4]) {
        for (const [move, n] of Object.entries(perform(personaId, seed, 0.35))) {
          total[move] = (total[move] ?? 0) + n;
        }
      }
      const strip = Object.entries(total).filter(([m]) => STRIP.has(m)).reduce((s, [, n]) => s + n, 0);
      const filter = Object.entries(total).filter(([m]) => FILTER.has(m)).reduce((s, [, n]) => s + n, 0);
      expect(strip, JSON.stringify(total)).toBeGreaterThan(0);
      expect(filter, JSON.stringify(total)).toBeGreaterThan(0);
    });
  }
});

const ROLES_4: ChannelRole[] = ['percussion', 'bass', 'skank', 'lead'];

describe('the two signature drops fire: strip to bass and drums, and the full-song echo-out', () => {
  const setups = [['4 channels', ROLES_4], ['8 channels', ROLES]] as const;
  const firstBars = (fires: Fire[], stripMove: string) => ({
    strip: fires.find(f => f.moveId === stripMove)?.bar ?? Infinity,
    echoOut: fires.find(f => f.moveId === 'masterDrop' && f.echoOut)?.bar ?? Infinity,
  });

  for (const personaId of Object.keys(AUTO_DUB_PERSONAS) as AutoDubPersonaId[]) {
    const riddimOn = getPersona(personaId).riddimConfig?.enabled ?? false;
    for (const [label, roles] of setups) {
      if (riddimOn) {
        it(`${personaId}, ${label}: both inside 32 bars`, () => {
          for (const intensity of [0.35, 0.5]) {
            for (const seed of [1, 2, 3, 4, 5, 6]) {
              const { strip, echoOut } = firstBars(performFires(personaId, seed, intensity, roles), 'riddimSection');
              expect(strip, `strip, seed ${seed}, intensity ${intensity}`).toBeLessThanOrEqual(32);
              expect(echoOut, `echo-out, seed ${seed}, intensity ${intensity}`).toBeLessThanOrEqual(32);
            }
          }
        });
      } else {
        // Riddim section is switched off for this persona (Jammy), so its strip
        // is the version drop, and its planner drops far less often.
        it(`${personaId}, ${label}: both inside 128 bars (version drop is the strip)`, () => {
          for (const seed of [1, 2, 3, 4, 5, 6]) {
            const { strip, echoOut } = firstBars(performFires(personaId, seed, 0.35, roles, 128), 'versionDrop');
            expect(strip, `strip, seed ${seed}`).toBeLessThanOrEqual(128);
            expect(echoOut, `echo-out, seed ${seed}`).toBeLessThanOrEqual(128);
          }
        });
      }
    }
  }
});

describe('pinned skank motif', () => {
  it('does not consume the global breathing gap', () => {
    const ctx: AutoDubTickCtx = {
      bar: 5, barPos: 0, isNewBar: true, intensity: 0.8, persona: getPersona('jammy'),
      blacklist: new Set(), movesFiredThisBar: 0, wetFiredThisBar: 0, nextWetAllowedMs: -Infinity,
      moveLastFiredBar: new Map(), channelCount: 8, roles: ROLES, transientChannels: [],
      currentPattern: null, currentRow: 0, channelNames: [], densityByRole: new Map(),
      phraseIntensityMult: 1, lastGlobalFireBar: 5, eqSnapshot: null, inRiddimSection: false,
      parts: {
        channels: want => ROLES.flatMap((r, ch) => (r === want ? [ch] : [])),
        hasNote: () => true,
        inSong: () => true,
        pinned: ch => ROLES[ch] === 'skank',
      },
    };
    const choice = chooseMove(ctx, () => 0);
    expect(choice?.moveId).toBe('skankEchoThrow');
    expect(choice?.motif).toBe(true);
  });
});
