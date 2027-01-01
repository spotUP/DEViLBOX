/**
 * Owner 2027-01-01, option B of the question picture: the whole Export / Import dialog follows the type rule of
 * the standard theme (thoughts/shared/design/standard-theme/spec-2026-12-17.md). It was set in the monospace face
 * throughout, with bold and semibold titles, 14 and 18 px text and labels written in capitals.
 */
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

const FILES = ['ExportDialog.tsx', 'AudioExportPanel.tsx', 'MidiExportPanel.tsx', 'ModuleExportPanel.tsx', 'ChipExportPanel.tsx', 'PatternBundleExportPanel.tsx'];
const read = (name: string) => readFileSync(resolve(__dirname, '..', name), 'utf8');

describe('Export / Import dialog: the type rule', () => {
  it.each(FILES)('%s has no weight above medium, no capitals by class, no letter spacing, and no size above 12 px', (name) => {
    const src = read(name);
    expect(src.match(/\b(font-bold|font-semibold|font-extrabold|font-black|uppercase|tracking-[a-z]+)\b/g) ?? []).toEqual([]);
    expect(src.match(/\btext-(sm|base|lg|xl|2xl|3xl)\b/g) ?? []).toEqual(name === 'ChipExportPanel.tsx' ? ['text-sm'] : []);
  });
  it('keeps the number face for numbers only: the recording time, the loop row and the counts of a bundle', () => {
    const lines = FILES.flatMap((name) => read(name).split('\n').filter((line) => line.includes('font-mono')).map((line) => `${name}: ${line.trim()}`));
    expect(lines).toHaveLength(4);
    expect(lines[0]).toContain('ChipExportPanel.tsx: <span className="text-sm font-mono text-accent-primary font-medium">');
    expect(lines[1]).toContain('className="input flex-1 font-mono"');
    expect(lines[2]).toContain('<span className="font-mono">{e.instruments.length}</span>');
    expect(lines[3]).toContain('<span className="font-mono">{picked.length}</span>');
  });
  it('writes its labels in plain case', () => {
    for (const name of FILES) expect(read(name).match(/>\s*[A-Z]{4,}( [A-Z]{3,})+\s*</g) ?? [], name).toEqual([]);
    expect(read('ExportDialog.tsx')).toMatch(/<label className="block text-\[10px\] text-text-muted mb-3">\s*Export mode\s*<\/label>/);
    expect(read('ExportDialog.tsx')).toContain('<h2 className="text-xs font-medium text-text-primary">');
  });
});
