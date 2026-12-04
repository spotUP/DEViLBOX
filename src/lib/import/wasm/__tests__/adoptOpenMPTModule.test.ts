/**
 * A MOD or XM opened through the native parsers plays from libopenmptFileData.
 * Its module must be adopted by the edit bridge, or no pattern edit reaches
 * playback (measured 2026-12-04: a cleared pattern still played the song).
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';

vi.mock('../OpenMPTSoundlib', () => ({ loadModule: vi.fn(async () => true) }));

import { adoptOpenMPTModule } from '../OpenMPTConverter';
import * as bridge from '@engine/libopenmpt/OpenMPTEditBridge';
import type { TrackerSong } from '@/engine/TrackerReplayer';

const song = (format: string): TrackerSong => ({
  format,
  patterns: [{ id: 'p0' }],
  libopenmptFileData: new ArrayBuffer(8),
} as unknown as TrackerSong);

describe('adoptOpenMPTModule', () => {
  beforeEach(() => bridge.reset());

  it('activates the edit bridge on a native MOD parse, in MOD format', async () => {
    const s = song('MOD');
    await adoptOpenMPTModule(s);
    expect(bridge.isActive()).toBe(true);
    expect(bridge.getFormat()).toBe('mod');
    expect(bridge.ownsSongData(s.libopenmptFileData)).toBe(true);
  });

  it('activates it on a native XM parse, in XM format', async () => {
    await adoptOpenMPTModule(song('XM'));
    expect(bridge.getFormat()).toBe('xm');
  });

  it('leaves formats the bridge does not save alone', async () => {
    await adoptOpenMPTModule(song('MED'));
    expect(bridge.isActive()).toBe(false);
  });
});
