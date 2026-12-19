import { describe, it, expect } from 'vitest';
import { songCapabilities, resolveCapabilityFormatId, trackerViewFits, limitCellEntry, limitCellPatch, formatEffectColumns } from '../songCapabilities';
import { FORMAT_LIMITS } from '@lib/formatCompatibility';
import type { FormatConstraints } from '@lib/formatCompatibility';

const LIMITS = { MOD: { supportsEnvelopes: false }, IT: { supportsEnvelopes: true } } as unknown as Record<string, FormatConstraints>;

describe('songCapabilities', () => {
  it('reports the family; only a stream song lacks the pattern grid the Clear menu action needs', () => {
    expect(songCapabilities({}, LIMITS).family).toBeNull();
    expect(songCapabilities({ activeFormatId: 'mod' }, LIMITS).family).toBe('sample-tracker');
    expect(songCapabilities({ activeFormatId: 'mod' }, LIMITS).reason('pattern-grid')).toBeNull();
    const sid = songCapabilities({ hasRawSid: true }, LIMITS);
    expect(sid.family).toBe('stream');
    expect(sid.reason('pattern-grid')).toBe('SID file songs have no pattern grid');
  });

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

  it('gives MOD limits only to a real MOD, not to a native format in a MOD container', () => {
    expect(resolveCapabilityFormatId({ songFormat: 'MOD', editorMode: 'classic', sourceFormat: 'MOD' })).toBe('mod');
    expect(resolveCapabilityFormatId({ songFormat: 'MOD', editorMode: 'classic' })).toBe('mod');
    // DSMI AMF and MaxTrax parse to songFormat 'MOD' but export their own format (EDIT48).
    expect(resolveCapabilityFormatId({ songFormat: 'MOD', editorMode: 'classic', sourceFormat: 'AMF_DSMI' })).not.toBe('mod');
    expect(resolveCapabilityFormatId({ songFormat: 'MOD', editorMode: 'maxtrax', sourceFormat: 'MOD' })).not.toBe('mod');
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
    // A stored name whose view is gone must not leave the editor empty.
    expect(trackerViewFits(songCapabilities({}, LIMITS), 'sunvox')).toBe(false);
  });

  it('GoatTracker opens Grid, Piano Roll and Matrix: its song is projected into the tracker store (gtTrackerProjection)', () => {
    const gt = songCapabilities({ editorMode: 'goattracker' });
    for (const mode of ['tracker', 'grid', 'pianoroll', 'matrix']) expect(trackerViewFits(gt, mode)).toBe(true);
    // A stream format has no row grid.
    expect(trackerViewFits(songCapabilities({ activeFormatId: 'sid' }), 'grid')).toBe(false);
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
  // The cold import of the input hook transforms the whole store graph: 22 to 30 s measured.
  }, 120_000);
});

