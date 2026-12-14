/**
 * Every manual in public/data/format-docs/index.json must be reachable from the Help button:
 * its key is a registry id (what useFormatStore.activeFormatId holds via lockFormatId) and the
 * capability lookup the button reads (nativeFormatId) returns that key for such a song.
 */
import { describe, it, expect } from 'vitest';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { getEditableFormat } from '@/lib/formats/EditableFormatRegistry';
import { songCapabilities } from '@/lib/formats/songCapabilities';

const index = JSON.parse(readFileSync(join(__dirname, '../../../../public/data/format-docs/index.json'), 'utf8')) as Record<string, unknown>;

/** Keys allowed without an editor (a format DEViLBOX only plays). Empty today; add with a reason. */
const NO_EDITOR: ReadonlySet<string> = new Set([]);

describe('format docs index ids', () => {
  const keys = Object.keys(index).filter((k) => !NO_EDITOR.has(k));

  it('has docs', () => expect(keys.length).toBeGreaterThan(0));

  it('keys every manual by a registry id', () => {
    expect(keys.filter((k) => !getEditableFormat(k))).toEqual([]);
  });

  it('resolves every key from the song the editor reports', () => {
    expect(keys.filter((k) => songCapabilities({ activeFormatId: k }).nativeFormatId !== k)).toEqual([]);
  });

  it('resolves classic-container songs (no layout id) to their ui id', () => {
    expect(songCapabilities({ songFormat: 'XM' }).nativeFormatId).toBe('xm');
    expect(songCapabilities({ songFormat: 'AHX' }).nativeFormatId).toBe('hively');
  });
});

describe('format docs index files', () => {
  it('points every entry at an existing file', () => {
    const root = join(__dirname, '../../../../public/data/format-docs');
    const files = Object.values(index).flatMap((v) => (v as { file: string }[]).map((e) => e.file));
    expect(files.filter((f) => !existsSync(join(root, f)))).toEqual([]);
  });
});
