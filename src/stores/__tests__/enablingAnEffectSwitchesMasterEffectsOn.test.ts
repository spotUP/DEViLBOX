/**
 * Owner, 2026-12-29: "it should be enabled if a user enables an fx". With the
 * remembered master effects switch off, a new or enabled effect stayed greyed
 * out and silent.
 */
import { beforeEach, describe, expect, it } from 'vitest';
import { useAudioStore } from '../useAudioStore';
import { fxChainActions } from '@/components/effects/fxChainTarget';
import type { EffectConfig } from '@typedefs/instrument';

const audio = () => useAudioStore.getState();
const fx = (enabled: boolean): EffectConfig => ({ id: 'a', category: 'tonejs', type: 'Distortion', enabled, wet: 100, parameters: {} });

describe('master effects switch', () => {
  beforeEach(() => {
    audio().setMasterEffects([fx(false)]);
    audio().setMasterEffectsBypassed(true);
  });

  it('goes on when an effect is added', () => {
    audio().addMasterEffect('Distortion');
    expect(audio().masterEffectsBypassed).toBe(false);
  });

  it('goes on when an effect with full settings is added', () => {
    audio().addMasterEffectConfig(fx(true));
    expect(audio().masterEffectsBypassed).toBe(false);
  });

  it('goes on when an effect is enabled', () => {
    audio().updateMasterEffect('a', { enabled: true });
    expect(audio().masterEffectsBypassed).toBe(false);
  });

  it('goes on when a preset is chosen in the effects dialog', () => {
    fxChainActions({ kind: 'master' }).setAll([fx(true)]);
    expect(audio().masterEffectsBypassed).toBe(false);
  });

  it('stays off when an effect is disabled, removed, turned or loaded with a song', () => {
    audio().setMasterEffects([fx(true)]);
    audio().updateMasterEffect('a', { wet: 50 });
    audio().updateMasterEffect('a', { enabled: false });
    audio().removeMasterEffect('a');
    expect(audio().masterEffectsBypassed).toBe(true);
  });
});
