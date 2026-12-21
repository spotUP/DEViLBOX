/** Owner 2026-12-22: Auto FX holds the Amiga Sound Enhancer for all Amiga formats, so every one must read as 'amiga'. */
import { describe, it, expect } from 'vitest';
import { registerFormatStore } from '@stores/storeAccess';
import { UADE_EXTENSIONS } from '@/lib/import/uadeExtensions';
import { detectFormat } from '@/lib/import/formatFilenameMatcher';
import { loadedSongFamily } from '../loadedSongFamily';

const format = { sourceFileName: '', songFormat: '', editorMode: 'classic' };
registerFormatStore({ getState: () => format, setState: () => undefined, subscribe: () => () => undefined });

const familyOf = (sourceFileName: string, songFormat = '') => {
  Object.assign(format, { sourceFileName, songFormat, editorMode: 'classic' });
  return loadedSongFamily();
};

describe('loadedSongFamily', () => {
  it('every UADE extension is Amiga, unless the registry files it under another platform', () => {
    const wrong = [...UADE_EXTENSIONS].filter((ext) => {
      // The dotted ones (tfmx1.5, tfhd1.5) only exist as a prefix: tfmx1.5.song.
      const file = ext.includes('.') ? `${ext}.song` : `song.${ext}`;
      const family = detectFormat(file)?.family;
      return (!family || family === 'amiga-native' || family === 'uade-only') && familyOf(file) !== 'amiga';
    });
    expect(wrong).toEqual([]);
  });

  it('Amiga trackers filed under pc-tracker are Amiga', () => {
    for (const ext of ['unic', 'stk', 'stp', 'nst', 'nru']) expect(familyOf(`song.${ext}`, 'MOD'), ext).toBe('amiga');
    expect(familyOf('song.mod', 'MOD')).toBe('amiga');
  });

  it('PC trackers whose importer tags the song MOD stay PC', () => {
    for (const ext of ['mtm', 'dsm', 'xmf', 'uax', 'amf', 'wow']) expect(familyOf(`song.${ext}`, 'MOD'), ext).toBe('pc');
    expect(familyOf('song.xm', 'XM')).toBe('pc');
    expect(familyOf('song.mo3', 'XM')).toBe('pc');
    expect(familyOf('song.mo3', 'MOD')).toBe('amiga');
    expect(familyOf('song.sid')).toBe('chip');
  });
});
