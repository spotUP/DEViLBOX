/**
 * Owner 2026-12-21: mix style changed during an Auto DJ session was never
 * heard. The controller read style and creative risk at session start only,
 * and the transition planned at preload kept the settings of that moment.
 */
import '@/engine/dj/DJEngine'; // the mock first, alone: it must be registered before the store/engine import cycle starts
import { describe, it, expect, vi, beforeEach } from 'vitest';

vi.mock('@/engine/dj/DJEngine', () => ({
  getDJEngine: () => { throw new Error('no engine'); },
  getDJEngineIfActive: () => null,
}));

import { getAutoDJ } from '../DJAutoDJ';
import { useDJStore } from '@/stores/useDJStore';
import { corpusAnalysis } from '../autodj/testing/corpus';
import { DJSessionController, getSessionController, setSessionController } from '../autodj/sessionController';

type Internals = {
  activeDeck: 'A' | 'B'; idleDeck: 'A' | 'B';
  incomingAnalysis: unknown;
  plan: unknown;
  planAnticipated(): void;
  replanOnSettingsChange(): void;
};

const planNext = (c: DJSessionController) =>
  c.planTransitionFor(corpusAnalysis('steady'), corpusAnalysis('longIntro'), { outgoing: 'A', incoming: 'B' }, 20);

beforeEach(() => {
  useDJStore.getState().setAutoDJConfig({ style: 'Classic', creativeRisk: -1, transitionBars: 8 });
  setSessionController(new DJSessionController());
  getSessionController().startSession([], 0);
});

describe('Auto DJ follows its settings during a session', () => {
  it('plans the next transition with a style and creative risk changed after the start', () => {
    const c = getSessionController();
    useDJStore.getState().setAutoDJConfig({ style: 'Radio', creativeRisk: 0.9 });
    planNext(c);
    expect(c.styleProfile.name).toBe('Radio');
    expect(c.currentCreativeRisk).toBe(0.9);
  });

  it('keeps the risk the controller adapted while the settings stand', () => {
    const c = getSessionController();
    (c as unknown as { creativeRisk: number }).creativeRisk = 0.11;
    planNext(c);
    expect(c.currentCreativeRisk).toBe(0.11);
  });

  it('replaces a pending plan when a mix setting changes, and only then', () => {
    const dj = getAutoDJ() as unknown as Internals;
    dj.activeDeck = 'A';
    dj.idleDeck = 'B';
    dj.incomingAnalysis = corpusAnalysis('longIntro');
    useDJStore.getState().setDeckState('A', { trackAnalysis: corpusAnalysis('steady') });
    dj.planAnticipated();
    const first = dj.plan;
    expect(first).not.toBeNull();
    dj.replanOnSettingsChange();
    expect(dj.plan).toBe(first);
    useDJStore.getState().setAutoDJConfig({ style: 'Radio' });
    dj.replanOnSettingsChange();
    expect(dj.plan).not.toBeNull();
    expect(dj.plan).not.toBe(first);
    expect(getSessionController().styleProfile.name).toBe('Radio');
  });
});
