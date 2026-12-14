/**
 * Every layout formatId a parser emits must be a registered EditableFormatRegistry id:
 * the Help button, editor lock and native export all resolve a song by that id.
 * Counted from the parser sources (literal `formatId: '...'`) against the registry API.
 */
import { describe, it, expect } from 'vitest';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { getEditableFormat } from '@/lib/formats/EditableFormatRegistry';
import '@/lib/formats/EditableFormatRegistry.builtins';
import { parseDigiBoosterFile } from '@/lib/import/formats/DigiBoosterParser';

const ROOT = join(__dirname, '../../../..');

function sources(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const p = join(dir, name);
    if (statSync(p).isDirectory()) return name === '__tests__' ? [] : sources(p);
    return p.endsWith('.ts') ? [p] : [];
  });
}

const emitted = new Set(
  sources(join(ROOT, 'src/lib/import')).flatMap((f) =>
    [...readFileSync(f, 'utf8').matchAll(/formatId:\s*['"]([A-Za-z0-9_.-]+)['"]/g)].map((m) => m[1])),
);

/**
 * Stub parsers: a one-pattern placeholder layout (MOD codec at offset 0) over a format DEViLBOX
 * only plays. No descriptor on purpose: registering them would claim an editor that writes
 * MOD cells over the module. Remove an id here once its parser decodes the real patterns.
 */
const STUB_LAYOUTS: ReadonlySet<string> = new Set(['andrewParton', 'cinemaware', 'kimChristensen', 'martinWalker', 'paulTonge']);

describe('parser layout ids are registered', () => {
  it('finds parser ids', () => expect(emitted.size).toBeGreaterThan(100));

  it('registers every id a parser emits', () => {
    expect([...emitted].filter((id) => !getEditableFormat(id) && !STUB_LAYOUTS.has(id)).sort()).toEqual([]);
  });

  it('a DigiBooster 1.x song resolves to digiBooster', () => {
    const buf = readFileSync(join(ROOT, 'public/data/songs/digibooster/the day after.digi'));
    const song = parseDigiBoosterFile(buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength) as ArrayBuffer, 'the day after.digi');
    expect(song.uadePatternLayout?.formatId).toBe('digiBooster');
  });
});
