import { describe, it, expect } from 'vitest';
import { songCapabilities } from '../songCapabilities';
import { FORMAT_LIMITS } from '@lib/formatCompatibility';

// Register View (hamburger menu + keyboard command) is gated on 'chip-registers'.
describe("songCapabilities 'chip-registers'", () => {
  it('is present for a Furnace song', () => {
    expect(songCapabilities({ activeFormatId: 'furnace', chipIds: [] }, FORMAT_LIMITS).has('chip-registers')).toBe(true);
  });

  it('is absent for sample, PC tracker, SID and stream songs, with a reason', () => {
    const mod = songCapabilities({ songFormat: 'MOD', editorMode: 'classic' }, FORMAT_LIMITS);
    expect(mod.has('chip-registers')).toBe(false);
    expect(mod.reason('chip-registers')).toMatch(/no chip registers$/);
    for (const input of [{ songFormat: 'XM' }, { activeFormatId: 'goattracker' }, { hasRawSid: true }, { activeFormatId: 'hively' }]) {
      expect(songCapabilities(input, FORMAT_LIMITS).has('chip-registers')).toBe(false);
    }
  });

  it('is absent for a playback-only UADE source even when the format has no ui block', () => {
    expect(songCapabilities({ songFormat: 'MOD', sourceFormat: 'UADE' }, FORMAT_LIMITS).has('chip-registers')).toBe(false);
  });

  it('stays present for an empty project (unrestricted)', () => {
    expect(songCapabilities({}, FORMAT_LIMITS).has('chip-registers')).toBe(true);
  });
});
