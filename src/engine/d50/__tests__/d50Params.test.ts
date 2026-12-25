// The D-50's table of values is the one source for the panels, the controller routes and the patch reader. It must
// cover every row of the control inventory, at the byte the inventory names.
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { D50_LAYOUT } from '@/constants/synthLayouts/d50';
import { hasRoute } from '@/midi/performance/parameterRouter';
import { STORED_KNOB_ROUTES } from '@/midi/performance/storedKnobRoutes';
import { D50_BLOCK, d50WithOldKnob, d50WithoutOldKnobs } from '../d50Patch';
import { D50_INSTRUMENT_ROWS, D50_NAMES, D50_PAGES, D50_PARAMS, D50_PCM_WAVES, D50_PLAYING, D50_USED_BYTES, d50NameOf, d50NameWrites } from '../d50Params';

const routes = new Map(STORED_KNOB_ROUTES);
const audit = readFileSync('thoughts/shared/research/d50-parameter-audit-2026-12-24.md', 'utf8').split('\n');
const rows = audit.flatMap((line) => {
  const m = /^\| (\d+) \|.*?\| (p|c|pb)\[(\d+)[^\]]*\] \| `([^`]+)`/.exec(line);
  return m ? [{ table: m[2], byte: Number(m[3]), key: m[4] }] : [];
});
const PLACES: Record<string, Array<[id: string, base: number]>> = {
  p: [['upper.partial1', D50_BLOCK.upperPartial1], ['upper.partial2', D50_BLOCK.upperPartial2], ['lower.partial1', D50_BLOCK.lowerPartial1], ['lower.partial2', D50_BLOCK.lowerPartial2]],
  c: [['upper', D50_BLOCK.upperCommon], ['lower', D50_BLOCK.lowerCommon]],
  pb: [['patch', D50_BLOCK.patch]],
};

describe('D-50 table of values', () => {
  it('covers every row of the inventory at its byte, 329 values in all', () => {
    expect(rows).toHaveLength(116);
    const wanted = rows.flatMap((r) => PLACES[r.table].map(([place, base]) => `${place}.${r.key.replace(/^(partial|tone|patch)\./, '')}@${base + r.byte}`));
    const table = [...D50_PARAMS, ...D50_NAMES].map((p) => `${p.id}@${p.position}`);
    expect([...table].sort()).toEqual(wanted.sort());
    const instrument = audit.flatMap((line) => { const m = /^\| (\d+) \|/.exec(line); return m && Number(m[1]) >= 116 && !line.includes('| pb[') ? [line] : []; });
    expect(instrument).toHaveLength(D50_INSTRUMENT_ROWS.length);
    instrument.forEach((line, i) => expect(line).toContain(`\`${D50_INSTRUMENT_ROWS[i].id}`));
    expect(table.length + instrument.length).toBe(329);
    expect(D50_INSTRUMENT_ROWS.filter((r) => !r.exposed).map((r) => r.id)).toEqual([]);
  });

  it('uses no byte twice, starts inside its ranges, and names every value', () => {
    expect(new Set(D50_USED_BYTES).size).toBe(D50_USED_BYTES.length);
    expect(D50_PCM_WAVES).toHaveLength(100);
    for (const p of [...D50_PARAMS, ...D50_PLAYING]) {
      expect(p.defaultValue, p.id).toBeGreaterThanOrEqual(p.min);
      expect(p.defaultValue, p.id).toBeLessThanOrEqual(p.max);
      for (const v of p.values ?? Array.from({ length: p.max - p.min + 1 }, (_, i) => p.min + i)) expect(p.text(v), `${p.id} ${v}`).toMatch(/^[^\s].*$/);
    }
  });

  it('gives each value a control in the knob panel and a controller route to the same key', () => {
    const keys = (D50_LAYOUT.tabs ?? []).flatMap((t) => t.sections).flatMap((s) => s.controls).map((c) => c.key);
    const all = [...D50_PARAMS, ...D50_PLAYING];
    expect([...keys].sort()).toEqual([...all.map((p) => p.key), 'volume'].sort());
    for (const p of all) {
      expect(hasRoute(`d50.${p.id}`), p.id).toBe(true);
      const route = routes.get(`d50.${p.id}`)!;
      expect(route.path).toBe(`parameters.${p.key}`);
      expect([route.valueAt(0, undefined), route.valueAt(1, undefined)], p.id).toEqual([p.min, p.max]);
    }
  });

  it('an end level is only ever 0 or 100', () => {
    const ends = D50_PARAMS.filter((p) => p.id.endsWith('.env.endlevel') && p.id.includes('.partial'));
    expect(ends).toHaveLength(8);
    for (const p of ends) expect(routes.get(`d50.${p.id}`)!.valueAt(0.6, undefined)).toBe(100);
  });

  it('spells names in the machine letters and reads them back', () => {
    const bytes = d50NameWrites(D50_NAMES[1], 'Bass 303-?');
    expect(d50NameOf(D50_NAMES[1], (p) => bytes[`b${p}`])).toBe('Bass 303-');
    expect(D50_PAGES).toHaveLength(7);
  });

  it('turns the knobs of an older song into bytes, and a stored byte wins', () => {
    const next = d50WithoutOldKnobs({ cutoff: 1, b13: 20, volume: 0.5 });
    expect(next).not.toHaveProperty('cutoff');
    expect(next).toMatchObject({ b13: 20, b77: 100, volume: 0.5 });
    // A controller turned on the old knob wins over what is stored
    expect(d50WithOldKnob({ b13: 20, cutoff: 0.2 }, 'cutoff', 1)).toMatchObject({ b13: 100, b77: 100 });
    expect(routes.get('d50.cutoff')!.valueAt(1, { b13: 20 })).toMatchObject({ b13: 100 });
  });
});