describe('limitCellEntry: typed cell values against the format limits', () => {
  const { MOD, XM, S3M } = FORMAT_LIMITS;

  it('leaves a song with no limits unrestricted', () => {
    expect(limitCellEntry(null, 'volumeColumn', 0xc8)).toEqual({ ok: true, value: 0xc8 });
    expect(limitCellEntry(null, 'note', -12)).toEqual({ ok: true, value: -12 });
  });

  it('MOD refuses the volume column, XM takes its commands, S3M takes a volume only', () => {
    expect(limitCellEntry(MOD, 'volumeColumn', 0x30)).toEqual({ ok: false, reason: 'MOD has no volume column' });
    expect(limitCellEntry(MOD, 'volumeColumn', 0)).toEqual({ ok: true, value: 0 });
    expect(limitCellEntry(XM, 'volumeColumn', 0xc8)).toEqual({ ok: true, value: 0xc8 });
    expect(limitCellEntry(S3M, 'volumeColumn', 0x50)).toEqual({ ok: true, value: 0x50 });
    expect(limitCellEntry(S3M, 'volumeColumn', 0xc8).ok).toBe(false);
  });

  it('MOD keeps notes inside C-1..B-3, XM refuses the octave below C-0, note-off passes', () => {
    expect(limitCellEntry(MOD, 'note', 13)).toEqual({ ok: true, value: 13 });
    expect(limitCellEntry(MOD, 'note', 48)).toEqual({ ok: true, value: 48 });
    expect(limitCellEntry(MOD, 'note', 12)).toEqual({ ok: false, reason: 'MOD notes run from C-1 to B-3' });
    expect(limitCellEntry(MOD, 'note', 49).ok).toBe(false);
    expect(limitCellEntry(XM, 'note', 96).ok).toBe(true);
    expect(limitCellEntry(XM, 'note', -1).ok).toBe(false);
    expect(limitCellEntry(XM, 'note', 97)).toEqual({ ok: true, value: 97 });
  });

  it('clamps the set-volume effect parameter and the instrument number', () => {
    expect(limitCellEntry(MOD, 'effectParam', 0x64, 0x0c)).toEqual({ ok: true, value: 0x40 });
    expect(limitCellEntry(XM, 'effectParam', 0xff, 0x0c)).toEqual({ ok: true, value: 0x40 });
    expect(limitCellEntry(XM, 'effectParam', 0xff, 0x0f)).toEqual({ ok: true, value: 0xff });
    expect(limitCellEntry(S3M, 'effectParam', 0xff, 0x0c)).toEqual({ ok: true, value: 0xff });
    expect(limitCellEntry(MOD, 'instrument', 0x40)).toEqual({ ok: true, value: 31 });
    expect(limitCellEntry(XM, 'instrument', 0x40)).toEqual({ ok: true, value: 0x40 });
  });
});

describe('limitedEntry: the gate keyboard and mobile entry share', () => {
  it('refuses a MOD volume column value and clamps an XM set-volume parameter', async () => {
    const { limitedEntry } = await import('@/hooks/tracker/input/useEffectInput');
    const { useFormatStore } = await import('@stores/useFormatStore');
    useFormatStore.setState({ activeFormatId: 'mod' });
    expect(limitedEntry('volumeColumn', 0x30)).toBeNull();
    expect(limitedEntry('note', 60)).toBeNull();
    useFormatStore.setState({ activeFormatId: 'xm' });
    expect(limitedEntry('volumeColumn', 0x30)).toBe(0x30);
    expect(limitedEntry('effectParam', 0x99, 0x0c)).toBe(0x40);
    useFormatStore.setState({ activeFormatId: null });
    expect(limitedEntry('note', -12)).toBe(-12);
  });
});

describe('limitCellPatch: one limit path for every cell writer (store setCell, bulk-edit post-pass)', () => {
  const { MOD } = FORMAT_LIMITS;

  it('drops refused fields, clamps the rest, reads the effect type from the existing cell', () => {
    const r = limitCellPatch(MOD, { volume: 0x30, instrument: 200, eff: 0x7f }, { effTyp: 0x0c });
    expect(r.refused).toEqual(['volume']);
    expect(r.reason).toBe('MOD has no volume column');
    expect(r.patch).toEqual({ instrument: 31, eff: 0x40 });
  });

  it('passes everything through when the song has no limits', () => {
    expect(limitCellPatch(null, { volume: 0xc8, instrument: 200 })).toEqual({ patch: { volume: 0xc8, instrument: 200 }, refused: [], reason: null });
  });
});

describe('formatEffectColumns: drawn effect columns follow the format', () => {
  it('caps the imported count at the format count, leaves unrestricted songs alone', () => {
    expect(formatEffectColumns(2, { effectColumns: 1 } as never)).toBe(1);
    expect(formatEffectColumns(undefined, null)).toBe(1);
    expect(formatEffectColumns(4, { effectColumns: 8 } as never)).toBe(4);
  });
});
