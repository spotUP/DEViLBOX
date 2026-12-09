/**
 * ENGINE-CHOICE-NON-NUADE: each route the audit fixed honours the 'uade' engine choice and hands the whole song to
 * UADE (parseUADEFile). Follows tfmxUadeChoice.test.ts; the 'uade' path never reads the bytes, so a stub buffer does.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import type { FormatEnginePreferences } from '@/stores/useSettingsStore';

const uadeSong = { name: 'from-uade' };
const parseUADEFile = vi.fn(async () => uadeSong);
vi.mock('@lib/import/formats/UADEParser', () => ({ parseUADEFile }));

import { tryRouteFormat } from '../AmigaFormatParsers';

const CASES: Array<{ prefKey: keyof FormatEnginePreferences; file: string }> = [
  { prefKey: 'pumaTracker', file: 'song.puma' },
  { prefKey: 'iceTracker', file: 'song.ice' },
];

describe("fixed routes hand the song to UADE on 'uade'", () => {
  beforeEach(() => parseUADEFile.mockClear());

  it.each(CASES)('$prefKey ($file)', async ({ prefKey, file }) => {
    const prefs = { [prefKey]: 'uade', uade: 'enhanced' } as unknown as FormatEnginePreferences;
    const song = await tryRouteFormat(new ArrayBuffer(2048), file, file, prefs, 0);
    expect(parseUADEFile).toHaveBeenCalledTimes(1);
    expect(song).toBe(uadeSong);
  });
});
