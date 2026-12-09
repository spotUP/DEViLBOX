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

// AJSONG-STILL-UADE: UADE picks the ZoundMonitor player by name only (prefixes=sng), so the extension-less
// AJ/AJSong/AJSong must reach UADEEditable as sng.AJSong, with the native grid kept.
describe('extension-less Zound Monitor song', () => {
  it('keeps the native grid and hands UADE the sng. prefix', async () => {
    const { readFileSync } = await import('node:fs');
    const bytes = readFileSync('public/data/songs/zoundmonitor/AJ/AJSong/AJSong');
    const buf = bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer;
    const song = await tryRouteFormat(buf, 'ajsong', 'AJSong', {} as FormatEnginePreferences, 0, undefined, new Map());
    expect(song?.patterns.length).toBeGreaterThan(0);
    expect(song?.uadeEditableFileName).toBe('sng.AJSong');
  });
});
