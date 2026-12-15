/**
 * The DJ deck parse (openDeckSong -> parseModuleToSong) skips prepareModuleImport,
 * so the AM01 gate must hold in parseModuleToSong too: Modland's tiny.am otherwise
 * routes by its `tiny.` prefix to Sonix TINY / UADE (2026-12-09).
 */
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'fs';
import { join } from 'path';
import { parseModuleToSong } from '../parseModuleToSong';
import { ACE_TRACKER_NOT_PLAYABLE } from '../FormatRegistry';
import { FormatRefusedError } from '../FormatRefusedError';

describe('parseModuleToSong on an Ace Tracker module', () => {
  it('refuses tiny.am (AM01) instead of routing it to Sonix TINY', async () => {
    const bytes = readFileSync(join(process.cwd(), 'public/data/songs/ace-tracker/tiny.am'));
    await expect(parseModuleToSong(new File([bytes], 'tiny.am'))).rejects.toThrow(ACE_TRACKER_NOT_PLAYABLE);
    await expect(parseModuleToSong(new File([bytes], 'tiny.am'))).rejects.toBeInstanceOf(FormatRefusedError);
  });
});
