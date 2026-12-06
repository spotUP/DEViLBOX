import { describe, it, expect } from 'vitest';
import { songCapabilities, resolveCapabilityFormatId, trackerViewFits } from '../songCapabilities';
import type { FormatConstraints } from '@lib/formatCompatibility';

const LIMITS = { MOD: { supportsEnvelopes: false }, IT: { supportsEnvelopes: true } } as unknown as Record<string, FormatConstraints>;

describe('songCapabilities', () => {
  it('leaves an empty project unrestricted', () => {
    const caps = songCapabilities({}, LIMITS);
    expect(caps.formatId).toBeNull();
    for (const c of ['fm', 'sid-filter', 'filter', 'macros', 'wavetables', 'samples', 'envelopes', 'pattern-grid'] as const) {
      expect(caps.has(c)).toBe(true);
      expect(caps.reason(c)).toBeNull();
    }
    expect(caps.instrumentFits('FMSynth' as never)).toBe(true);
  });

  it('leaves a format with no ui block unrestricted', () => {
    expect(songCapabilities({ activeFormatId: 'jamCracker' }, LIMITS).formatId).toBeNull();
  });

  it('strips FM, filter, macros and envelopes from a MOD song', () => {
    const caps = songCapabilities({ activeFormatId: 'mod' }, LIMITS);
    expect(caps.ui?.family).toBe('sample-tracker');
    expect(caps.has('fm')).toBe(false);
    expect(caps.has('filter')).toBe(false);
    expect(caps.has('macros')).toBe(false);
    expect(caps.has('envelopes')).toBe(false);
    expect(caps.has('samples')).toBe(true);
    expect(caps.reason('filter')).toBe('ProTracker MOD songs have no filter');
    expect(caps.instrumentFits('Sampler')).toBe(true);
    expect(caps.instrumentFits('FMSynth' as never)).toBe(false);
  });

  it('resolves libopenmpt songs through TrackerSong.format', () => {
    const caps = songCapabilities({ songFormat: 'IT' }, LIMITS);
    expect(caps.formatId).toBe('it');
    expect(caps.has('filter')).toBe(true);
    expect(caps.has('envelopes')).toBe(true);
    expect(caps.instrumentFits('Sampler')).toBe(true);
  });

  it('resolves editor modes and raw SID', () => {
    expect(resolveCapabilityFormatId({ editorMode: 'goattracker' })).toBe('goattracker');
    expect(resolveCapabilityFormatId({ editorMode: 'musicline' })).toBe('musicLine');
    expect(resolveCapabilityFormatId({ hasRawSid: true })).toBe('sid');
    for (const mode of ['sidfactory2', 'cheesecutter']) {
      expect(songCapabilities({ editorMode: mode }).ui?.family).toBe('sid');
    }
    const sid = songCapabilities({ editorMode: 'goattracker' });
    expect(sid.has('sid-filter')).toBe(true);
    expect(sid.has('fm')).toBe(false);
  });

  it('keeps Furnace chips unrestricted but macro-capable', () => {
    const caps = songCapabilities({ editorMode: 'furnace' });
    expect(caps.has('fm')).toBe(true);
    expect(caps.has('macros')).toBe(true);
  });

  it('derives Furnace FM and SID filter from the song chips', () => {
    // 2 = GENESIS, 6 = GB, 11 = C64_6581 (FurnaceDispatchPlatform)
    const genesis = songCapabilities({ editorMode: 'furnace', chipIds: [2] });
    expect(genesis.has('fm')).toBe(true);
    expect(genesis.has('sid-filter')).toBe(false);
    const gb = songCapabilities({ editorMode: 'furnace', chipIds: [6] });
    expect(gb.has('fm')).toBe(false);
    expect(gb.reason('fm')).toMatch(/no FM operators/);
    expect(songCapabilities({ editorMode: 'furnace', chipIds: [11] }).has('sid-filter')).toBe(true);
    // an unknown chip keeps the song unrestricted
    expect(songCapabilities({ editorMode: 'furnace', chipIds: [6, 9999] }).has('fm')).toBe(true);
  });
});

