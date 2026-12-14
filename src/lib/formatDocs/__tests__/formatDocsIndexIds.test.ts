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
import { formatDocsOf } from '@stores/useFormatDocsStore';
import type { FormatDocEntry } from '@/lib/formatDocs/convert';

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

describe('format pattern editors reach their docs', () => {
  const docsIndex = index as Record<string, FormatDocEntry[]>;
  const docsOfMode = (editorMode: string, activeFormatId: string | null = null) =>
    formatDocsOf(docsIndex, songCapabilities({ editorMode: editorMode as never, activeFormatId }).nativeFormatId)?.length ?? 0;

  // A song without a layout id (New Song, restored session, AHX classic container) still opens its editor's manual.
  it.each(['hively', 'klystrack', 'jamcracker', 'musicline', 'tfmx', 'goattracker', 'sidfactory2', 'furnace', 'sc68'])('%s editor without a layout id', (mode) => {
    expect(docsOfMode(mode)).toBeGreaterThan(0);
  });

  it.each([['goattracker', 'goattracker'], ['sidfactory2', 'sidfactory2'], ['furnace', 'furnace'], ['sc68', 'sc68'], ['hively', 'hivelyHVL'], ['hively', 'hivelyAHX'], ['jamcracker', 'jamCracker'], ['musicline', 'musicLine'], ['klystrack', 'klystrack'], ['tfmx', 'tfmx']])(
    '%s editor with layout id %s', (mode, id) => expect(docsOfMode(mode, id)).toBeGreaterThan(0));

  it('AHX classic container reaches the Hively manual', () => {
    expect(formatDocsOf(docsIndex, songCapabilities({ songFormat: 'AHX' }).nativeFormatId)?.length).toBeGreaterThan(0);
  });

  // No bundled manual: these editors show no Help button.
  it.each(['cheesecutter', 'maxtrax'])('%s editor has no docs', (mode) => {
    expect(docsOfMode(mode)).toBe(0);
  });
});

describe('format docs index files', () => {
  it('points every entry at an existing file', () => {
    const root = join(__dirname, '../../../../public/data/format-docs');
    const files = Object.values(index).flatMap((v) => (v as { file: string }[]).map((e) => e.file));
    expect(files.filter((f) => !existsSync(join(root, f)))).toEqual([]);
  });
});

describe('partial derived docs', () => {
  const entries = Object.values(index).flatMap((v) => v as FormatDocEntry[]);

  it('flags partial only on derived docs', () => {
    expect(entries.filter((e) => e.partial && e.source !== 'derived')).toEqual([]);
  });

  it('ships the owner-approved partial docs with the flag', () => {
    for (const id of ['steveBarrett', 'tronic', 'specialFX', 'sunTronic']) {
      expect((index[id] as FormatDocEntry[]).every((e) => e.partial === true)).toBe(true);
    }
  });
});
