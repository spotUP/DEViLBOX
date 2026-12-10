/** One per-format gate for the Advanced Edit items of the block, channel and order list menus (ADV-EDIT-MENU-GATING). */
import { describe, it, expect } from 'vitest';
import { songCapabilities, advancedEditFits, type AdvancedEditItem, type SongCapabilityInput } from '../songCapabilities';
import { FORMAT_LIMITS } from '@lib/formatCompatibility';

const ITEMS: AdvancedEditItem[] = ['reverse-block', 'repeat-block', 'scale-volume', 'fade-volume', 'remap-instrument', 'find-replace', 'song-cleanup', 'export-xp-xt'];
const shown = (input: SongCapabilityInput) => ITEMS.filter((i) => advancedEditFits(songCapabilities(input, FORMAT_LIMITS), i));

describe('advancedEditFits', () => {
  it('XM shows every item', () => {
    expect(shown({ songFormat: 'XM', editorMode: 'classic', sourceFormat: 'XM' })).toEqual(ITEMS);
  });
  it('MOD leaves out the volume items (no volume column) and keeps .xp/.xt export', () => {
    expect(shown({ songFormat: 'MOD', editorMode: 'classic', sourceFormat: 'MOD' }))
      .toEqual(ITEMS.filter((i) => i !== 'scale-volume' && i !== 'fade-volume'));
  });
  it('IT keeps the edit items but not the FT2 .xp/.xt export', () => {
    expect(shown({ songFormat: 'IT', editorMode: 'classic', sourceFormat: 'IT' })).not.toContain('export-xp-xt');
  });
  it('playback-only and stream songs get none', () => {
    expect(shown({ songFormat: 'MOD', editorMode: 'classic', sourceFormat: 'UADE' })).toEqual([]);
    expect(shown({ hasRawSid: true, sourceFormat: 'SID' })).toEqual([]);
    expect(shown({ activeFormatId: 'sc68' })).toEqual([]);
  });
});
