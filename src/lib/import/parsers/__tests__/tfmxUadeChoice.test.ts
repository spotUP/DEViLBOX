/**
 * TFMX-UADE-ROUTE: the TFMX route honours the format engine choice. With `tfmx: 'uade'` an mdat file plays on UADE
 * (parseUADEFile); with 'native' it keeps the TFMXParser grid and the TFMX engine module. The route used to ignore the
 * choice and reach UADE only when the native parse threw.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { FormatEnginePreferences } from '@/stores/useSettingsStore';

const uadeSong = { name: 'from-uade' };
const parseUADEFile = vi.fn(async () => uadeSong);
vi.mock('@lib/import/formats/UADEParser', () => ({ parseUADEFile }));

import { tryRouteFormat } from '../AmigaFormatParsers';

const ROOT = join(__dirname, '../../../../..');
const MDAT = 'mdat.hbtitle';
const bytes = (): ArrayBuffer => {
  const b = readFileSync(join(ROOT, 'public/data/songs/tfmx', MDAT));
  return b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength) as ArrayBuffer;
};
const prefs = (tfmx: 'native' | 'uade') => ({ tfmx, uade: 'enhanced' }) as unknown as FormatEnginePreferences;

describe('TFMX route honours the format engine choice', () => {
  beforeEach(() => parseUADEFile.mockClear());

  it("'uade' hands the song to UADE", async () => {
    const song = await tryRouteFormat(bytes(), MDAT, MDAT, prefs('uade'), 0);
    expect(parseUADEFile).toHaveBeenCalledTimes(1);
    expect(song).toBe(uadeSong);
  });

  it("'native' keeps the TFMX engine and never calls UADE", async () => {
    const song = await tryRouteFormat(bytes(), MDAT, MDAT, prefs('native'), 0);
    expect(parseUADEFile).not.toHaveBeenCalled();
    expect((song as { tfmxFileData?: ArrayBuffer }).tfmxFileData).toBeInstanceOf(ArrayBuffer);
  });
});
