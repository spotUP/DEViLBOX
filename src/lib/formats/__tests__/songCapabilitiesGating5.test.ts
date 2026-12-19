import { describe, it, expect } from 'vitest';
import { songCapabilities, limitCellEntry, resolveCapabilityFormatId, hasOwnGridEditor } from '../songCapabilities';
import { FORMAT_LIMITS } from '@lib/formatCompatibility';
import { NOTE_OFF_VALUE } from '@lib/tracker/noteValue';

describe('gating 5: note-off, HVL note range, editor modes from the registry', () => {
  it('MOD and HVL have no note-off; XM keeps it', () => {
    expect(songCapabilities({ songFormat: 'MOD' }, FORMAT_LIMITS).has('note-off')).toBe(false);
    expect(songCapabilities({ editorMode: 'hively' }, FORMAT_LIMITS).has('note-off')).toBe(false);
    expect(songCapabilities({ songFormat: 'XM' }, FORMAT_LIMITS).has('note-off')).toBe(true);
    expect(limitCellEntry(FORMAT_LIMITS.MOD, 'note', NOTE_OFF_VALUE).ok).toBe(false);
    expect(limitCellEntry(FORMAT_LIMITS.XM, 'note', NOTE_OFF_VALUE)).toEqual({ ok: true, value: NOTE_OFF_VALUE });
  });

  it('HVL notes run C-1 to B-5', () => {
    expect(limitCellEntry(FORMAT_LIMITS.HVL, 'note', 72).ok).toBe(true);
    expect(limitCellEntry(FORMAT_LIMITS.HVL, 'note', 73).ok).toBe(false);
    expect(limitCellEntry(FORMAT_LIMITS.HVL, 'note', 12).ok).toBe(false);
  });

  it('editor mode resolves through the registry; SC68 has no own grid editor', () => {
    expect(resolveCapabilityFormatId({ editorMode: 'musicline' })).toBe(resolveCapabilityFormatId({ activeFormatId: 'musicLine' }));
    expect(hasOwnGridEditor('hively')).toBe(true);
    expect(hasOwnGridEditor('sc68')).toBe(false);
    expect(hasOwnGridEditor('classic')).toBe(false);
  });
});
