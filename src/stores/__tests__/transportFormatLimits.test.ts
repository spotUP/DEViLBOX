import { describe, it, expect, vi } from 'vitest';
import { FORMAT_LIMITS } from '@/lib/formatCompatibility';

// The loaded song is a MOD: setBPM/setSpeed clamp to its range at input (plan 2026-12-06 answer 13).
vi.mock('@/lib/formatCompatibility', async (orig) => {
  const mod = await orig<typeof import('@/lib/formatCompatibility')>();
  return { ...mod, getActiveFormatLimits: () => mod.FORMAT_LIMITS.MOD };
});

import { useTransportStore } from '../useTransportStore';

describe('transport tempo obeys the song format limits', () => {
  it('clamps BPM and speed into the MOD range without a confirm dialog', () => {
    const [bpmLo, bpmHi] = FORMAT_LIMITS.MOD.bpmRange;
    const [, speedHi] = FORMAT_LIMITS.MOD.speedRange;
    useTransportStore.getState().setBPM(bpmHi + 100);
    expect(useTransportStore.getState().bpm).toBe(bpmHi);
    useTransportStore.getState().setBPM(Math.max(20, bpmLo - 5));
    expect(useTransportStore.getState().bpm).toBe(bpmLo);
    useTransportStore.getState().setSpeed(31);
    expect(useTransportStore.getState().speed).toBe(Math.min(31, speedHi));
  });
});