describe('per-value limits', () => {
  it('checks and clamps against the format table; null is unrestricted', async () => {
    const { valueAllowed, clampToLimits } = await import('../songCapabilities');
    const { FORMAT_LIMITS } = await import('@lib/formatCompatibility');
    const mod = FORMAT_LIMITS.MOD;
    expect(valueAllowed(mod, 'sampleBitDepth', 16).ok).toBe(mod.sampleBitDepth.includes(16));
    expect(clampToLimits(mod, 'sampleBitDepth', 16)).toBe(Math.max(...mod.sampleBitDepth));
    expect(clampToLimits(mod, 'bpm', 9999)).toBe(mod.bpmRange[1]);
    expect(valueAllowed(mod, 'bpm', 9999).ok).toBe(false);
    expect(valueAllowed(null, 'bpm', 9999).ok).toBe(true);
    expect(clampToLimits(null, 'speed', 9999)).toBe(9999);
    expect(clampToLimits(mod, 'volume', 80)).toBe(64);
    expect(valueAllowed(mod, 'volume', 65)).toEqual({ ok: false, reason: 'MOD volume is 0 to 64' });
    // a format with no volume scale on record stays unrestricted for volume
    expect(clampToLimits({ ...mod, volumeRange: undefined }, 'volume', 200)).toBe(200);
  });
  it('keeps a MOD song to effects 0-F and leaves XM every effect', () => {
    const mod = songCapabilities({ activeFormatId: 'mod' }, LIMITS);
    expect(mod.effectFits(0x0f)).toBe(true);
    expect(mod.effectFits(16)).toBe(false);
    expect(songCapabilities({ activeFormatId: 'xm' }, LIMITS).effectFits(16)).toBe(true);
  });

  it('explains a refused typed effect (Z on MOD) and lets fitting effects through', () => {
    const mod = songCapabilities({ activeFormatId: 'mod' }, LIMITS);
    expect(mod.effectReason(35)).toMatch(/cannot store effect Z\. Only effects 0 1 .* F can be entered\./);
    expect(mod.effectReason(0x0c)).toBeNull();
    expect(songCapabilities({}, LIMITS).effectReason(35)).toBeNull();
  });

  it('gives MOD one effect column and XM two; unknown formats stay unrestricted', () => {
    expect(songCapabilities({ activeFormatId: 'mod' }, LIMITS).ui?.effectColumns).toBe(1);
    expect(songCapabilities({ activeFormatId: 'xm' }, LIMITS).ui?.effectColumns).toBe(2);
    expect(songCapabilities({}, LIMITS).ui?.effectColumns).toBeUndefined();
  });

  it('keeps a SID stream song on Tracker and lets an XM song open Piano Roll', () => {
    const sid = songCapabilities({ activeFormatId: 'sid' }, LIMITS);
    expect(trackerViewFits(sid, 'tracker')).toBe(true);
    expect(trackerViewFits(sid, 'pianoroll')).toBe(false);
    expect(trackerViewFits(sid, 'matrix')).toBe(false);
    expect(trackerViewFits(songCapabilities({ activeFormatId: 'xm' }, LIMITS), 'pianoroll')).toBe(true);
    expect(trackerViewFits(songCapabilities({}, LIMITS), 'grid')).toBe(true);
  });
});

describe('typed effect gate shared by keyboard and mobile hex entry', () => {
  it('refuses an effect the active format cannot store and lets fitting ones through', async () => {
    const { refuseEffect } = await import('@/hooks/tracker/input/useEffectInput');
    const { useFormatStore } = await import('@stores/useFormatStore');
    useFormatStore.setState({ activeFormatId: 'mod' });
    expect(refuseEffect(35)).toBe(true);
    expect(refuseEffect(0x0c)).toBe(false);
    useFormatStore.setState({ activeFormatId: null });
    expect(refuseEffect(35)).toBe(false);
  });
});
