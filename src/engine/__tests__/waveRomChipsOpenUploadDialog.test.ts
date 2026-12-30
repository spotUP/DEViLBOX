/**
 * KS0164, ZSG-2 and SWP00 are silent without their wave ROM. Loading one notes that and opens nothing (owner
 * 2026-12-30: the dialog came up at startup, over other dialogs); a played note opens the ROM upload dialog.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('@/utils/audio-context', () => ({
  getDevilboxAudioContext: () => ({ currentTime: 0, createGain: () => ({ connect: () => {}, gain: { value: 1 } }) }),
  timeToSeconds: (d: string | number) => (typeof d === 'number' ? d : parseFloat(d)),
  noteToMidi: () => 60,
}));

import { MAMEBaseSynth } from '@/engine/mame/MAMEBaseSynth';
import { KS0164Synth } from '@/engine/ks0164/KS0164Synth';
import { ZSG2Synth } from '@/engine/zsg2/ZSG2Synth';
import { SWP00Synth } from '@/engine/swp00/SWP00Synth';
import { useInstrumentStore } from '@/stores/useInstrumentStore';
import { useRomDialogStore } from '@/stores/useRomDialogStore';
import type { InstrumentConfig } from '@/types/instrument/defaults';

describe('wave ROM chips without their ROM', () => {
  beforeEach(() => {
    // What the web server answers for a missing file: its start page.
    vi.stubGlobal('fetch', vi.fn(async () => new Response('<html></html>', { status: 200, headers: { 'content-type': 'text/html' } })));
    vi.spyOn(MAMEBaseSynth.prototype as unknown as { initialize: () => Promise<void> }, 'initialize').mockResolvedValue(undefined);
    useRomDialogStore.setState({ pendingRomRequest: null, missingRoms: {}, skippedThisSession: {}, openInstrumentId: null });
  });
  afterEach(() => { vi.restoreAllMocks(); vi.unstubAllGlobals(); });

  it.each([
    ['MAMEKS0164', () => new KS0164Synth()], ['MAMEZSG2', () => new ZSG2Synth()], ['MAMESWP00', () => new SWP00Synth()],
  ] as [string, () => MAMEBaseSynth][])('%s is noted while loading, and a played note opens the ROM upload dialog', async (synthType, make) => {
    useInstrumentStore.setState({ currentInstrumentId: 9, instruments: [{ id: 9, name: 'x', type: 'synth', synthType, parameters: {} } as unknown as InstrumentConfig] });
    const synth = make();
    await synth.ensureInitialized();
    await vi.waitFor(() => expect(useRomDialogStore.getState().missingRoms[9]).toBe(synthType));
    expect(useRomDialogStore.getState().pendingRomRequest).toBeNull();
    expect(synth.romLoaded).toBe(false);
    synth.triggerAttack('C-4');
    await vi.waitFor(() => expect(useRomDialogStore.getState().pendingRomRequest?.synthType).toBe(synthType));
  });
});
