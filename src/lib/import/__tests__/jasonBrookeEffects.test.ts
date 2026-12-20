/**
 * Jason Brooke songs show their commands in the effect columns, and an edited parameter is written into its own byte.
 * Every command and parameter byte the voices read is compared with the file, for version A (ikari) and B.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { parseJasonBrookeFile } from '@/lib/import/formats/JasonBrookeParser';
import { buildJasonBrookeGrid, jasonBrookeSubsongCount } from '@/lib/import/formats/JasonBrookeGrid';
import { JB_FX } from '@/lib/import/formats/commandStreamEffectGlyphs';
import { exportJasonBrooke } from '@/lib/export/JasonBrookeExporter';
import { setGridBaseline, baselineOf } from '@/lib/song/gridBaseline';

const diffAt = (a: Uint8Array, b: Uint8Array) => a.reduce<number[]>((l, v, k) => (v !== b[k] ? [...l, k] : l), []);
const FIELDS = [['effTyp', 'eff'], ['effTyp2', 'eff2'], ['effTyp3', 'eff3'], ['effTyp4', 'eff4'],
  ['effTyp5', 'eff5'], ['effTyp6', 'eff6'], ['effTyp7', 'eff7'], ['effTyp8', 'eff8']] as const;

describe.each([
  ['ikari warriors.jb', [JB_FX.envelope, JB_FX.volume, JB_FX.clearFlags, JB_FX.vibratoSpeed, JB_FX.vibratoDepth]],
  ['feud pal.jb', [JB_FX.envelope, JB_FX.pitchSequence, JB_FX.vibratoSpeed, JB_FX.slideStep, JB_FX.slideDelay]],
  ['pacland.jb', [JB_FX.vibratoSpeed, JB_FX.vibratoDepth]],
  ['world darts.jb', [JB_FX.envelope, JB_FX.pitchSequence]],
] as Array<[string, number[]]>)('Jason Brooke effect columns: %s', (name, expected) => {
  const raw = readFileSync(`public/data/songs/jason-brooke/${name}`);
  const bytes = new Uint8Array(raw);
  const parse = (b: Uint8Array) => parseJasonBrookeFile(b.slice().buffer as ArrayBuffer, name);
  let warn: ReturnType<typeof vi.spyOn>;
  beforeEach(() => { warn = vi.spyOn(console, 'warn').mockImplementation(() => {}); });
  afterEach(() => { warn.mockRestore(); });

  it('shows the commands of the song, each parameter equal to its byte, in every subsong', () => {
    const seen = new Set<number>();
    for (let s = 0; s < jasonBrookeSubsongCount(bytes); s++) {
      const grid = buildJasonBrookeGrid(bytes, s);
      if (!grid) continue;
      for (const pat of grid.patterns) for (const ch of pat.channels) for (const row of ch.rows) for (const [typ] of FIELDS) if (row[typ]) seen.add(row[typ]);
      for (const { pattern, channel, row, offset, fields: [field], base = 0 } of grid.layout.columnBytes!) {
        expect(grid.patterns[pattern].channels[channel].rows[row][field]).toBe(bytes[offset] - base);
      }
    }
    for (const typ of expected) expect(seen).toContain(typ);
    expect(seen).not.toContain(JB_FX.unknown);
    expect(warn.mock.calls.flat().join(' ')).not.toMatch(/more commands than effect columns/);
  });

  it('writes an edited parameter into its byte only, and reloads it', async () => {
    const song = parse(bytes);
    setGridBaseline(baselineOf(song.patterns));
    const x = song.uadeVariableLayout!.columnBytes!.find((c) => bytes[c.offset] - (c.base ?? 0) < (c.max ?? 0xff))!;
    const field = x.fields[0];
    const cell = song.patterns[x.pattern].channels[x.channel].rows[x.row];
    const value = cell[field]! + 1;
    cell[field] = value;
    const out = await exportJasonBrooke(song);
    expect(out.warnings).toEqual([]);
    expect(diffAt(out.data, bytes)).toEqual([x.offset]);
    expect(parse(out.data).patterns[x.pattern].channels[x.channel].rows[x.row][field]).toBe(value);
  });

  it('refuses a replaced command and a parameter above its range with a warning', async () => {
    const song = parse(bytes);
    setGridBaseline(baselineOf(song.patterns));
    const x = song.uadeVariableLayout!.columnBytes![0];
    const typ = FIELDS.find(([, eff]) => eff === x.fields[0])![0];
    const cell = song.patterns[x.pattern].channels[x.channel].rows[x.row];
    const before = cell[x.fields[0]]!;
    cell[x.fields[0]] = (x.max ?? 0xff) + 1;
    const high = await exportJasonBrooke(song);
    expect(high.warnings.join(' ')).toMatch(/is above/);
    expect(diffAt(high.data, bytes)).toEqual([]);
    cell[x.fields[0]] = before;
    cell[typ] = JB_FX.stop;
    const replaced = await exportJasonBrooke(song);
    expect(replaced.warnings).not.toEqual([]);
    expect(diffAt(replaced.data, bytes)).toEqual([]);
  });
});
