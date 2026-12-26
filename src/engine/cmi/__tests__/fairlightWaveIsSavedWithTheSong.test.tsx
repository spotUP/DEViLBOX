/**
 * Owner decision 2026-12-25: a drawn or harmonic-built Fairlight wave is saved with the song. Before, the wave lived
 * in the panel's React state and in the engine only: the instrument kept numbers, so a reload played the sawtooth.
 * The panel must write the wave into the instrument's parameters.
 */
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { act, renderHook } from '@testing-library/react';
import { useCMIPanel } from '../useCMIPanel';
import { floatToUint8PCM, generateFromHarmonics } from '../cmi-dsp-utils';
import { cmiHarmonicsFromText, cmiWaveFromText } from '../cmiWaveMemory';

beforeAll(() => { vi.stubGlobal('fetch', async () => new Response(JSON.stringify({ categories: [] }))); });
afterAll(() => { vi.unstubAllGlobals(); });

describe('Fairlight wave built in the panel', () => {
  it('is written into the instrument, and a panel opened on that instrument shows it again', () => {
    const stored: Record<string, number | string> = { wave_select: 2 };
    const props = {
      externalParams: stored,
      externalOnChange: (key: string, value: number) => { stored[key] = value; },
      externalOnTextChange: (key: string, value: string) => { stored[key] = value; },
    };
    const { result } = renderHook(() => useCMIPanel(props));
    act(() => { result.current.updateHarmonicAt(0.11, 0.25); }); // harmonic 4 to three quarters
    const harmonics = result.current.harmonics;
    expect(harmonics[3]).toBeCloseTo(0.75);

    const saved = JSON.parse(JSON.stringify(stored)) as Record<string, number | string>; // what a song file holds
    expect(Array.from(cmiWaveFromText(saved.wave_ram) ?? [])).toEqual(Array.from(floatToUint8PCM(generateFromHarmonics(harmonics))));
    expect(saved.wave_select).toBe(8);
    expect(cmiHarmonicsFromText(saved.harmonics)?.[3]).toBeCloseTo(0.75, 2);

    const again = renderHook(() => useCMIPanel({ externalParams: saved, externalOnChange: () => {} }));
    expect(again.result.current.harmonics[3]).toBeCloseTo(0.75, 2);
    expect(again.result.current.waveMemory.length).toBe(128);
    expect(again.result.current.waveMemory[40]).toBeCloseTo((floatToUint8PCM(generateFromHarmonics(harmonics))[40] - 128) / 127, 5);
  });
});
