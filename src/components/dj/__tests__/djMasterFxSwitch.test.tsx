/**
 * MASTER-FX-ALWAYS-ON, DJ view (owner, 2026-12-27: "Same switch, shown in DJ"):
 * the DJ top bar shows the tracker's Master FX switch, on the same remembered
 * state, and a preset chosen while it is off is heard.
 */
import { describe, it, expect, afterEach } from 'vitest';
import { render, fireEvent, cleanup, screen } from '@testing-library/react';
import { DJFxQuickPresets } from '../DJFxQuickPresets';
import { useAudioStore } from '@/stores/useAudioStore';
import { FX_PRESETS } from '@/constants/fxPresets';

afterEach(cleanup);

const audio = () => useAudioStore.getState();
const chain = () => FX_PRESETS[0].effects.map((fx, i) => ({ ...fx, id: `t-${i}` }));

describe('the Master FX switch in the DJ view', () => {
  it('shows the shared state and changes it', () => {
    audio().setMasterEffects(chain(), 0);
    audio().setMasterEffectsBypassed(true);
    render(<DJFxQuickPresets />);
    const sw = screen.getByRole('button', { name: 'Master effects' });
    expect(screen.getByText('Effects off')).toBeTruthy();
    fireEvent.click(sw);
    expect(audio().masterEffectsBypassed).toBe(false);
    expect(screen.queryByText('Effects off')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Master effects' }));
    expect(audio().masterEffectsBypassed).toBe(true);
    expect(audio().masterEffects.length).toBe(chain().length);
  });

  it('with an empty chain one click turns it on and opens the preset list, as in the tracker', () => {
    audio().setMasterEffects([], 0);
    audio().setMasterEffectsBypassed(true);
    render(<DJFxQuickPresets />);
    fireEvent.click(screen.getByRole('button', { name: 'Master effects' }));
    expect(audio().masterEffectsBypassed).toBe(false);
    expect(screen.getByPlaceholderText('Search presets...')).toBeTruthy();
  });

  it('a preset chosen while the switch is off turns it on', () => {
    audio().setMasterEffects([], 0);
    audio().setMasterEffectsBypassed(true);
    render(<DJFxQuickPresets />);
    fireEvent.click(screen.getByText('Effects off'));
    fireEvent.click(screen.getByText(FX_PRESETS[0].name));
    expect(audio().masterEffects.length).toBe(FX_PRESETS[0].effects.length);
    expect(audio().masterEffectsBypassed).toBe(false);
  });
});
