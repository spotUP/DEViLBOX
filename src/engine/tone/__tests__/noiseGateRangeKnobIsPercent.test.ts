/**
 * The Noise Gate Range knob (0..100 %) sets the closed-gate floor as a fraction.
 *
 * create() divided range by 100 but the live knob path passed the percent
 * through, so any Range above 1 % clamped to 1.0 (no gating): Range was an
 * on/off switch instead of a floor.
 */
import { describe, it, expect, vi } from 'vitest';

vi.mock('@engine/effects/NoiseGateEffect', () => ({
  NoiseGateEffect: class {
    setRange = vi.fn();
  },
}));

describe('Noise Gate Range knob', () => {
  it('turns the knob percent into the 0..1 floor the engine reads', async () => {
    const { NoiseGateEffect } = await import('@engine/effects/NoiseGateEffect');
    const { applyEffectParametersDiff } = await import('../EffectParameterEngine');
    const node = new NoiseGateEffect() as unknown as { setRange: ReturnType<typeof vi.fn> };
    applyEffectParametersDiff(node as never, 'NoiseGate', { range: 50 });
    expect(node.setRange).toHaveBeenCalledWith(0.5);
  });
});
