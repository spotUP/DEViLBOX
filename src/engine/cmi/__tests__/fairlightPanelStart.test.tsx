/** The harmonic page of the Fairlight panel started on a sine, whatever wave the instrument plays. */
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { renderHook } from '@testing-library/react';
import { useCMIPanel } from '../useCMIPanel';
import { getBuiltinHarmonics } from '../cmi-dsp-utils';

// The panel asks for its sample list when it opens.
beforeAll(() => { vi.stubGlobal('fetch', async () => new Response(JSON.stringify({ categories: [] }))); });
afterAll(() => { vi.unstubAllGlobals(); });

describe('Fairlight harmonic page', () => {
  it.each([[{}, 8], [{ wave_select: 2 }, 2]])('starts on the wave of the instrument: %o', (externalParams, bank) => {
    const { result } = renderHook(() => useCMIPanel({ externalParams: externalParams as Record<string, number>, externalOnChange: () => {} }));
    expect(result.current.harmonics).toEqual(getBuiltinHarmonics(bank));
    expect(result.current.harmonics).not.toEqual(getBuiltinHarmonics(0));
  });
});
