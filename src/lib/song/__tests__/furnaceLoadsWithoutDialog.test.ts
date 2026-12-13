import { describe, it, expect } from 'vitest';
import { needsImportChoice } from '@/lib/song/importChoice';

// Owner 2026-12-13: Furnace songs load straight in; the old import dialog took no settings.
describe('needsImportChoice for Furnace songs', () => {
  for (const name of ['song.fur', 'song.dmf']) {
    it(`${name} opens without the import dialog`, () => {
      expect(needsImportChoice({ file: new File([], name), songKind: 'module' } as Parameters<typeof needsImportChoice>[0])).toBe(false);
    });
  }
  it('MIDI still gets its own dialog', () => {
    expect(needsImportChoice({ file: new File([], 'song.mid'), songKind: 'module' } as Parameters<typeof needsImportChoice>[0])).toBe(true);
  });
});
