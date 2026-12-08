/**
 * An Audio Sculpture song saved as `<name>.mod` + `<name>.mod.as` (Forni/m.mod: FLT4 module, ST1.2 bank header).
 * The `.as` bank is the marker: the pair loads as Audio Sculpture, and the bank is never a song by itself
 * (owner report 2026-12-08: m.mod loaded as ProTracker, m.mod.as went to UADE alone, ret=-1).
 */
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'fs';
import { resolve } from 'path';
import { resolveCompanions, companionFilesIn, partnerlessFilesIn } from '../companionResolver';
import { tryRouteFormat } from '../parsers/AmigaFormatParsers';
import { getInstrumentSynthInfo } from '@constants/synthCategories';
import type { FormatEnginePreferences } from '@/stores/useSettingsStore';

const dir = resolve(__dirname, '../../../../public/data/songs/audio-sculpture/Forni');
const ab = (f: string): ArrayBuffer => {
  const b = readFileSync(resolve(dir, f));
  return b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength) as ArrayBuffer;
};

describe('Forni m.mod + m.mod.as is one Audio Sculpture song', () => {
  const listing = { siblings: ['m.mod', 'm.mod.as'] };

  it('pairs the module with its bank, and the bank is no song', () => {
    expect(resolveCompanions('m.mod', listing).companions).toContain('m.mod.as');
    expect(companionFilesIn(listing)).toContain('m.mod.as');
    expect(partnerlessFilesIn({ siblings: ['m.mod.as'] })).toContain('m.mod.as');
  });

  it('routes the pair to the Audio Sculpture loader', async () => {
    const bank = ab('m.mod.as');
    const song = await tryRouteFormat(ab('m.mod'), 'm.mod', 'm.mod', {} as FormatEnginePreferences, 0, undefined,
      new Map([['m.mod.as', bank]]));
    expect(song?.name).toMatch(/\[Audio Sculpture\]$/);
    const am = song!.instruments.filter((i) => i.synthType === 'StartrekkerAMSynth');
    expect(am.length).toBeGreaterThan(0);
    for (const inst of am) expect(getInstrumentSynthInfo(inst).name).toBe('Audio Sculpture');
    expect((song as { uadeCompanionFiles?: Map<string, ArrayBuffer> }).uadeCompanionFiles?.get('m.mod.as')).toBe(bank);
  });
});
