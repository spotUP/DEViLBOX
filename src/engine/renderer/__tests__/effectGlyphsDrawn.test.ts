/**
 * Jesper Olsen songs drew '?' for every command: the format had a glyph table, but no display path read it. Every
 * format's glyph table must be read by both grid renderers and give its letter in the cell text.
 */
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { xmEffectToString } from '@/lib/xmConversions';

const TABLES = import.meta.glob<Record<string, unknown>>('/src/lib/import/formats/*EffectGlyphs.ts', { eager: true });
// ProTrekkr cells use the 'furnace' notation: the renderers draw the command number itself as hex, no letter table.
const HEX_NUMBERED = new Set(['PTK303_EFFECT_GLYPH']);
const tables = Object.values(TABLES).flatMap((m) => Object.entries(m).filter(([name]) => name.endsWith('_EFFECT_GLYPH') && !HEX_NUMBERED.has(name))) as [string, Record<number, string>][];
const renderers = ['TrackerGLRenderer', 'TrackerCanvas2DRenderer'].map((n) => readFileSync(`src/engine/renderer/${n}.ts`, 'utf8'));

describe('private effect letters', () => {
  it('finds the tables', () => expect(tables.map(([n]) => n)).toContain('JO_EFFECT_GLYPH'));

  it.each(tables)('%s is drawn', (name, glyphs) => {
    for (const source of renderers) expect(source).toContain(`${name}[`);
    for (const [typ, letter] of Object.entries(glyphs)) expect(xmEffectToString(Number(typ), 0x12)).toBe(`${letter}12`);
  });
});
